/**
 * AntiGem Unified Theme & Wallpaper Store for RJ QUIZ.
 *
 * Replaces the legacy 2-mode + 7-skin system with AntiGem's full interactive theme & wallpaper engine:
 *   - 3-way Color Mode: 'system' (Auto), 'light', 'dark'
 *   - Independent active Light theme (15 built-in) and Dark theme (29 built-in) + custom themes
 *   - Wallpaper mode: 'theme' (18 scenic procedural worlds), 'none', or 'picture' (user photo)
 *   - Readability-enforced fade & blur for custom pictures, interactive motion toggle, auto-rotate on launch
 *   - Backward-compatible migration & sync with legacy `qmp_theme` and `qmp_quiz_skin_v2`
 */
import { useSyncExternalStore } from 'react';
import type { AppTheme } from '../types/quiz';
import {
  ANTIGEM_BUILT_IN_THEMES,
  DARK_DEFAULT_ID,
  LIGHT_DEFAULT_ID,
  WALLPAPER_ART_PREFIX,
  computeThemeCssVars,
  findTheme,
  getAllThemes,
  getThemeScenicArtId,
  importThemeJson,
  themeHasWallpaper,
  type AntiGemTheme,
  type ScenicArtId,
} from './antigemThemes';
import { loadUserWallpaper } from './wallpaperStore';

export const THEME_KEY = 'qmp_theme';
export const ANTIGEM_THEME_KEY = 'qmp_antigem_theme_v1';
export const ANTIGEM_EVENT = 'qmp-antigem-theme-changed';
export const DEFAULT_THEME: AppTheme = 'light';
/** Legacy constant kept for compatibility; overridden dynamically by the active AntiGem theme. */
export const ACCENT_HSL = '351 81% 49%';

export type ColorMode = 'system' | 'light' | 'dark';
export type WallpaperMode = 'theme' | 'none' | 'picture';
export type AutoRotateScope = 'all' | 'light' | 'dark' | 'side';

export interface AntiGemThemeState {
  mode: ColorMode;
  lightId: string;
  darkId: string;
  wallpaperMode: WallpaperMode;
  wallpaperFade: number;
  wallpaperSoften: boolean;
  wallpaperMotion: boolean;
  autoRotate: boolean;
  autoRotateScope: AutoRotateScope;
  customThemes: AntiGemTheme[];
}

export const DEFAULT_ANTIGEM_STATE: AntiGemThemeState = {
  mode: 'system',
  lightId: LIGHT_DEFAULT_ID,
  darkId: DARK_DEFAULT_ID,
  wallpaperMode: 'theme',
  wallpaperFade: 0.55,
  wallpaperSoften: true,
  wallpaperMotion: true,
  autoRotate: true,
  autoRotateScope: 'all',
  customThemes: [],
};

const ROTATE_HISTORY_KEY = 'qmp_auto_rotate_history_v1';
const ANTIGEM_BOOT_SESSION_KEY = 'qmp_antigem_boot_v1';
const ROTATE_STATE_VER = 2;
let transitionTimer: number | undefined;

const LEGACY_SKIN_MAP: Record<string, { light: string; dark: string }> = {
  classic: { light: LIGHT_DEFAULT_ID, dark: DARK_DEFAULT_ID },
  aurora: { light: 'mint', dark: 'aurora' },
  royal: { light: 'lavender', dark: 'nebula' },
  emerald: { light: 'green_meadow', dark: 'firefly_forest' },
  sunset: { light: 'autumn_leaves', dark: 'sunset' },
  ocean: { light: 'seaside', dark: 'deep_sea' },
  mono: { light: 'paper', dark: 'graphite' },
};

const APPLIED_VAR_KEYS = new Set<string>();
let systemListenerBound = false;
let rotatedThisBoot = false;
/**
 * The theme picked by "change theme on every open" is only SHOWN, never written to the synced theme setting.
 * Writing it made every app start look like a settings change: it synced to the other devices, they restarted
 * (they used to reload on every remote change), rotated again and synced back - an endless ping-pong that
 * kept the cloud at hundreds of versions a day. `forRaw` ties the pick to the stored setting it was made
 * from: when that changes (the person picked a theme, or another device synced one) the pick is dropped.
 * `OVERRIDE_DARK_MAP` attaches the transient darkness to `overlayOut` without mutating `state.mode`.
 */
const OVERRIDE_DARK_MAP = new WeakMap<AntiGemThemeState, boolean>();
let rotationOverride: { forRaw: string | null; effectiveDark?: boolean; lightId?: string; darkId?: string } | null = null;
let overlayBase: AntiGemThemeState | null = null;
let overlayOut: AntiGemThemeState | null = null;
let cachedRawJson: string | null | undefined;
let cachedLegacySig: string | null = null;
let cachedStateObj: AntiGemThemeState = DEFAULT_ANTIGEM_STATE;

export function systemPrefersDark(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

/** Legacy helper: any stored value -> 'light' | 'dark'. */
export function normalizeTheme(value: unknown): AppTheme {
  if (value === 'light' || value === 'dark') return value;
  if (value === 'amoled') return 'dark';
  if (value === 'ancient') return 'light';
  if (value === 'glass') {
    let tone: string | null = null;
    try { tone = localStorage.getItem('qmp_glass_tone'); } catch { /* ignore */ }
    if (tone === 'dark') return 'dark';
    if (tone === 'light') return 'light';
    return systemPrefersDark() ? 'dark' : 'light';
  }
  return DEFAULT_THEME;
}

/** Legacy helper kept for tests & callers. */
export function skinIdForTheme(theme: AppTheme): string {
  return theme === 'dark' ? 'night-owl' : 'exam-hall';
}

function sanitizeCustomThemes(raw: unknown): AntiGemTheme[] {
  if (!Array.isArray(raw)) return [];
  const out: AntiGemTheme[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 40) : '';
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!name || !id) continue;
    const colors: Record<string, string> = {};
    if (rec.colors && typeof rec.colors === 'object') {
      for (const [k, v] of Object.entries(rec.colors as Record<string, unknown>)) {
        if (typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)) colors[k] = v.toUpperCase();
      }
    }
    const wp = typeof rec.wallpaper === 'string' && (rec.wallpaper === 'image' || rec.wallpaper.startsWith(WALLPAPER_ART_PREFIX))
      ? rec.wallpaper
      : undefined;
    const fadeNum = Number(rec.wallpaperFade);
    out.push({
      id,
      name,
      dark: Boolean(rec.dark),
      about: typeof rec.about === 'string' ? rec.about.slice(0, 200) : '',
      builtIn: false,
      base: typeof rec.base === 'string' ? rec.base : undefined,
      colors,
      wallpaper: wp,
      wallpaperFade: Number.isFinite(fadeNum) ? Math.max(0, Math.min(0.95, fadeNum)) : undefined,
      hasArt: !!wp?.startsWith(WALLPAPER_ART_PREFIX),
    });
  }
  return out;
}

function migrateFromLegacyStorage(): AntiGemThemeState {
  let rawTheme: string | null = null;
  let rawSkin: string | null = null;
  let rawRotate: string | null = null;
  try {
    rawTheme = localStorage.getItem(THEME_KEY);
    rawSkin = localStorage.getItem('qmp_quiz_skin_v2');
    rawRotate = localStorage.getItem('qmp_skin_auto_rotate_v1');
  } catch { /* ignore */ }

  let mode: ColorMode = 'system';
  if (rawTheme === 'dark' || rawTheme === 'amoled') mode = 'dark';
  else if (rawTheme === 'glass') {
    const resolved = normalizeTheme('glass');
    if (resolved === 'dark') mode = 'dark';
  }

  const pair = (rawSkin && LEGACY_SKIN_MAP[rawSkin]) || LEGACY_SKIN_MAP.classic;
  const autoRotate = rawRotate === '0' || rawRotate === 'false' ? false : DEFAULT_ANTIGEM_STATE.autoRotate;

  return {
    ...DEFAULT_ANTIGEM_STATE,
    mode,
    lightId: pair.light,
    darkId: pair.dark,
    autoRotate,
  };
}

function normalizeState(raw: unknown): AntiGemThemeState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ANTIGEM_STATE };
  const rec = raw as Record<string, unknown>;
  const customThemes = sanitizeCustomThemes(rec.customThemes);
  const rawMode: ColorMode = rec.mode === 'light' || rec.mode === 'dark' || rec.mode === 'system' ? rec.mode : 'system';
  const wallpaperMode: WallpaperMode =
    rec.wallpaperMode === 'none' || rec.wallpaperMode === 'picture' || rec.wallpaperMode === 'theme'
      ? rec.wallpaperMode
      : 'theme';

  const lightCandidate = findTheme(typeof rec.lightId === 'string' ? rec.lightId : '', customThemes);
  const darkCandidate = findTheme(typeof rec.darkId === 'string' ? rec.darkId : '', customThemes);

  const fadeNum = Number(rec.wallpaperFade);
  const version = typeof rec.v === 'number' ? rec.v : 1;
  const hasScopeKey = typeof rec.autoRotateScope === 'string';
  const rawScope = rec.autoRotateScope;
  const autoRotateScope: AutoRotateScope =
    rawScope === 'all' || rawScope === 'light' || rawScope === 'dark' || rawScope === 'side'
      ? rawScope
      : 'all';
  // Upgrade unconfigured v10.0.0 stored states (which saved autoRotate:false by default)
  // once so users immediately get fresh rotation on every open; explicit v2 toggles stay sticky.
  const autoRotate =
    version < ROTATE_STATE_VER && rec.autoRotate === false
      ? true
      : typeof rec.autoRotate === 'boolean'
        ? rec.autoRotate
        : DEFAULT_ANTIGEM_STATE.autoRotate;
  const mode: ColorMode =
    version < ROTATE_STATE_VER && !hasScopeKey && rawMode === 'light' && rec.autoRotate === false && autoRotate
      ? 'system'
      : rawMode;

  return {
    mode,
    lightId: lightCandidate && !lightCandidate.dark ? lightCandidate.id : LIGHT_DEFAULT_ID,
    darkId: darkCandidate && darkCandidate.dark ? darkCandidate.id : DARK_DEFAULT_ID,
    wallpaperMode,
    wallpaperFade: Number.isFinite(fadeNum) ? Math.max(0, Math.min(0.95, fadeNum)) : 0.55,
    wallpaperSoften: typeof rec.wallpaperSoften === 'boolean' ? rec.wallpaperSoften : true,
    wallpaperMotion: typeof rec.wallpaperMotion === 'boolean' ? rec.wallpaperMotion : true,
    autoRotate,
    autoRotateScope,
    customThemes,
  };
}

function readStoredRaw(): string | null {
  try { return localStorage.getItem(ANTIGEM_THEME_KEY); } catch { return null; }
}

function withRotation(base: AntiGemThemeState): AntiGemThemeState {
  if (!rotationOverride) return base;
  if (rotationOverride.forRaw !== readStoredRaw()) { rotationOverride = null; return base; }
  if (overlayBase === base && overlayOut) return overlayOut;   // a stable object: useSyncExternalStore needs one
  overlayBase = base;
  overlayOut = {
    ...base,
    lightId: rotationOverride.lightId ?? base.lightId,
    darkId: rotationOverride.darkId ?? base.darkId,
  };
  if (typeof rotationOverride.effectiveDark === 'boolean') {
    OVERRIDE_DARK_MAP.set(overlayOut, rotationOverride.effectiveDark);
  }
  return overlayOut;
}

/** The theme settings as the screen shows them (the stored setting plus this start's rotation pick). */
export function getAntiGemState(): AntiGemThemeState {
  return withRotation(readStoredState());
}

function readStoredState(): AntiGemThemeState {
  try {
    const raw = localStorage.getItem(ANTIGEM_THEME_KEY);
    if (raw) {
      if (raw === cachedRawJson) return cachedStateObj;
      const parsed = normalizeState(JSON.parse(raw));
      cachedRawJson = raw;
      cachedLegacySig = null;
      cachedStateObj = parsed;
      return parsed;
    }
    const sig = [
      localStorage.getItem(THEME_KEY),
      localStorage.getItem('qmp_quiz_skin_v2'),
      localStorage.getItem('qmp_skin_auto_rotate_v1'),
    ].join('\0');
    if (cachedRawJson === null && cachedLegacySig === sig) return cachedStateObj;
    const migrated = migrateFromLegacyStorage();
    cachedRawJson = null;
    cachedLegacySig = sig;
    cachedStateObj = migrated;
    return migrated;
  } catch {
    return cachedStateObj;
  }
}

export function resolveEffectiveDark(state: AntiGemThemeState = getAntiGemState()): boolean {
  const overrideDark = OVERRIDE_DARK_MAP.get(state);
  if (typeof overrideDark === 'boolean') return overrideDark;
  if (state.mode === 'dark') return true;
  if (state.mode === 'light') return false;
  return systemPrefersDark();
}

export function getActiveTheme(state: AntiGemThemeState = getAntiGemState(), forcedDark?: boolean): AntiGemTheme {
  const dark = forcedDark ?? resolveEffectiveDark(state);
  const targetId = dark ? state.darkId : state.lightId;
  const found = findTheme(targetId, state.customThemes);
  if (found && found.dark === dark) return found;
  return findTheme(dark ? DARK_DEFAULT_ID : LIGHT_DEFAULT_ID, state.customThemes) ?? ANTIGEM_BUILT_IN_THEMES[0];
}

export function loadTheme(): AppTheme {
  try {
    const hasAg = localStorage.getItem(ANTIGEM_THEME_KEY);
    if (hasAg) return resolveEffectiveDark(getAntiGemState()) ? 'dark' : 'light';
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) return normalizeTheme(saved);
    return systemPrefersDark() ? 'dark' : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function persistTheme(theme: AppTheme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
    localStorage.setItem('qmp_quiz_skin', skinIdForTheme(theme));
  } catch { /* ignore */ }
}

function saveState(next: AntiGemThemeState): void {
  rotationOverride = null;   // an explicit change (or a forced shuffle) is the new truth
  overlayBase = null;
  overlayOut = null;
  writeSessionBootPick(null);
  const normalized = normalizeState({ ...next, v: ROTATE_STATE_VER });
  const json = JSON.stringify({ ...normalized, v: ROTATE_STATE_VER });
  cachedRawJson = json;
  cachedStateObj = normalized;
  try {
    localStorage.setItem(ANTIGEM_THEME_KEY, json);
    localStorage.setItem(THEME_KEY, resolveEffectiveDark(normalized) ? 'dark' : 'light');
  } catch { /* ignore */ }
  applyThemeToDocument(undefined, normalized);
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new Event(ANTIGEM_EVENT)); } catch { /* ignore */ }
  }
}

function bindSystemListener() {
  if (systemListenerBound || typeof window === 'undefined' || !window.matchMedia) return;
  systemListenerBound = true;
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const s = getAntiGemState();
      if (s.mode === 'system') {
        applyThemeToDocument(undefined, s);
        window.dispatchEvent(new Event(ANTIGEM_EVENT));
      }
    };
    mq.addEventListener?.('change', onChange);
  } catch { /* ignore */ }
}

export function applyThemeToDocument(overrideTheme?: AppTheme, stateOverride?: AntiGemThemeState): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  bindSystemListener();

  const state = stateOverride ?? getAntiGemState();
  const dark = overrideTheme ? overrideTheme === 'dark' : resolveEffectiveDark(state);
  const active = getActiveTheme(state, dark);
  const { cssVars, bgHex } = computeThemeCssVars(active, state.customThemes);

  const root = document.documentElement;
  if (root.classList) {
    root.classList.toggle('app-light', !dark);
    root.classList.toggle('app-dark', dark);
    root.classList.toggle('dark', dark);
  }
  root.setAttribute?.('data-theme', dark ? 'dark' : 'light');
  root.setAttribute?.('data-ag-theme', active.id);
  if (root.style) root.style.colorScheme = dark ? 'dark' : 'light';

  const hasWp =
    state.wallpaperMode === 'picture' ||
    (state.wallpaperMode === 'theme' && themeHasWallpaper(active));
  const hasAmbient = state.wallpaperMode === 'theme' && !hasWp;
  root.setAttribute?.('data-ag-wallpaper', hasWp ? 'on' : 'off');
  root.setAttribute?.('data-ag-ambient', hasAmbient ? 'on' : 'off');

  for (const oldKey of APPLIED_VAR_KEYS) {
    if (!(oldKey in cssVars)) root.style?.removeProperty?.(oldKey);
  }
  APPLIED_VAR_KEYS.clear();
  for (const [k, v] of Object.entries(cssVars)) {
    root.style?.setProperty?.(k, v);
    APPLIED_VAR_KEYS.add(k);
  }

  try {
    document.querySelector?.('meta[name="theme-color"]')?.setAttribute?.('content', bgHex);
    const bridge = (window as unknown as { QmNative?: { setThemeBars?: (c: string, light: boolean) => void } }).QmNative;
    bridge?.setThemeBars?.(bgHex, !dark);
  } catch { /* ignore */ }

  if (state.wallpaperMode === 'picture') {
    void loadUserWallpaper();
  }
}

/* ── Store Actions ── */

export function setColorMode(mode: ColorMode): void {
  const s = getAntiGemState();
  const autoRotateScope: AutoRotateScope =
    mode === 'light'
      ? 'light'
      : mode === 'dark'
        ? 'dark'
        : s.autoRotateScope === 'side'
          ? 'side'
          : 'all';
  saveState({ ...s, mode, autoRotateScope });
}

export function selectTheme(themeOrId: AntiGemTheme | string, opts?: { switchMode?: boolean }): { switchedMode?: ColorMode } {
  const s = getAntiGemState();
  const theme = typeof themeOrId === 'string' ? findTheme(themeOrId, s.customThemes) : themeOrId;
  if (!theme) return {};
  const next: AntiGemThemeState = {
    ...s,
    lightId: theme.dark ? s.lightId : theme.id,
    darkId: theme.dark ? theme.id : s.darkId,
  };
  let switchedMode: ColorMode | undefined;
  const switchMode = opts?.switchMode ?? true;
  if (switchMode) {
    const wantMode: ColorMode = theme.dark ? 'dark' : 'light';
    if (resolveEffectiveDark(s) !== theme.dark) {
      next.mode = wantMode;
      switchedMode = wantMode;
    }
  }
  saveState(next);
  return { switchedMode };
}

export function setWallpaperMode(wallpaperMode: WallpaperMode): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperMode });
}

export function setWallpaperFade(fade: number): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperFade: Math.max(0, Math.min(0.95, fade)) });
}

export function setWallpaperSoften(wallpaperSoften: boolean): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperSoften });
}

export function setWallpaperMotion(wallpaperMotion: boolean): void {
  const s = getAntiGemState();
  saveState({ ...s, wallpaperMotion });
}

export function setThemeAutoRotate(autoRotate: boolean): void {
  const s = getAntiGemState();
  saveState({ ...s, autoRotate });
}

export function setAutoRotateScope(autoRotateScope: AutoRotateScope): void {
  const s = getAntiGemState();
  const nextMode: ColorMode =
    autoRotateScope === 'light'
      ? 'light'
      : autoRotateScope === 'dark'
        ? 'dark'
        : 'system';
  saveState({ ...s, autoRotateScope, mode: nextMode });
}

function readRotateHistory(): string[] {
  try {
    const raw = localStorage.getItem(ROTATE_HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function pushRotateHistory(id: string): void {
  try {
    const next = [...readRotateHistory().filter(x => x !== id), id].slice(-10);
    localStorage.setItem(ROTATE_HISTORY_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
}

function pickDiverseTheme(s: AntiGemThemeState, randomFn: () => number): AntiGemTheme | null {
  const current = getActiveTheme(s);
  const all = getAllThemes(s.customThemes);
  const history = readRotateHistory();
  const lastShown = !rotationOverride && history.length > 0 ? findTheme(history[history.length - 1], s.customThemes) : undefined;
  const anchorDark = lastShown ? lastShown.dark : current.dark;
  const lastId = lastShown?.id;
  let pool: AntiGemTheme[];
  if (s.autoRotateScope === 'light') {
    pool = all.filter(t => !t.dark && t.id !== current.id && t.id !== lastId);
  } else if (s.autoRotateScope === 'dark') {
    pool = all.filter(t => t.dark && t.id !== current.id && t.id !== lastId);
  } else if (s.autoRotateScope === 'side') {
    const dark = resolveEffectiveDark(s);
    pool = all.filter(t => t.dark === dark && t.id !== current.id && t.id !== lastId);
  } else {
    // Full-spectrum: alternate between Light and Dark worlds across closed->opened fresh launches
    // using the device-local rotate history anchor so synced storage never churns.
    const opposite = all.filter(t => t.dark !== anchorDark && t.id !== current.id && t.id !== lastId);
    pool = opposite.length > 0 ? opposite : all.filter(t => t.id !== current.id && t.id !== lastId);
  }
  if (pool.length === 0) return null;
  const recent = new Set(history);
  const fresh = pool.filter(t => !recent.has(t.id));
  const candidates = fresh.length > 0 ? fresh : pool;
  const idx = Math.min(candidates.length - 1, Math.max(0, Math.floor(randomFn() * candidates.length)));
  return candidates[idx] ?? null;
}

function triggerThemeTransition(): void {
  if (typeof document === 'undefined' || !document.documentElement?.classList) return;
  const root = document.documentElement;
  root.classList.add('theme-transitioning');
  if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
    if (transitionTimer !== undefined) window.clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(() => {
      transitionTimer = undefined;
      root.classList?.remove('theme-transitioning');
    }, 360);
  }
}

function writeSessionBootPick(pick: { forRaw: string | null; effectiveDark?: boolean; lightId?: string; darkId?: string } | null): void {
  const payload = pick ? JSON.stringify(pick) : '';
  try {
    if (pick) sessionStorage.setItem(ANTIGEM_BOOT_SESSION_KEY, payload);
    else sessionStorage.removeItem(ANTIGEM_BOOT_SESSION_KEY);
  } catch { /* ignore */ }
  try {
    const bridge = (window as unknown as { QmNative?: { setSessionBootTheme?: (json: string) => void } }).QmNative;
    bridge?.setSessionBootTheme?.(payload);
  } catch { /* ignore */ }
}

function readSessionBootPick(
  forRaw: string | null,
  customThemes: AntiGemTheme[],
): { forRaw: string | null; effectiveDark?: boolean; lightId?: string; darkId?: string } | null {
  const candidates: string[] = [];
  try {
    const ss = sessionStorage.getItem(ANTIGEM_BOOT_SESSION_KEY);
    if (ss) candidates.push(ss);
  } catch { /* ignore */ }
  try {
    const bridge = (window as unknown as { QmNative?: { getSessionBootTheme?: () => string } }).QmNative;
    const nat = bridge?.getSessionBootTheme?.();
    if (nat) candidates.push(nat);
  } catch { /* ignore */ }

  for (const raw of candidates) {
    try {
      const p = JSON.parse(raw) as { forRaw?: string | null; effectiveDark?: boolean; lightId?: string; darkId?: string };
      if ((p.forRaw ?? null) !== (forRaw ?? null)) continue;
      if (p.lightId && !findTheme(p.lightId, customThemes)) continue;
      if (p.darkId && !findTheme(p.darkId, customThemes)) continue;
      if (!p.lightId && !p.darkId) continue;
      return {
        forRaw,
        ...(typeof p.effectiveDark === 'boolean' ? { effectiveDark: p.effectiveDark } : {}),
        ...(p.lightId ? { lightId: p.lightId } : {}),
        ...(p.darkId ? { darkId: p.darkId } : {}),
      };
    } catch { /* ignore malformed session pick */ }
  }
  return null;
}

function applyRotatedPick(s: AntiGemThemeState, picked: AntiGemTheme, force: boolean): string {
  pushRotateHistory(picked.id);
  const next: AntiGemThemeState = {
    ...s,
    lightId: picked.dark ? s.lightId : picked.id,
    darkId: picked.dark ? picked.id : s.darkId,
  };
  if (s.autoRotateScope === 'light') next.mode = 'light';
  else if (s.autoRotateScope === 'dark') next.mode = 'dark';
  // Forced shuffle: ensure the newly saved theme is immediately visible if its side differs.
  if (force && s.autoRotateScope === 'all' && resolveEffectiveDark(next) !== picked.dark) {
    next.mode = picked.dark ? 'dark' : 'light';
  }
  if (force) {
    saveState(next);   // an explicit "shuffle now": the person chose it, so it is stored and synced
    triggerThemeTransition();
  } else {
    // Fresh launch after previous session close: show the pick for this session only (never dirtying sync or changing on background resume).
    const overrideDark = s.autoRotateScope === 'side' ? undefined : picked.dark;
    const bootPick = {
      forRaw: readStoredRaw(),
      ...(typeof overrideDark === 'boolean' ? { effectiveDark: overrideDark } : {}),
      ...(picked.dark ? { darkId: picked.id } : { lightId: picked.id }),
    };
    rotationOverride = bootPick;
    overlayBase = null; overlayOut = null;
    writeSessionBootPick(bootPick);
    const shown = getAntiGemState();
    applyThemeToDocument(undefined, shown);
    if (typeof window !== 'undefined') {
      try { window.dispatchEvent(new Event(ANTIGEM_EVENT)); } catch { /* ignore */ }
    }
  }
  return picked.id;
}

export function rotateThemeOnOpen(randomFn: () => number = Math.random, force = false): string {
  const s = getAntiGemState();
  if (!s.autoRotate) {
    applyThemeToDocument(undefined, s);
    return getActiveTheme(s).id;
  }
  const forRaw = readStoredRaw();
  if (!force) {
    if (rotatedThisBoot) {
      applyThemeToDocument(undefined, s);
      return getActiveTheme(s).id;
    }
    const existingBootPick = readSessionBootPick(forRaw, s.customThemes);
    if (existingBootPick) {
      rotationOverride = existingBootPick;
      overlayBase = null; overlayOut = null;
      rotatedThisBoot = true;
      writeSessionBootPick(existingBootPick);
      const shown = getAntiGemState();
      applyThemeToDocument(undefined, shown);
      return getActiveTheme(shown).id;
    }
  }
  rotatedThisBoot = true;
  const picked = pickDiverseTheme(s, randomFn);
  if (!picked) {
    applyThemeToDocument(undefined, s);
    return getActiveTheme(s).id;
  }
  return applyRotatedPick(s, picked, force);
}

/**
 * Legacy resume hook retained as a session-preserving no-op: returning from Home/background
 * never switches themes; only starting a fresh session after closing rotates when autoRotate is on.
 */
export function rotateThemeOnResume(_randomFn: () => number = Math.random, _bypassCooldown = false): string {
  const s = getAntiGemState();
  return getActiveTheme(s).id;
}

/** @internal Reset in-memory boot latch for Node unit tests. */
export function __resetThemeBootForTests(): void {
  rotatedThisBoot = false;
  rotationOverride = null;
  overlayBase = null;
  overlayOut = null;
  cachedRawJson = undefined;
  cachedLegacySig = null;
}

export function saveCustomTheme(theme: AntiGemTheme, apply = true): AntiGemTheme {
  const s = getAntiGemState();
  const cleanId = theme.id.trim() || `custom_${theme.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20)}_${Math.random().toString(36).slice(2, 6)}`;
  const saved: AntiGemTheme = {
    ...theme,
    id: cleanId,
    builtIn: false,
    hasArt: !!getThemeScenicArtId(theme),
  };
  const customThemes = [...s.customThemes.filter(t => t.id !== cleanId), saved];
  const next: AntiGemThemeState = { ...s, customThemes };
  if (apply) {
    if (saved.dark) next.darkId = saved.id;
    else next.lightId = saved.id;
    if (s.mode !== 'system') next.mode = saved.dark ? 'dark' : 'light';
  }
  saveState(next);
  return saved;
}

export function deleteCustomTheme(id: string): void {
  const s = getAntiGemState();
  const customThemes = s.customThemes.filter(t => t.id !== id);
  const next: AntiGemThemeState = {
    ...s,
    customThemes,
    lightId: s.lightId === id ? LIGHT_DEFAULT_ID : s.lightId,
    darkId: s.darkId === id ? DARK_DEFAULT_ID : s.darkId,
  };
  saveState(next);
}

export function importCustomThemeFromJson(raw: string, apply = true): { theme?: AntiGemTheme; error?: string } {
  const res = importThemeJson(raw);
  if (!res.theme) return res;
  const saved = saveCustomTheme(res.theme, apply);
  return { theme: saved };
}

export function resetAppearanceToDefault(): void {
  const s = getAntiGemState();
  saveState({
    ...DEFAULT_ANTIGEM_STATE,
    customThemes: s.customThemes,
  });
}

export const THEME_COLORS: Record<AppTheme, string> = { light: '#F9F9FB', dark: '#121214' };

export function getActiveScenicArt(state: AntiGemThemeState = getAntiGemState()): ScenicArtId | null {
  if (state.wallpaperMode !== 'theme') return null;
  return getThemeScenicArtId(getActiveTheme(state));
}

/* ── React Subscription Hook ── */

function subscribe(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === ANTIGEM_THEME_KEY || e.key === THEME_KEY) {
      cachedRawJson = undefined;
      applyThemeToDocument();
      cb();
    }
  };
  window.addEventListener(ANTIGEM_EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(ANTIGEM_EVENT, cb);
    window.removeEventListener('storage', onStorage);
  };
}

export function useAntiGemTheme(): AntiGemThemeState & { effectiveDark: boolean; activeTheme: AntiGemTheme } {
  const state = useSyncExternalStore(subscribe, getAntiGemState, () => DEFAULT_ANTIGEM_STATE);
  const effectiveDark = resolveEffectiveDark(state);
  const activeTheme = getActiveTheme(state, effectiveDark);
  return { ...state, effectiveDark, activeTheme };
}

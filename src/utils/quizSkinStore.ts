/**
 * App skins — applied globally across the entire app AND active quiz screens,
 * automatically adapting between Light and Dark palettes based on the active display mode.
 *
 * When "auto-change skin on open" is enabled, cold launches automatically switch to a
 * different vibrant skin from the previous one (Aurora, Royal, Emerald, Sunset, Ocean, Mono).
 */
import { useSyncExternalStore } from 'react';

export const SKIN_KEY = 'qmp_quiz_skin_v2';
export const SKIN_AUTO_ROTATE_KEY = 'qmp_skin_auto_rotate_v1';
export const SKIN_EVENT = 'qmp-quiz-skin-changed';

export type QuizSkinId = 'classic' | 'aurora' | 'royal' | 'emerald' | 'sunset' | 'ocean' | 'mono';
export const VIBRANT_SKINS: readonly QuizSkinId[] = Object.freeze(['aurora', 'royal', 'emerald', 'sunset', 'ocean', 'mono']);

/** Colours as `H S% L%` triplets (used as hsl(var(--x))); `card` is a full CSS colour. */
export interface SkinTone { primary: string; fg: string; card: string; glowA: string; glowB: string }

export interface QuizSkinDef {
  id: QuizSkinId;
  name: string;
  emoji: string;
  desc: string;
  /** Reading serif for question and options (the exam-paper feel). */
  serif?: boolean;
  light?: SkinTone;
  dark?: SkinTone;
}

/** Text colour that sits on `--primary` in dark mode (the app's own dark-mode primary-foreground). */
const DARK_FG = '240 30% 4%';
const LIGHT_FG = '0 0% 100%';

export const QUIZ_SKIN_DEFS: readonly QuizSkinDef[] = Object.freeze([
  { id: 'classic', name: 'Classic', emoji: '✨', desc: 'The original look' },
  {
    id: 'aurora', name: 'Aurora', emoji: '🌌', desc: 'Teal and violet glow',
    light: { primary: '174 84% 26%', fg: LIGHT_FG, card: 'hsl(170 40% 96%)', glowA: '174 80% 45%', glowB: '262 80% 65%' },
    dark: { primary: '172 66% 55%', fg: DARK_FG, card: 'hsl(195 45% 5%)', glowA: '174 80% 45%', glowB: '262 80% 60%' },
  },
  {
    id: 'royal', name: 'Royal', emoji: '👑', desc: 'Deep violet with gold light',
    light: { primary: '263 70% 46%', fg: LIGHT_FG, card: 'hsl(262 45% 97%)', glowA: '263 80% 62%', glowB: '43 96% 56%' },
    dark: { primary: '258 90% 72%', fg: DARK_FG, card: 'hsl(255 45% 6%)', glowA: '258 90% 62%', glowB: '43 96% 56%' },
  },
  {
    id: 'emerald', name: 'Emerald', emoji: '🌿', desc: 'Calm focus green',
    light: { primary: '160 84% 24%', fg: LIGHT_FG, card: 'hsl(150 40% 96%)', glowA: '160 70% 40%', glowB: '84 70% 50%' },
    dark: { primary: '158 64% 52%', fg: DARK_FG, card: 'hsl(160 40% 5%)', glowA: '158 70% 42%', glowB: '84 60% 45%' },
  },
  {
    id: 'sunset', name: 'Sunset', emoji: '🌇', desc: 'Warm orange and rose',
    light: { primary: '14 90% 40%', fg: LIGHT_FG, card: 'hsl(24 80% 97%)', glowA: '24 95% 55%', glowB: '340 90% 62%' },
    dark: { primary: '16 100% 66%', fg: DARK_FG, card: 'hsl(10 40% 6%)', glowA: '24 95% 52%', glowB: '340 85% 55%' },
  },
  {
    id: 'ocean', name: 'Ocean', emoji: '🌊', desc: 'Clear blue depth',
    light: { primary: '212 90% 38%', fg: LIGHT_FG, card: 'hsl(208 65% 97%)', glowA: '212 90% 55%', glowB: '190 90% 50%' },
    dark: { primary: '204 100% 64%', fg: DARK_FG, card: 'hsl(215 50% 6%)', glowA: '212 90% 55%', glowB: '190 85% 45%' },
  },
  {
    id: 'mono', name: 'Mono', emoji: '📄', desc: 'Paper and graphite, serif text', serif: true,
    light: { primary: '220 14% 22%', fg: LIGHT_FG, card: 'hsl(40 22% 96%)', glowA: '40 20% 60%', glowB: '220 10% 60%' },
    dark: { primary: '0 0% 88%', fg: '0 0% 8%', card: 'hsl(0 0% 4%)', glowA: '0 0% 45%', glowB: '220 8% 40%' },
  },
]);

export const DEFAULT_SKIN: QuizSkinId = 'classic';

export function isSkinId(v: unknown): v is QuizSkinId {
  return typeof v === 'string' && QUIZ_SKIN_DEFS.some(s => s.id === v);
}

export function skinDef(id: unknown): QuizSkinDef {
  return QUIZ_SKIN_DEFS.find(s => s.id === id) ?? QUIZ_SKIN_DEFS[0];
}

/** Any stored value (a missing key, a removed skin id, junk) -> a skin that exists. */
export function normalizeSkin(v: unknown): QuizSkinId {
  return isSkinId(v) ? v : DEFAULT_SKIN;
}

/** The CSS variables for a skin (both tones; index.css picks one by display mode). Classic -> nothing. */
export function skinVars(id: QuizSkinId): Record<string, string> {
  const d = skinDef(id);
  if (!d.light || !d.dark) return {};
  const out: Record<string, string> = {};
  const put = (suffix: 'l' | 'd', t: SkinTone) => {
    out[`--qs-p-${suffix}`] = t.primary;
    out[`--qs-f-${suffix}`] = t.fg;
    out[`--qs-card-${suffix}`] = t.card;
    out[`--qs-ga-${suffix}`] = t.glowA;
    out[`--qs-gb-${suffix}`] = t.glowB;
  };
  put('l', d.light);
  put('d', d.dark);
  return out;
}

const SKIN_VAR_KEYS = [
  '--qs-p-l', '--qs-f-l', '--qs-card-l', '--qs-ga-l', '--qs-gb-l',
  '--qs-p-d', '--qs-f-d', '--qs-card-d', '--qs-ga-d', '--qs-gb-d',
] as const;

let rotatedThisBoot = false;

/** Apply the chosen skin globally on <html> so Light/Dark mode styles both the app and quiz windows. */
export function applySkinToDocument(id: QuizSkinId = getQuizSkin()): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  const next = normalizeSkin(id);
  if (next === 'classic') {
    root.removeAttribute?.('data-qskin');
    root.classList?.remove?.('qs-serif');
    SKIN_VAR_KEYS.forEach(k => root.style?.removeProperty?.(k));
    return;
  }
  root.setAttribute?.('data-qskin', next);
  root.classList?.toggle?.('qs-serif', !!skinDef(next).serif);
  const vars = skinVars(next);
  Object.entries(vars).forEach(([k, v]) => root.style?.setProperty?.(k, v));
}

export function getQuizSkin(): QuizSkinId {
  // Read every time (a string compare is free): a cloud merge or a restore can rewrite the key behind our back.
  try { return normalizeSkin(localStorage.getItem(SKIN_KEY)); } catch { return DEFAULT_SKIN; }
}

export function setQuizSkin(id: QuizSkinId): void {
  const next = normalizeSkin(id);
  try { localStorage.setItem(SKIN_KEY, next); } catch { /* storage full or blocked: nothing else to do */ }
  applySkinToDocument(next);
  try { window.dispatchEvent(new Event(SKIN_EVENT)); } catch { /* no window (tests) */ }
}

export function getSkinAutoRotate(): boolean {
  try {
    const raw = localStorage.getItem(SKIN_AUTO_ROTATE_KEY);
    return raw === '1' || raw === 'true';
  } catch { return false; }
}

export function setSkinAutoRotate(on: boolean): void {
  try {
    if (on) localStorage.setItem(SKIN_AUTO_ROTATE_KEY, '1');
    else localStorage.removeItem(SKIN_AUTO_ROTATE_KEY);
  } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(SKIN_EVENT)); } catch { /* no window */ }
}

/** Pick a different vibrant skin on launch when auto-change is enabled. */
export function rotateSkinOnOpen(randomFn: () => number = Math.random, force = false): QuizSkinId {
  const current = getQuizSkin();
  if (!getSkinAutoRotate()) {
    applySkinToDocument(current);
    return current;
  }
  if (!force && rotatedThisBoot) {
    applySkinToDocument(current);
    return current;
  }
  rotatedThisBoot = true;
  const pool = VIBRANT_SKINS.filter(id => id !== current);
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(randomFn() * pool.length)));
  const picked = pool[idx] ?? VIBRANT_SKINS[0];
  setQuizSkin(picked);
  return picked;
}

function subscribe(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === SKIN_KEY || e.key === SKIN_AUTO_ROTATE_KEY) {
      applySkinToDocument(getQuizSkin());
      cb();
    }
  };
  window.addEventListener(SKIN_EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(SKIN_EVENT, cb); window.removeEventListener('storage', onStorage); };
}

/** The chosen skin; every screen showing it updates the moment it is changed anywhere. */
export function useQuizSkin(): QuizSkinId {
  return useSyncExternalStore(subscribe, getQuizSkin, () => DEFAULT_SKIN);
}

/** Reactive flag for automatic skin rotation on app open. */
export function useSkinAutoRotate(): boolean {
  return useSyncExternalStore(subscribe, getSkinAutoRotate, () => false);
}

/**
 * The REAL app icon on Android (home screen and app drawer), switched between the built-in styles.
 *
 * Same mechanism as Niagram and the Morphe / ReVanced branding patches: the manifest carries one
 * <activity-alias> per style, each with its own icon, and exactly one is enabled. Choosing a style enables that
 * alias and disables the others, so the phone shows ONE app icon and no shortcut. The picture a student uploads
 * cannot be a launcher icon (Android only reads launcher icons from the installed package), so it stays inside
 * the app; see appIcon.ts.
 *
 * Everything here is Android-only; on the web the style is simply remembered (appIcon.ts) and used for the
 * header, the browser tab and the web-app icon.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { DEFAULT_ICON_STYLE, isIconStyleKey } from './iconStyles';
import { clearIconChoice, getIconStyle, setStoredIconStyle } from './appIcon';

export interface LauncherState { supported: boolean; current: string; available: string[]; healed?: boolean }

interface QmNativePlugin {
  getLauncherIcons(): Promise<LauncherState>;
  setLauncherIcon(options: { key: string }): Promise<{ current: string }>;
  clearLegacyShortcut(): Promise<{ found: boolean }>;
}
const QmNative = registerPlugin<QmNativePlugin>('QmNative');

function nativeReady(): boolean {
  try { return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('QmNative'); } catch { return false; }
}

/** What this Android build offers and which launcher icon is showing; null on the web or when the phone cannot say. */
export async function getLauncherState(): Promise<LauncherState | null> {
  if (!nativeReady()) return null;
  try {
    const st = await QmNative.getLauncherIcons();
    if (!st || st.supported !== true || !Array.isArray(st.available)) return null;
    return { supported: true, current: isIconStyleKey(st.current) ? st.current : DEFAULT_ICON_STYLE, available: st.available.filter(isIconStyleKey), healed: !!st.healed };
  } catch { return null; }
}

export type ChooseResult = { ok: true; launcher: boolean } | { ok: false; error: string };

/**
 * Choose the one icon. On Android the real launcher icon is switched first; if the phone refuses, nothing else
 * changes. Then the app's own icon (header, tab, web app) follows and a picture, if any, is dropped: the style is
 * now the one icon. `launcher` tells whether the home-screen icon itself was changed.
 */
export async function chooseIconStyle(key: string): Promise<ChooseResult> {
  if (!isIconStyleKey(key)) return { ok: false, error: 'Unknown icon style.' };
  let launcher = false;
  if (nativeReady()) {
    const st = await getLauncherState();
    if (st && st.available.includes(key)) {
      try { await QmNative.setLauncherIcon({ key }); launcher = true; }
      catch { return { ok: false, error: 'Your phone did not allow the icon change.' }; }
    }
  }
  setStoredIconStyle(key, true);
  return { ok: true, launcher };
}

/** Back to the built-in look: no picture, no style, and on Android the default launcher icon. */
export async function resetIcon(): Promise<{ launcher: boolean }> {
  let launcher = false;
  if (nativeReady()) {
    const st = await getLauncherState();
    if (st && st.available.includes(DEFAULT_ICON_STYLE)) {
      try { await QmNative.setLauncherIcon({ key: DEFAULT_ICON_STYLE }); launcher = true; } catch { /* the app side is reset anyway */ }
    }
  }
  clearIconChoice();
  return { launcher };
}

/**
 * At start-up: the phone is the truth for the launcher icon (it survives clearing the app data), so the style the
 * app draws is brought in line with it. A picture is never touched.
 */
export async function syncLauncherFromNative(): Promise<void> {
  const st = await getLauncherState();
  if (!st) return;
  const local = getIconStyle();
  if (st.current === (local ?? DEFAULT_ICON_STYLE)) return;
  setStoredIconStyle(st.current === DEFAULT_ICON_STYLE ? null : st.current, false);
}

/* ───────────────────────────── retiring the old shortcut ───────────────────────────── */

const LEGACY_DONE_KEY = 'qm-legacy-icon-shortcut-v1';

/**
 * Versions before 3.31 pinned a second home-screen icon whenever the picture changed. Android cannot delete
 * a pinned shortcut from inside an app, but it can switch it off and attach a message, so it stops being
 * a second working icon. Runs once per install (the flag is set only after the phone answered, so a failed
 * call is retried at the next start). Resolves true when an old shortcut was found and switched off.
 */
export async function retireLegacyShortcut(): Promise<boolean> {
  try {
    if (!nativeReady()) return false;
    if (localStorage.getItem(LEGACY_DONE_KEY)) return false;
    const res = await QmNative.clearLegacyShortcut();
    try { localStorage.setItem(LEGACY_DONE_KEY, '1'); } catch { /* ignore */ }
    return !!res?.found;
  } catch { return false; }
}

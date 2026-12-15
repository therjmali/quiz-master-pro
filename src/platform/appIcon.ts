/**
 * App icon.
 *
 * ONE universal icon, chosen in Settings > App icon, either
 *   - an icon STYLE (src/platform/iconStyles.json): on Android it is also the REAL home-screen icon of the app
 *     (an activity-alias is switched, see launcherIcon.ts), so there is no second icon and no shortcut; or
 *   - the student's own PICTURE (JPG / PNG / WebP, max 2 MB, cropped to a square, kept on the device).
 *     Android does not let an installed app draw an arbitrary picture as its launcher icon, so a picture is used
 *     everywhere the app itself draws its logo - header, Settings, browser tab, touch icon, web-app manifest -
 *     and the launcher keeps the style that is selected.
 * What the app draws is always: picture, else the chosen style, else the built-in cap / default icon.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { iconStyleArt, iconStyleLabel, isIconStyleKey } from './iconStyles';

export const MAX_ICON_BYTES = 2 * 1024 * 1024;
export const ACCEPTED_ICON_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const KEY = 'qm-app-icon-v1';
const EVENT = 'qm:app-icon-changed';

export interface AppIconData { dataUrl: string; updatedAt: number }
export interface CropState { zoom: number; x: number; y: number }

export class IconError extends Error {}

/* ───────────────────────────── store ───────────────────────────── */

let cached: AppIconData | null | undefined;
let raw: string | null = null;

export function getAppIcon(): AppIconData | null {
  let now: string | null = null;
  try { now = localStorage.getItem(KEY); } catch { /* ignore */ }
  if (cached !== undefined && now === raw) return cached ?? null;
  raw = now;
  try {
    const p = now ? JSON.parse(now) : null;
    cached = p && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/') ? p : null;
  } catch { cached = null; }
  return cached ?? null;
}

export function useAppIcon(): AppIconData | null {
  return useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getAppIcon,
    () => null,
  );
}

export function saveAppIcon(dataUrl: string): void {
  localStorage.setItem(KEY, JSON.stringify({ dataUrl, updatedAt: Date.now() } satisfies AppIconData));
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
}

export function resetAppIcon(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
}

/* ───────────────────────────── icon style (kept on this device) ───────────────────────────── */

const KEY_STYLE = 'qm-icon-style-v1';

/** The chosen icon style, or null when none was chosen (the built-in default look). Unknown keys count as none. */
export function getIconStyle(): string | null {
  try {
    const v = localStorage.getItem(KEY_STYLE);
    return isIconStyleKey(v) ? v : null;
  } catch { return null; }
}

export function useIconStyle(): string | null {
  return useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getIconStyle,
    () => null,
  );
}

/**
 * Remember the style the app should draw. `clearPicture` removes the picture too (choosing a style means
 * "this is my one icon"); the launcher sync passes false so it never throws away a picture.
 */
export function setStoredIconStyle(key: string | null, clearPicture: boolean): void {
  try {
    if (key && isIconStyleKey(key)) localStorage.setItem(KEY_STYLE, key); else localStorage.removeItem(KEY_STYLE);
    if (clearPicture) localStorage.removeItem(KEY);
  } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
}

/** Back to the built-in look: no picture, no style. */
export function clearIconChoice(): void { setStoredIconStyle(null, true); }

/* ───────────────────────────── what the app draws ───────────────────────────── */

export interface AppIconArt { kind: 'picture' | 'style'; src: string; label: string; style?: string }

export function getIconArt(): AppIconArt | null {
  const picture = getAppIcon();
  if (picture) return { kind: 'picture', src: picture.dataUrl, label: 'Your picture' };
  const style = getIconStyle();
  if (style) return { kind: 'style', src: iconStyleArt(style, '192', import.meta.env.BASE_URL), label: iconStyleLabel(style), style };
  return null;
}

function artKey(): string {
  const picture = getAppIcon();
  if (picture) return `p${picture.updatedAt}`;
  const style = getIconStyle();
  return style ? `s${style}` : '';
}

/** The one icon as the app draws it (header, Settings preview). null = the built-in default look. */
export function useAppIconArt(): AppIconArt | null {
  const k = useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    artKey,
    () => '',
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => getIconArt(), [k]);
}

/* ───────────────────────────── image processing ───────────────────────────── */

export function validateIconFile(file: File): void {
  if (!ACCEPTED_ICON_TYPES.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
    throw new IconError('Please choose a JPG, PNG or WebP image.');
  }
  if (file.size > MAX_ICON_BYTES) {
    throw new IconError(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB — the maximum is 2 MB.`);
  }
  if (file.size === 0) throw new IconError('That file is empty.');
}

export async function loadBitmap(file: File): Promise<ImageBitmap> {
  validateIconFile(file);
  try {
    const bmp = await createImageBitmap(file);
    if (Math.min(bmp.width, bmp.height) < 96) {
      bmp.close?.();
      throw new IconError('The image is too small — use at least 96 × 96 pixels.');
    }
    return bmp;
  } catch (e) {
    if (e instanceof IconError) throw e;
    throw new IconError('This image could not be read. Try a different file.');
  }
}

/** Draw the cropped square into a canvas of `size`. `rounded` adds a launcher-style mask. */
export function renderIcon(bmp: ImageBitmap, crop: CropState, size: number, shape: 'square' | 'rounded' = 'square'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new IconError('Your browser cannot process images.');

  const side = Math.min(bmp.width, bmp.height) / Math.max(1, crop.zoom);
  const maxX = (bmp.width - side) / 2;
  const maxY = (bmp.height - side) / 2;
  const sx = bmp.width / 2 - side / 2 + Math.max(-1, Math.min(1, crop.x)) * maxX;
  const sy = bmp.height / 2 - side / 2 + Math.max(-1, Math.min(1, crop.y)) * maxY;

  if (shape === 'rounded') {
    const r = size * 0.22;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, r);
    ctx.clip();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
  return canvas;
}

/* ───────────────────────────── applying it ───────────────────────────── */

const BASE = import.meta.env.BASE_URL;
let manifestUrl: string | null = null;

function setLink(rel: string, href: string, extra: Record<string, string> = {}) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]${extra.sizes ? `[sizes="${extra.sizes}"]` : ''}`);
  if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
  Object.entries(extra).forEach(([k, v]) => el!.setAttribute(k, v));
  el.href = href;
  if (extra.type === undefined) el.removeAttribute('type');
}

/** Update favicon, touch icon and the web-app manifest to match the current icon. */
export function applyAppIcon(): void {
  const picture = getAppIcon();
  const style = picture ? null : getIconStyle();
  if (!picture && !style) {
    setLink('icon', `${BASE}favicon.svg`, { type: 'image/svg+xml' });
    setLink('apple-touch-icon', `${BASE}icons/apple-touch-icon.png`);
    const m = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (m) m.href = `${BASE}manifest.webmanifest`;
    if (manifestUrl) { URL.revokeObjectURL(manifestUrl); manifestUrl = null; }
    return;
  }

  const origin = window.location.origin;
  let icons: { src: string; sizes: string; type: string; purpose: string }[];
  if (picture) {
    setLink('icon', picture.dataUrl, { type: 'image/png' });
    setLink('apple-touch-icon', picture.dataUrl);
    icons = [
      { src: picture.dataUrl, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: picture.dataUrl, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ];
  } else {
    const abs = (size: '192' | '512' | 'maskable-512') => `${origin}${iconStyleArt(style!, size, BASE)}`;
    setLink('icon', iconStyleArt(style!, '192', BASE), { type: 'image/png' });
    setLink('apple-touch-icon', iconStyleArt(style!, '180', BASE));
    icons = [
      { src: abs('192'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: abs('512'), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: abs('maskable-512'), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ];
  }

  const manifest = {
    name: 'RJ QUIZ - Quiz Master Pro', short_name: 'RJ QUIZ', description: 'Offline-first quiz, flashcard and revision app.',
    start_url: `${origin}${BASE}`, scope: `${origin}${BASE}`, id: `${origin}${BASE}`,
    display: 'standalone', orientation: 'any', background_color: '#0a0a10', theme_color: '#0a0a10',
    icons,
  };
  if (manifestUrl) URL.revokeObjectURL(manifestUrl);
  manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
  const link = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (link) link.href = manifestUrl;
}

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
import { DEFAULT_ICON_STYLE, iconStyleArt, iconStyleLabel, isIconStyleKey } from './iconStyles';
import { applyNativeSplash, edgeColor, styleBackgroundHex, syncNativeIconMetaToAndroid } from './splashTheme';

export const MAX_ICON_BYTES = 12 * 1024 * 1024;
export const ACCEPTED_ICON_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
  'image/gif',
  'image/bmp',
  'image/svg+xml',
];

const KEY = 'qm-app-icon-v1';
const CUSTOM_PHOTO_KEY = 'qm-app-custom-photo-v1';
const SPLASH_META_KEY = 'qm-splash-meta-v1';
const EVENT = 'qm:app-icon-changed';

export interface AppIconData { dataUrl: string; updatedAt: number; bg?: string }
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

let cachedPhoto: AppIconData | null | undefined;
let rawPhoto: string | null = null;

export function getSavedCustomPhoto(): AppIconData | null {
  let now: string | null = null;
  try { now = localStorage.getItem(CUSTOM_PHOTO_KEY); } catch { /* ignore */ }
  if (cachedPhoto !== undefined && now === rawPhoto) return cachedPhoto ?? null;
  rawPhoto = now;
  try {
    const p = now ? JSON.parse(now) : null;
    if (p && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/')) {
      cachedPhoto = p;
      return cachedPhoto ?? null;
    }
  } catch { /* ignore */ }
  // Migrate active gallery picture if saved prior to CUSTOM_PHOTO_KEY without mutating outside snapshot
  const cur = getAppIcon();
  cachedPhoto = cur ?? null;
  return cachedPhoto;
}

export function useAppIcon(): AppIconData | null {
  return useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getAppIcon,
    () => null,
  );
}

export function useSavedCustomPhoto(): AppIconData | null {
  return useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getSavedCustomPhoto,
    () => null,
  );
}

export function saveAppIcon(dataUrl: string, bg?: string): void {
  const payload: AppIconData = { dataUrl, updatedAt: Date.now(), ...(bg ? { bg } : {}) };
  const json = JSON.stringify(payload);
  localStorage.setItem(KEY, json);
  localStorage.setItem(CUSTOM_PHOTO_KEY, json);
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
}

export function applySavedCustomPhoto(): boolean {
  const saved = getSavedCustomPhoto();
  if (!saved) return false;
  localStorage.setItem(KEY, JSON.stringify({ ...saved, updatedAt: Date.now() } satisfies AppIconData));
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
  return true;
}

export function clearSavedCustomPhoto(): void {
  try {
    localStorage.removeItem(CUSTOM_PHOTO_KEY);
    localStorage.removeItem(KEY);
  } catch { /* ignore */ }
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
  if (style) return { kind: 'style', src: iconStyleArt(style, '192', BASE), label: iconStyleLabel(style), style };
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

export type LoadedImage = ImageBitmap | HTMLImageElement;

function imageDims(img: LoadedImage): { width: number; height: number } {
  if (img instanceof HTMLImageElement) {
    return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
  }
  return { width: img.width, height: img.height };
}

export function closeLoadedImage(img: LoadedImage | null | undefined): void {
  if (!img) return;
  if ('close' in img && typeof img.close === 'function') {
    try { img.close(); } catch { /* ignore */ }
  }
}

export function validateIconFile(file: File): void {
  const isImage = file.type.startsWith('image/') || ACCEPTED_ICON_TYPES.includes(file.type);
  const hasExt = /\.(jpe?g|png|webp|heic|heif|avif|gif|bmp|svg)$/i.test(file.name);
  if (!isImage && !hasExt) {
    throw new IconError('Please choose an image file from your gallery.');
  }
  if (file.size > MAX_ICON_BYTES) {
    throw new IconError(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB — the maximum is 12 MB.`);
  }
  if (file.size === 0) throw new IconError('That file is empty.');
}

function loadViaImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image decode failed')); };
    img.src = url;
  });
}

export async function loadBitmap(file: File): Promise<LoadedImage> {
  validateIconFile(file);
  try {
    let loaded: LoadedImage;
    if (typeof createImageBitmap === 'function') {
      try {
        loaded = await createImageBitmap(file);
      } catch {
        loaded = await loadViaImageElement(file);
      }
    } else {
      loaded = await loadViaImageElement(file);
    }
    const { width, height } = imageDims(loaded);
    if (Math.min(width, height) < 48) {
      closeLoadedImage(loaded);
      throw new IconError('The image is too small — use at least 48 × 48 pixels.');
    }
    return loaded;
  } catch (e) {
    if (e instanceof IconError) throw e;
    throw new IconError('This image could not be read. Try a different photo from your gallery.');
  }
}

/** Draw the cropped square into a canvas of `size`. `rounded` adds a launcher-style mask. */
export function renderIcon(bmp: LoadedImage, crop: CropState, size: number, shape: 'square' | 'rounded' = 'square'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new IconError('Your browser cannot process images.');

  const { width, height } = imageDims(bmp);
  const side = Math.min(width, height) / Math.max(1, crop.zoom);
  const maxX = (width - side) / 2;
  const maxY = (height - side) / 2;
  const sx = width / 2 - side / 2 + Math.max(-1, Math.min(1, crop.x)) * maxX;
  const sy = height / 2 - side / 2 + Math.max(-1, Math.min(1, crop.y)) * maxY;

  if (shape === 'rounded') {
    const r = size * 0.22;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, r);
    ctx.clip();
  }
  ctx.fillStyle = edgeColor(bmp);
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
  return canvas;
}

export function renderIconWithBg(bmp: LoadedImage, crop: CropState, size: number): { dataUrl: string; bg: string } {
  const canvas = renderIcon(bmp, crop, size, 'square');
  return {
    dataUrl: canvas.toDataURL('image/png'),
    bg: edgeColor(canvas),
  };
}

/* ───────────────────────────── applying it ───────────────────────────── */

const BASE = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
let manifestUrl: string | null = null;

function setLink(rel: string, href: string, extra: Record<string, string> = {}) {
  if (typeof document === 'undefined' || typeof document.head?.querySelector !== 'function') return;
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]${extra.sizes ? `[sizes="${extra.sizes}"]` : ''}`);
  if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
  Object.entries(extra).forEach(([k, v]) => el!.setAttribute(k, v));
  el.href = href;
  if (extra.type === undefined) el.removeAttribute('type');
}

export function activeNotificationColor(): string {
  const picture = getAppIcon();
  if (picture?.bg) return picture.bg;
  const style = getIconStyle();
  return styleBackgroundHex(style || DEFAULT_ICON_STYLE);
}

interface PhotoWidgetBridge {
  getPhotoWidgetCount?: () => number;
  requestPinPhotoWidget?: () => boolean;
}

const photoWidgetBridge = (): PhotoWidgetBridge | undefined =>
  typeof window !== 'undefined' ? (window as unknown as { QmNative?: PhotoWidgetBridge }).QmNative : undefined;

export function getPhotoWidgetCount(): number {
  try {
    return Math.max(0, Number(photoWidgetBridge()?.getPhotoWidgetCount?.() ?? 0));
  } catch {
    return 0;
  }
}

export function canPinPhotoWidget(): boolean {
  return typeof photoWidgetBridge()?.requestPinPhotoWidget === 'function';
}

export function requestPinPhotoWidget(): boolean {
  try {
    return Boolean(photoWidgetBridge()?.requestPinPhotoWidget?.());
  } catch {
    return false;
  }
}

/** Update favicon, touch icon, splash style, recent-apps task icon and web-app manifest to match the current icon. */
export function applyAppIcon(): void {
  const picture = getAppIcon();
  const style = picture ? null : getIconStyle();
  const styleKey = style || DEFAULT_ICON_STYLE;

  if (!picture && !style) {
    setLink('icon', `${BASE}favicon.svg`, { type: 'image/svg+xml' });
    setLink('apple-touch-icon', `${BASE}icons/apple-touch-icon.png`);
    const m = typeof document !== 'undefined' ? document.head?.querySelector?.<HTMLLinkElement>('link[rel="manifest"]') : null;
    if (m) m.href = `${BASE}manifest.webmanifest`;
    if (manifestUrl && typeof URL?.revokeObjectURL === 'function') { URL.revokeObjectURL(manifestUrl); manifestUrl = null; }
    try { localStorage.removeItem(SPLASH_META_KEY); } catch { /* ignore */ }
    applyNativeSplash(null);
    syncNativeIconMetaToAndroid({ isGallery: false, styleKey: DEFAULT_ICON_STYLE, bgHex: styleBackgroundHex(DEFAULT_ICON_STYLE), iconDataUrl: '' });
    return;
  }

  const origin = typeof window !== 'undefined' ? (window.location?.origin ?? '') : '';
  let icons: { src: string; sizes: string; type: string; purpose: string }[];
  if (picture) {
    setLink('icon', picture.dataUrl, { type: 'image/png' });
    setLink('apple-touch-icon', picture.dataUrl);
    icons = [
      { src: picture.dataUrl, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: picture.dataUrl, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ];
    const bgHex = picture.bg || '#10101C';
    try {
      localStorage.setItem(SPLASH_META_KEY, JSON.stringify({ kind: 'picture', bg: bgHex }));
    } catch { /* ignore */ }
    applyNativeSplash({ bg: bgHex });
    syncNativeIconMetaToAndroid({ isGallery: true, styleKey, bgHex, iconDataUrl: picture.dataUrl });
  } else {
    const abs = (size: '192' | '512' | 'maskable-512') => `${origin}${iconStyleArt(style!, size, BASE)}`;
    const art192 = iconStyleArt(style!, '192', BASE);
    setLink('icon', art192, { type: 'image/png' });
    setLink('apple-touch-icon', iconStyleArt(style!, '180', BASE));
    icons = [
      { src: abs('192'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: abs('512'), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: abs('maskable-512'), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ];
    const bgHex = styleBackgroundHex(style!);
    try {
      localStorage.setItem(SPLASH_META_KEY, JSON.stringify({ kind: 'style', style: style!, src: art192, bg: bgHex }));
    } catch { /* ignore */ }
    applyNativeSplash({ style });
    syncNativeIconMetaToAndroid({ isGallery: false, styleKey: style!, bgHex, iconDataUrl: '' });
  }

  if (typeof document === 'undefined' || typeof document.head?.querySelector !== 'function' || typeof URL?.createObjectURL !== 'function') return;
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

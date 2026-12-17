/**
 * Custom Wallpaper Picture Engine — ported from AntiGem's ChatWallpaper.kt.
 * Stores user & custom-theme pictures locally in IndexedDB as compressed JPEG data URLs
 * (100% CSP `img-src 'self' data: blob:` safe), computes average image color, and enforces
 * minimum contrast-safe background fade so text stays readable over any photo.
 */
import { idbDelete, idbGet, idbSet } from './indexedDB';
import { contrastRatio, hexToRgb, lerpHex, parseHex, rgbToHex } from './antigemThemes';

export const USER_WALLPAPER_IDB_KEY = 'qmp_antigem_user_wallpaper_v1';
export const WALLPAPER_EVENT = 'qmp-antigem-wallpaper-changed';

export interface StoredWallpaperPicture {
  dataUrl: string;
  averageHex: string;
  width: number;
  height: number;
  updatedAt: number;
}

let cachedUserPic: StoredWallpaperPicture | null = null;
let loadedOnce = false;
let loadPromise: Promise<StoredWallpaperPicture | null> | null = null;

function notify() {
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new Event(WALLPAPER_EVENT)); } catch { /* ignore */ }
  }
}

export function getCachedUserWallpaper(): StoredWallpaperPicture | null {
  return cachedUserPic;
}

export async function loadUserWallpaper(): Promise<StoredWallpaperPicture | null> {
  if (loadedOnce) return cachedUserPic;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const val = await idbGet<StoredWallpaperPicture>(USER_WALLPAPER_IDB_KEY);
      if (val && typeof val.dataUrl === 'string' && val.dataUrl.startsWith('data:image/')) {
        cachedUserPic = val;
      } else {
        cachedUserPic = null;
      }
    } catch {
      cachedUserPic = null;
    } finally {
      loadedOnce = true;
      loadPromise = null;
      if (cachedUserPic) notify();
    }
    return cachedUserPic;
  })();
  return loadPromise;
}

export async function saveUserWallpaperFile(file: File): Promise<{ ok: true; picture: StoredWallpaperPicture } | { ok: false; error: string }> {
  if (!file || !file.type.startsWith('image/')) {
    return { ok: false, error: 'Please select an image file.' };
  }
  if (file.size > 25 * 1024 * 1024) {
    return { ok: false, error: 'Picture is too large (max 25 MB).' };
  }
  try {
    const pic = await decodeAndCompressWallpaper(file);
    await idbSet(USER_WALLPAPER_IDB_KEY, pic);
    cachedUserPic = pic;
    loadedOnce = true;
    notify();
    return { ok: true, picture: pic };
  } catch {
    return { ok: false, error: 'Could not open that image on this device.' };
  }
}

export async function clearUserWallpaper(): Promise<void> {
  cachedUserPic = null;
  loadedOnce = true;
  try { await idbDelete(USER_WALLPAPER_IDB_KEY); } catch { /* ignore */ }
  notify();
}

/**
 * Downscales an image to max 1280px longest edge and computes its average pixel color.
 * Mirrors AntiGem's ChatWallpaper.saveFrom() + averageOf().
 */
async function decodeAndCompressWallpaper(file: File): Promise<StoredWallpaperPicture> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode_failed'));
      el.src = url;
    });
    const maxSide = 1280;
    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxSide / Math.max(natW, natH));
    const w = Math.max(16, Math.round(natW * scale));
    const h = Math.max(16, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas_unavailable');
    ctx.drawImage(img, 0, 0, w, h);

    // Sample down to 32x32 for fast average RGB
    const tiny = document.createElement('canvas');
    tiny.width = 32;
    tiny.height = 32;
    const tctx = tiny.getContext('2d');
    let avgHex = '#808080';
    if (tctx) {
      tctx.drawImage(canvas, 0, 0, 32, 32);
      const data = tctx.getImageData(0, 0, 32, 32).data;
      let r = 0, g = 0, b = 0;
      const n = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
      }
      avgHex = rgbToHex([r / n, g / n, b / n]);
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    return {
      dataUrl,
      averageHex: avgHex,
      width: w,
      height: h,
      updatedAt: Date.now(),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Thinnest fade overlay of `bgHex` over `avgHex` that keeps `fgHex` readable
 * at target contrast (default 7:1 when blurred, 8.5:1 when sharp — matching AntiGem's ChatWallpaper.minFade).
 */
export function computeMinFade(
  avgHex: string | null | undefined,
  bgHex: string,
  fgHex: string,
  wantedContrast = 7,
  soften = true,
): number {
  const avg = parseHex(avgHex);
  if (!avg) return 0.6;
  const target = soften ? wantedContrast : wantedContrast + 1.5;
  for (let a = 0; a < 0.95; a += 0.05) {
    // Composite bg over avg at alpha `a`
    const blended = lerpHex(avg, bgHex, a);
    if (contrastRatio(fgHex, blended) >= target) {
      return Number(a.toFixed(2));
    }
  }
  return 0.95;
}

export function subscribeUserWallpaper(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(WALLPAPER_EVENT, cb);
  return () => window.removeEventListener(WALLPAPER_EVENT, cb);
}

/** Exported helper for tests to verify rgb blending. */
export { hexToRgb };

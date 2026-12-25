/**
 * Keeps the native Android & instant web launch splash synced with the user's app icon / gallery photo.
 */
import iconStylesData from './iconStyles.json';

const HEX = /^#[0-9A-Fa-f]{6}$/;
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

export const SPLASH_FIELDS: string[] = [
  ...new Set([
    ...iconStylesData.styles.map(s => s.adaptiveBg),
    '#B4452B',
  ].map(c => c.toUpperCase())),
];

export const fieldStyleName = (hex: string): string => `QmField_${hex.replace('#', '').toUpperCase()}`;

const rgb = (h: string): [number, number, number] =>
  [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

function distance(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

export function nearestField(hex: string): string {
  let best = SPLASH_FIELDS[0], bd = Infinity;
  for (const f of SPLASH_FIELDS) {
    const d = distance(hex, f);
    if (d < bd) { bd = d; best = f; }
  }
  return best;
}

export interface SplashSelection {
  style?: string | null;
  bg?: string;
}

export function splashStyleFor(sel: SplashSelection | null | undefined): string {
  if (!sel) return '';
  if (sel.style) return sel.style === iconStylesData.default ? '' : `QmLaunch_${sel.style}`;
  if (isHexColor(sel.bg)) return fieldStyleName(nearestField(sel.bg));
  return '';
}

export function styleBackgroundHex(styleKey?: string | null): string {
  const hit = iconStylesData.styles.find(s => s.key === (styleKey || iconStylesData.default));
  return (hit?.adaptiveBg || '#10101C').toUpperCase();
}

interface SplashBridge {
  setSplashStyle?: (name: string) => void;
  setCustomIconMeta?: (isGallery: boolean, styleKey: string, bgHex: string, iconDataUrl: string) => void;
}

export function applyNativeSplash(sel: SplashSelection | null | undefined): void {
  try {
    const w = window as unknown as { QmNative?: SplashBridge };
    w.QmNative?.setSplashStyle?.(splashStyleFor(sel));
  } catch { /* cosmetic */ }
}

export function syncNativeIconMetaToAndroid(meta: {
  isGallery: boolean;
  styleKey: string;
  bgHex: string;
  iconDataUrl?: string | null;
}): void {
  try {
    const w = window as unknown as { QmNative?: SplashBridge };
    w.QmNative?.setCustomIconMeta?.(
      meta.isGallery,
      meta.styleKey || iconStylesData.default,
      isHexColor(meta.bgHex) ? meta.bgHex.toUpperCase() : styleBackgroundHex(meta.styleKey),
      meta.iconDataUrl || '',
    );
  } catch { /* cosmetic */ }
}

export function bandAverage(px: ArrayLike<number>, w: number, h: number, band: number): string {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      const i = (y * w + x) * 4, a = px[i + 3] / 255;
      if (a < 0.5) continue;
      r += px[i] * a; g += px[i + 1] * a; b += px[i + 2] * a; n += a;
    }
  }
  if (!n) return '#10101C';
  const hx = (v: number) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${hx(r)}${hx(g)}${hx(b)}`.toUpperCase();
}

export function edgeColor(source: CanvasImageSource): string {
  try {
    const N = 48;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '#10101C';
    ctx.drawImage(source, 0, 0, N, N);
    return bandAverage(ctx.getImageData(0, 0, N, N).data, N, N, 5);
  } catch {
    return '#10101C';
  }
}

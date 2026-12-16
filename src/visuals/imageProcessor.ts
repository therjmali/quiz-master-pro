/**
 * Image validation, magic-byte MIME verification, animated GIF detection,
 * Canvas WebP compression (max 1200px, progressive quality from 0.82),
 * textbook-page contrast enhancement, cropping, and Base64 extraction.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { sanitizeExternalUrl, sanitizeSvg, unwrapImageUrlCandidates } from './sanitize';

interface QmUrlPluginType {
  resolveImageUrl(options: { url: string; includeDataUrl?: boolean }): Promise<{
    ok: boolean;
    resolvedUrl?: string;
    contentType?: string;
    unwrapped?: boolean;
    dataUrl?: string;
    error?: string;
  }>;
}

const QmNativeUrl = registerPlugin<QmUrlPluginType>('QmNative');

export const MAX_IMAGE_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB input guard
export const DEFAULT_MAX_DIMENSION = 1200;
export const DEFAULT_WEBP_QUALITY = 0.82;
export const DEFAULT_TARGET_BYTES = 140 * 1024; // configurable soft target (never degrades clarity below floor)

export type DetectedImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | 'image/svg+xml';

export interface ImageInspection {
  ok: boolean;
  mimeType?: DetectedImageMime;
  isAnimatedGif?: boolean;
  error?: string;
}

export function inspectImageBytes(bytes: Uint8Array, declaredMime?: string): ImageInspection {
  if (!bytes || bytes.byteLength < 8) {
    return { ok: false, error: 'File is empty or too small to be a valid image.' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return { ok: true, mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, mimeType: 'image/jpeg' };
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { ok: true, mimeType: 'image/webp' };
  }

  // GIF: "GIF87a" or "GIF89a"
  if (
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
  ) {
    return { ok: true, mimeType: 'image/gif', isAnimatedGif: isAnimatedGifBytes(bytes) };
  }

  // SVG: text XML starting with <svg or <?xml or UTF-8 BOM + <svg
  try {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.byteLength, 1024))).replace(/^\uFEFF/, '').trim();
    if (/^(?:<\?xml[\s\S]*?)?<svg[\s>]/i.test(head) || (declaredMime === 'image/svg+xml' && /<svg[\s>]/i.test(head))) {
      return { ok: true, mimeType: 'image/svg+xml' };
    }
  } catch { /* ignore */ }

  return { ok: false, error: 'Unsupported or corrupted image file (invalid file signature).' };
}

/**
 * Inspect GIF binary structure for multiple frames (Graphic Control Extensions or Image Descriptors).
 */
export function isAnimatedGifBytes(bytes: Uint8Array): boolean {
  let gceCount = 0;
  for (let i = 6; i < bytes.length - 3; i++) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04) {
      gceCount++;
      if (gceCount > 1) return true;
    }
  }
  return false;
}

export async function inspectImageBlob(blob: Blob): Promise<ImageInspection> {
  if (blob.size > MAX_IMAGE_UPLOAD_BYTES) {
    return { ok: false, error: `Image exceeds ${Math.round(MAX_IMAGE_UPLOAD_BYTES / 1024 / 1024)} MB upload limit.` };
  }
  const slice = await blob.slice(0, Math.min(blob.size, 512 * 1024)).arrayBuffer();
  return inspectImageBytes(new Uint8Array(slice), blob.type);
}

export interface CompressImageOptions {
  maxDim?: number;
  initialQuality?: number;
  targetBytes?: number;
  forceStaticWebp?: boolean;
  cleanPageContrast?: boolean;
}

export interface ProcessedImageResult {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  isAnimatedGif: boolean;
  convertedFromGif?: boolean;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(b => resolve(b), type, quality);
    } catch {
      resolve(null);
    }
  });
}

async function encodeCanvasProgressive(
  canvas: HTMLCanvasElement,
  initialQuality: number,
  targetBytes: number,
): Promise<{ blob: Blob; mimeType: string }> {
  const qualities = [initialQuality, 0.74, 0.64, 0.54].filter((q, i, arr) => q <= initialQuality && arr.indexOf(q) === i);
  let bestBlob: Blob | null = null;
  let mime = 'image/webp';

  for (const q of qualities) {
    const attempt = await canvasToBlob(canvas, 'image/webp', q);
    if (!attempt || attempt.type !== 'image/webp') {
      // Older WebView fallback to JPEG
      const jpg = await canvasToBlob(canvas, 'image/jpeg', q);
      if (jpg) {
        bestBlob = jpg;
        mime = 'image/jpeg';
        if (jpg.size <= targetBytes) break;
      }
      continue;
    }
    bestBlob = attempt;
    mime = 'image/webp';
    if (attempt.size <= targetBytes) break;
  }

  if (!bestBlob) {
    throw new Error('Could not encode processed image.');
  }
  return { blob: bestBlob, mimeType: mime };
}

/**
 * Apply subtle textbook-page cleanup: lifts near-white paper background to crisp white
 * and deepens dark ink/diagrams without clipping midtones.
 */
export function applyCleanPageContrast(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Lift bright off-white paper towards pure white; deepen dark text slightly
    if (lum > 196) {
      const boost = Math.min(1, (lum - 196) / 48);
      d[i] = Math.round(r + (255 - r) * boost * 0.85);
      d[i + 1] = Math.round(g + (255 - g) * boost * 0.85);
      d[i + 2] = Math.round(b + (255 - b) * boost * 0.85);
    } else {
      // Gentle S-curve contrast around midpoint 128
      const factor = 1.18;
      d[i] = Math.max(0, Math.min(255, Math.round((r - 128) * factor + 122)));
      d[i + 1] = Math.max(0, Math.min(255, Math.round((g - 128) * factor + 122)));
      d[i + 2] = Math.max(0, Math.min(255, Math.round((b - 128) * factor + 122)));
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

async function decodeImageSource(blob: Blob): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => void; close?: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bm = await createImageBitmap(blob);
      return {
        width: bm.width,
        height: bm.height,
        draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bm, dx, dy, dw, dh),
        close: () => bm.close?.(),
      };
    } catch {
      // Fall back to HTMLImageElement below
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Image decode timed out.'));
      }, 2500);
      el.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Could not decode image.'));
      };
      el.src = url;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(img, dx, dy, dw, dh),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Validate, optionally compress raster images to WebP (max 1200px, quality ~0.82),
 * preserve animated GIFs by default, and sanitize SVGs.
 */
export async function processUploadedImage(
  file: Blob,
  opts: CompressImageOptions = {},
): Promise<ProcessedImageResult> {
  const inspection = await inspectImageBlob(file);
  if (!inspection.ok || !inspection.mimeType) {
    throw new Error(inspection.error || 'Unsupported image file.');
  }

  // Animated GIF preservation
  if (inspection.mimeType === 'image/gif' && inspection.isAnimatedGif && !opts.forceStaticWebp) {
    return {
      blob: file.type === 'image/gif' ? file : new Blob([await file.arrayBuffer()], { type: 'image/gif' }),
      mimeType: 'image/gif',
      width: 0,
      height: 0,
      isAnimatedGif: true,
    };
  }

  // SVG sanitization
  if (inspection.mimeType === 'image/svg+xml') {
    const rawText = await file.text();
    const res = sanitizeSvg(rawText);
    if (!res.ok || !res.svg) {
      throw new Error(res.error || 'Invalid SVG file.');
    }
    return {
      blob: new Blob([res.svg], { type: 'image/svg+xml' }),
      mimeType: 'image/svg+xml',
      width: 0,
      height: 0,
      isAnimatedGif: false,
    };
  }

  const maxDim = opts.maxDim ?? DEFAULT_MAX_DIMENSION;
  const initialQuality = opts.initialQuality ?? DEFAULT_WEBP_QUALITY;
  const targetBytes = opts.targetBytes ?? DEFAULT_TARGET_BYTES;

  // Fallback gracefully when Canvas / image decoding is unavailable (e.g., headless tests or restricted contexts)
  let decoded: Awaited<ReturnType<typeof decodeImageSource>> | null = null;
  try {
    decoded = await decodeImageSource(file);
  } catch {
    decoded = null;
  }
  if (!decoded) {
    return {
      blob: file.type === inspection.mimeType ? file : new Blob([await file.arrayBuffer()], { type: inspection.mimeType }),
      mimeType: inspection.mimeType,
      width: 0,
      height: 0,
      isAnimatedGif: false,
    };
  }

  try {
    const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height, 1));
    const w = Math.max(1, Math.round(decoded.width * scale));
    const h = Math.max(1, Math.round(decoded.height * scale));
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const ctx = canvas ? canvas.getContext('2d') : null;
    if (!canvas || !ctx) {
      return {
        blob: file.type === inspection.mimeType ? file : new Blob([await file.arrayBuffer()], { type: inspection.mimeType }),
        mimeType: inspection.mimeType,
        width: decoded.width,
        height: decoded.height,
        isAnimatedGif: false,
      };
    }
    canvas.width = w;
    canvas.height = h;
    decoded.draw(ctx, 0, 0, w, h);
    if (opts.cleanPageContrast) applyCleanPageContrast(ctx, w, h);

    const encoded = await encodeCanvasProgressive(canvas, initialQuality, targetBytes);
    return {
      blob: encoded.blob,
      mimeType: encoded.mimeType,
      width: w,
      height: h,
      isAnimatedGif: false,
      convertedFromGif: inspection.mimeType === 'image/gif' && Boolean(opts.forceStaticWebp),
    };
  } finally {
    decoded.close?.();
  }
}

export interface NormalizedCropRect {
  /** Normalized 0..1 coordinates relative to the rotated full page image */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Crop, rotate (90-degree increments), optionally enhance textbook white contrast,
 * and export an optimized WebP image.
 */
export async function cropAndProcessImage(
  sourceFile: Blob,
  crop: NormalizedCropRect,
  opts: { rotation?: 0 | 90 | 180 | 270; cleanPageContrast?: boolean; maxDim?: number; quality?: number } = {},
): Promise<ProcessedImageResult> {
  const rotation = opts.rotation ?? 0;
  const maxDim = opts.maxDim ?? DEFAULT_MAX_DIMENSION;
  const quality = opts.quality ?? DEFAULT_WEBP_QUALITY;

  const decoded = await decodeImageSource(sourceFile);
  try {
    const rotW = rotation === 90 || rotation === 270 ? decoded.height : decoded.width;
    const rotH = rotation === 90 || rotation === 270 ? decoded.width : decoded.height;

    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = rotW;
    rotCanvas.height = rotH;
    const rCtx = rotCanvas.getContext('2d');
    if (!rCtx) throw new Error('Canvas unavailable.');
    rCtx.save();
    rCtx.translate(rotW / 2, rotH / 2);
    rCtx.rotate((rotation * Math.PI) / 180);
    decoded.draw(rCtx, -decoded.width / 2, -decoded.height / 2, decoded.width, decoded.height);
    rCtx.restore();

    const sx = Math.max(0, Math.min(rotW - 1, Math.round(crop.x * rotW)));
    const sy = Math.max(0, Math.min(rotH - 1, Math.round(crop.y * rotH)));
    const sw = Math.max(1, Math.min(rotW - sx, Math.round(crop.width * rotW)));
    const sh = Math.max(1, Math.min(rotH - sy, Math.round(crop.height * rotH)));

    const scale = Math.min(1, maxDim / Math.max(sw, sh, 1));
    const outW = Math.max(1, Math.round(sw * scale));
    const outH = Math.max(1, Math.round(sh * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) throw new Error('Canvas unavailable.');
    oCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
    if (opts.cleanPageContrast) applyCleanPageContrast(oCtx, outW, outH);

    const encoded = await encodeCanvasProgressive(outCanvas, quality, DEFAULT_TARGET_BYTES);
    return {
      blob: encoded.blob,
      mimeType: encoded.mimeType,
      width: outW,
      height: outH,
      isAnimatedGif: false,
    };
  } finally {
    decoded.close?.();
  }
}

export interface ExternalImageProbe {
  ok: boolean;
  url?: string;
  unwrappedFrom?: string;
  offlineDataUrl?: string;
  width?: number;
  height?: number;
  filename?: string;
  detectedType?: string;
  corsRestricted?: boolean;
  error?: string;
}

function guessFilenameAndMime(url: string): { filename: string; extGuess: string } {
  let filename = 'image';
  let extGuess = '';
  try {
    const u = new URL(url);
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    if (seg) filename = decodeURIComponent(seg);
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) {
      extGuess = `image/${ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext}`;
    }
  } catch { /* ignore */ }
  return { filename, extGuess };
}

function tryLoadBrowserImage(
  srcUrl: string,
  referrerPolicy: ReferrerPolicy | '',
  timeoutMs: number,
): Promise<{ ok: boolean; width?: number; height?: number; error?: string }> {
  return new Promise(resolve => {
    const img = new Image();
    if (referrerPolicy) img.referrerPolicy = referrerPolicy;
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error: 'Timed out while loading image URL.' });
    }, timeoutMs);
    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ ok: true, width: img.naturalWidth, height: img.naturalHeight });
      } else {
        resolve({ ok: false, error: 'URL did not decode as a visible image.' });
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({ ok: false, error: 'URL could not be loaded as an image (404, blocked, or not an image).' });
    };
    img.src = srcUrl;
  });
}

/**
 * Verify that an external HTTP(S) URL (or share/wrapper link like Google Drive/Dropbox/GitHub/Wikimedia/share.google)
 * resolves to and loads cleanly as an image. Never trusts extensions alone.
 */
export async function verifyExternalImageLoads(rawUrl: string, timeoutMs = 9000): Promise<ExternalImageProbe> {
  const checked = sanitizeExternalUrl(rawUrl);
  if (!checked.ok) return { ok: false, error: checked.error };
  const unwrapped = unwrapImageUrlCandidates(checked.url);
  const candidates = unwrapped.candidates.length ? unwrapped.candidates : [checked.url];

  if (typeof Image === 'undefined') {
    const first = candidates[0];
    const meta = guessFilenameAndMime(first);
    return {
      ok: true,
      url: first,
      ...(first !== checked.url ? { unwrappedFrom: checked.url } : {}),
      filename: meta.filename,
      detectedType: meta.extGuess || 'image',
    };
  }

  // 1) Try unwrapped direct candidates in browser (first no-referrer to bypass hotlink blocks, then default referrer)
  let winningUrl: string | null = null;
  let dims: { width?: number; height?: number } = {};
  let lastErr = '';

  for (const cand of candidates) {
    const noRefAttempt = await tryLoadBrowserImage(cand, 'no-referrer', Math.min(timeoutMs, 7000));
    if (noRefAttempt.ok) {
      winningUrl = cand;
      dims = { width: noRefAttempt.width, height: noRefAttempt.height };
      break;
    }
    const stdAttempt = await tryLoadBrowserImage(cand, '', Math.min(timeoutMs, 5000));
    if (stdAttempt.ok) {
      winningUrl = cand;
      dims = { width: stdAttempt.width, height: stdAttempt.height };
      break;
    }
    lastErr = stdAttempt.error || noRefAttempt.error || lastErr;
  }

  // 2) Android native HTTP redirect / OpenGraph image unwrapper (handles share.google, shortlinks, hotlink blocks)
  let offlineDataUrl: string | undefined;
  let nativeMime: string | undefined;
  if (!winningUrl && Capacitor.isNativePlatform()) {
    try {
      const nativeRes = await QmNativeUrl.resolveImageUrl({ url: checked.url, includeDataUrl: true });
      if (nativeRes?.ok && nativeRes.resolvedUrl) {
        const directCheck = await tryLoadBrowserImage(nativeRes.resolvedUrl, 'no-referrer', 6000);
        if (directCheck.ok) {
          winningUrl = nativeRes.resolvedUrl;
          dims = { width: directCheck.width, height: directCheck.height };
          nativeMime = nativeRes.contentType;
        } else if (nativeRes.dataUrl) {
          const dataCheck = await tryLoadBrowserImage(nativeRes.dataUrl, '', 4000);
          if (dataCheck.ok) {
            winningUrl = nativeRes.resolvedUrl;
            offlineDataUrl = nativeRes.dataUrl;
            dims = { width: dataCheck.width, height: dataCheck.height };
            nativeMime = nativeRes.contentType;
          }
        }
      } else if (nativeRes?.error) {
        lastErr = nativeRes.error;
      }
    } catch { /* fall through to friendly error */ }
  }

  if (!winningUrl) {
    const shareMsg = unwrapped.isShareOrWebpage
      ? 'Share/webpage link detected — open in browser, copy the direct image (or screenshot), and paste/attach it.'
      : lastErr || 'URL could not be loaded as an image (404, blocked, or not an image).';
    return { ok: false, error: shareMsg };
  }

  const { filename, extGuess } = guessFilenameAndMime(winningUrl);

  // Optional non-blocking MIME sniff if CORS permits; never fails display if CORS blocks it
  let detectedType = nativeMime || extGuess || 'image';
  let corsRestricted = Boolean(offlineDataUrl);
  if (!offlineDataUrl) {
    try {
      const res = await fetch(winningUrl, { method: 'HEAD', mode: 'cors' });
      const ct = res.headers.get('content-type')?.split(';')[0].trim();
      if (ct && ct.startsWith('image/')) detectedType = ct;
    } catch {
      corsRestricted = true;
    }
  }

  return {
    ok: true,
    url: winningUrl,
    ...(winningUrl !== checked.url ? { unwrappedFrom: checked.url } : {}),
    ...(offlineDataUrl ? { offlineDataUrl } : {}),
    width: dims.width,
    height: dims.height,
    filename,
    detectedType,
    corsRestricted,
  };
}

/** Convert a base64 data:image/... URI into a Blob cleanly without fetch() restrictions. */
export function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } | null {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!m) return null;
  const mimeType = m[1].toLowerCase();
  const b64 = m[2].replace(/\s+/g, '');
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { blob: new Blob([bytes], { type: mimeType }), mimeType };
  } catch {
    return null;
  }
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read blob.'));
      reader.readAsDataURL(blob);
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = blob.type || 'application/octet-stream';
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

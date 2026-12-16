/**
 * Pictures for `Image - [IMAGE_001]` placeholders. The text of a quiz can only name a picture, so the person
 * attaches the file and the parser picks it up from here the next time it runs (every call site that parses
 * pasted text resolves placeholders through this store without passing anything extra).
 * Kept in memory only: a picture is copied into each question (as a small data URL) when the quiz loads.
 */
const store = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

/** "[image_001]", "IMAGE_001" and " image_001 " are the same reference. */
export const normalizeImageRef = (s: string): string => String(s || '').trim().replace(/^\[+|\]+$/g, '').trim().toUpperCase();

const notify = (): void => { version++; listeners.forEach(l => { try { l(); } catch { /* ignore */ } }); };

export function setQuestionImage(ref: string, dataUrl: string): void { store.set(normalizeImageRef(ref), dataUrl); notify(); }
export function removeQuestionImage(ref: string): void { if (store.delete(normalizeImageRef(ref))) notify(); }
export function clearQuestionImages(): void { if (store.size) { store.clear(); notify(); } }
export const getQuestionImage = (ref: string): string | undefined => store.get(normalizeImageRef(ref));
export const attachedImageRefs = (): string[] => [...store.keys()];
export const questionImageVersion = (): number => version;
export function subscribeQuestionImages(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

export const isImageUrl = (s: string): boolean => /^https?:\/\//i.test(s) || /^data:image\//i.test(s) || /^local:\/\/asset_/i.test(s);

/** A value after "Image -": a URL / data URL is used as it is, anything else is a placeholder name. */
export function resolveImageSpec(spec: string, extra?: Record<string, string>): { url?: string; ref?: string } {
  const s = spec.trim();
  if (isImageUrl(s)) return { url: s };
  const ref = normalizeImageRef(s);
  if (!ref) return {};
  const fromExtra = extra ? Object.entries(extra).find(([k]) => normalizeImageRef(k) === ref)?.[1] : undefined;
  return { ref, url: fromExtra ?? store.get(ref) };
}

/**
 * Shrink a picked picture to something a quiz can carry around (it travels inside the question, so it also
 * lands in backups and cloud sync): longest side 1280 px, JPEG. Browser only.
 */
export async function pictureToDataUrl(file: Blob, maxSide = 1280, quality = 0.82): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale)); const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This device could not prepare the picture.');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);          // JPEG has no transparency
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', quality);
}

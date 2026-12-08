/** Loads & caches bundled font metrics for instant layout, plus on-demand pdf-lib embedding for PDF export. */
import 'regenerator-runtime/runtime.js';
import { PDFDocument, PDFHexString, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { neededScripts, type Face, type FontSet } from './fontSet';

export type FaceKey = 'latin-400' | 'latin-700' | 'latin-ext-400' | 'latin-ext-700' | 'greek-400' | 'greek-700' | 'devanagari-400' | 'devanagari-700';
export interface FontSource { load(key: FaceKey): Promise<Uint8Array> }

export interface ReportFonts { doc: PDFDocument; set: FontSet; pdfFonts: Map<string, PDFFont> }
export interface PreviewFonts { set: FontSet; keys: FaceKey[] }

const MAX_WIDTH_CACHE = 12000;

interface CachedMetricFace {
  face: Face;
}

const sourceMetricCache = new WeakMap<FontSource, Map<FaceKey, Promise<CachedMetricFace>>>();

function isCaltAscii(code: number): boolean {
  // Contextual/fraction triggers in Inter: + - * / : < = > ~
  return code === 42 || code === 43 || code === 45 || code === 47 || code === 58 || code === 60 || code === 61 || code === 62 || code === 126;
}

function buildMetricFace(key: FaceKey, isBold: boolean, bytes: Uint8Array): Face {
  const fk = fontkit.create(bytes);
  const scale1000 = 1000 / fk.unitsPerEm;
  const cps = new Set<number>(fk.characterSet);
  const asciiCover = new Uint8Array(128);
  const asciiAdv1000 = new Float64Array(128).fill(-1);
  const canFastAscii = key.startsWith('latin');

  for (const cp of cps) {
    if (cp < 128) {
      asciiCover[cp] = 1;
      asciiAdv1000[cp] = fk.glyphForCodePoint(cp).advanceWidth * scale1000;
    }
  }

  const widthCache = new Map<string, number>();

  const unitWidth = (text: string): number => {
    const len = text.length;
    if (len === 0) return 0;

    if (canFastAscii) {
      let fastSum = 0;
      let ok = true;
      for (let i = 0; i < len; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x20 || c > 0x7e || isCaltAscii(c) || asciiAdv1000[c] < 0) {
          ok = false;
          break;
        }
        fastSum += asciiAdv1000[c];
      }
      if (ok) return fastSum;
    }

    const hit = widthCache.get(text);
    if (hit !== undefined) return hit;

    const glyphs = fk.layout(text).glyphs;
    let total = 0;
    for (let i = 0; i < glyphs.length; i++) total += glyphs[i].advanceWidth * scale1000;

    if (len <= 64) {
      if (widthCache.size >= MAX_WIDTH_CACHE) {
        // Evict oldest ~25% cleanly without clearing frequently used words all at once.
        let n = MAX_WIDTH_CACHE >> 2;
        for (const k of widthCache.keys()) {
          widthCache.delete(k);
          if (--n <= 0) break;
        }
      }
      widthCache.set(text, total);
    }
    return total;
  };

  return {
    id: key,
    bold: isBold,
    covers: (cp: number) => (cp < 128 ? asciiCover[cp] === 1 : cps.has(cp)),
    width: (t: string, size: number) => unitWidth(t) * (size / 1000),
  };
}

function getCachedMetricFace(key: FaceKey, source: FontSource): Promise<CachedMetricFace> {
  let map = sourceMetricCache.get(source);
  if (!map) {
    map = new Map();
    sourceMetricCache.set(source, map);
  }
  let p = map.get(key);
  if (!p) {
    const isBold = key.endsWith('-700');
    p = source.load(key).then(bytes => ({ face: buildMetricFace(key, isBold, bytes) }));
    p.catch(() => map!.delete(key));
    map.set(key, p);
  }
  return p;
}

export function requiredFontKeys(texts: Iterable<string>): FaceKey[] {
  const need = neededScripts(texts);
  const keys: FaceKey[] = ['latin-400', 'latin-700'];
  if (need.latinExt) keys.push('latin-ext-400', 'latin-ext-700');
  if (need.greek) keys.push('greek-400', 'greek-700');
  if (need.devanagari) keys.push('devanagari-400', 'devanagari-700');
  return keys;
}

/** Fast preview font set: parses TTF font metrics ONCE and skips PDFDocument creation & font subsetting. */
export async function createPreviewFontSet(texts: Iterable<string>, source: FontSource): Promise<PreviewFonts> {
  const keys = requiredFontKeys(texts);
  const loaded = await Promise.all(keys.map(k => getCachedMetricFace(k, source)));
  const regular: Face[] = [], bold: Face[] = [];
  for (const m of loaded) (m.face.bold ? bold : regular).push(m.face);
  return { set: { regular, bold }, keys };
}

/** Accelerates pdf-lib CustomFontSubsetEmbedder.encodeText via cached ASCII & repeated-string hex encoding. */
function accelerateSubsetFont(pdfFont: PDFFont, key: FaceKey): void {
  const emb = (pdfFont as unknown as {
    embedder?: {
      font?: { glyphForCodePoint: (cp: number) => { id: number }; characterSet: number[] };
      subset?: { includeGlyph: (g: { id: number }) => number };
      glyphs?: Array<{ id: number }>;
      glyphIdMap?: Map<number, number>;
      glyphCache?: { invalidate: () => void };
      encodeText?: (text: string) => PDFHexString;
    };
  }).embedder;
  if (!emb || !emb.font || !emb.subset || !emb.glyphs || !emb.glyphIdMap || !emb.glyphCache || typeof emb.encodeText !== 'function') return;

  const origEncode = emb.encodeText.bind(emb);
  const fk = emb.font;
  const subset = emb.subset;
  const glyphs = emb.glyphs;
  const glyphIdMap = emb.glyphIdMap;
  const glyphCache = emb.glyphCache;
  const isLatin = key.startsWith('latin');
  const coveredAscii = new Uint8Array(128);
  if (isLatin) for (const cp of fk.characterSet) if (cp < 128) coveredAscii[cp] = 1;
  const asciiHex = new Array<string>(128);
  const repeatedHex = new Map<string, string>();

  emb.encodeText = (text: string): PDFHexString => {
    const len = text.length;
    if (len === 0) return PDFHexString.of('');

    if (isLatin) {
      let simple = true;
      for (let i = 0; i < len; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x20 || c > 0x7e || coveredAscii[c] === 0 || isCaltAscii(c)) {
          simple = false;
          break;
        }
      }
      if (simple) {
        let added = false;
        const hexCodes = new Array<string>(len);
        for (let i = 0; i < len; i++) {
          const c = text.charCodeAt(i);
          let hex = asciiHex[c];
          if (hex === undefined) {
            const g = fk.glyphForCodePoint(c);
            const sid = subset.includeGlyph(g);
            if (!glyphs[sid - 1]) added = true;
            glyphs[sid - 1] = g;
            glyphIdMap.set(g.id, sid);
            hex = sid.toString(16).padStart(4, '0').toUpperCase();
            asciiHex[c] = hex;
          }
          hexCodes[i] = hex;
        }
        if (added) glyphCache.invalidate();
        return PDFHexString.of(hexCodes.join(''));
      }
    }

    const hit = repeatedHex.get(text);
    if (hit !== undefined) return PDFHexString.of(hit);
    const res = origEncode(text);
    if (len <= 120 && repeatedHex.size < 4000) repeatedHex.set(text, res.asString());
    return res;
  };
}

/** Embeds the specified font keys into a PDFDocument for writing a PDF file, reusing cached measurement faces. */
export async function createPdfFontsForKeys(keys: FaceKey[], source: FontSource, metricSet?: FontSet): Promise<ReportFonts> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const pdfFonts = new Map<string, PDFFont>();
  const embedded = await Promise.all(keys.map(async key => [key, await doc.embedFont(await source.load(key), { subset: true })] as const));
  for (const [key, font] of embedded) {
    accelerateSubsetFont(font, key);
    pdfFonts.set(key, font);
  }

  if (metricSet) return { doc, set: metricSet, pdfFonts };

  const loaded = await Promise.all(keys.map(k => getCachedMetricFace(k, source)));
  const regular: Face[] = [], bold: Face[] = [];
  for (const m of loaded) (m.face.bold ? bold : regular).push(m.face);
  return { doc, set: { regular, bold }, pdfFonts };
}

export async function createReportFonts(texts: Iterable<string>, source: FontSource): Promise<ReportFonts> {
  return createPdfFontsForKeys(requiredFontKeys(texts), source);
}

/** Pre-warms cached fontkit metrics in idle time so preview layout starts with zero font parse wait. */
export function warmReportFontMetrics(source: FontSource, keys: FaceKey[] = ['latin-400', 'latin-700']): void {
  for (const k of keys) void getCachedMetricFace(k, source).catch(() => undefined);
}

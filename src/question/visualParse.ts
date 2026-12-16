/**
 * Visual & code-file token scanner and parser for RJ QUIZ PRO.
 *
 * Pre-scans multi-line ```svg / ```html-visual / ```html blocks and raw <svg>...</svg>
 * blocks before line-based question splitting (preserving exact line numbers for errors),
 * then parses inline [IMG: ...], ![alt](url), and [IMG_NEEDED: ...] markers into structured
 * `VisualContentBlock[]` segments.
 */
import type { BookImagePlaceholder, VisualContentBlock } from '../types/quiz';
import {
  extractAssetIdFromRef,
  isLocalAssetRef,
  isSafeHttpUrl,
  sanitizeHtmlVisual,
  sanitizeSvg,
} from '../visuals/sanitize';

const VIS_TOKEN_RE = /\uE000QMP_VIS_(\d+)\uE000/g;
const IMG_TAG_RE = /\[IMG:\s*([^\]]+?)\s*\]/gi;
const MD_IMG_RE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const IMG_NEEDED_RE = /\[IMG_NEEDED:\s*([^\]]+?)\s*\]/gi;
const SAFE_RASTER_DATA_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const DANGEROUS_SCHEME_RE = /^(?:javascript|vbscript|file|filesystem|data:text\/html|data:image\/svg\+xml)/i;

const FENCE_OPEN_RE = /^```\s*(svg|html-visual|html)\s*$/i;
const FENCE_CLOSE_RE = /^```\s*$/;
const Q_OR_GROUP_BOUNDARY_RE = /^(?:Q\s*[.:]?\s*\d+\s*\(?[EMH]?\)?\.|CASE\s+\d+|EMQ\s+\d+|END\s+(?:CASE|EMQ|GROUP))/i;
const SVG_AFTER_CLOSE_BOUNDARY_RE = /^(?:\([a-jA-J]\)|Answer\s*[-–—:]|Rationale\s*[-–—:]|Type\s*[-–—:]|Image\s*[-–—:]|•|📖|Q\s*[.:]?\s*\d+|CASE\s+\d+|EMQ\s+\d+|END\s+(?:CASE|EMQ|GROUP))/i;

export interface ExtractedVisualCode {
  token: string;
  ok: boolean;
  error?: string;
  kind: 'svg' | 'html';
  rawSource: string;
  block?: VisualContentBlock;
  assetIds: string[];
}

export interface VisualPreScanResult {
  text: string;
  entries: Map<string, ExtractedVisualCode>;
  hasCodeVisuals: boolean;
}

function collectLocalRefs(raw: string): string[] {
  const refs = new Set<string>();
  const re = /local:\/\/(asset_[A-Za-z0-9_-]{2,64})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) refs.add(m[1]);
  return [...refs];
}

function validateSvgFallbackHeadless(raw: string): { ok: true; svg: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!/<svg\b[^>]*>/i.test(trimmed) || !/<\/svg\s*>/i.test(trimmed)) {
    return { ok: false, error: 'Malformed SVG: missing <svg> or </svg> tag.' };
  }
  const openCount = (trimmed.match(/<svg\b/gi) || []).length;
  const closeCount = (trimmed.match(/<\/svg\s*>/gi) || []).length;
  if (openCount !== closeCount || openCount === 0) {
    return { ok: false, error: 'Malformed SVG: unbalanced <svg> tags.' };
  }
  if (/<script\b/i.test(trimmed) || /<\s*foreignobject\b/i.test(trimmed) || /\son[a-z]+\s*=/i.test(trimmed) || /javascript:/i.test(trimmed)) {
    return { ok: false, error: 'Unsafe SVG content rejected (script or event handler).' };
  }
  return { ok: true, svg: trimmed };
}

function validateHtmlFallbackHeadless(raw: string): { ok: true; html: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'HTML visual block is empty.' };
  // Strip any script / inline handler defensively when running without JSDOM
  const stripped = trimmed
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, 'blocked:');
  if (!stripped.trim()) return { ok: false, error: 'HTML visual contained no safe markup.' };
  return { ok: true, html: stripped.trim() };
}

function compileVisualCode(kind: 'svg' | 'html', rawSource: string, token: string): ExtractedVisualCode {
  const assetIds = collectLocalRefs(rawSource);
  if (kind === 'svg') {
    const res = sanitizeSvg(rawSource);
    if (res.ok && res.svg) {
      return {
        token,
        ok: true,
        kind: 'svg',
        rawSource,
        block: { type: 'svg', svg: res.svg },
        assetIds,
      };
    }
    if (res.error === 'SVG sanitizer is unavailable in this environment.') {
      const fb = validateSvgFallbackHeadless(rawSource);
      if (fb.ok) {
        return { token, ok: true, kind: 'svg', rawSource, block: { type: 'svg', svg: fb.svg }, assetIds };
      }
      return { token, ok: false, kind: 'svg', rawSource, error: fb.error, assetIds };
    }
    return { token, ok: false, kind: 'svg', rawSource, error: res.error || 'Malformed SVG diagram.', assetIds };
  }

  const res = sanitizeHtmlVisual(rawSource, { allowScripts: false });
  if (res.ok && res.html) {
    return {
      token,
      ok: true,
      kind: 'html',
      rawSource,
      block: {
        type: 'html',
        html: res.html,
        interactive: false,
        ...(res.strippedDangerous ? { strippedDangerous: true } : {}),
      },
      assetIds: collectLocalRefs(res.html),
    };
  }
  if (res.error === 'HTML sanitizer is unavailable in this environment.') {
    const fb = validateHtmlFallbackHeadless(rawSource);
    if (fb.ok) {
      return { token, ok: true, kind: 'html', rawSource, block: { type: 'html', html: fb.html, interactive: false }, assetIds };
    }
    return { token, ok: false, kind: 'html', rawSource, error: fb.error, assetIds };
  }
  return { token, ok: false, kind: 'html', rawSource, error: res.error || 'Invalid HTML visual block.', assetIds };
}

function nextNonEmptyLine(lines: string[], from: number): string {
  for (let k = from; k < lines.length; k++) {
    const t = lines[k].trim();
    if (t) return t;
  }
  return '';
}

/**
 * Replace multi-line ```svg / ```html-visual / ```html and raw <svg>...</svg> blocks with
 * single-line tokens while preserving total line count so issue line numbers stay exact.
 */
export function extractVisualCodePlaceholders(rawText: string): VisualPreScanResult {
  const normalized = String(rawText || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const outLines: string[] = [];
  const entries = new Map<string, ExtractedVisualCode>();
  let seq = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    const fenceMatch = trimmed.match(FENCE_OPEN_RE);

    if (fenceMatch) {
      const lang = fenceMatch[1].toLowerCase() === 'svg' ? 'svg' : 'html';
      const start = i;
      const body: string[] = [];
      let end = -1;
      let unclosedError: string | undefined;
      let sawSvgClose = false;

      for (let j = i + 1; j < lines.length; j++) {
        const lt = lines[j].trim();
        if (FENCE_CLOSE_RE.test(lt)) {
          end = j;
          break;
        }
        // Tolerate unclosed ```svg block right after </svg> when next line begins options/answer/EOF
        if (lang === 'svg') {
          if (/<\/svg\s*>/i.test(lines[j])) sawSvgClose = true;
          if (sawSvgClose) {
            body.push(lines[j]);
            const nextTrim = nextNonEmptyLine(lines, j + 1);
            if (!nextTrim || (!FENCE_CLOSE_RE.test(nextTrim) && SVG_AFTER_CLOSE_BOUNDARY_RE.test(nextTrim))) {
              end = j;
              break;
            }
            continue;
          }
        }
        // Never swallow the rest of the quiz if closing fence was forgotten
        if (Q_OR_GROUP_BOUNDARY_RE.test(lt)) {
          end = j - 1;
          unclosedError = lang === 'svg'
            ? 'malformed or unclosed SVG diagram block'
            : 'unclosed HTML visual block (missing closing ```)';
          break;
        }
        body.push(lines[j]);
      }

      if (end === -1) {
        end = lines.length - 1;
        if (lang === 'svg' && sawSvgClose) {
          unclosedError = undefined;
        } else {
          unclosedError = lang === 'svg'
            ? 'malformed or unclosed SVG diagram block'
            : 'unclosed HTML visual block (missing closing ```)';
        }
      }

      const token = `\uE000QMP_VIS_${seq++}\uE000`;
      const rawSource = body.join('\n').trim();
      const entry: ExtractedVisualCode = unclosedError
        ? { token, ok: false, kind: lang, rawSource, error: unclosedError, assetIds: [] }
        : compileVisualCode(lang, rawSource, token);
      entries.set(token, entry);

      outLines.push(token);
      for (let pad = start + 1; pad <= end; pad++) outLines.push('');
      i = end + 1;
      continue;
    }

    // Detect unfenced <svg ...>...</svg> (single-line or multi-line, including "(c) <svg...")
    const svgIdx = line.search(/<svg\b/i);
    if (svgIdx >= 0) {
      const prefix = line.slice(0, svgIdx);
      const afterStart = line.slice(svgIdx);
      const closeSame = afterStart.match(/<\/svg\s*>/i);
      if (closeSame && closeSame.index !== undefined) {
        const closeEnd = closeSame.index + closeSame[0].length;
        const rawSource = afterStart.slice(0, closeEnd);
        const suffix = afterStart.slice(closeEnd);
        const token = `\uE000QMP_VIS_${seq++}\uE000`;
        entries.set(token, compileVisualCode('svg', rawSource, token));
        outLines.push(`${prefix}${token}${suffix}`);
        i++;
        continue;
      }

      // Multi-line unfenced <svg ...>
      const start = i;
      const body: string[] = [afterStart];
      let end = -1;
      let suffix = '';
      for (let j = i + 1; j < lines.length; j++) {
        const mClose = lines[j].match(/<\/svg\s*>/i);
        if (mClose && mClose.index !== undefined) {
          const closeEnd = mClose.index + mClose[0].length;
          body.push(lines[j].slice(0, closeEnd));
          suffix = lines[j].slice(closeEnd);
          end = j;
          break;
        }
        if (Q_OR_GROUP_BOUNDARY_RE.test(lines[j].trim())) {
          end = j - 1;
          break;
        }
        body.push(lines[j]);
      }

      const token = `\uE000QMP_VIS_${seq++}\uE000`;
      if (end === -1 || !suffix && !/<\/svg\s*>/i.test(body.join('\n'))) {
        const realEnd = end === -1 ? lines.length - 1 : end;
        entries.set(token, {
          token,
          ok: false,
          kind: 'svg',
          rawSource: body.join('\n'),
          error: 'Malformed SVG: missing </svg> closing tag.',
          assetIds: [],
        });
        outLines.push(`${prefix}${token}`);
        for (let pad = start + 1; pad <= realEnd; pad++) outLines.push('');
        i = realEnd + 1;
      } else {
        const rawSource = body.join('\n');
        entries.set(token, compileVisualCode('svg', rawSource, token));
        outLines.push(`${prefix}${token}${suffix}`);
        for (let pad = start + 1; pad <= end; pad++) outLines.push('');
        i = end + 1;
      }
      continue;
    }

    outLines.push(line);
    i++;
  }

  return {
    text: outLines.join('\n'),
    entries,
    hasCodeVisuals: entries.size > 0,
  };
}

export function hasVisualSyntax(text: string): boolean {
  if (!text) return false;
  return text.includes('\uE000QMP_VIS_') ||
    /\[IMG:\s*[^\]]+\]/i.test(text) ||
    /!\[[^\]]*\]\([^)]+\)/.test(text) ||
    /\[IMG_NEEDED:\s*[^\]]+\]/i.test(text);
}

export function isPureVisualLine(line: string): boolean {
  const stripped = line
    .replace(VIS_TOKEN_RE, '')
    .replace(IMG_TAG_RE, '')
    .replace(MD_IMG_RE, '')
    .replace(IMG_NEEDED_RE, '')
    .trim();
  return stripped === '' && hasVisualSyntax(line);
}

export function stripVisualMarkers(text: string): string {
  return String(text || '')
    .replace(VIS_TOKEN_RE, '')
    .replace(IMG_TAG_RE, '')
    .replace(MD_IMG_RE, '')
    .replace(IMG_NEEDED_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseImgNeededBody(body: string, raw: string, fallbackIndex: number): BookImagePlaceholder {
  let rest = body.trim();
  let index = fallbackIndex;
  const idxMatch = rest.match(/^#(\d+)\s*(?:[-–—:]\s*)?(.*)$/);
  if (idxMatch) {
    index = Number(idxMatch[1]) || fallbackIndex;
    rest = idxMatch[2].trim();
  }
  let page: string | undefined;
  const pageMatch = rest.match(/^Page\s+([A-Za-z0-9-]+)\s*(?:[-–—:,]\s*)?(.*)$/i);
  if (pageMatch) {
    page = pageMatch[1].trim();
    rest = pageMatch[2].trim();
  }
  return {
    id: `need_${index}_${Math.abs(hashStr(raw)).toString(36)}`,
    index,
    ...(page ? { page } : {}),
    description: rest || body.trim(),
    raw,
  };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

export interface BookPlaceholderMatch {
  placeholder: BookImagePlaceholder;
  start: number;
  end: number;
  attachedRef?: string;
}

/** Scan raw editor text for `[IMG_NEEDED: ...]` tags with character positions for batch replacement. */
export function scanBookImagePlaceholders(rawText: string): BookPlaceholderMatch[] {
  const src = String(rawText || '');
  const out: BookPlaceholderMatch[] = [];
  const re = /\[IMG_NEEDED:\s*([^\]]+?)\s*\]/gi;
  let m: RegExpExecArray | null;
  let i = 1;
  while ((m = re.exec(src))) {
    out.push({
      placeholder: parseImgNeededBody(m[1], m[0], i++),
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return out;
}

export interface ParsedVisualSegments {
  blocks: VisualContentBlock[];
  plainText: string;
  assets: string[];
  placeholders: BookImagePlaceholder[];
  error?: string;
  needImage?: string;
}

function resolveImgSource(
  rawSrc: string,
  extraImages?: Record<string, string>,
): { ok: true; src: string; assetId?: string } | { ok: false; error: string; needImage?: string } {
  const src = rawSrc.trim().replace(/^<|>$/g, '');
  if (!src) return { ok: false, error: 'empty image reference in [IMG: ...]' };
  if (DANGEROUS_SCHEME_RE.test(src)) {
    return { ok: false, error: 'unsafe URL scheme rejected in image reference' };
  }
  if (isLocalAssetRef(src)) {
    return { ok: true, src, assetId: extractAssetIdFromRef(src)! };
  }
  if (isSafeHttpUrl(src) || SAFE_RASTER_DATA_RE.test(src)) {
    return { ok: true, src };
  }
  if (extraImages) {
    const hit = extraImages[src] || extraImages[src.replace(/^\.\//, '')] || extraImages[src.split('/').pop() || ''];
    if (hit) {
      return {
        ok: true,
        src: hit,
        ...(isLocalAssetRef(hit) ? { assetId: extractAssetIdFromRef(hit)! } : {}),
      };
    }
  }
  // If looks like a dangerous/unknown scheme (contains ":" without http/https/local/data)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(src)) {
    return { ok: false, error: `unsupported image URL scheme "${src.slice(0, 24)}"` };
  }
  // Relative/local filename awaiting attachment
  return { ok: false, error: `image "${src}" is not attached yet`, needImage: src };
}

/** Parse text containing visual tokens/tags into ordered `VisualContentBlock[]`. */
export function parseVisualSegments(
  input: string,
  entries: ReadonlyMap<string, ExtractedVisualCode>,
  opts?: { extraImages?: Record<string, string>; nextPlaceholderIndex?: { n: number } },
): ParsedVisualSegments {
  const src = String(input || '');
  const blocks: VisualContentBlock[] = [];
  const assets = new Set<string>();
  const placeholders: BookImagePlaceholder[] = [];
  const plainParts: string[] = [];

  const pushText = (t: string) => {
    const cleaned = t.replace(/^\n+|\n+$/g, '').trim();
    if (!cleaned) return;
    plainParts.push(cleaned);
    const last = blocks[blocks.length - 1];
    if (last && last.type === 'text') {
      last.text = `${last.text}\n${cleaned}`;
    } else {
      blocks.push({ type: 'text', text: cleaned });
    }
  };

  // Combined matcher preserving order
  const combined = /(\uE000QMP_VIS_\d+\uE000)|(\[IMG:\s*[^\]]+?\s*\])|(!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\))|(\[IMG_NEEDED:\s*[^\]]+?\s*\])/gi;
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = combined.exec(src))) {
    if (m.index > cursor) pushText(src.slice(cursor, m.index));
    cursor = m.index + m[0].length;

    if (m[1]) {
      const entry = entries.get(m[1]);
      if (!entry) {
        return { blocks: [], plainText: '', assets: [], placeholders: [], error: 'unrecognized visual code block' };
      }
      if (!entry.ok || !entry.block) {
        return { blocks: [], plainText: '', assets: [], placeholders: [], error: entry.error || 'invalid visual code block' };
      }
      blocks.push(entry.block);
      for (const a of entry.assetIds) assets.add(a);
    } else if (m[2]) {
      const inner = m[2].replace(/^\[IMG:\s*/i, '').replace(/\]$/, '').trim();
      const resolved = resolveImgSource(inner, opts?.extraImages);
      if (!resolved.ok) {
        return { blocks: [], plainText: '', assets: [], placeholders: [], error: resolved.error, needImage: resolved.needImage };
      }
      if (resolved.assetId) assets.add(resolved.assetId);
      blocks.push({
        type: 'image',
        src: resolved.src,
        ...(resolved.assetId ? { assetId: resolved.assetId } : {}),
      });
    } else if (m[3]) {
      const md = m[3].match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/);
      const alt = md?.[1]?.trim();
      const rawUrl = md?.[2]?.trim() || '';
      const resolved = resolveImgSource(rawUrl, opts?.extraImages);
      if (!resolved.ok) {
        return { blocks: [], plainText: '', assets: [], placeholders: [], error: resolved.error, needImage: resolved.needImage };
      }
      if (resolved.assetId) assets.add(resolved.assetId);
      blocks.push({
        type: 'image',
        src: resolved.src,
        ...(alt ? { alt } : {}),
        ...(resolved.assetId ? { assetId: resolved.assetId } : {}),
      });
    } else if (m[4]) {
      const inner = m[4].replace(/^\[IMG_NEEDED:\s*/i, '').replace(/\]$/, '').trim();
      const idxRef = opts?.nextPlaceholderIndex ?? { n: placeholders.length + 1 };
      const ph = parseImgNeededBody(inner, m[4], idxRef.n++);
      placeholders.push(ph);
      blocks.push({ type: 'placeholder', placeholder: ph });
    }
  }
  if (cursor < src.length) pushText(src.slice(cursor));

  return {
    blocks,
    plainText: plainParts.join('\n').trim(),
    assets: [...assets],
    placeholders,
  };
}

/** Expand visual code tokens back into portable text syntax (` ```svg ... ``` `, etc.) for serialization or fallback. */
export function expandVisualCodeTokensForText(
  text: string,
  entries: ReadonlyMap<string, ExtractedVisualCode>,
): string {
  return String(text || '').replace(VIS_TOKEN_RE, (full) => {
    const e = entries.get(full);
    if (!e || !e.block) return '';
    if (e.block.type === 'svg') return `\`\`\`svg\n${e.block.svg}\n\`\`\``;
    if (e.block.type === 'html') return `\`\`\`html-visual\n${e.block.html}\n\`\`\``;
    return '';
  });
}

export function serializeVisualBlocks(blocks: readonly VisualContentBlock[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === 'text') {
      if (b.text.trim()) parts.push(b.text.trim());
    } else if (b.type === 'image') {
      parts.push(`[IMG: ${b.src}]`);
    } else if (b.type === 'svg') {
      parts.push(`\`\`\`svg\n${b.svg}\n\`\`\``);
    } else if (b.type === 'html') {
      parts.push(`\`\`\`html-visual\n${b.html}\n\`\`\``);
    } else if (b.type === 'placeholder') {
      parts.push(b.placeholder.raw || `[IMG_NEEDED: #${b.placeholder.index} - ${b.placeholder.description}]`);
    }
  }
  return parts.join('\n');
}

export type QuestionVisualFields = Pick<
  import('../types/quiz').QuizQuestion,
  | 'kind'
  | 'parts'
  | 'imageUrl'
  | 'imageRef'
  | 'passage'
  | 'caseId'
  | 'caseTitle'
  | 'correctSet'
  | 'correctAnswers'
  | 'rationaleBullets'
  | 'promptBlocks'
  | 'optionBlocks'
  | 'rationaleBlocks'
  | 'passageBlocks'
  | 'optionIds'
  | 'assets'
  | 'pendingPlaceholders'
  | 'matrixSpec'
  | 'numericSpec'
  | 'directAnswerMode'
>;

export function pickQuestionVisualFields(src: Partial<import('../types/quiz').QuizQuestion>): Partial<QuestionVisualFields> {
  const out: Partial<QuestionVisualFields> = {};
  if (src.kind) out.kind = src.kind;
  if (src.parts) out.parts = src.parts;
  if (src.imageUrl) out.imageUrl = src.imageUrl;
  if (src.imageRef) out.imageRef = src.imageRef;
  if (src.passage !== undefined) out.passage = src.passage;
  if (src.caseId) out.caseId = src.caseId;
  if (src.caseTitle) out.caseTitle = src.caseTitle;
  if (src.correctSet?.length) out.correctSet = src.correctSet;
  if (src.correctAnswers?.length) out.correctAnswers = src.correctAnswers;
  if (src.rationaleBullets?.length) out.rationaleBullets = src.rationaleBullets;
  if (src.promptBlocks?.length) out.promptBlocks = src.promptBlocks;
  if (src.optionBlocks?.length) out.optionBlocks = src.optionBlocks;
  if (src.rationaleBlocks?.length) out.rationaleBlocks = src.rationaleBlocks;
  if (src.passageBlocks?.length) out.passageBlocks = src.passageBlocks;
  if (src.optionIds?.length) out.optionIds = src.optionIds;
  if (src.assets?.length) out.assets = src.assets;
  if (src.pendingPlaceholders?.length) out.pendingPlaceholders = src.pendingPlaceholders;
  if (src.matrixSpec) out.matrixSpec = src.matrixSpec;
  if (src.numericSpec) out.numericSpec = src.numericSpec;
  if (src.directAnswerMode) out.directAnswerMode = src.directAnswerMode;
  return out;
}

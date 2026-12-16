/**
 * Universal multi-file & structured quiz importer for RJ QUIZ PRO.
 *
 * Handles:
 *  - Raster & SVG image uploads (compressed / sanitized / deduplicated in AssetStorageService)
 *  - Broken relative filename auto-healing across mixed batch uploads (quiz.html + femur.png)
 *  - Base64 bloat cleanup inside HTML / MD / TXT imports
 *  - Zod-validated JSON quiz & Phase-5 visual-schema imports
 *  - Explicit two-mode HTML file inspection (Extract as Native MCQs with preview/warnings vs Embed as Visual Diagram)
 */
import { z } from 'zod';
import { AssetStorageService, type McqAssetRecord, type SerializedAssetBackup } from '../storage/AssetStorageService';
import type { QuizQuestion, VisualContentBlock } from '../types/quiz';
import { sanitizeHtmlVisual, sanitizeSvg, isSafeHttpUrl, isLocalAssetRef, extractAssetIdFromRef } from './sanitize';
import { parseQuestions, toQuestionText } from '../question';

export const ACCEPTED_UPLOAD_EXTENSIONS = [
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg',
  '.html', '.htm', '.txt', '.md', '.json',
] as const;

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg)$/i;
const DOC_EXT_RE = /\.(html?|txt|md|json)$/i;
const RELATIVE_REF_SKIP_RE = /^(?:https?:|local:\/\/|data:|#|\/\/|mailto:|javascript:|vbscript:|blob:)/i;

function basenameLower(pathStr: string): string {
  const clean = pathStr.split('?')[0].split('#')[0].replace(/\\/g, '/');
  return (clean.split('/').pop() || clean).trim().toLowerCase();
}

function getDOMParserCtor(): typeof DOMParser | null {
  if (typeof window !== 'undefined' && typeof window.DOMParser === 'function') return window.DOMParser;
  if (typeof DOMParser === 'function') return DOMParser;
  return null;
}

/* ─────────────────────────── Broken Filename Auto-Healer ─────────────────────────── */

export interface MissingLocalRef {
  sourceFile: string;
  rawRef: string;
  basename: string;
  kind: 'html-img' | 'tag-img' | 'md-img';
}

export interface HealResult {
  text: string;
  healedCount: number;
  healedRefs: Array<{ from: string; to: string }>;
  missingRefs: MissingLocalRef[];
  usedAssetIds: Set<string>;
}

/**
 * Scan TXT / MD / HTML text for relative image references (e.g. `<img src="femur.png">`,
 * `[IMG: femur.png]`, `![alt](femur.png)`) and rewrite matching filenames from `assetByBasename`
 * into portable `local://asset_*` references. Unresolved filenames are returned in `missingRefs`.
 */
export function healRelativeImageReferences(
  sourceText: string,
  assetByBasename: ReadonlyMap<string, McqAssetRecord>,
  sourceFile = 'document',
): HealResult {
  let out = String(sourceText || '');
  let healedCount = 0;
  const healedRefs: Array<{ from: string; to: string }> = [];
  const missingMap = new Map<string, MissingLocalRef>();
  const usedAssetIds = new Set<string>();

  const tryHeal = (rawPath: string, kind: MissingLocalRef['kind']): string | null => {
    const trimmed = rawPath.trim().replace(/^['"<]|['">]$/g, '');
    if (!trimmed || RELATIVE_REF_SKIP_RE.test(trimmed)) return null;
    if (!/\.(?:png|jpe?g|webp|gif|svg)(?:\?.*)?$/i.test(trimmed)) return null;
    const base = basenameLower(trimmed);
    const hit = assetByBasename.get(base);
    if (hit) {
      healedCount++;
      healedRefs.push({ from: trimmed, to: hit.ref });
      usedAssetIds.add(hit.id);
      return hit.ref;
    }
    if (!missingMap.has(base)) {
      missingMap.set(base, { sourceFile, rawRef: trimmed, basename: base, kind });
    }
    return null;
  };

  // 1) HTML <img ... src="...">
  out = out.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)\2/gi, (full, pre, q, val) => {
    const healed = tryHeal(val, 'html-img');
    return healed ? `${pre}${q}${healed}${q}` : full;
  });

  // 2) [IMG: ...]
  out = out.replace(/(\[IMG:\s*)([^\]]+?)(\s*\])/gi, (full, pre, val, post) => {
    const healed = tryHeal(val, 'tag-img');
    return healed ? `${pre}${healed}${post}` : full;
  });

  // 3) Markdown ![alt](path)
  out = out.replace(/(!\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (full, pre, val, post) => {
    const healed = tryHeal(val, 'md-img');
    return healed ? `${pre}${healed}${post}` : full;
  });

  return {
    text: out,
    healedCount,
    healedRefs,
    missingRefs: [...missingMap.values()],
    usedAssetIds,
  };
}

/* ─────────────────────────── Zod-Validated JSON Importer ─────────────────────────── */

const Phase5BlockSchema = z.object({
  type: z.enum(['text', 'image', 'svg', 'html', 'placeholder']),
  content: z.string().optional(),
  text: z.string().optional(),
  assetId: z.string().optional(),
  src: z.string().optional(),
  alt: z.string().optional(),
  svg: z.string().optional(),
  html: z.string().optional(),
  interactive: z.boolean().optional(),
});

const Phase5OptionSchema = z.union([
  z.string(),
  z.object({
    id: z.string().optional(),
    label: z.string().optional(),
    content: z.array(Phase5BlockSchema).min(1),
  }),
]);

const ClassicJsonQuestionSchema = z.object({
  id: z.string().optional(),
  number: z.number().optional(),
  question: z.string().optional(),
  prompt: z.array(Phase5BlockSchema).optional(),
  options: z.array(Phase5OptionSchema).min(2),
  correctAnswer: z.string().optional(),
  correctAnswers: z.array(z.string()).optional(),
  correctSet: z.array(z.string()).optional(),
  answer: z.union([
    z.string(),
    z.object({
      type: z.enum(['single', 'multiple']).optional(),
      optionIds: z.array(z.string()).optional(),
      optionId: z.string().optional(),
    }),
  ]).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard', 'E', 'M', 'H']).optional(),
  rationale: z.union([z.string(), z.array(Phase5BlockSchema)]).optional(),
  rationaleBullets: z.array(z.string()).optional(),
  kind: z.string().optional(),
  imageUrl: z.string().optional(),
  passage: z.string().optional(),
  caseId: z.string().optional(),
  caseTitle: z.string().optional(),
  promptBlocks: z.array(Phase5BlockSchema).optional(),
  optionBlocks: z.array(z.array(Phase5BlockSchema)).optional(),
  rationaleBlocks: z.array(Phase5BlockSchema).optional(),
  passageBlocks: z.array(Phase5BlockSchema).optional(),
  optionIds: z.array(z.string()).optional(),
  assets: z.array(z.string()).optional(),
});

const AssetBackupEntrySchema = z.object({
  id: z.string().min(1),
  mimeType: z.string().min(1),
  filename: z.string().default('asset'),
  size: z.number().nonnegative().default(0),
  sha256: z.string().default(''),
  createdAt: z.number().default(() => Date.now()),
  dataBase64: z.string().min(1),
});

function convertBlock(raw: z.infer<typeof Phase5BlockSchema>, assetsOut: Set<string>): VisualContentBlock | null {
  if (raw.type === 'text') {
    const txt = (raw.text ?? raw.content ?? '').trim();
    return txt ? { type: 'text', text: txt } : null;
  }
  if (raw.type === 'image') {
    const srcRaw = (raw.src ?? (raw.assetId ? (raw.assetId.startsWith('local://') ? raw.assetId : `local://${raw.assetId}`) : raw.content ?? '')).trim();
    if (!srcRaw) return null;
    if (isLocalAssetRef(srcRaw)) {
      assetsOut.add(extractAssetIdFromRef(srcRaw)!);
      return { type: 'image', src: srcRaw, ...(raw.alt ? { alt: raw.alt } : {}), assetId: extractAssetIdFromRef(srcRaw)! };
    }
    if (isSafeHttpUrl(srcRaw)) {
      return { type: 'image', src: srcRaw, ...(raw.alt ? { alt: raw.alt } : {}) };
    }
    return null;
  }
  if (raw.type === 'svg') {
    const rawSvg = raw.svg ?? raw.content ?? '';
    const san = sanitizeSvg(rawSvg);
    const svg = san.ok && san.svg ? san.svg : (!san.ok && san.error?.includes('unavailable') && /<svg[\s>]/i.test(rawSvg) ? rawSvg : '');
    return svg ? { type: 'svg', svg } : null;
  }
  if (raw.type === 'html') {
    const rawHtml = raw.html ?? raw.content ?? '';
    const san = sanitizeHtmlVisual(rawHtml, { allowScripts: Boolean(raw.interactive) });
    const html = san.ok && san.html ? san.html : (!san.ok && san.error?.includes('unavailable') ? rawHtml : '');
    return html ? { type: 'html', html, interactive: Boolean(raw.interactive) } : null;
  }
  return null;
}

function normalizeDifficulty(d?: string): QuizQuestion['difficulty'] {
  if (d === 'easy' || d === 'E') return 'easy';
  if (d === 'hard' || d === 'H') return 'hard';
  return 'medium';
}

export interface JsonImportResult {
  ok: boolean;
  questions: QuizQuestion[];
  textForEditor: string;
  importedAssetCount: number;
  warnings: string[];
  error?: string;
}

export async function parseJsonQuizImport(rawJson: string): Promise<JsonImportResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(rawJson || '').replace(/^\uFEFF/, '').trim());
  } catch (e) {
    return {
      ok: false,
      questions: [],
      textForEditor: '',
      importedAssetCount: 0,
      warnings: [],
      error: `Invalid JSON syntax: ${e instanceof Error ? e.message : 'could not parse'}`,
    };
  }

  let candidateList: unknown[] | null = null;
  let bundledAssets: SerializedAssetBackup[] = [];

  if (Array.isArray(parsed)) {
    candidateList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.visualAssets)) {
      const aRes = z.array(AssetBackupEntrySchema).safeParse(obj.visualAssets);
      if (aRes.success) bundledAssets = aRes.data;
    }
    if (Array.isArray(obj.questions)) {
      candidateList = obj.questions;
    } else if (Array.isArray(obj.quizData)) {
      candidateList = obj.quizData;
    } else if (obj.type === 'quiz-master-export' && Array.isArray(obj.quizzes)) {
      candidateList = (obj.quizzes as Array<{ questions?: unknown[]; quizData?: unknown[] }>).flatMap(q => q.questions ?? q.quizData ?? []);
    } else if ('question' in obj || 'prompt' in obj) {
      candidateList = [obj];
    }
  }

  if (!candidateList || candidateList.length === 0) {
    return {
      ok: false,
      questions: [],
      textForEditor: '',
      importedAssetCount: 0,
      warnings: [],
      error: 'JSON file does not match any supported quiz schema (expected an array of questions or { questions: [...] }).',
    };
  }

  const importedAssetCount = bundledAssets.length > 0
    ? await AssetStorageService.importAssetsFromBackup(bundledAssets).catch(() => 0)
    : 0;

  const warnings: string[] = [];
  const questions: QuizQuestion[] = [];

  for (let i = 0; i < candidateList.length; i++) {
    const v = ClassicJsonQuestionSchema.safeParse(candidateList[i]);
    if (!v.success) {
      const firstIssue = v.error.issues[0];
      return {
        ok: false,
        questions: [],
        textForEditor: '',
        importedAssetCount,
        warnings,
        error: `Question ${i + 1}: ${firstIssue.path.join('.') || 'schema'} ${firstIssue.message}`,
      };
    }

    const row = v.data;
    const assets = new Set<string>(row.assets ?? []);
    const promptBlocks: VisualContentBlock[] = [];
    const srcPrompt = row.promptBlocks ?? row.prompt;
    if (srcPrompt) {
      for (const b of srcPrompt) {
        const converted = convertBlock(b, assets);
        if (converted) promptBlocks.push(converted);
      }
    }

    const questionText = (
      row.question ??
      promptBlocks.filter((b): b is Extract<VisualContentBlock, { type: 'text' }> => b.type === 'text').map(b => b.text).join('\n')
    ).trim() || (promptBlocks.some(b => b.type !== 'text') ? 'Visual question' : '');

    if (!questionText) {
      return {
        ok: false,
        questions: [],
        textForEditor: '',
        importedAssetCount,
        warnings,
        error: `Question ${i + 1}: missing question text or prompt block.`,
      };
    }

    const optIds: string[] = [];
    const options: string[] = [];
    const optionBlocks: VisualContentBlock[][] = [];
    let hasOptVisual = false;

    row.options.forEach((o, idx) => {
      const fallbackId = String.fromCharCode(97 + idx);
      if (typeof o === 'string') {
        optIds.push(row.optionIds?.[idx] || fallbackId);
        options.push(o);
        optionBlocks.push([{ type: 'text', text: o }]);
      } else {
        optIds.push((o.id || o.label || fallbackId).toLowerCase());
        const blocks: VisualContentBlock[] = [];
        for (const b of o.content) {
          const converted = convertBlock(b, assets);
          if (converted) blocks.push(converted);
        }
        if (blocks.some(b => b.type !== 'text')) hasOptVisual = true;
        optionBlocks.push(blocks);
        const optText = blocks.map(b => {
          if (b.type === 'text') return b.text;
          if (b.type === 'image') return `[IMG: ${b.src}]`;
          return b.type === 'svg' ? '[SVG]' : '[HTML]';
        }).join(' ').trim();
        options.push(optText || `Option ${fallbackId.toUpperCase()}`);
      }
    });

    // Resolve answer by canonical optionIds, explicit correctAnswer, or index fallback
    let correctAnswer = row.correctAnswer ?? '';
    let correctSet = row.correctSet ?? row.correctAnswers;

    if (!correctAnswer && row.answer) {
      if (typeof row.answer === 'string') {
        const byId = optIds.indexOf(row.answer.trim().toLowerCase());
        correctAnswer = byId >= 0 ? options[byId] : row.answer;
      } else {
        const ids = row.answer.optionIds ?? (row.answer.optionId ? [row.answer.optionId] : []);
        const resolvedOpts = ids.map(id => {
          const k = optIds.indexOf(id.trim().toLowerCase());
          return k >= 0 ? options[k] : id;
        }).filter(Boolean);
        if (resolvedOpts.length > 1) {
          correctSet = resolvedOpts;
          correctAnswer = resolvedOpts.join(' ‖ ');
        } else if (resolvedOpts.length === 1) {
          correctAnswer = resolvedOpts[0];
        }
      }
    }

    if (!correctAnswer) {
      warnings.push(`Question ${i + 1}: missing answer key — defaulted to option (a) for manual verification.`);
      correctAnswer = options[0];
    }

    let rationaleText = '';
    const rationaleBlocks: VisualContentBlock[] = [];
    if (Array.isArray(row.rationale)) {
      for (const b of row.rationale) {
        const converted = convertBlock(b, assets);
        if (converted) rationaleBlocks.push(converted);
      }
      rationaleText = rationaleBlocks
        .filter((b): b is Extract<VisualContentBlock, { type: 'text' }> => b.type === 'text')
        .map(b => b.text).join('\n').trim() || 'See explanation visual.';
    } else {
      rationaleText = (row.rationale ?? row.rationaleBullets?.join('\n') ?? 'Review the correct option rationale.').trim();
    }

    if (row.rationaleBlocks?.length && rationaleBlocks.length === 0) {
      for (const b of row.rationaleBlocks) {
        const converted = convertBlock(b, assets);
        if (converted) rationaleBlocks.push(converted);
      }
    }

    const q: QuizQuestion = {
      question: questionText,
      options,
      correctAnswer,
      difficulty: normalizeDifficulty(row.difficulty),
      rationale: rationaleText,
      ...(row.rationaleBullets ? { rationaleBullets: row.rationaleBullets } : {}),
      ...(correctSet?.length && correctSet.length > 1 ? { kind: 'multiple', correctSet } : {}),
      ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
      ...(row.passage ? { passage: row.passage } : {}),
      ...(row.caseId ? { caseId: row.caseId } : {}),
      ...(row.caseTitle ? { caseTitle: row.caseTitle } : {}),
      ...(promptBlocks.some(b => b.type !== 'text') ? { promptBlocks } : {}),
      ...(hasOptVisual || row.optionBlocks ? { optionBlocks } : {}),
      ...(rationaleBlocks.some(b => b.type !== 'text') ? { rationaleBlocks } : {}),
      ...(optIds.length ? { optionIds: optIds } : {}),
      ...(assets.size > 0 ? { assets: [...assets] } : {}),
    };

    questions.push(q);
  }

  return {
    ok: true,
    questions,
    textForEditor: toQuestionText(questions),
    importedAssetCount,
    warnings,
  };
}

/* ─────────────────────────── HTML Extraction vs Visual Embed ─────────────────────────── */

export interface HtmlExtractionPreview {
  sourceName: string;
  extractedText: string;
  questions: QuizQuestion[];
  warnings: string[];
  visualHtmlBlock: string;
  sanitizedHtmlForEmbed: string;
  hasScriptsStripped: boolean;
  missingLocalRefs: MissingLocalRef[];
}

function serializeHtmlNodeAsMcqTokens(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.textContent || '');
      return;
    }
    if (node.nodeType !== 1) return;
    const elem = node as Element;
    const tag = elem.tagName.toLowerCase();
    if (tag === 'img') {
      const src = (elem.getAttribute('src') || '').trim();
      if (src) parts.push(`\n[IMG: ${src}]\n`);
      return;
    }
    if (tag === 'svg') {
      const raw = elem.outerHTML || '';
      if (raw) parts.push(`\n\`\`\`svg\n${raw}\n\`\`\`\n`);
      return;
    }
    if (tag === 'br') {
      parts.push('\n');
      return;
    }
    const isBlock = /^(?:p|div|li|tr|h[1-6]|section|article|blockquote|pre)$/i.test(tag);
    if (isBlock) parts.push('\n');
    for (const child of Array.from(elem.childNodes)) walk(child);
    if (isBlock) parts.push('\n');
  };
  walk(el);
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Inspect an uploaded `.html` / `.htm` file and produce:
 *  1) `questions` + `extractedText` + explicit `warnings` for "Extract as Native MCQs" preview
 *  2) `visualHtmlBlock` (` ```html-visual ... ``` `) for "Embed as Visual Diagram"
 */
export function inspectHtmlImport(rawHtml: string, sourceName = 'snippet.html'): HtmlExtractionPreview {
  const warnings: string[] = [];
  const embedRes = sanitizeHtmlVisual(rawHtml, { allowScripts: false });
  const sanitizedHtml = embedRes.ok && embedRes.html
    ? embedRes.html
    : (!embedRes.ok && embedRes.error?.includes('unavailable') ? rawHtml.trim() : '');
  const visualHtmlBlock = sanitizedHtml ? `\`\`\`html-visual\n${sanitizedHtml}\n\`\`\`` : '';

  const DOMParserCtor = getDOMParserCtor();
  if (!DOMParserCtor) {
    return {
      sourceName,
      extractedText: '',
      questions: [],
      warnings: ['HTML DOM parser unavailable; you can still embed this document as an HTML visual diagram.'],
      visualHtmlBlock,
      sanitizedHtmlForEmbed: sanitizedHtml,
      hasScriptsStripped: embedRes.strippedDangerous,
      missingLocalRefs: [],
    };
  }

  const doc = new DOMParserCtor().parseFromString(rawHtml, 'text/html');
  // 1) Look for explicit question containers (.question, .mcq, .quiz-question, [data-question], article)
  const containers = Array.from(doc.body.querySelectorAll('.question, .mcq, .quiz-question, [data-question], article.question-item'));
  const candidateChunks: string[] = [];

  if (containers.length > 0) {
    containers.forEach((box, idx) => {
      const txt = serializeHtmlNodeAsMcqTokens(box);
      if (!txt) return;
      if (/^Q\d+\s*\([EMH]\)\./m.test(txt)) {
        candidateChunks.push(txt);
      } else {
        // Normalize simple structured containers if they have (a)-(d) + Answer
        const normalized = txt.replace(/^\d+[.)]\s+/, '');
        candidateChunks.push(`Q${idx + 1}(M). ${normalized}`);
      }
    });
  } else {
    // 2) Fallback: flatten document text preserving <img> and <svg> tokens and run native parser
    const flat = serializeHtmlNodeAsMcqTokens(doc.body);
    if (flat) candidateChunks.push(flat);
  }

  const joined = candidateChunks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  const parsed = parseQuestions(joined);

  if (parsed.issues.length > 0) {
    parsed.issues.slice(0, 6).forEach(iss => warnings.push(`${iss.label}: ${iss.reason}`));
    if (parsed.issues.length > 6) warnings.push(`+${parsed.issues.length - 6} more structural issue(s).`);
  }
  if (parsed.questions.length === 0) {
    warnings.push('No standard MCQ structure (question, options (a)–(d), Answer, Rationale) was confidently matched. Consider "Embed as Visual Diagram".');
  }
  if (embedRes.strippedDangerous) {
    warnings.push('Active scripts or event handlers in the HTML file were stripped for safety.');
  }

  return {
    sourceName,
    extractedText: parsed.questions.length > 0 ? toQuestionText(parsed.questions) : joined,
    questions: parsed.questions,
    warnings,
    visualHtmlBlock,
    sanitizedHtmlForEmbed: sanitizedHtml,
    hasScriptsStripped: embedRes.strippedDangerous,
    missingLocalRefs: [],
  };
}

/* ─────────────────────────── Unified Multi-File Batch Processor ─────────────────────────── */

export interface BatchUploadOutcome {
  /** Text fragments/quizzes to insert or append into editor */
  textSnippets: string[];
  /** Uploaded images that were NOT already consumed by healing an HTML/MD/TXT in the same batch */
  standaloneAssetTags: string[];
  /** Extracted HTML files requiring user choice (Extract MCQs vs Embed Visual Diagram) */
  htmlPreviews: HtmlExtractionPreview[];
  /** Relative local image refs referenced in TXT/MD/HTML that were missing from the batch */
  missingRefs: MissingLocalRef[];
  /** Summary of stored assets (deduplicated/compressed/sanitized) */
  storedAssets: McqAssetRecord[];
  /** Relative refs automatically healed to local://asset_* */
  healedCount: number;
  /** Per-file readable errors */
  errors: string[];
  /** Parsed questions directly imported from valid JSON files */
  jsonQuestions: QuizQuestion[];
}

export async function processBatchUploadFiles(files: readonly File[]): Promise<BatchUploadOutcome> {
  const imageFiles: File[] = [];
  const docFiles: File[] = [];
  const errors: string[] = [];

  for (const f of files) {
    if (IMAGE_EXT_RE.test(f.name) || f.type.startsWith('image/')) imageFiles.push(f);
    else if (DOC_EXT_RE.test(f.name) || f.type.startsWith('text/') || f.type === 'application/json') docFiles.push(f);
    else errors.push(`Unsupported file type "${f.name}". Allowed: ${ACCEPTED_UPLOAD_EXTENSIONS.join(', ')}`);
  }

  // 1) Process & store all image/SVG files first so filenames are available to heal docs in the same batch
  const storedAssets: McqAssetRecord[] = [];
  const byBasename = new Map<string, McqAssetRecord>();
  const usedIds = new Set<string>();

  for (const img of imageFiles) {
    try {
      const rec = await AssetStorageService.storeProcessedImage(img, img.name);
      storedAssets.push(rec);
      byBasename.set(basenameLower(img.name), rec);
    } catch (e) {
      errors.push(`${img.name}: ${e instanceof Error ? e.message : 'could not process image'}`);
    }
  }

  // 2) Process HTML, TXT, MD, JSON documents
  const textSnippets: string[] = [];
  const htmlPreviews: HtmlExtractionPreview[] = [];
  const missingRefs: MissingLocalRef[] = [];
  const jsonQuestions: QuizQuestion[] = [];
  let healedCount = 0;

  for (const doc of docFiles) {
    let raw = '';
    try {
      raw = await doc.text();
    } catch {
      errors.push(`${doc.name}: failed to read file`);
      continue;
    }

    const lowerName = doc.name.toLowerCase();
    if (lowerName.endsWith('.json')) {
      // Also clean any oversized base64 inside JSON string safely? Usually JSON exports contain clean assets,
      // wait: check plain Base64 image URLs only when valid JSON fails or after parsing; avoid breaking JSON escaping!
      const jsonRes = await parseJsonQuizImport(raw);
      if (!jsonRes.ok) {
        errors.push(`${doc.name}: ${jsonRes.error}`);
      } else {
        const healedJsonText = healRelativeImageReferences(jsonRes.textForEditor, byBasename, doc.name);
        healedCount += healedJsonText.healedCount;
        missingRefs.push(...healedJsonText.missingRefs);
        for (const id of healedJsonText.usedAssetIds) usedIds.add(id);
        textSnippets.push(healedJsonText.text);
        jsonQuestions.push(...jsonRes.questions);
        if (jsonRes.warnings.length > 0) {
          errors.push(...jsonRes.warnings.map(w => `${doc.name}: ${w}`));
        }
      }
      continue;
    }

    // Clean oversized Base64 images before putting text/html into editor
    const cleanedB64 = await AssetStorageService.cleanupBase64InText(raw, {
      asImgTag: !lowerName.endsWith('.html') && !lowerName.endsWith('.htm'),
    });
    for (const a of cleanedB64.assets) usedIds.add(a.id);

    const healed = healRelativeImageReferences(cleanedB64.text, byBasename, doc.name);
    healedCount += healed.healedCount;
    missingRefs.push(...healed.missingRefs);
    for (const id of healed.usedAssetIds) usedIds.add(id);

    if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
      const preview = inspectHtmlImport(healed.text, doc.name);
      preview.missingLocalRefs = healed.missingRefs;
      if (!preview.sanitizedHtmlForEmbed && preview.questions.length === 0) {
        errors.push(`${doc.name}: HTML file contained no safe visual markup or extractable MCQs.`);
      } else {
        htmlPreviews.push(preview);
      }
    } else {
      // .txt or .md
      if (healed.text.trim()) textSnippets.push(healed.text.trim());
    }
  }

  // 3) Any uploaded image that wasn't consumed by healing a doc becomes an inline [IMG: local://...] snippet
  const standaloneAssetTags = storedAssets
    .filter(a => !usedIds.has(a.id))
    .map(a => `[IMG: ${a.ref}]`);

  return {
    textSnippets,
    standaloneAssetTags,
    htmlPreviews,
    missingRefs,
    storedAssets,
    healedCount,
    errors,
    jsonQuestions,
  };
}

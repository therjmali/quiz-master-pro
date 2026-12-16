/**
 * Canonical Internal JSON Schema for RJ QUIZ PRO (Unified v2 Engine).
 * Text / Markdown / HTML / JSON files are import formats; `QuestionItem` is the
 * strongly-typed runtime schema with lossless bidirectional conversion to/from `QuizQuestion`.
 */
import type { BookImagePlaceholder, QuestionKind, QuizQuestion, VisualContentBlock } from '../types/quiz';
import { KIND_META } from './kinds';
import { correctOptionsOf, matchPairs, sequenceOf } from './answers';

export type QuestionType =
  | 'SINGLE_CORRECT'
  | 'MULTIPLE_CORRECT'
  | 'TRUE_FALSE'
  | 'ASSERTION_REASON'
  | 'STATEMENT_BASED'
  | 'MATCH_FOLLOWING'
  | 'SEQUENCE'
  | 'CASE_BASED'
  | 'IMAGE_BASED'
  | 'FILL_BLANK_MCQ'
  | 'NEGATIVE_MCQ'
  | 'NUMERICAL_MCQ'
  | 'CLINICAL_PRIORITY'
  | 'MATRIX'
  | 'EXTENDED_MATCHING';

export interface VisualAsset {
  id: string;
  kind: 'image' | 'svg' | 'html_visual' | 'placeholder';
  src: string;
  caption?: string;
  placeholderLabel?: string;
}

export interface QuestionItem {
  id: string;
  number: number;
  difficulty: 'E' | 'M' | 'H';
  type: QuestionType;
  caseGroup?: {
    caseId: string;
    title: string;
    scenarioText: string;
    visuals?: VisualAsset[];
  };
  stem: string;
  stemVisuals: VisualAsset[];
  assertion?: string;
  reason?: string;
  statements?: { index: string; text: string }[];
  matchColumns?: {
    colA: { id: string; text: string }[];
    colB: { id: string; text: string }[];
  };
  sequenceItems?: { id: string; text: string }[];
  matrixSpec?: {
    rows: string[];
    cols: string[];
    correctCells: Record<string, string[]>;
  };
  emqTheme?: {
    themeId: string;
    title: string;
    sharedOptions: { key: string; text: string }[];
  };
  options: { key: string; text: string; visuals: VisualAsset[] }[];
  correctAnswer: {
    keys?: string[];
    pairs?: Record<string, string>;
    sequence?: string[];
    numeric?: { value: number; tolerance: number; unit?: string };
    matrixCells?: Record<string, string[]>;
  };
  rationale: {
    points: string[];
    visuals: VisualAsset[];
  };
  rawSource?: string;
}

const KIND_TO_TYPE: Record<QuestionKind, QuestionType> = Object.fromEntries(
  (Object.keys(KIND_META) as QuestionKind[]).map(k => [k, KIND_META[k].id as QuestionType]),
) as Record<QuestionKind, QuestionType>;

const TYPE_TO_KIND: Record<QuestionType, QuestionKind> = Object.fromEntries(
  (Object.keys(KIND_META) as QuestionKind[]).map(k => [KIND_META[k].id, k]),
) as Record<QuestionType, QuestionKind>;

function blocksToVisualAssets(blocks?: readonly VisualContentBlock[], prefix = 'vis'): VisualAsset[] {
  if (!blocks?.length) return [];
  const out: VisualAsset[] = [];
  blocks.forEach((b, i) => {
    if (b.type === 'image') {
      out.push({ id: b.assetId || `${prefix}_img_${i}`, kind: 'image', src: b.src, ...(b.alt ? { caption: b.alt } : {}) });
    } else if (b.type === 'svg') {
      out.push({ id: b.assetId || `${prefix}_svg_${i}`, kind: 'svg', src: b.svg });
    } else if (b.type === 'html') {
      out.push({ id: b.assetId || `${prefix}_html_${i}`, kind: 'html_visual', src: b.html });
    } else if (b.type === 'placeholder') {
      out.push({
        id: b.placeholder.id,
        kind: 'placeholder',
        src: b.placeholder.raw,
        placeholderLabel: `#${b.placeholder.index}${b.placeholder.page ? ` Page ${b.placeholder.page}` : ''} - ${b.placeholder.description}`,
      });
    }
  });
  return out;
}

function visualAssetsToBlocks(text: string | undefined, visuals: readonly VisualAsset[] | undefined): VisualContentBlock[] {
  const blocks: VisualContentBlock[] = [];
  if (text?.trim()) blocks.push({ type: 'text', text: text.trim() });
  for (const v of visuals ?? []) {
    if (v.kind === 'image') blocks.push({ type: 'image', src: v.src, ...(v.caption ? { alt: v.caption } : {}), ...(v.id.startsWith('asset_') ? { assetId: v.id } : {}) });
    else if (v.kind === 'svg') blocks.push({ type: 'svg', svg: v.src });
    else if (v.kind === 'html_visual') blocks.push({ type: 'html', html: v.src, interactive: false });
    else if (v.kind === 'placeholder') {
      const ph: BookImagePlaceholder = {
        id: v.id,
        index: 1,
        description: v.placeholderLabel || v.src,
        raw: v.src,
      };
      blocks.push({ type: 'placeholder', placeholder: ph });
    }
  }
  return blocks;
}

export function diffCode(d?: QuizQuestion['difficulty']): 'E' | 'M' | 'H' {
  if (d === 'easy') return 'E';
  if (d === 'hard') return 'H';
  return 'M';
}

export function diffFromCode(d?: 'E' | 'M' | 'H' | QuizQuestion['difficulty']): QuizQuestion['difficulty'] {
  if (d === 'E' || d === 'easy') return 'easy';
  if (d === 'H' || d === 'hard') return 'hard';
  return 'medium';
}

export function toCanonicalQuestionItem(q: QuizQuestion, idx = 0): QuestionItem {
  const kind: QuestionKind = q.kind ?? 'single';
  const type = KIND_TO_TYPE[kind] ?? 'SINGLE_CORRECT';
  const letters = 'abcdefghijklmnopqrstuvwxyz';

  const stemVisuals = blocksToVisualAssets(q.promptBlocks, `q${idx + 1}`);
  if (q.imageUrl && !stemVisuals.some(v => v.src === q.imageUrl)) {
    stemVisuals.unshift({ id: `q${idx + 1}_img`, kind: 'image', src: q.imageUrl });
  }
  if (q.imageRef && !stemVisuals.some(v => v.kind === 'placeholder')) {
    stemVisuals.push({ id: q.imageRef, kind: 'placeholder', src: q.imageRef, placeholderLabel: q.imageRef });
  }

  const options = (q.options || []).map((optText, oi) => ({
    key: q.optionIds?.[oi] || letters[oi] || String(oi + 1),
    text: optText,
    visuals: blocksToVisualAssets(q.optionBlocks?.[oi], `q${idx + 1}_opt${oi}`),
  }));

  const correctAnswer: QuestionItem['correctAnswer'] = {};
  if (q.matrixSpec) {
    correctAnswer.matrixCells = q.matrixSpec.correctCells;
  } else if (q.numericSpec) {
    correctAnswer.numeric = { ...q.numericSpec };
  } else if (q.directAnswerMode && kind === 'match') {
    const p = matchPairs(q.correctAnswer);
    if (p) correctAnswer.pairs = Object.fromEntries(p.entries());
  } else if (q.directAnswerMode && kind === 'sequence') {
    const s = sequenceOf(q.correctAnswer);
    if (s) correctAnswer.sequence = s.map(String);
  } else if (kind === 'multiple') {
    const set = correctOptionsOf(q);
    correctAnswer.keys = set
      .map(ans => options.findIndex(o => o.text.trim() === ans.trim()))
      .filter(i => i >= 0)
      .map(i => options[i].key);
  } else {
    const ci = options.findIndex(o => o.text.trim() === q.correctAnswer.trim());
    if (ci >= 0) correctAnswer.keys = [options[ci].key];
  }

  const points = q.rationaleBullets?.length
    ? q.rationaleBullets
    : (q.rationale || '').split('\n').map(s => s.trim()).filter(Boolean);

  return {
    id: `q_${(q.originalIndex ?? idx) + 1}`,
    number: (q.originalIndex ?? idx) + 1,
    difficulty: diffCode(q.difficulty),
    type,
    ...(q.caseId && (q.passage !== undefined || q.passageBlocks?.length)
      ? {
          caseGroup: {
            caseId: q.caseId,
            title: q.caseTitle || 'Clinical Scenario',
            scenarioText: q.passage || '',
            visuals: blocksToVisualAssets(q.passageBlocks, `case_${q.caseId}`),
          },
        }
      : {}),
    stem: q.parts?.lead?.join('\n') || q.question,
    stemVisuals,
    ...(q.parts?.assertion !== undefined ? { assertion: q.parts.assertion } : {}),
    ...(q.parts?.reason !== undefined ? { reason: q.parts.reason } : {}),
    ...(q.parts?.statements ? { statements: q.parts.statements.map((t, i) => ({ index: String(i + 1), text: t })) } : {}),
    ...(q.parts?.columnA && q.parts?.columnB
      ? {
          matchColumns: {
            colA: q.parts.columnA.map((t, i) => ({ id: String(i + 1), text: t })),
            colB: q.parts.columnB.map((t, i) => ({ id: String.fromCharCode(65 + i), text: t })),
          },
        }
      : {}),
    ...(q.parts?.items ? { sequenceItems: q.parts.items.map((t, i) => ({ id: String(i + 1), text: t })) } : {}),
    ...(q.matrixSpec ? { matrixSpec: q.matrixSpec } : {}),
    ...(kind === 'emq' && q.caseId
      ? {
          emqTheme: {
            themeId: q.caseId,
            title: q.caseTitle || 'Extended Matching',
            sharedOptions: options.map(o => ({ key: o.key, text: o.text })),
          },
        }
      : {}),
    options,
    correctAnswer,
    rationale: {
      points,
      visuals: blocksToVisualAssets(q.rationaleBlocks, `q${idx + 1}_rat`),
    },
  };
}

export function fromCanonicalQuestionItem(item: QuestionItem): QuizQuestion {
  const kind = TYPE_TO_KIND[item.type] ?? 'single';
  const options = item.options.map(o => o.text);
  const optionIds = item.options.map(o => o.key);

  let correctAnswer = '';
  let correctSet: string[] | undefined;
  let directAnswerMode = false;

  if (item.correctAnswer.matrixCells && item.matrixSpec) {
    directAnswerMode = true;
    correctAnswer = Object.entries(item.correctAnswer.matrixCells)
      .map(([rowId, cols]) => `${rowId}:${cols.join(',')}`)
      .join(' | ');
  } else if (item.correctAnswer.numeric) {
    directAnswerMode = true;
    const { value, tolerance, unit } = item.correctAnswer.numeric;
    correctAnswer = `${value}${unit ? ` ${unit}` : ''}${tolerance > 0 ? ` (±${tolerance})` : ''}`;
  } else if (item.correctAnswer.pairs && options.length === 0) {
    directAnswerMode = true;
    correctAnswer = Object.entries(item.correctAnswer.pairs).map(([k, v]) => `${k}-${v}`).join(', ');
  } else if (item.correctAnswer.sequence && options.length === 0) {
    directAnswerMode = true;
    correctAnswer = item.correctAnswer.sequence.join(', ');
  } else if (kind === 'multiple' && item.correctAnswer.keys?.length) {
    const picked = item.correctAnswer.keys
      .map(k => item.options.find(o => o.key === k)?.text)
      .filter((t): t is string => Boolean(t));
    correctSet = picked;
    correctAnswer = picked.join(' ‖ ');
  } else if (item.correctAnswer.keys?.length) {
    const found = item.options.find(o => o.key === item.correctAnswer.keys![0]);
    correctAnswer = found?.text ?? options[0] ?? '';
  }

  const promptBlocks = visualAssetsToBlocks(item.stem, item.stemVisuals);
  const optionBlocks = item.options.some(o => o.visuals.length > 0)
    ? item.options.map(o => visualAssetsToBlocks(o.text, o.visuals))
    : undefined;
  const rationaleBlocks = item.rationale.visuals.length > 0
    ? visualAssetsToBlocks(item.rationale.points.join('\n'), item.rationale.visuals)
    : undefined;

  const firstImg = item.stemVisuals.find(v => v.kind === 'image')?.src;

  const q: QuizQuestion = {
    question: item.stem,
    options,
    correctAnswer,
    difficulty: diffFromCode(item.difficulty),
    rationale: item.rationale.points.join('\n'),
    ...(item.rationale.points.length ? { rationaleBullets: item.rationale.points } : {}),
    ...(kind !== 'single' ? { kind } : {}),
    ...(correctSet ? { correctSet } : {}),
    ...(directAnswerMode ? { directAnswerMode: true } : {}),
    ...(item.matrixSpec ? { matrixSpec: item.matrixSpec } : {}),
    ...(item.correctAnswer.numeric ? { numericSpec: item.correctAnswer.numeric } : {}),
    ...(item.caseGroup
      ? {
          caseId: item.caseGroup.caseId,
          caseTitle: item.caseGroup.title,
          passage: item.caseGroup.scenarioText,
        }
      : {}),
    ...(firstImg && item.stemVisuals.length === 1 ? { imageUrl: firstImg } : {}),
    ...(promptBlocks.some(b => b.type !== 'text') ? { promptBlocks } : {}),
    ...(optionBlocks ? { optionBlocks } : {}),
    ...(rationaleBlocks ? { rationaleBlocks } : {}),
    ...(optionIds.length ? { optionIds } : {}),
  };

  if (item.assertion !== undefined && item.reason !== undefined) {
    q.parts = { raw: item.stem, lead: [], assertion: item.assertion, reason: item.reason };
  } else if (item.statements) {
    q.parts = { raw: item.stem, lead: [item.stem], statements: item.statements.map(s => s.text) };
  } else if (item.matchColumns) {
    q.parts = {
      raw: item.stem,
      lead: [item.stem],
      columnA: item.matchColumns.colA.map(c => c.text),
      columnB: item.matchColumns.colB.map(c => c.text),
    };
  } else if (item.sequenceItems) {
    q.parts = { raw: item.stem, lead: [item.stem], items: item.sequenceItems.map(s => s.text) };
  }

  return q;
}

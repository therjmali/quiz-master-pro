import type { QuestionKind } from '../types/quiz';

/**
 * The question kinds the engine knows. `id` is what a user writes after "Type -" in the text format.
 * `phase` is the rollout order recommended for the app (1 = core, 2 = structured, 3 = advanced).
 */
export interface KindMeta { id: string; label: string; emoji: string; phase: 1 | 2 | 3 }

export const KIND_META: Record<QuestionKind, KindMeta> = {
  single:           { id: 'SINGLE_CORRECT',    label: 'Single answer',        emoji: '🔘', phase: 1 },
  multiple:         { id: 'MULTIPLE_CORRECT',  label: 'Multiple answers',     emoji: '☑️', phase: 1 },
  true_false:       { id: 'TRUE_FALSE',        label: 'True / False',         emoji: '⚖️', phase: 1 },
  assertion_reason: { id: 'ASSERTION_REASON',  label: 'Assertion & Reason',   emoji: '🧩', phase: 1 },
  statement:        { id: 'STATEMENT_BASED',   label: 'Statements',           emoji: '📝', phase: 1 },
  negative:         { id: 'NEGATIVE_MCQ',      label: 'NOT / EXCEPT',         emoji: '🚫', phase: 1 },
  match:            { id: 'MATCH_FOLLOWING',   label: 'Match the following',  emoji: '🔗', phase: 2 },
  sequence:         { id: 'SEQUENCE',          label: 'Sequence',             emoji: '🔢', phase: 2 },
  case:             { id: 'CASE_BASED',        label: 'Case based',           emoji: '🏥', phase: 2 },
  image:            { id: 'IMAGE_BASED',       label: 'Image based',          emoji: '🖼️', phase: 2 },
  clinical:         { id: 'CLINICAL_PRIORITY', label: 'Clinical priority',    emoji: '🚑', phase: 2 },
  fill_blank:       { id: 'FILL_BLANK_MCQ',    label: 'Fill in the blank',    emoji: '✏️', phase: 2 },
  numerical:        { id: 'NUMERICAL_MCQ',     label: 'Numerical',            emoji: '🧮', phase: 3 },
  matrix:           { id: 'MATRIX',            label: 'Two-column matrix',    emoji: '▦', phase: 3 },
  emq:              { id: 'EXTENDED_MATCHING', label: 'Extended matching',    emoji: '🧬', phase: 3 },
};

export const ALL_KINDS = Object.keys(KIND_META) as QuestionKind[];

const ALIASES: Record<string, QuestionKind> = {
  SINGLE_CORRECT: 'single', SINGLE: 'single', MCQ: 'single', SINGLE_ANSWER: 'single',
  MULTIPLE_CORRECT: 'multiple', MULTIPLE: 'multiple', MULTI: 'multiple', MULTIPLE_ANSWER: 'multiple', MULTIPLE_ANSWERS: 'multiple',
  TRUE_FALSE: 'true_false', TRUEFALSE: 'true_false', TF: 'true_false', TRUE_OR_FALSE: 'true_false',
  ASSERTION_REASON: 'assertion_reason', ASSERTION_AND_REASON: 'assertion_reason', ASSERTION: 'assertion_reason', AR: 'assertion_reason',
  STATEMENT_BASED: 'statement', STATEMENT: 'statement', STATEMENTS: 'statement',
  MATCH_FOLLOWING: 'match', MATCH_THE_FOLLOWING: 'match', MATCH: 'match', MATCHING: 'match',
  SEQUENCE: 'sequence', ARRANGE: 'sequence', ARRANGE_IN_ORDER: 'sequence', ORDER: 'sequence',
  CASE_BASED: 'case', CASE: 'case',
  IMAGE_BASED: 'image', IMAGE: 'image',
  FILL_BLANK_MCQ: 'fill_blank', FILL_BLANK: 'fill_blank', FILL_IN_THE_BLANK: 'fill_blank', FILL_IN_THE_BLANKS: 'fill_blank',
  NEGATIVE_MCQ: 'negative', NEGATIVE: 'negative',
  NUMERICAL_MCQ: 'numerical', NUMERICAL: 'numerical',
  CLINICAL_PRIORITY: 'clinical', CLINICAL_SITUATION: 'clinical', CLINICAL: 'clinical',
  MATRIX: 'matrix', TWO_COLUMN: 'matrix',
  EXTENDED_MATCHING: 'emq', EMQ: 'emq', EXTENDED_MATCHING_QUESTION: 'emq',
};

/** "Multiple correct", "multiple-correct" and "MULTIPLE_CORRECT" all mean the same kind. */
export function kindFromType(raw: string): QuestionKind | null {
  const key = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return ALIASES[key] ?? null;
}

/** For the "unknown type" message. */
export const KIND_IDS = ALL_KINDS.map(k => KIND_META[k].id);

/**
 * Kinds whose options must keep the order they were written in: the options of these refer to the
 * numbered statements, pairs or items of the question ("1 and 3 only", "1-B, 2-D"), or read as a fixed
 * scale (A & R, True/False), so shuffling them would make the question wrong.
 */
export const FIXED_ORDER_KINDS: ReadonlySet<QuestionKind> = new Set<QuestionKind>(['true_false', 'assertion_reason', 'statement', 'match', 'matrix', 'sequence']);

export const kindOf = (q: { kind?: QuestionKind } | null | undefined): QuestionKind => q?.kind ?? 'single';

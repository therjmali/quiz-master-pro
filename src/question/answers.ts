/**
 * Answers and marks for every kind of question.
 *
 * A question keeps `correctAnswer` as a string. For a MULTIPLE question that string is the canonical join of
 * the correct options (in the order the options were written, joined by SET_SEP), and a student's answer is
 * built the same way. Because of that, every place in the app that checks `answer === correctAnswer` stays
 * right for exact answers without knowing about multiple answers; only partial marks need this module.
 */
import type { QuizQuestion } from '../types/quiz';
import { FIXED_ORDER_KINDS } from './kinds';

/** Between the options of a multiple answer. A double bar never appears in real option text. */
export const SET_SEP = ' ‖ ';

/** The canonical string for a set of picked options: unique, in the order of `options`. */
export function encodeSet(options: readonly string[], picked: readonly string[]): string {
  const want = new Set(picked.map(p => p.trim()));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of options) {
    const t = o.trim();
    if (want.has(t) && !seen.has(t)) { seen.add(t); out.push(t); }
  }
  return out.join(SET_SEP);
}

export function decodeSet(answer: string | null | undefined): string[] {
  if (answer === null || answer === undefined || answer === '') return [];
  return String(answer).split(SET_SEP).map(s => s.trim()).filter(Boolean);
}

export const isMultiple = (q: Pick<QuizQuestion, 'kind'> | null | undefined): boolean => q?.kind === 'multiple';

/** All options that are correct (one for most kinds, several for `multiple` or when a dispute accepted more than one key). */
export function correctOptionsOf(q: Pick<QuizQuestion, 'kind' | 'correctAnswer' | 'correctAnswers' | 'correctSet'>): string[] {
  if (q.kind === 'multiple') return (q.correctSet && q.correctSet.length ? q.correctSet : decodeSet(q.correctAnswer)).map(s => s.trim());
  const base = [q.correctAnswer, ...(q.correctAnswers ?? [])].filter(Boolean).map(s => s.trim());
  return [...new Set(base)];
}

const same = (a: string, b: string): boolean => a.trim() === b.trim();
const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const x = new Set(a.map(s => s.trim())); const y = new Set(b.map(s => s.trim()));
  return x.size === y.size && [...x].every(v => y.has(v));
};

export const isAnswered = (ua: string | null | undefined): ua is string => ua !== null && ua !== undefined && ua !== '';

/** Parse `"1: A,C | 2: B"` or `'{"1":["A","C"],"2":["B"]}'` into `{ "1": ["A","C"], "2": ["B"] }`. */
export function parseMatrixCells(raw: string | null | undefined): Record<string, string[]> | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (s.startsWith('{')) {
    try {
      const obj = JSON.parse(s) as Record<string, unknown>;
      const out: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (Array.isArray(v)) out[String(k).trim()] = v.map(x => String(x).trim().toUpperCase()).filter(Boolean).sort();
      }
      return Object.keys(out).length ? out : null;
    } catch { return null; }
  }
  const out: Record<string, string[]> = {};
  const chunks = s.split(/[|;\n]+/);
  for (const ch of chunks) {
    const m = ch.trim().match(/^(\d+)\s*[:\-–—=]+\s*(.+)$/);
    if (!m) continue;
    const rawCols = m[2].split(/[,&\s]+/).map(c => c.replace(/[()]/g, '').trim()).filter(Boolean);
    if (!rawCols.length || rawCols.some(c => !/^[A-Za-z]$/.test(c))) return null;
    const cols = rawCols.map(c => c.toUpperCase());
    out[m[1]] = [...new Set(cols)].sort();
  }
  return Object.keys(out).length ? out : null;
}

export function formatMatrixCells(cells: Readonly<Record<string, string[]>>): string {
  return Object.keys(cells)
    .sort((a, b) => Number(a) - Number(b))
    .map(k => `${k}:${[...cells[k]].sort().join(',')}`)
    .filter(part => !part.endsWith(':'))
    .join(' | ');
}

export function parseNumericInput(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const m = String(raw).trim().replace(/,/g, '').match(/[-+]?\d+(?:\.\d+)?/);
  if (!m) return null;
  const v = Number(m[0]);
  return Number.isFinite(v) ? v : null;
}

/** Is this answer exactly right? (Same rule the whole app used before, plus multi/matrix/numeric support.) */
export function isAnswerCorrect(q: QuizQuestion, ua: string | null | undefined): boolean {
  if (!isAnswered(ua)) return false;
  if (q.kind === 'multiple') return sameSet(decodeSet(ua), correctOptionsOf(q));
  if (q.matrixSpec) {
    const got = parseMatrixCells(ua);
    if (!got) return false;
    const target = q.matrixSpec.correctCells;
    const tKeys = Object.keys(target);
    const gKeys = Object.keys(got).filter(k => (got[k]?.length ?? 0) > 0);
    if (tKeys.length !== gKeys.length) return false;
    return tKeys.every(k => sameSet(got[k] || [], target[k] || []));
  }
  if (q.numericSpec && q.directAnswerMode) {
    const v = parseNumericInput(ua);
    return v !== null && Math.abs(v - q.numericSpec.value) <= q.numericSpec.tolerance + 1e-9;
  }
  if (q.directAnswerMode && q.kind === 'match') {
    const key = matchPairs(q.correctAnswer); const got = matchPairs(ua);
    if (!key || !got || got.size !== key.size) return false;
    return [...key.entries()].every(([k, v]) => got.get(k) === v);
  }
  if (q.directAnswerMode && q.kind === 'sequence') {
    const key = sequenceOf(q.correctAnswer); const got = sequenceOf(ua);
    return !!key && !!got && key.length === got.length && key.every((v, i) => got[i] === v);
  }
  return same(ua, q.correctAnswer) || !!q.correctAnswers?.some(c => same(ua, c));
}

/* ---------- pairs and sequences written inside an option ("1-B, 2-D" / "2, 5, 1, 4, 3") ---------- */

/** "1-B, 2-D, 3-A" (or "B-1 ...") -> Map("1" -> "B"). null when the text is not a list of pairs. */
export function matchPairs(text: string): Map<string, string> | null {
  const out = new Map<string, string>();
  const re = /(\d+)\s*[-–—:=→>.)]+\s*\(?([A-Za-z])\)?|\(?([A-Za-z])\)?\s*[-–—:=→>.)]+\s*(\d+)/g;
  let m: RegExpExecArray | null;
  let any = false;
  while ((m = re.exec(text))) {
    any = true;
    const num = m[1] ?? m[4]; const letter = (m[2] ?? m[3]).toUpperCase();
    if (out.has(num)) return null;                      // the same item matched twice
    out.set(num, letter);
  }
  return any ? out : null;
}

/** "2, 5, 1, 4, 3" / "2-5-1-4-3" / "2 → 5 → 1" -> [2,5,1,4,3]. null when there are no numbers. */
export function sequenceOf(text: string): number[] | null {
  const nums = (text.match(/\d+/g) || []).map(Number);
  return nums.length ? nums : null;
}

/* ---------- marks ---------- */

export interface QuestionMarks {
  status: 'correct' | 'wrong' | 'skipped';
  /** share of the full marks earned: 1 correct, 0 wrong/skipped, between when part marks apply */
  fraction: number;
  /** true when a wrong answer should lose the negative marks (a part-correct answer does not) */
  penalize: boolean;
}

/**
 * Marks for one answer.
 *  - exactly right            -> full marks
 *  - not answered             -> nothing
 *  - wrong                    -> nothing, and negative marking applies
 *  - with `partial` switched on, and only for kinds that can be partly right:
 *      multiple   picked no wrong option -> share of the correct options found (a wrong pick scores 0 and is penalised)
 *      match      share of pairs that are right
 *      sequence   share of positions that are right
 *    A part-correct answer keeps the status "wrong" (it is not right) but earns part marks and no penalty.
 */
export function questionMarks(q: QuizQuestion, ua: string | null | undefined, partial = false): QuestionMarks {
  if (!isAnswered(ua)) return { status: 'skipped', fraction: 0, penalize: false };
  if (isAnswerCorrect(q, ua)) return { status: 'correct', fraction: 1, penalize: false };
  const wrong: QuestionMarks = { status: 'wrong', fraction: 0, penalize: true };
  if (!partial) return wrong;

  if (q.kind === 'multiple') {
    const key = correctOptionsOf(q).map(s => s.trim());
    const picked = decodeSet(ua);
    if (!key.length || !picked.length || picked.some(p => !key.includes(p))) return wrong;
    const f = picked.length / key.length;
    return f > 0 && f < 1 ? { status: 'wrong', fraction: f, penalize: false } : wrong;
  }
  if (q.kind === 'matrix' && q.matrixSpec) {
    const target = q.matrixSpec.correctCells;
    const got = parseMatrixCells(ua);
    if (!got) return wrong;
    let totalReq = 0; let hits = 0; let wrongPicks = 0;
    for (const [rId, cols] of Object.entries(target)) {
      totalReq += cols.length;
      for (const c of cols) if (got[rId]?.includes(c)) hits++;
    }
    for (const [rId, cols] of Object.entries(got)) {
      for (const c of cols) if (!target[rId]?.includes(c)) wrongPicks++;
    }
    if (!totalReq || hits === 0 || wrongPicks > 0) return wrong;
    const f = hits / totalReq;
    return f > 0 && f < 1 ? { status: 'wrong', fraction: f, penalize: false } : wrong;
  }
  if (q.kind === 'match' || q.kind === 'matrix') {
    const key = matchPairs(q.correctAnswer); const got = matchPairs(ua);
    if (!key || !got) return wrong;
    let hit = 0; for (const [k, v] of key) if (got.get(k) === v) hit++;
    const f = hit / key.size;
    return f > 0 && f < 1 ? { status: 'wrong', fraction: f, penalize: false } : wrong;
  }
  if (q.kind === 'sequence') {
    const key = sequenceOf(q.correctAnswer); const got = sequenceOf(ua);
    if (!key || !got || key.length !== got.length) return wrong;
    let hit = 0; key.forEach((v, i) => { if (got[i] === v) hit++; });
    const f = hit / key.length;
    return f > 0 && f < 1 ? { status: 'wrong', fraction: f, penalize: false } : wrong;
  }
  return wrong;
}

/** Part marks are only possible for these kinds (drives the settings hint). */
export const PARTIAL_KINDS = ['multiple', 'match', 'matrix', 'sequence'] as const;

/**
 * Bring a question that came from anywhere (a JSON file, the AI, an older version) into the shape the engine
 * relies on. Questions without a kind come back unchanged.
 */
export function normalizeQuestion(q: QuizQuestion): QuizQuestion {
  if (q.kind !== 'multiple') return q;
  const set = (q.correctSet && q.correctSet.length ? q.correctSet : q.correctAnswers && q.correctAnswers.length > 1 ? q.correctAnswers : decodeSet(q.correctAnswer)).map(s => s.trim());
  const canonical = encodeSet(q.options, set);
  if (canonical === q.correctAnswer && q.correctSet && sameSet(q.correctSet, set)) return q;
  const { correctAnswers: _drop, ...rest } = q;
  void _drop;
  return { ...rest, correctSet: set.filter(s => q.options.some(o => same(o, s))), correctAnswer: canonical };
}

/** Whether the options of this question may be shuffled when "shuffle options" is on. */
export const canShuffleOptions = (q: Pick<QuizQuestion, 'kind'>): boolean => !FIXED_ORDER_KINDS.has(q.kind ?? 'single');

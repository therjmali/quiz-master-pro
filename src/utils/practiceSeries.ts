/**
 * Practice from Progress: the ❌ wrong and ⏭️ skipped questions of the current scope, cut into equal quizzes.
 *
 *   attempts in scope --pool--> unique questions still wrong/skipped --split--> N parts --> N drafts, part 1 opens
 *
 * Every part is a NORMAL quiz (title, subject, settings of your app); when it is finished it lands in History like
 * any other quiz. The parts you did not open yet wait in Drafts, named after the filter and their question range,
 * e.g. "OBG · Last 7 days · Low % first · Wrong+Skip (Q 26-50)".
 *
 * All of it is pure data work (no React, no storage except `createSeriesDrafts`), so it is unit-tested.
 */
import type { QuizQuestion, QuizSettings } from '../types/quiz';
import type { AttemptItem } from './attemptStats';
import { freshSession } from './quizPrep';
import { draftIdFor, putSeriesDrafts, type Draft } from './drafts';
import { getDeviceIdentity } from '../platform/cloud/device';

export type PracticeKind = 'wrong' | 'skipped';
export type PracticeOrder = 'scope' | 'shuffle';

export const MAX_PARTS = 10;
export const MAX_TITLE = 60;

/** One question identity: its text plus its option set, so two different questions with the same stem stay apart. */
export function questionKey(q: Pick<QuizQuestion, 'question' | 'options'>): string {
  const text = String(q.question ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const opts = (q.options ?? []).map(o => String(o).replace(/\s+/g, ' ').trim().toLowerCase()).sort().join('\u241f');
  return `${text}\u241e${opts}`;
}

export interface PracticePool {
  /** the questions to practice, in scope order (or shuffled) */
  questions: QuizQuestion[];
  /** how many of them are still wrong / skipped (their latest attempt in the scope) */
  wrong: number;
  skipped: number;
  /** the same question appearing in several attempts counts once; this many repeats were merged */
  merged: number;
  /** wrong/skipped in an older attempt but answered correctly in a later one inside the scope: left out */
  corrected: number;
  /** the one subject all of them belong to; 'Mixed' when there are several; '' when unknown */
  subject: string;
}

/** Fisher-Yates on a copy; `rand` is injectable so tests are deterministic. */
export function shuffled<T>(list: readonly T[], rand: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * `items` = every question of the attempts in the scope, in scope order (see attemptStats.flattenAttempts).
 * The LATEST attempt of a question decides: wrong/skipped there -> it is practised, correct there -> already mastered.
 */
export function buildPracticePool(items: readonly AttemptItem[], kinds: readonly PracticeKind[], order: PracticeOrder = 'scope', rand: () => number = Math.random): PracticePool {
  const want = new Set<string>(kinds);
  const latest = new Map<string, AttemptItem>();
  for (const it of items) {
    const k = questionKey(it.q);
    const cur = latest.get(k);
    if (!cur || it.timestamp > cur.timestamp || (it.timestamp === cur.timestamp && it.key > cur.key)) latest.set(k, it);
  }
  const picked: AttemptItem[] = [];
  let raw = 0, corrected = 0;
  for (const it of items) {
    const isWanted = it.status !== 'correct' && want.has(it.status);
    if (isWanted) raw++;
    const win = latest.get(questionKey(it.q));
    if (win === it) { if (isWanted) picked.push(it); }
    else if (isWanted && win && win.status === 'correct') corrected++;
  }
  const seq = order === 'shuffle' ? shuffled(picked, rand) : picked;
  const subjects = [...new Set(seq.map(i => (i.subject || '').trim()).filter(Boolean))];
  return {
    questions: seq.map(i => ({ ...i.q })),
    wrong: picked.filter(i => i.status === 'wrong').length,
    skipped: picked.filter(i => i.status === 'skipped').length,
    merged: Math.max(0, raw - picked.length - corrected),
    corrected,
    subject: subjects.length === 1 ? subjects[0] : subjects.length > 1 ? 'Mixed' : '',
  };
}

/** Sizes of `parts` equal parts of `total` (they differ by at most one; the bigger ones come first). */
export function splitEqual(total: number, parts: number): number[] {
  const n = Math.max(0, Math.floor(total));
  if (n === 0) return [];
  const p = Math.max(1, Math.min(MAX_PARTS, Math.floor(parts) || 1, n));
  const base = Math.floor(n / p), extra = n % p;
  return Array.from({ length: p }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface PartPlan { part: number; parts: number; size: number; /** 1-based inclusive range inside the whole practice */ from: number; to: number }

export function planParts(total: number, parts: number): PartPlan[] {
  const sizes = splitEqual(total, parts);
  let at = 0;
  return sizes.map((size, i) => { const from = at + 1; at += size; return { part: i + 1, parts: sizes.length, size, from, to: at }; });
}

export const kindLabel = (kinds: readonly PracticeKind[]): string => (kinds.includes('wrong') && kinds.includes('skipped') ? 'Wrong+Skip' : kinds.includes('wrong') ? 'Wrong' : kinds.includes('skipped') ? 'Skipped' : 'Practice');

/**
 * "OBG · Last 7 days · Low % first · Wrong+Skip (Q 26-50)". The range and the kind always stay; when the name is too
 * long the filter words give way first (sort, then the date, then the subject is cut with an ellipsis).
 */
export function practiceTitle(scopeWords: readonly string[], kinds: readonly PracticeKind[], from: number, to: number, max: number = MAX_TITLE): string {
  const tail = ` (Q ${from}-${to})`;
  const kind = kindLabel(kinds);
  const build = (words: readonly string[]) => [...words, kind].join(' · ') + tail;
  const words = scopeWords.filter(Boolean);
  for (let keep = words.length; keep >= 1; keep--) {
    const t = build(words.slice(0, keep));
    if (t.length <= max) return t;
  }
  // even the first word alone is too long: cut it, never drop the subject entirely
  const room = max - tail.length - kind.length - 3; // " · " share
  if (words.length && room >= 3) return `${words[0].slice(0, room - 1)}… · ${kind}${tail}`;
  return `${kind}${tail}`.slice(0, max);
}

export interface SeriesInput {
  questions: readonly QuizQuestion[];
  /** how many of the pool to practise (the first N, after ordering); defaults to all */
  count?: number;
  parts: number;
  kinds: readonly PracticeKind[];
  /** the filter in words (utils/progressScope.scopeParts + the date) */
  scopeWords: readonly string[];
  subject: string;
  settings: QuizSettings;
  now?: number;
}

export interface Series { id: string; drafts: Draft[]; plan: PartPlan[] }

let counter = 0;
const newSeriesId = (now: number) => `ps${now.toString(36)}${(counter++ % 1296).toString(36)}`;

/** Builds (does not save) the drafts of a series. Questions that are the same in two parts cannot happen: the pool holds each once. */
export function buildSeries(input: SeriesInput): Series {
  const now = input.now ?? Date.now();
  const count = Math.max(0, Math.min(input.questions.length, input.count ?? input.questions.length));
  const chosen = input.questions.slice(0, count);
  const plan = planParts(chosen.length, input.parts);
  const id = newSeriesId(now);
  const dev = (() => { try { return getDeviceIdentity(); } catch { return { id: '', name: 'This device' }; } })();
  const drafts: Draft[] = plan.map(p => {
    const qs = chosen.slice(p.from - 1, p.to);
    const title = practiceTitle(input.scopeWords, input.kinds, p.from, p.to);
    const settings: QuizSettings = { ...input.settings, quizTitle: title, subject: input.subject };
    const session = freshSession(qs, settings, now - (p.part - 1));
    return {
      id: draftIdFor(session.quizData),
      title, subject: input.subject || undefined,
      total: qs.length, answered: 0, index: 0,
      savedAt: now - (p.part - 1),
      deviceId: dev.id, deviceName: dev.name,
      session,
      series: { id, part: p.part, parts: p.parts, from: p.from, to: p.to },
    };
  });
  return { id, drafts, plan };
}

/** Saves the series to Drafts and returns the saved drafts (part 1 first). */
export function createSeriesDrafts(series: Series, now: number = Date.now()): Draft[] {
  return putSeriesDrafts(series.drafts, now);
}

/**
 * Per-subject numbers for the Subject Mastery widget (and its Studio preview).
 *
 * They are computed exactly like the Progress screen does for a subject filter (main quizzes only, "all difficulties"
 * path of computeFilteredStats), so the % on the widget is the same % Progress shows after you tap the row:
 *   score % = max(0, gain - penalty) / max marks         (the big gauge)
 *   accuracy = correct / (correct + wrong)               (kept as a secondary number)
 */
import type { QuizResult } from '../types/quiz';
import { filterBySession } from '../components/SessionSelector';

export interface SubjectRow {
  name: string;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  skipped: number;
  gain: number;
  penalty: number;
  /** max(0, gain - penalty) */
  net: number;
  /** marks available (falls back to the question count when no marks were stored) */
  max: number;
  /** 0-100, same rounding as the Progress gauge */
  scorePct: number;
  /** correct / attempted, 0-100 */
  accuracy: number;
  seconds: number;
  lastTitle: string;
  lastTs: number;
}

export function computeSubjectRows(history: readonly QuizResult[], opts: { limit?: number; timeOf?: (r: QuizResult) => number } = {}): SubjectRow[] {
  const timeOf = opts.timeOf ?? ((r: QuizResult) => (Number.isFinite(r.timeTaken) ? Math.max(0, r.timeTaken) : 0));
  const map = new Map<string, SubjectRow>();
  // Progress shows main quizzes by default; so does the widget (retry practice is not part of the lifetime numbers)
  for (const r of filterBySession(history as QuizResult[], 'main')) {
    const name = (r.subject || '').trim();
    if (!name) continue;
    const cur = map.get(name) ?? { name, total: 0, attempted: 0, correct: 0, wrong: 0, skipped: 0, gain: 0, penalty: 0, net: 0, max: 0, scorePct: 0, accuracy: 0, seconds: 0, lastTitle: '', lastTs: 0 };
    cur.total += r.totalQuestions || 0;
    cur.correct += r.correct || 0;
    cur.wrong += r.wrong || 0;
    cur.skipped += r.skipped || 0;
    cur.gain += r.gain ?? 0;
    cur.penalty += r.penalty ?? 0;
    cur.max += r.maxScore || r.totalQuestions || 0;
    cur.seconds += timeOf(r);
    if (r.timestamp >= cur.lastTs) { cur.lastTs = r.timestamp; cur.lastTitle = r.quizTitle || ''; }
    map.set(name, cur);
  }
  const rows = [...map.values()].map(s => {
    const net = Math.max(0, s.gain - s.penalty);
    const eff = s.max > 0 ? s.max : s.total;
    const attempted = s.correct + s.wrong;
    return {
      ...s,
      attempted,
      net,
      max: eff,
      scorePct: eff > 0 ? Math.max(0, Math.min(100, Math.round((net / eff) * 100))) : 0,
      accuracy: attempted > 0 ? Math.round((s.correct / attempted) * 100) : 0,
    };
  });
  rows.sort((a, b) => b.total - a.total);
  return rows.slice(0, opts.limit ?? 8);
}

/** Weighted score of several subjects together (sum of net / sum of max), 0-100. Falls back to a plain average. */
export function overallScorePct(list: readonly { percent: number; scoreNet?: number; scoreMax?: number }[]): number {
  if (!list.length) return 0;
  if (list.every(x => typeof x.scoreNet === 'number' && typeof x.scoreMax === 'number')) {
    const max = list.reduce((a, x) => a + (x.scoreMax as number), 0);
    if (max > 0) return Math.max(0, Math.min(100, Math.trunc((list.reduce((a, x) => a + (x.scoreNet as number), 0) / max) * 100)));
  }
  return Math.trunc(list.reduce((a, x) => a + Math.max(0, Math.min(100, x.percent)), 0) / list.length);
}

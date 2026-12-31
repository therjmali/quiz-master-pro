import { QuestionKind, QuizQuestion, QuizResult, ScoreResult } from '../types/quiz';
import { questionMarks } from '../question/answers';
import { KIND_META, kindOf } from '../question/kinds';
import { normalizeEpochMs, toLocalDateISO } from './dateFormat';

/**
 * Derive the correct percentage from netScore and maxScore.
 * Always use this instead of trusting a stored `percentage` field,
 * which can become stale after negative marking changes or data imports.
 *
 * When `decimal` is true, returns up to 2 decimal places (e.g. 76.31).
 * When false (default), returns a rounded integer (e.g. 76).
 */
export function derivePercentage(netScore: number, maxScore: number, decimal?: boolean): number {
  if (!maxScore || maxScore <= 0) return 0;
  const raw = (netScore / maxScore) * 100;
  const clamped = Math.max(0, Math.min(100, raw));
  return decimal
    ? Math.round(clamped * 100) / 100   // 2 decimal places
    : Math.round(clamped);               // integer
}

/**
 * Format a percentage for display.
 * When `showDecimal` is true, shows up to 2 decimals (e.g. "76.31%").
 * When false, shows an integer (e.g. "76%").
 * Pass the raw ratio (netScore/maxScore) or a pre-computed percentage.
 */
export function formatPct(pct: number, showDecimal: boolean): string {
  if (showDecimal) {
    // Show up to 2 decimals, strip trailing zeros
    const fixed = pct.toFixed(2).replace(/\.?0+$/, '');
    return `${fixed}%`;
  }
  return `${Math.round(pct)}%`;
}

/** Compute a precise percentage (2 decimal places) from netScore and maxScore */
export function precisePct(netScore: number, maxScore: number): number {
  if (!maxScore || maxScore <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((netScore / maxScore) * 100) * 100) / 100));
}

/**
 * Self-heal a QuizResult by recomputing percentage from netScore/maxScore.
 * Call this when loading results from storage to fix stale percentage values.
 */
export function healResult(r: QuizResult): QuizResult {
  const net = r.netScore ?? r.score ?? 0;
  const max = r.maxScore ?? 0;
  const correctPct = derivePercentage(net, max);
  if (r.percentage !== correctPct && max > 0) {
    return { ...r, percentage: correctPct };
  }
  return r;
}

/**
 * Self-heal an array of QuizResults.
 */
export function healHistory(results: QuizResult[]): QuizResult[] {
  let changed = false;
  const healed = results.map(r => {
    const h = healResult(r);
    if (h !== r) changed = true;
    return h;
  });
  return changed ? healed : results;
}

export function calculateScore(
  quizData: QuizQuestion[],
  userAnswers: (string | null)[],
  marksPerQuestion: number,
  negativeMarking: boolean,
  negativeMarks: number,
  opts?: { partialMarking?: boolean },
): ScoreResult {
  let correct = 0, wrong = 0, skipped = 0, penalised = 0, partialShare = 0;
  quizData.forEach((q, i) => {
    const m = questionMarks(q, userAnswers[i], !!opts?.partialMarking);
    if (m.status === 'skipped') skipped++;
    else if (m.status === 'correct') correct++;
    else { wrong++; if (m.penalize) penalised++; partialShare += m.fraction; }
  });
  // Only a part-correct answer (multiple / match / sequence with part marks on) earns a share of the marks; for
  // everything else this is exactly the old rule: right answers x marks, wrong answers x negative marks.
  const gain = parseFloat(((correct + partialShare) * marksPerQuestion).toFixed(2));
  const penalty = negativeMarking ? parseFloat((penalised * negativeMarks).toFixed(2)) : 0;
  const netScore = Math.max(0, parseFloat((gain - penalty).toFixed(2)));
  const maxScore = quizData.length * marksPerQuestion;
  const percentage = maxScore > 0 ? Math.max(0, Math.min(100, Math.round((netScore / maxScore) * 100))) : 0;
  const accuracy = (correct + wrong) > 0 ? Math.round((correct / (correct + wrong)) * 100) : 0;
  return { correct, wrong, skipped, gain, penalty, netScore, maxScore, percentage, accuracy };
}

/**
 * Format seconds into a human-friendly duration string.
 * - mode omitted / 'short': "45s", "3m 12s", "1h 30m"
 * - mode 'hhmm': compact version — "<1m", "30m", "1h 30m" (no seconds)
 *
 * Rule: never show decimal hours like "0.5h" or "1.5h".
 */
export function formatTime(secs: number, mode?: 'short' | 'hhmm'): string {
  if (mode === 'hhmm') {
    if (secs < 60) return secs > 0 ? '<1m' : '0m';
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    if (h === 0) return `${m}m`;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ${secs % 60}s`;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Shared utility: format seconds into compact "Xh Ym" / "Ym" / "<1m".
 * Use this anywhere a duration needs to be displayed without decimal hours.
 */
export function fmtDuration(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return '0m';
  if (secs < 60) return '<1m';
  const totalMins = Math.round(secs / 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h === 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Rounded-hour duration for calendar day cells (e.g. 45m -> "1h", 2h 30m -> "3h").
 * Active sessions under 30m keep exact minutes (e.g. "20m") so short study days stay visible.
 */
export function fmtRoundedHours(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return '0m';
  if (secs < 60) return '<1m';
  const totalMins = Math.round(secs / 60);
  if (totalMins < 30) return `${totalMins}m`;
  return `${Math.round(totalMins / 60)}h`;
}

export function formatTimeColon(secs: number): string {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function calculateStreak(timestamps: Array<number | string>, refNow: Date = new Date()): number {
  if (!timestamps.length) return 0;
  const endOfToday = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate(), 23, 59, 59, 999).getTime();
  const daySet = new Set<string>();
  for (const raw of timestamps) {
    const ms = normalizeEpochMs(raw);
    if (ms <= 0 || ms > endOfToday) continue;
    daySet.add(toLocalDateISO(ms));
  }
  if (daySet.size === 0) return 0;

  let streak = 0;
  const check = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate(), 12, 0, 0, 0);

  // If no quiz today, allow starting from yesterday (grace period)
  if (!daySet.has(toLocalDateISO(check))) {
    check.setDate(check.getDate() - 1);
  }

  // Count consecutive days backwards
  while (daySet.has(toLocalDateISO(check))) {
    streak++;
    check.setDate(check.getDate() - 1);
  }

  return streak;
}

/** Longest consecutive study day streak across all valid non-future timestamps. */
export function calculateBestStreak(timestamps: Array<number | string>, refNow: Date = new Date()): number {
  if (!timestamps.length) return 0;
  const endOfToday = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate(), 23, 59, 59, 999).getTime();
  const uniq = new Set<string>();
  for (const raw of timestamps) {
    const ms = normalizeEpochMs(raw);
    if (ms <= 0 || ms > endOfToday) continue;
    uniq.add(toLocalDateISO(ms));
  }
  const sorted = Array.from(uniq).sort();
  let best = 0;
  let cur = 0;
  let prevMs: number | null = null;
  for (const ds of sorted) {
    const [y, m, d] = ds.split('-').map(Number);
    const utcDay = Date.UTC(y, m - 1, d);
    if (prevMs !== null && Math.round((utcDay - prevMs) / 86400000) === 1) cur++;
    else cur = 1;
    if (cur > best) best = cur;
    prevMs = utcDay;
  }
  return best;
}

/** Canonical semantic performance tiers used consistently across Calendar, Day Log, Library, and Charts. */
export type ScoreSemanticTier = 'strong' | 'fair' | 'needs_work';

export function getScoreSemanticTier(pct: number): ScoreSemanticTier {
  if (pct >= 80) return 'strong';
  if (pct >= 60) return 'fair';
  return 'needs_work';
}

export function getScoreTextClass(pct: number): string {
  const tier = getScoreSemanticTier(pct);
  if (tier === 'strong') return 'text-emerald-500 dark:text-emerald-400';
  if (tier === 'fair') return 'text-amber-500 dark:text-amber-400';
  return 'text-red-500 dark:text-red-400';
}

export function getScoreBadgeClasses(pct: number): string {
  const tier = getScoreSemanticTier(pct);
  if (tier === 'strong') return 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25';
  if (tier === 'fair') return 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25';
  return 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25';
}

export interface QuestionTypeBreakdownRow {
  kind: QuestionKind;
  id: string;
  label: string;
  emoji: string;
  total: number;
  correct: number;
  partial: number;
  wrong: number;
  skipped: number;
  marksEarned: number;
  negativeLost: number;
  maxMarks: number;
  accuracy: number;
}

export interface CaseBreakdownRow {
  caseId: string;
  title: string;
  total: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
}

type BreakdownInput = Pick<QuizResult, 'quizData' | 'userAnswers'> & {
  scoring?: QuizResult['scoring'];
  marksPerQuestion?: number;
  negativeMarking?: boolean;
  negativeMarks?: number;
  partialMarking?: boolean;
};

export function computeTypeBreakdown(results: BreakdownInput[]): QuestionTypeBreakdownRow[] {
  const map = new Map<QuestionKind, {
    total: number; correct: number; partial: number; wrong: number; skipped: number;
    marksEarned: number; negativeLost: number; maxMarks: number;
  }>();

  for (const r of results) {
    const mpq = r.scoring?.marksPerQuestion ?? r.marksPerQuestion ?? 1;
    const nm = r.scoring?.negativeMarks ?? r.negativeMarks ?? 0;
    const partialOn = !!(r.scoring?.partialMarking ?? r.partialMarking);
    const negOn = !!(r.scoring?.negativeMarking ?? r.negativeMarking);

    r.quizData.forEach((q, i) => {
      const k = kindOf(q);
      const cur = map.get(k) ?? {
        total: 0, correct: 0, partial: 0, wrong: 0, skipped: 0,
        marksEarned: 0, negativeLost: 0, maxMarks: 0,
      };
      const m = questionMarks(q, r.userAnswers[i], partialOn);
      cur.total++;
      cur.maxMarks += mpq;
      if (m.status === 'skipped') {
        cur.skipped++;
      } else if (m.status === 'correct') {
        cur.correct++;
        cur.marksEarned += mpq;
      } else {
        cur.wrong++;
        if (m.fraction > 0) {
          cur.partial++;
          cur.marksEarned += m.fraction * mpq;
        }
        if (negOn && m.penalize) {
          cur.negativeLost += nm;
        }
      }
      map.set(k, cur);
    });
  }

  return Array.from(map.entries())
    .map(([kind, d]) => {
      const meta = KIND_META[kind];
      const attempted = d.correct + d.wrong;
      return {
        kind,
        id: meta.id,
        label: meta.label,
        emoji: meta.emoji,
        total: d.total,
        correct: d.correct,
        partial: d.partial,
        wrong: d.wrong,
        skipped: d.skipped,
        marksEarned: Math.round(d.marksEarned * 100) / 100,
        negativeLost: Math.round(d.negativeLost * 100) / 100,
        maxMarks: Math.round(d.maxMarks * 100) / 100,
        accuracy: attempted > 0 ? Math.round((d.correct / attempted) * 100) : 0,
      };
    })
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

export function computeCaseBreakdown(
  results: BreakdownInput[],
): CaseBreakdownRow[] {
  const map = new Map<string, { title: string; total: number; correct: number; wrong: number; skipped: number }>();

  for (const r of results) {
    const partialOn = !!(r.scoring?.partialMarking ?? r.partialMarking);
    r.quizData.forEach((q, i) => {
      if (!q.caseId && !q.caseTitle) return;
      const cid = q.caseId || q.caseTitle || 'case';
      const title = q.caseTitle || q.caseId || 'Case Scenario';
      const cur = map.get(cid) ?? { title, total: 0, correct: 0, wrong: 0, skipped: 0 };
      const m = questionMarks(q, r.userAnswers[i], partialOn);
      cur.total++;
      if (m.status === 'skipped') cur.skipped++;
      else if (m.status === 'correct') cur.correct++;
      else cur.wrong++;
      map.set(cid, cur);
    });
  }

  return Array.from(map.entries()).map(([caseId, d]) => {
    const attempted = d.correct + d.wrong;
    return {
      caseId,
      title: d.title,
      total: d.total,
      correct: d.correct,
      wrong: d.wrong,
      skipped: d.skipped,
      accuracy: attempted > 0 ? Math.round((d.correct / attempted) * 100) : 0,
    };
  });
}

/** Canonical "≥80%" threshold shared by DailyQuizLog high-score chip and color tiers. */
export const HIGH_SCORE_THRESHOLD = 80;

/** Format negative marks neatly (displays "⅓" / "⅔" for repeating thirds instead of "0.33333333..."). */
export function formatNegMarks(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (Math.abs(v - 1 / 3) < 0.002) return '⅓';
  if (Math.abs(v - 2 / 3) < 0.002) return '⅔';
  if (Number.isInteger(v)) return String(v);
  return String(parseFloat(v.toFixed(2)));
}

/** Semantic bar background class matching getScoreTextClass/getScoreBadgeClasses tiers. */
export function getScoreBarClass(pct: number): string {
  const tier = getScoreSemanticTier(pct);
  if (tier === 'strong') return 'bg-emerald-500';
  if (tier === 'fair') return 'bg-amber-500';
  return 'bg-red-500';
}

/** Exact pass check using unrounded netScore/maxScore so e.g. 49.75% fails a 50% pass mark. */
export function isExactPass(netScore: number, maxScore: number, passMark: number, fallbackPct = 0): boolean {
  if (Number.isFinite(maxScore) && maxScore > 0 && Number.isFinite(netScore)) {
    return (netScore / maxScore) * 100 + 1e-9 >= passMark;
  }
  return fallbackPct + 1e-9 >= passMark;
}

/** Exact 100% check so e.g. 199/200 (99.5%) never shows "Perfect Score". */
export function isExactPerfect(netScore: number, maxScore: number, fallbackPct = 0): boolean {
  if (Number.isFinite(maxScore) && maxScore > 0 && Number.isFinite(netScore)) {
    return netScore >= maxScore - 1e-9;
  }
  return fallbackPct >= 100 && Number.isFinite(maxScore) && maxScore > 0;
}

/** Raw (earned) score % before negative penalties: gain / maxScore * 100. */
export function rawPercentage(gain: number, maxScore: number, decimal = false): number {
  if (!Number.isFinite(maxScore) || maxScore <= 0) return 0;
  const g = Math.max(0, Number.isFinite(gain) ? gain : 0);
  const raw = (g / maxScore) * 100;
  const clamped = Math.max(0, Math.min(100, raw));
  return decimal ? Math.round(clamped * 100) / 100 : Math.round(clamped);
}

/** Raw uncapped net score before flooring at zero (`gain - penalty`). */
export function rawUncappedNet(gain: number, penalty: number): number {
  const g = Number.isFinite(gain) ? gain : 0;
  const p = Number.isFinite(penalty) ? penalty : 0;
  return parseFloat((g - p).toFixed(2));
}

/** True only when negative penalties exceeded earned marks and forced netScore up to the 0 floor. */
export function isFlooredAtZero(gain: number, penalty: number): boolean {
  return Number.isFinite(gain) && Number.isFinite(penalty) && penalty > gain + 1e-9;
}

export interface WeightedScoreInput {
  netScore?: number;
  score?: number;
  maxScore?: number;
  totalQuestions?: number;
  percentage?: number;
}

/** Net score percentage for a single attempt (prefers netScore/maxScore; falls back to stored percentage). */
export function netScorePct(r: WeightedScoreInput, decimal = false): number {
  const max = Number(r.maxScore);
  const net = r.netScore ?? r.score;
  if (Number.isFinite(max) && max > 0 && typeof net === 'number' && Number.isFinite(net)) {
    return decimal ? precisePct(net, max) : derivePercentage(net, max);
  }
  const pct = Number(r.percentage);
  if (!Number.isFinite(pct)) return 0;
  return decimal ? Math.round(Math.max(0, Math.min(100, pct)) * 100) / 100 : Math.round(Math.max(0, Math.min(100, pct)));
}

/** Question-weighted average score: Σnet / Σmax across all results (falls back cleanly when maxScore is missing). */
export function weightedAveragePct(results: readonly WeightedScoreInput[], decimal = false): number {
  if (!results.length) return 0;
  let sumNet = 0;
  let sumMax = 0;
  for (const r of results) {
    const hasMax = typeof r.maxScore === 'number' && Number.isFinite(r.maxScore) && r.maxScore > 0;
    const max = hasMax ? (r.maxScore as number) : (Number(r.totalQuestions) > 0 ? Number(r.totalQuestions) : 0);
    if (max <= 0) continue;
    const netRaw = typeof r.netScore === 'number' && Number.isFinite(r.netScore)
      ? r.netScore
      : (typeof r.score === 'number' && Number.isFinite(r.score) && (hasMax || r.score <= max)
          ? r.score
          : (Math.max(0, Number(r.percentage) || 0) / 100) * max);
    sumNet += Math.max(0, netRaw);
    sumMax += max;
  }
  if (sumMax <= 0) {
    const mean = results.reduce((s, r) => s + (Number(r.percentage) || 0), 0) / results.length;
    return decimal ? Math.round(mean * 100) / 100 : Math.round(mean);
  }
  const pct = Math.max(0, Math.min(100, (sumNet / sumMax) * 100));
  return decimal ? Math.round(pct * 100) / 100 : Math.round(pct);
}

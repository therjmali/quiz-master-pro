import { QuestionKind, QuizQuestion, QuizResult, ScoreResult } from '../types/quiz';
import { questionMarks } from '../question/answers';
import { KIND_META, kindOf } from '../question/kinds';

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
  if (secs < 60) return secs > 0 ? '<1m' : '0m';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (h === 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatTimeColon(secs: number): string {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function calculateStreak(timestamps: number[]): number {
  if (!timestamps.length) return 0;
  const toDay = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daySet = new Set(timestamps.map(ts => toDay(new Date(ts))));

  let streak = 0;
  const check = new Date();

  // If no quiz today, allow starting from yesterday (grace period)
  if (!daySet.has(toDay(check))) {
    check.setDate(check.getDate() - 1);
  }

  // Count consecutive days backwards
  while (daySet.has(toDay(check))) {
    streak++;
    check.setDate(check.getDate() - 1);
  }

  return streak;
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

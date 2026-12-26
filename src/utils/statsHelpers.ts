import type { QuizResult } from '../types/quiz';
import { calculateStreak } from './scoring';
import { parseLocalDateInput, parseLocalDateInputEnd } from './dateFormat';

export type StatsRange = 'today' | 'week' | 'month' | 'all' | 'custom';
export type DiffFilter = 'all' | 'easy' | 'medium' | 'hard';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Coerce a timestamp (ms, sec, or ISO string) into finite epoch milliseconds, or 0 if invalid. */
export function normalizeTimestampMs(ts: unknown): number {
  if (typeof ts === 'number') {
    if (!Number.isFinite(ts) || ts <= 0) return 0;
    return ts < 1e12 ? ts * 1000 : ts;
  }
  if (typeof ts === 'string' && ts.trim()) {
    const asNum = Number(ts);
    if (Number.isFinite(asNum) && asNum > 0) return asNum < 1e12 ? asNum * 1000 : asNum;
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

/** Local timezone YYYY-MM-DD key without UTC date shifting around midnight. */
export function getLocalDateKey(input: number | Date): string {
  const ms = input instanceof Date ? input.getTime() : normalizeTimestampMs(input);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function safeTimeTaken(r: Pick<QuizResult, 'timeTaken'>): number {
  const v = Number(r.timeTaken);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

export function safeAccuracy(r: Pick<QuizResult, 'accuracy' | 'percentage' | 'correct' | 'wrong'>): number {
  const raw = Number(r.accuracy);
  if (Number.isFinite(raw)) return Math.max(0, Math.min(100, raw));
  const c = Number(r.correct) || 0;
  const w = Number(r.wrong) || 0;
  if (c + w > 0) return Math.round((c / (c + w)) * 100);
  const p = Number(r.percentage);
  return Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : 0;
}

/** Difficulty filter with safe fallback when slim records lack hydrated `quizData`. */
export function matchesDiffFilter(r: QuizResult, diff: DiffFilter): boolean {
  if (diff === 'all') return true;
  if (Array.isArray(r.quizData) && r.quizData.length > 0) {
    return r.quizData.some(q => (q.difficulty || 'medium') === diff);
  }
  const top = (r.difficulty || '').toLowerCase();
  if (!top || top === 'all' || top === 'mixed') return true;
  return top === diff;
}

export interface RangeBoundsOpts {
  weekIndex?: number;
  selectedMonth?: string;
  customFrom?: string;
  customTo?: string;
  now?: Date;
}

/** Resolve exact inclusive local millisecond bounds and display label for any StatsRange. */
export function resolveStatsRangeBounds(
  range: StatsRange,
  opts: RangeBoundsOpts = {},
): { from: number; to: number; label: string } | null {
  if (range === 'all') return null;
  const now = opts.now ?? new Date();

  if (range === 'today') {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
    const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
    return { from, to, label: `${MONTHS_SHORT[now.getMonth()]} ${now.getDate()}` };
  }

  if (range === 'week') {
    const dow = now.getDay();
    const diff = dow === 0 ? 6 : dow - 1;
    const thisMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff);
    const wkStart = new Date(thisMonday);
    wkStart.setDate(wkStart.getDate() - (opts.weekIndex ?? 0) * 7);
    const wkEnd = new Date(wkStart);
    wkEnd.setDate(wkEnd.getDate() + 6);
    const from = new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate(), 0, 0, 0, 0).getTime();
    const to = new Date(wkEnd.getFullYear(), wkEnd.getMonth(), wkEnd.getDate(), 23, 59, 59, 999).getTime();
    const sameM = wkStart.getMonth() === wkEnd.getMonth();
    const label = sameM
      ? `${MONTHS_SHORT[wkStart.getMonth()]} ${wkStart.getDate()}–${wkEnd.getDate()}`
      : `${MONTHS_SHORT[wkStart.getMonth()]} ${wkStart.getDate()}–${MONTHS_SHORT[wkEnd.getMonth()]} ${wkEnd.getDate()}`;
    return { from, to, label };
  }

  if (range === 'month') {
    const mStr = opts.selectedMonth && /^\d{4}-\d{2}$/.test(opts.selectedMonth)
      ? opts.selectedMonth
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [my, mm] = mStr.split('-').map(Number);
    const from = new Date(my, mm - 1, 1, 0, 0, 0, 0).getTime();
    const to = new Date(my, mm, 0, 23, 59, 59, 999).getTime();
    return { from, to, label: `${MONTHS_SHORT[mm - 1]} ${my}` };
  }

  const from = opts.customFrom ? parseLocalDateInput(opts.customFrom) : 0;
  const to = opts.customTo ? parseLocalDateInputEnd(opts.customTo) : Number.MAX_SAFE_INTEGER;
  const label = opts.customFrom || opts.customTo
    ? `${opts.customFrom || '…'} → ${opts.customTo || '…'}`
    : 'Custom';
  return { from, to, label };
}

/** Filter already subject/session/difficulty-scoped results by local timestamp window. */
export function filterStatsByRange(
  scopedResults: QuizResult[],
  range: StatsRange,
  opts: RangeBoundsOpts = {},
): QuizResult[] {
  const bounds = resolveStatsRangeBounds(range, opts);
  if (!bounds) return scopedResults;
  return scopedResults.filter(r => {
    const ts = normalizeTimestampMs(r.timestamp);
    return ts > 0 && ts >= bounds.from && ts <= bounds.to;
  });
}

export interface MonthCalendarMetrics {
  streak: number;
  bestStreak: number;
  weeklyConsistencyPct: number;
  monthQuizzes: number;
  monthSeconds: number;
  monthActiveDays: number;
  monthElapsedDays: number;
  avgDailySeconds: number;
  bestDay: { timeSec: number; quizzes: number; label: string } | null;
}

/** Compute streak, weekly consistency, and month KPI totals independently of any 'today' narrowing. */
export function computeMonthCalendarMetrics(
  results: QuizResult[],
  year: number,
  month: number,
  refNow: Date = new Date(),
): MonthCalendarMetrics {
  const timestamps = results.map(r => normalizeTimestampMs(r.timestamp)).filter(ts => ts > 0);
  const streak = calculateStreak(timestamps);

  const uniqDays = Array.from(new Set(timestamps.map(ts => getLocalDateKey(ts)).filter(Boolean))).sort();
  let bestStreak = 0;
  let cur = 0;
  let prevMs: number | null = null;
  for (const ds of uniqDays) {
    const t = new Date(`${ds}T00:00:00`).getTime();
    if (prevMs !== null && Math.round((t - prevMs) / 86400000) === 1) cur++;
    else cur = 1;
    if (cur > bestStreak) bestStreak = cur;
    prevMs = t;
  }

  const daySet = new Set(uniqDays);
  let last7Hit = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() - i);
    if (daySet.has(getLocalDateKey(d))) last7Hit++;
  }
  const weeklyConsistencyPct = Math.round((last7Hit / 7) * 100);

  const dayMap = new Map<string, { day: number; timeSec: number; quizzes: number }>();
  for (const r of results) {
    const ts = normalizeTimestampMs(r.timestamp);
    if (ts <= 0) continue;
    const d = new Date(ts);
    if (d.getFullYear() !== year || d.getMonth() !== month) continue;
    const dk = getLocalDateKey(d);
    const prev = dayMap.get(dk) || { day: d.getDate(), timeSec: 0, quizzes: 0 };
    prev.timeSec += safeTimeTaken(r);
    prev.quizzes += 1;
    dayMap.set(dk, prev);
  }

  const monthDays = Array.from(dayMap.values());
  const monthQuizzes = monthDays.reduce((s, d) => s + d.quizzes, 0);
  const monthSeconds = monthDays.reduce((s, d) => s + d.timeSec, 0);
  const monthActiveDays = monthDays.length;

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const isCurrent = year === refNow.getFullYear() && month === refNow.getMonth();
  const monthElapsedDays = isCurrent ? refNow.getDate() : daysInMonth;
  const avgDailySeconds = monthActiveDays > 0 ? Math.round(monthSeconds / monthActiveDays) : 0;

  let bestDay: { timeSec: number; quizzes: number; label: string } | null = null;
  if (monthDays.length > 0) {
    const top = [...monthDays].sort(
      (a, b) => (b.timeSec - a.timeSec) || (b.quizzes - a.quizzes) || (b.day - a.day),
    )[0];
    bestDay = {
      timeSec: top.timeSec,
      quizzes: top.quizzes,
      label: `${String(top.day).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year}`,
    };
  }

  return {
    streak,
    bestStreak,
    weeklyConsistencyPct,
    monthQuizzes,
    monthSeconds,
    monthActiveDays,
    monthElapsedDays,
    avgDailySeconds,
    bestDay,
  };
}

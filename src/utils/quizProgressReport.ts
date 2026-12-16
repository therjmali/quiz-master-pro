import type { QuizResult } from '../types/quiz';
import { calculateStreak } from './scoring';
import { getLocalDateKey, normalizeTimestampMs, safeTimeTaken } from './statsHelpers';

export type QuizPeriodId = 'today' | 'yesterday' | 'week' | 'month' | 'custom' | 'all';

export const QUIZ_PERIODS: { id: QuizPeriodId; label: string; long: string }[] = [
  { id: 'today', label: 'Today', long: 'Today' },
  { id: 'yesterday', label: 'Yesterday', long: 'Yesterday' },
  { id: 'week', label: '1 week', long: 'Last 7 days' },
  { id: 'month', label: '30 days', long: 'Last 30 days' },
  { id: 'custom', label: 'Custom', long: 'Custom range' },
  { id: 'all', label: 'Complete', long: 'Complete journey' },
];

export interface QuizReportInput {
  history: QuizResult[];
  dailyGoal: number;
  dailyQuestionGoal: number;
  weeklyGoal?: number;
  weeklyQuestionGoal?: number;
}

export interface QuizSeriesPoint {
  label: string;
  questions: number;
  quizzes: number;
  minutes: number;
  accuracy: number;
  from: string;
  to: string;
}

export interface QuizSubjectSlice {
  name: string;
  color: string;
  questions: number;
  quizzes: number;
  minutes: number;
  accuracy: number;
}

export interface QuizProgressReport {
  period: QuizPeriodId;
  from: string;
  to: string;
  days: number;
  title: string;
  subtitle: string;
  questions: number;
  quizzes: number;
  minutes: number;
  accuracyPct: number;
  activeDays: number;
  avgPerActiveDay: number;
  best: { date: string; questions: number; quizzes: number } | null;
  streak: number;
  series: QuizSeriesPoint[];
  intraday: QuizSeriesPoint[];
  subjects: QuizSubjectSlice[];
  goalQuestions: number;
  goalQuizzes: number;
  score: number;
  prev: { questions: number; quizzes: number } | null;
  hasData: boolean;
}

const SUBJECT_PALETTE = [
  '#10B981', '#6366F1', '#F59E0B', '#EC4899', '#06B6D4', '#8B5CF6', '#EF4444', '#14B8A6',
];

const parseKey = (s: string): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const shiftDateKey = (s: string, delta: number): string => {
  const d = parseKey(s);
  d.setDate(d.getDate() + delta);
  return getLocalDateKey(d);
};

const diffDays = (a: string, b: string): number =>
  Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 86_400_000);

export function eachDateKey(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from, i = 0; d <= to && i < 3660; d = shiftDateKey(d, 1), i++) out.push(d);
  return out;
}

export function fmtStudyMinutes(m: number): string {
  const v = Math.max(0, Math.round(m));
  if (v < 60) return `${v}m`;
  const h = Math.floor(v / 60);
  const r = v % 60;
  return r ? `${h}h ${String(r).padStart(2, '0')}m` : `${h}h`;
}

const shortDate = (s: string) => parseKey(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const weekdayLabel = (s: string) => parseKey(s).toLocaleDateString('en-US', { weekday: 'short' });
const fullDate = (s: string) => parseKey(s).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

function earliestHistoryDate(history: QuizResult[], today: string): string {
  let min = today;
  for (const r of history) {
    const k = getLocalDateKey(r.timestamp);
    if (k && k < min) min = k;
  }
  return min;
}

export function resolveQuizRange(
  period: QuizPeriodId,
  history: QuizResult[],
  custom?: { from: string; to: string },
  today = getLocalDateKey(new Date()),
): { from: string; to: string } {
  switch (period) {
    case 'today': return { from: today, to: today };
    case 'yesterday': {
      const y = shiftDateKey(today, -1);
      return { from: y, to: y };
    }
    case 'week': return { from: shiftDateKey(today, -6), to: today };
    case 'month': return { from: shiftDateKey(today, -29), to: today };
    case 'custom': {
      const a = custom?.from || shiftDateKey(today, -6);
      const b = custom?.to || today;
      return a <= b ? { from: a, to: b } : { from: b, to: a };
    }
    case 'all': return { from: earliestHistoryDate(history, today), to: today };
  }
}

export function buildQuizReport(
  input: QuizReportInput,
  period: QuizPeriodId,
  custom?: { from: string; to: string },
  today = getLocalDateKey(new Date()),
): QuizProgressReport {
  const { from, to } = resolveQuizRange(period, input.history, custom, today);
  const days = Math.max(1, diffDays(from, to) + 1);

  const inRange: Array<QuizResult & { dateKey: string; ms: number }> = [];
  for (const r of input.history) {
    const ms = normalizeTimestampMs(r.timestamp);
    const dk = getLocalDateKey(ms);
    if (dk && dk >= from && dk <= to) {
      inRange.push({ ...r, dateKey: dk, ms });
    }
  }

  let questions = 0;
  let correctSum = 0;
  let secondsSum = 0;
  const perDay = new Map<string, { questions: number; quizzes: number; correct: number; seconds: number }>();

  for (const r of inRange) {
    const q = Math.max(0, Number(r.totalQuestions) || 0);
    const c = Math.max(0, Number(r.correct) || 0);
    const s = safeTimeTaken(r);
    questions += q;
    correctSum += c;
    secondsSum += s;
    const prev = perDay.get(r.dateKey) || { questions: 0, quizzes: 0, correct: 0, seconds: 0 };
    prev.questions += q;
    prev.quizzes += 1;
    prev.correct += c;
    prev.seconds += s;
    perDay.set(r.dateKey, prev);
  }

  const quizzes = inRange.length;
  const minutes = Math.round(secondsSum / 60);
  const accuracyPct = questions > 0 ? Math.round((correctSum / questions) * 100) : 0;

  const allDays = eachDateKey(from, to);
  let activeDays = 0;
  let best: { date: string; questions: number; quizzes: number } | null = null;
  for (const d of allDays) {
    const agg = perDay.get(d);
    if (agg && (agg.questions > 0 || agg.quizzes > 0)) {
      activeDays++;
      if (!best || agg.questions > best.questions || (agg.questions === best.questions && agg.quizzes > best.quizzes)) {
        best = { date: d, questions: agg.questions, quizzes: agg.quizzes };
      }
    }
  }
  const avgPerActiveDay = activeDays > 0 ? Math.round(questions / activeDays) : 0;

  // Daily or bucketed series (max ~24 bars so graph stays crystal clear)
  const bucket = allDays.length <= 31 ? 1 : Math.ceil(allDays.length / 24);
  const series: QuizSeriesPoint[] = [];
  for (let i = 0; i < allDays.length; i += bucket) {
    const slice = allDays.slice(i, i + bucket);
    let q = 0, qz = 0, sec = 0, cor = 0;
    for (const d of slice) {
      const agg = perDay.get(d);
      if (agg) {
        q += agg.questions;
        qz += agg.quizzes;
        sec += agg.seconds;
        cor += agg.correct;
      }
    }
    series.push({
      label: bucket === 1
        ? (allDays.length <= 8 ? weekdayLabel(slice[0]) : String(parseKey(slice[0]).getDate()))
        : shortDate(slice[0]),
      questions: q,
      quizzes: qz,
      minutes: Math.round(sec / 60),
      accuracy: q > 0 ? Math.round((cor / q) * 100) : 0,
      from: slice[0],
      to: slice[slice.length - 1],
    });
  }

  // Intraday 4-bucket breakdown for single-day ranges
  const intradaySlots = [
    { label: '12–6a', minH: 0, maxH: 6 },
    { label: '6–12p', minH: 6, maxH: 12 },
    { label: '12–6p', minH: 12, maxH: 18 },
    { label: '6–12a', minH: 18, maxH: 24 },
  ];
  const intraday: QuizSeriesPoint[] = intradaySlots.map(slot => {
    const matches = inRange.filter(r => {
      const h = new Date(r.ms).getHours();
      return h >= slot.minH && h < slot.maxH;
    });
    const q = matches.reduce((s, r) => s + (r.totalQuestions || 0), 0);
    const c = matches.reduce((s, r) => s + (r.correct || 0), 0);
    const sec = matches.reduce((s, r) => s + safeTimeTaken(r), 0);
    return {
      label: slot.label,
      questions: q,
      quizzes: matches.length,
      minutes: Math.round(sec / 60),
      accuracy: q > 0 ? Math.round((c / q) * 100) : 0,
      from,
      to,
    };
  });

  // Subject slices
  const subjMap = new Map<string, { questions: number; quizzes: number; correct: number; seconds: number }>();
  for (const r of inRange) {
    const name = (r.subject || 'General').trim() || 'General';
    const cur = subjMap.get(name) || { questions: 0, quizzes: 0, correct: 0, seconds: 0 };
    cur.questions += r.totalQuestions || 0;
    cur.quizzes += 1;
    cur.correct += r.correct || 0;
    cur.seconds += safeTimeTaken(r);
    subjMap.set(name, cur);
  }
  const subjects: QuizSubjectSlice[] = [...subjMap.entries()]
    .sort((a, b) => b[1].questions - a[1].questions || b[1].quizzes - a[1].quizzes)
    .map(([name, agg], idx) => ({
      name,
      color: SUBJECT_PALETTE[idx % SUBJECT_PALETTE.length],
      questions: agg.questions,
      quizzes: agg.quizzes,
      minutes: Math.round(agg.seconds / 60),
      accuracy: agg.questions > 0 ? Math.round((agg.correct / agg.questions) * 100) : 0,
    }));

  // Goals scaled to range
  const goalQuestions = days === 7 && input.weeklyQuestionGoal
    ? input.weeklyQuestionGoal
    : Math.max(1, input.dailyQuestionGoal) * days;
  const goalQuizzes = days === 7 && input.weeklyGoal
    ? input.weeklyGoal
    : Math.max(1, input.dailyGoal) * days;

  const qRatio = Math.min(1, questions / Math.max(1, goalQuestions));
  const cRatio = Math.min(1, quizzes / Math.max(1, goalQuizzes));
  const score = Math.round(((qRatio + cRatio) / 2) * 100);

  // Previous equal-length window delta
  let prev: { questions: number; quizzes: number } | null = null;
  if (period !== 'all') {
    const pTo = shiftDateKey(from, -1);
    const pFrom = shiftDateKey(pTo, -(days - 1));
    let pq = 0, pqz = 0;
    for (const r of input.history) {
      const dk = getLocalDateKey(r.timestamp);
      if (dk && dk >= pFrom && dk <= pTo) {
        pq += r.totalQuestions || 0;
        pqz += 1;
      }
    }
    prev = { questions: pq, quizzes: pqz };
  }

  const periodMeta = QUIZ_PERIODS.find(p => p.id === period)!;
  const title = period === 'today' ? 'Today' : period === 'yesterday' ? 'Yesterday' : periodMeta.long;
  const subtitle = from === to ? fullDate(from) : `${shortDate(from)} – ${shortDate(to)} · ${days}d`;

  return {
    period,
    from,
    to,
    days,
    title,
    subtitle,
    questions,
    quizzes,
    minutes,
    accuracyPct,
    activeDays,
    avgPerActiveDay,
    best,
    streak: calculateStreak(input.history.map(r => r.timestamp)),
    series,
    intraday,
    subjects,
    goalQuestions,
    goalQuizzes,
    score,
    prev,
    hasData: quizzes > 0,
  };
}

export function quizDeltaLabel(now: number, before: number): { text: string; up: boolean } | null {
  if (now === 0 && before === 0) return null;
  if (before === 0) return { text: 'New', up: true };
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { text: 'Same', up: true };
  return { text: `${pct > 0 ? '+' : ''}${pct}%`, up: pct > 0 };
}

export function quizVerdict(r: QuizProgressReport): string {
  if (!r.hasData) return 'No quizzes in this period yet — launch one to start tracking.';
  if (r.score >= 100) return 'Target crushed — peak quiz consistency across this window.';
  if (r.score >= 70) return 'Strong momentum — keep clearing questions to hit 100% of goal.';
  if (r.score >= 35) return 'Steady progress — one more focused quiz set will boost your score.';
  return 'Room to climb — a quick 10-question drill gets the streak flying.';
}

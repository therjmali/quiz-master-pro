import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { QuizResult } from '../src/types/quiz';
import {
  computeMonthCalendarMetrics,
  filterStatsByRange,
  getLocalDateKey,
  matchesDiffFilter,
  normalizeTimestampMs,
  resolveStatsRangeBounds,
  safeAccuracy,
  safeTimeTaken,
} from '../src/utils/statsHelpers';

function makeResult(partial: Partial<QuizResult>): QuizResult {
  return {
    totalQuestions: 10,
    quizData: [],
    userAnswers: [],
    score: 8,
    maxScore: 10,
    percentage: 80,
    correct: 8,
    wrong: 2,
    skipped: 0,
    gain: 8,
    penalty: 0,
    netScore: 8,
    accuracy: 80,
    timeTaken: 300,
    timestamp: new Date(2026, 11, 6, 14, 0, 0).getTime(),
    ...partial,
  };
}

test('calendar metrics remain populated for past month days even when Today filter is empty', () => {
  const dec8 = new Date(2026, 11, 8, 19, 14, 0);
  const results = [
    makeResult({ id: 'q1', timestamp: new Date(2026, 11, 6, 18, 0).getTime(), timeTaken: 559, totalQuestions: 16, percentage: 61 }),
    makeResult({ id: 'q2', timestamp: new Date(2026, 11, 4, 15, 0).getTime(), timeTaken: 409, totalQuestions: 12, percentage: 81 }),
    makeResult({ id: 'q3', timestamp: new Date(2026, 11, 3, 10, 0).getTime(), timeTaken: 366, totalQuestions: 18, percentage: 31 }),
    makeResult({ id: 'q4', timestamp: new Date(2026, 11, 2, 9, 0).getTime(), timeTaken: 796, totalQuestions: 31, percentage: 79 }),
  ];

  // Top "today" filter has 0 results on Dec 8
  const todayFiltered = filterStatsByRange(results, 'today', { now: dec8 });
  assert.equal(todayFiltered.length, 0);

  // Scoped calendar metrics still compute full December month & streak stats
  const metrics = computeMonthCalendarMetrics(results, 2026, 11, dec8);
  assert.equal(metrics.monthQuizzes, 4);
  assert.equal(metrics.monthActiveDays, 4);
  assert.equal(metrics.monthSeconds, 559 + 409 + 366 + 796);
  assert.equal(metrics.bestStreak, 3); // Dec 2, 3, 4 consecutive
  assert.equal(metrics.weeklyConsistencyPct, Math.round((4 / 7) * 100));
  assert.deepEqual(metrics.bestDay, { timeSec: 796, quizzes: 1, label: '02/12/2026' });
});

test('normalizeTimestampMs handles milliseconds, seconds, ISO strings, and invalid values', () => {
  const sampleMs = new Date(2026, 11, 6, 12, 0, 0).getTime();
  assert.equal(normalizeTimestampMs(sampleMs), sampleMs);
  assert.equal(normalizeTimestampMs(Math.floor(sampleMs / 1000)), Math.floor(sampleMs / 1000) * 1000);
  const iso = '2026-12-06T12:00:00.000Z';
  assert.equal(normalizeTimestampMs(iso), Date.parse(iso));
  assert.equal(normalizeTimestampMs(undefined), 0);
  assert.equal(normalizeTimestampMs(NaN), 0);
});

test('matchesDiffFilter checks hydrated quizData and falls back safely for slim summaries', () => {
  const slimMixed = makeResult({ quizData: [], difficulty: 'mixed' });
  const slimHard = makeResult({ quizData: [], difficulty: 'hard' });
  const hydratedEasy = makeResult({
    quizData: [{ question: 'Q1', options: ['A', 'B'], correctAnswer: 'A', difficulty: 'easy' }],
  });

  assert.equal(matchesDiffFilter(slimMixed, 'hard'), true);
  assert.equal(matchesDiffFilter(slimHard, 'hard'), true);
  assert.equal(matchesDiffFilter(slimHard, 'easy'), false);
  assert.equal(matchesDiffFilter(hydratedEasy, 'easy'), true);
  assert.equal(matchesDiffFilter(hydratedEasy, 'hard'), false);
});

test('resolveStatsRangeBounds honors selectedMonth and weekIndex in local timezone', () => {
  const ref = new Date(2026, 11, 8, 12, 0, 0);
  const nov = resolveStatsRangeBounds('month', { selectedMonth: '2026-11', now: ref });
  assert.ok(nov);
  assert.equal(getLocalDateKey(nov.from), '2026-11-01');
  assert.equal(getLocalDateKey(nov.to), '2026-11-30');

  const prevWeek = resolveStatsRangeBounds('week', { weekIndex: 1, now: ref });
  assert.ok(prevWeek);
  // Dec 8, 2026 is Tuesday -> this week Mon is Dec 7 -> prevWeek is Nov 30 .. Dec 6
  assert.equal(getLocalDateKey(prevWeek.from), '2026-11-30');
  assert.equal(getLocalDateKey(prevWeek.to), '2026-12-06');
});

test('safeTimeTaken and safeAccuracy guard invalid or missing numeric fields', () => {
  assert.equal(safeTimeTaken({ timeTaken: Number.NaN }), 0);
  assert.equal(safeTimeTaken({ timeTaken: -12 }), 0);
  assert.equal(safeTimeTaken({ timeTaken: 145 }), 145);

  assert.equal(safeAccuracy({ accuracy: Number.NaN, percentage: 75, correct: 3, wrong: 1 }), 75);
  assert.equal(safeAccuracy({ accuracy: 92, percentage: 80, correct: 9, wrong: 1 }), 92);
});

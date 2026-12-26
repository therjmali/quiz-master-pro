import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { QuizQuestion, QuizResult } from '../src/types/quiz';
import {
  getAppTimeZone,
  normalizeEpochMs,
  toLocalDateISO,
  yesterdayLocalDateISO,
} from '../src/utils/dateFormat';
import {
  calculateBestStreak,
  calculateScore,
  calculateStreak,
  derivePercentage,
  fmtDuration,
  fmtRoundedHours,
  getScoreBadgeClasses,
  getScoreSemanticTier,
  getScoreTextClass,
} from '../src/utils/scoring';
import { setHistory, getHistorySync } from '../src/utils/historyStore';
import {
  applyNegativeMarking,
  isNegativeMarkingApplied,
  removeNegativeMarking,
} from '../src/utils/negativeMarkingStore';
import { isSyncKey } from '../src/platform/cloud/sections';

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

test('local date formatting avoids UTC off-by-one shifts near midnight', () => {
  // 00:30 local time must format to the local calendar date, never yesterday in UTC+5:30 / positive offsets
  const localMidnightHalfHour = new Date(2026, 11, 25, 0, 30, 0, 0);
  assert.equal(toLocalDateISO(localMidnightHalfHour), '2026-12-25');
  assert.equal(yesterdayLocalDateISO(localMidnightHalfHour), '2026-12-24');
  assert.ok(getAppTimeZone().length > 0);
  assert.equal(normalizeEpochMs(Math.floor(localMidnightHalfHour.getTime() / 1000)), Math.floor(localMidnightHalfHour.getTime() / 1000) * 1000);
});

test('negativeMarkingStore delegates to calculateScore for multi-answer & skipped questions and restores scoring on remove', () => {
  localStorage.clear();
  const q1: QuizQuestion = {
    question: 'Select fat-soluble vitamins',
    kind: 'multiple',
    options: ['Vit A', 'Vit B', 'Vit C', 'Vit D'],
    correctAnswer: 'Vit A ‖ Vit D',
    correctSet: ['Vit A', 'Vit D'],
    difficulty: 'medium',
  };
  const q2: QuizQuestion = {
    question: 'Normal pH',
    options: ['7.35–7.45', '6.8–7.0'],
    correctAnswer: '7.35–7.45',
    difficulty: 'easy',
  };
  const q3: QuizQuestion = {
    question: 'Skipped question',
    options: ['A', 'B'],
    correctAnswer: 'A',
    difficulty: 'hard',
  };
  const quizData = [q1, q2, q3];
  const userAnswers = ['Vit A ‖ Vit D', '6.8–7.0', null];

  const base = calculateScore(quizData, userAnswers, 4, false, 0);
  assert.equal(base.correct, 1);
  assert.equal(base.wrong, 1);
  assert.equal(base.skipped, 1);
  assert.equal(base.gain, 4);
  assert.equal(base.penalty, 0);
  assert.equal(base.netScore, 4);

  const rec: QuizResult = {
    id: 'nm-audit-1',
    quizData,
    userAnswers,
    totalQuestions: 3,
    ...base,
    score: base.netScore,
    timeTaken: 120,
    timestamp: new Date(2026, 11, 25, 10, 0).getTime(),
    scoring: { marksPerQuestion: 4, negativeMarking: false, negativeMarks: 0 },
  };
  setHistory([rec]);

  const withNm = applyNegativeMarking('nm-audit-1', 4, 1);
  const updated = withNm.find(r => r.id === 'nm-audit-1')!;
  const expectedNm = calculateScore(quizData, userAnswers, 4, true, 1);
  assert.equal(updated.correct, expectedNm.correct);
  assert.equal(updated.wrong, expectedNm.wrong);
  assert.equal(updated.skipped, expectedNm.skipped);
  assert.equal(updated.gain, expectedNm.gain);
  assert.equal(updated.penalty, expectedNm.penalty);
  assert.equal(updated.netScore, 3);
  assert.equal(updated.percentage, derivePercentage(3, 12));
  assert.equal(updated.scoring?.negativeMarking, true);
  assert.equal(isNegativeMarkingApplied('nm-audit-1'), true);

  const restored = removeNegativeMarking('nm-audit-1');
  const reverted = restored.find(r => r.id === 'nm-audit-1')!;
  assert.equal(reverted.netScore, 4);
  assert.equal(reverted.penalty, 0);
  assert.equal(reverted.percentage, base.percentage);
  assert.equal(reverted.scoring?.negativeMarking, false);
  assert.equal(getHistorySync()[0].netScore, 4);
});

test('calculateStreak & calculateBestStreak handle current reset, longest history, seconds, and future dates', () => {
  const ref = new Date(2026, 11, 25, 12, 0, 0);
  const d = (day: number) => new Date(2026, 11, day, 9, 0, 0).getTime();
  // Missed Dec 22..25 -> current streak = 0, but Dec 10..13 = best 4-day streak! Also ignore future Dec 29.
  const stamps = [d(10), Math.floor(d(11) / 1000), d(12), d(13), d(20), d(29)];
  assert.equal(calculateStreak(stamps, ref), 0);
  assert.equal(calculateBestStreak(stamps, ref), 4);

  // Active yesterday (Dec 24) keeps current streak alive
  assert.equal(calculateStreak([d(22), d(23), d(24)], ref), 3);
});

test('fmtDuration and fmtRoundedHours format durations cleanly without silent zeroing', () => {
  assert.equal(fmtDuration(0), '0m');
  assert.equal(fmtDuration(45), '<1m');
  assert.equal(fmtDuration(19 * 60 + 40), '20m');
  assert.equal(fmtDuration(5400), '1h 30m');

  assert.equal(fmtRoundedHours(0), '0m');
  assert.equal(fmtRoundedHours(45), '<1m');
  assert.equal(fmtRoundedHours(20 * 60), '20m');
  assert.equal(fmtRoundedHours(45 * 60), '1h');
  assert.equal(fmtRoundedHours(150 * 60), '3h');
  assert.equal(fmtRoundedHours(226 * 60), '4h');
});

test('semantic score tiers & colors are uniform across calendar, day log, and stats', () => {
  assert.equal(getScoreSemanticTier(80), 'strong');
  assert.equal(getScoreSemanticTier(79), 'fair');
  assert.equal(getScoreSemanticTier(60), 'fair');
  assert.equal(getScoreSemanticTier(59), 'needs_work');
  assert.match(getScoreTextClass(80), /emerald/);
  assert.match(getScoreTextClass(65), /amber/);
  assert.match(getScoreTextClass(45), /red/);
  assert.match(getScoreBadgeClasses(80), /emerald/);
});

test('UI & sync audit regressions stay resolved in QMP source', () => {
  const stats = read('src/components/stats/StatsScreen.tsx');
  assert.doesNotMatch(stats, /Sync off/, 'Stats calendar toggle must not show ambiguous "Sync off"');
  assert.doesNotMatch(stats, /Math\.max\(subjectOptions\.length,\s*1\)/, 'Subject label must never show misleading 0/1 subjects');
  assert.match(stats, /calculateBestStreak/, 'Personal Records Best Streak uses calculateBestStreak');

  const cal = read('src/components/calendar/StudyCalendar.tsx');
  assert.doesNotMatch(cal, /r\.percentage\s*>=\s*70/, 'Calendar day panel uses uniform 80/60 semantic tiers');
  assert.match(cal, /getLocalDateKey/, 'Calendar uses local calendar day keys');
  assert.match(cal, /fmtRoundedHours/, 'Calendar cells use rounded hour display');
  assert.match(cal, /qmp-cal-day/, 'Calendar uses responsive large date tiles');
  assert.match(cal, /aria-pressed=\{isSelected\}/, 'Selected calendar date exposes clear active selection state');

  const statsCss = read('src/index.css');
  assert.match(statsCss, /\.qmp-cal-split/, 'Stats calendar defines landscape split layout');

  const css = read('src/index.css');
  assert.match(css, /\.qmp-shell\.qmp-has-nav[\s\S]*--bottom-nav-h/, 'Bottom navigation safe-area clearance accounts for --bottom-nav-h');

  assert.equal(isSyncKey('qmp_nm_config'), true, 'Per-quiz negative marking config syncs across devices');
});

import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as scoring from '../src/utils/scoring';
import { sanitizeRules } from '../src/utils/quizTemplates';

const q = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ question: `Q${i}`, options: ['A', 'B', 'C', 'D'], correctAnswer: 'A' }));

test('D3-1: calculateScore golden cases including 19/9/4/6, 17/13/2/2, and 160/100/45/15 with exact 1/3', () => {
  // 1) 19 Qs: 9 right, 4 wrong, 6 skipped, +1 / -0.25 => net 8, 42.1%, raw 47.4%, acc 69.2%
  const qs19 = q(19);
  const ans19 = [...Array(9).fill('A'), ...Array(4).fill('B'), ...Array(6).fill(null)];
  const s1 = scoring.calculateScore(qs19, ans19, 1, true, 0.25);
  assert.equal(s1.gain, 9);
  assert.equal(s1.penalty, 1);
  assert.equal(s1.netScore, 8);
  assert.equal(s1.maxScore, 19);
  assert.equal(scoring.precisePct(s1.netScore, s1.maxScore), 42.11);
  assert.equal(scoring.precisePct(s1.gain, s1.maxScore), 47.37);
  assert.equal(s1.accuracy, 69);

  // 2) 17 Qs: 13 right, 2 wrong, 2 skipped, +1 / -0.25 => net 12.5, 73.53%, raw 76.47%, acc 87%
  const qs17 = q(17);
  const ans17 = [...Array(13).fill('A'), ...Array(2).fill('B'), ...Array(2).fill(null)];
  const s2 = scoring.calculateScore(qs17, ans17, 1, true, 0.25);
  assert.equal(s2.gain, 13);
  assert.equal(s2.penalty, 0.5);
  assert.equal(s2.netScore, 12.5);
  assert.equal(s2.maxScore, 17);
  assert.equal(scoring.precisePct(s2.netScore, s2.maxScore), 73.53);
  assert.equal(scoring.precisePct(s2.gain, s2.maxScore), 76.47);
  assert.equal(s2.accuracy, 87);

  // 3) 160 Qs: 100 right, 45 wrong, 15 skipped, +1 / -1/3 => penalty 15, net 85, 53.13%, raw 62.5%, acc 69%
  const qs160 = q(160);
  const ans160 = [...Array(100).fill('A'), ...Array(45).fill('B'), ...Array(15).fill(null)];
  const s3 = scoring.calculateScore(qs160, ans160, 1, true, 1 / 3);
  assert.equal(s3.gain, 100);
  assert.equal(s3.penalty, 15, '45 * (1/3) must equal exact 15, not 14.85');
  assert.equal(s3.netScore, 85);
  assert.equal(s3.maxScore, 160);
  assert.equal(scoring.precisePct(s3.netScore, s3.maxScore), 53.13);
  assert.equal(scoring.precisePct(s3.gain, s3.maxScore), 62.5);
  assert.equal(s3.accuracy, 69);
});

test('D3-2: exact 1/3 preserved in quizTemplates.sanitizeRules and formatNegMarks displays "⅓"', () => {
  const rules = sanitizeRules({ negativeMarking: true, negativeMarks: 1 / 3 });
  assert.ok(Math.abs(rules.negativeMarks - 1 / 3) < 1e-12, `Expected exact 1/3, got ${rules.negativeMarks}`);

  const fmt = (scoring as Record<string, unknown>).formatNegMarks as ((v: number) => string) | undefined;
  assert.equal(typeof fmt, 'function', 'formatNegMarks should be exported');
  assert.equal(fmt!(1 / 3), '⅓');
  assert.equal(fmt!(0.25), '0.25');
  assert.equal(fmt!(1), '1');
});

test('D3-3: exact pass mark, exact 100% perfect, raw percentage, and 0 (floor) checks', () => {
  const isExactPass = (scoring as Record<string, unknown>).isExactPass as
    | ((net: number, max: number, passMark: number, fallbackPct?: number) => boolean)
    | undefined;
  const isExactPerfect = (scoring as Record<string, unknown>).isExactPerfect as
    | ((net: number, max: number, pct?: number) => boolean)
    | undefined;
  const rawPctFn = (scoring as Record<string, unknown>).rawPercentage as
    | ((gain: number, max: number, decimal?: boolean) => number)
    | undefined;
  const flooredFn = (scoring as Record<string, unknown>).isFlooredAtZero as
    | ((gain: number, penalty: number) => boolean)
    | undefined;

  assert.equal(typeof isExactPass, 'function', 'isExactPass should be exported');
  assert.equal(typeof isExactPerfect, 'function', 'isExactPerfect should be exported');
  assert.equal(typeof rawPctFn, 'function', 'rawPercentage should be exported');
  assert.equal(typeof flooredFn, 'function', 'isFlooredAtZero should be exported');

  // 199/200 rounds to 100%, but is NOT exact perfect
  assert.equal(scoring.derivePercentage(199, 200), 100);
  assert.equal(isExactPerfect!(199, 200, 100), false, '199/200 must NOT be Perfect Score');
  assert.equal(isExactPerfect!(200, 200, 100), true);
  assert.equal(isExactPerfect!(0, 0, 0), false);

  // 49.75/100 rounds to 50%, but must FAIL passMark 50
  assert.equal(scoring.derivePercentage(49.75, 100), 50);
  assert.equal(isExactPass!(49.75, 100, 50, 50), false, '49.75% must fail 50% pass mark');
  assert.equal(isExactPass!(50, 100, 50, 50), true);

  // Raw score uses gain/maxScore (9/19 -> 47% or 47.4%)
  assert.equal(rawPctFn!(9, 19, false), 47);
  assert.equal(rawPctFn!(9, 19, true), 47.37);

  // Zero-floor detection
  assert.equal(flooredFn!(1, 3), true);
  assert.equal(flooredFn!(3, 3), false);
  assert.equal(flooredFn!(0, 0), false);

  // Edge cases: 0 questions & all skipped
  const empty = scoring.calculateScore([], [], 1, true, 0.25);
  assert.equal(empty.netScore, 0);
  assert.equal(empty.percentage, 0);
  const allSkipped = scoring.calculateScore(q(5), Array(5).fill(null), 1, true, 0.25);
  assert.equal(allSkipped.skipped, 5);
  assert.equal(allSkipped.netScore, 0);
});

test('D3-4: weightedAveragePct computes Σnet / Σmax rather than unweighted percentage mean', () => {
  const fn = (scoring as Record<string, unknown>).weightedAveragePct as
    | ((results: ReadonlyArray<Record<string, unknown>>, decimal?: boolean) => number)
    | undefined;
  assert.equal(typeof fn, 'function', 'weightedAveragePct should be exported');

  const r1 = { netScore: 8, maxScore: 19, totalQuestions: 19, percentage: 42 };
  const r2 = { netScore: 85, maxScore: 160, totalQuestions: 160, percentage: 53 };
  // (8 + 85) / (19 + 160) = 93 / 179 = 51.9553% -> 52% (unweighted mean would be round((42+53)/2) = 48%)
  assert.equal(fn!([r1, r2]), 52);
  assert.equal(fn!([r1, r2], true), 51.96);
  assert.equal(fn!([]), 0);
});

test('D3-5: UI views wire raw gain%, exact pass/perfect, ≥80% chip, % of time, weighted avg, and tier colors', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

  const hero = read('src/components/results/ScoreHero.tsx');
  assert.ok(hero.includes('rawPercentage(') || hero.includes('gain / maxScore'), 'ScoreHero uses gain for raw score');
  assert.ok(hero.includes('isExactPass('), 'ScoreHero uses exact unrounded pass check');
  assert.ok(hero.includes('isExactPerfect('), 'ScoreHero uses exact unrounded perfect check');

  const strip = read('src/components/library/SummaryStatsStrip.tsx');
  assert.ok(strip.includes('weightedAveragePct('), 'SummaryStatsStrip uses weighted Σnet/Σmax');
  assert.doesNotMatch(strip, /avgScore.*text-emerald-400|text-emerald-400.*\{avg\}%/s, 'SummaryStatsStrip uses semantic tier color');

  const dash = read('src/components/dashboard/DashboardScreen.tsx');
  assert.ok(dash.includes('weightedAveragePct('), 'DashboardScreen uses weighted Σnet/Σmax');
  assert.doesNotMatch(dash, /label:\s*'Average Score'[^}]*color:\s*'text-emerald-400'/, 'Dashboard avg card uses semantic tier color');

  const cal = read('src/components/calendar/StudyCalendar.tsx');
  assert.ok(cal.includes('weightedAveragePct('), 'StudyCalendar uses weighted Σnet/Σmax net score');
  assert.doesNotMatch(cal, /text-emerald-500 mt-0\.5">\{filterStats/, 'StudyCalendar uses semantic tier color');

  const dlog = read('src/components/stats/DailyQuizLog.tsx');
  assert.doesNotMatch(dlog, /≥75%/, 'DailyQuizLog chip label matches >=80 filter');
  assert.ok(dlog.includes('% of time'), 'DailyQuizLog time-slot clarifies share of study time');
  assert.ok(dlog.includes('weightedAveragePct('), 'DailyQuizLog uses weighted avg');

  for (const p of [
    'src/components/setup/SettingsPanel.tsx',
    'src/components/quiz/QuizSettingsSheet.tsx',
    'src/components/results/NegativeMarkingPanel.tsx',
    'src/components/profile/LifetimeNegMarkingPanel.tsx',
  ]) {
    const src = read(p);
    assert.ok(src.includes('1 / 3'), `${p} offers exact 1/3 preset instead of 0.33`);
  }
});

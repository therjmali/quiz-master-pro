import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSubjectRows, overallScorePct } from '../src/utils/subjectStats';
import { SUBJECT_META_WIDE_DP, subjectMetaLine } from '../src/utils/widgetSubjectMeta';
import { statsToPreviewData } from '../src/utils/widgetPreviewData';
import { DEFAULT_WIDGET_CONFIG } from '../src/utils/widgetConfig';
import fs from 'node:fs';

const R = (subject: string, ts: number, o: Partial<any>): any => ({
  id: `${subject}${ts}`, timestamp: ts, subject, quizTitle: `${subject} ${ts}`, totalQuestions: 0, correct: 0, wrong: 0, skipped: 0,
  gain: 0, penalty: 0, maxScore: 0, netScore: 0, timeTaken: 60, quizData: [], userAnswers: [], ...o,
});

test('numbers match the Progress screen (the owner\'s FON and OBG screenshots)', () => {
  // FON: 428 questions, 255 correct, 92 wrong, 81 skipped, gain 255, penalty 23 -> net 232 -> 54 %
  const fon = [R('FON', 1, { totalQuestions: 300, correct: 180, wrong: 60, skipped: 60, gain: 180, penalty: 15, maxScore: 300, timeTaken: 7200 }),
               R('FON', 2, { totalQuestions: 128, correct: 75, wrong: 32, skipped: 21, gain: 75, penalty: 8, maxScore: 128, timeTaken: 7020 })];
  // OBG: 182 questions, 119 / 37 / 26, gain 119, penalty 9.25 -> 109.75 -> 60 %
  const obg = [R('OBG', 3, { totalQuestions: 182, correct: 119, wrong: 37, skipped: 26, gain: 119, penalty: 9.25, maxScore: 182, timeTaken: 4440 })];
  const rows = computeSubjectRows([...fon, ...obg]);
  const f = rows.find(r => r.name === 'FON')!, o = rows.find(r => r.name === 'OBG')!;
  assert.deepEqual([f.total, f.correct, f.wrong, f.skipped, f.attempted, f.net, f.max, f.scorePct, f.accuracy], [428, 255, 92, 81, 347, 232, 428, 54, 73]);
  assert.deepEqual([o.total, o.correct, o.wrong, o.skipped, o.attempted, o.net, o.max, o.scorePct, o.accuracy], [182, 119, 37, 26, 156, 109.75, 182, 60, 76]);
  assert.deepEqual(rows.map(r => r.name), ['FON', 'OBG'], 'biggest subject first');
  assert.equal(f.seconds, 14220);
  assert.equal(f.lastTitle, 'FON 2');
});

test('practice retries are left out (Progress shows main quizzes by default); quizzes without subject are skipped', () => {
  const rows = computeSubjectRows([
    R('FON', 1, { totalQuestions: 10, correct: 5, wrong: 5, gain: 5, penalty: 0, maxScore: 10 }),
    R('FON', 2, { totalQuestions: 10, correct: 10, gain: 10, maxScore: 10, attemptType: 'practice', attemptNumber: 1 }),
    R('', 3, { totalQuestions: 10, correct: 10 }),
  ]);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].total, rows[0].correct, rows[0].scorePct], [10, 5, 50]);
});

test('no stored marks: the question count is the maximum; never above 100 or below 0', () => {
  const [r] = computeSubjectRows([R('X', 1, { totalQuestions: 10, correct: 4, wrong: 6, gain: 4, penalty: 9, maxScore: 0 })]);
  assert.equal(r.max, 10); assert.equal(r.net, 0); assert.equal(r.scorePct, 0);
  assert.deepEqual(computeSubjectRows([]), []);
  const many = computeSubjectRows(Array.from({ length: 12 }, (_, i) => R(`S${i}`, i + 1, { totalQuestions: 5 + i, correct: 1, gain: 1, maxScore: 5 + i })));
  assert.equal(many.length, 8, 'at most 8 subjects');
});

test('header: weighted score of the rows, or a plain average for old payloads', () => {
  assert.equal(overallScorePct([{ percent: 54, scoreNet: 232, scoreMax: 428 }, { percent: 60, scoreNet: 109.75, scoreMax: 182 }]), 56);
  assert.equal(overallScorePct([{ percent: 50 }, { percent: 71 }]), 60);
  assert.equal(overallScorePct([]), 0);
});

test('meta line: ✅ ❌ ⏭️ · attempted/total Qs · time; short on a narrow widget; old payloads still read', () => {
  const x = { percent: 54, solvedQuestions: 347, totalQuestions: 428, totalMinutes: 237, correct: 255, wrong: 92, skipped: 81 };
  assert.equal(subjectMetaLine(x, { showTime: true, widthDp: 320 }), '✅255 ❌92 ⏭️81 · 347/428 Qs · ⏱ 3h 57m');
  assert.equal(subjectMetaLine(x, { showTime: false, widthDp: 320 }), '✅255 ❌92 ⏭️81 · 347/428 Qs');
  assert.equal(subjectMetaLine(x, { showTime: true, widthDp: SUBJECT_META_WIDE_DP - 1 }), '✅255 ❌92 ⏭️81 · 347/428');
  assert.equal(subjectMetaLine({ ...x, correct: undefined, wrong: undefined, skipped: undefined }, { showTime: true, widthDp: 320 }), '347/428 Qs · ⏱ 3h 57m');
  assert.equal(subjectMetaLine({ percent: 40, solvedQuestions: 0, totalQuestions: 0 }, { showTime: true, widthDp: 320 }), '40%');
  assert.equal(subjectMetaLine({ percent: 0, solvedQuestions: 0, totalQuestions: 0, correct: 0, wrong: 0, skipped: 0 }, { showTime: true, widthDp: 320 }), '✅0 ❌0 ⏭️0');
});

test('the Android widget builds the same line and the same header (source contract; Java cannot run here)', () => {
  const java = fs.readFileSync('android-res/java/SubjectWidgetProvider.java', 'utf8');
  for (const piece of ['static String subjectMeta(', 'static int overallScorePct(', '"✅"', '" ❌"', '" ⏭️"', '" Qs"', 'widthDp >= 300', '"% score"', 'has("scoreNet")', 'openIntent(context, base + i + 1, rawName)'])
    assert.ok(java.includes(piece), `SubjectWidgetProvider.java lost: ${piece}`);
  assert.ok(!java.includes('% acc'), 'the header no longer says "acc" now that the big number is the score');
});

test('the preview data keeps the breakdown', () => {
  const data = statsToPreviewData({
    todayQuestions: 0, targetQuestions: 25, streakDays: 0, masteryPercent: 0, todayMinutes: 0, totalMinutes: 0,
    subjects: [{ id: 'fon', name: 'FON', shortName: 'FON', percent: 54, solvedQuestions: 347, totalQuestions: 428, correct: 255, wrong: 92, skipped: 81, scoreNet: 232, scoreMax: 428 }],
  } as any, DEFAULT_WIDGET_CONFIG, false);
  const s = data.subjects[0];
  assert.deepEqual([s.correct, s.wrong, s.skipped, s.scoreNet, s.scoreMax], [255, 92, 81, 232, 428]);
  const old = statsToPreviewData({ todayQuestions: 0, targetQuestions: 25, streakDays: 0, masteryPercent: 0, todayMinutes: 0, totalMinutes: 0, subjects: [{ id: 'a', name: 'A', shortName: 'A', percent: 10, solvedQuestions: 1, totalQuestions: 2 }] } as any, DEFAULT_WIDGET_CONFIG, false);
  assert.equal(old.subjects[0].correct, undefined);
});

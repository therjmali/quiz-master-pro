import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconfigure, normalizeSettings, describeChanges, perQuestionSeconds, QUESTION_FLOOR_SECONDS, TOTAL_FLOOR_SECONDS, mmss, type RunningState } from '../src/utils/quizReconfig';
import type { QuizSettings } from '../src/types/quiz';

const base: QuizSettings = {
  difficulty: 'all', mode: 'submit', timerMode: 'off', timerEnabled: false, timerValue: 60, timerUnit: 'sec',
  totalTimerValue: 30, totalTimerUnit: 'min', instantFeedbackDelay: 3, marksPerQuestion: 1, negativeMarking: true,
  negativeMarks: 0.25, shuffleQuestions: false, shuffleOptions: false, quizTitle: 'T', passMark: 50, subject: 'S',
};
const state = (over: Partial<RunningState> = {}): RunningState => ({
  settings: base, questionCount: 5, timeLeftPerQ: [0, 0, 0, 0, 0], forcedNext: [false, false, false, false, false],
  totalTimeLeft: 0, accumulatedTime: 0, ...over,
});

test('no timer -> per-question: every open question gets the full time (not 0, which would lock them all)', () => {
  const r = reconfigure(state({ accumulatedTime: 120 }), { ...base, timerMode: 'per-question', timerValue: 45 });
  assert.deepEqual(r.timeLeftPerQ, [45, 45, 45, 45, 45]);
  assert.equal(r.settings.timerEnabled, true);
  assert.equal(r.totalTimeLeft, 0);
});

test('expired questions stay locked (0) under every policy and timer', () => {
  const forced = [true, false, false, true, false];
  const st = state({ settings: { ...base, timerMode: 'per-question', timerValue: 60 }, timeLeftPerQ: [0, 60, 30, 0, 60], forcedNext: forced });
  for (const policy of ['keep', 'restart'] as const) {
    const r = reconfigure(st, { ...st.settings, timerValue: 90 }, policy);
    assert.equal(r.timeLeftPerQ[0], 0); assert.equal(r.timeLeftPerQ[3], 0);
    assert.ok(r.timeLeftPerQ[1] > 0 && r.timeLeftPerQ[4] > 0);
  }
  const off = reconfigure(st, { ...st.settings, timerMode: 'off' });
  assert.equal(off.timeLeftPerQ[0], 0);
});

test('per-question change, keep: time already used still counts; floor stops an instant lock', () => {
  const st = state({ settings: { ...base, timerMode: 'per-question', timerValue: 60 }, timeLeftPerQ: [60, 20, 5, 60, 60] });
  const r = reconfigure(st, { ...st.settings, timerValue: 30 }, 'keep');
  assert.equal(r.timeLeftPerQ[0], 30);               // untouched: full new time
  assert.equal(r.timeLeftPerQ[1], Math.max(30 - 40, Math.min(30, QUESTION_FLOOR_SECONDS))); // 40 s used of the new 30 -> floor
  assert.equal(r.timeLeftPerQ[2], QUESTION_FLOOR_SECONDS);
  const longer = reconfigure(st, { ...st.settings, timerValue: 120 }, 'keep');
  assert.equal(longer.timeLeftPerQ[1], 120 - 40);
});

test('per-question change, restart: every open question gets the new full time', () => {
  const st = state({ settings: { ...base, timerMode: 'per-question', timerValue: 60 }, timeLeftPerQ: [60, 20, 5, 60, 60] });
  assert.deepEqual(reconfigure(st, { ...st.settings, timerValue: 30 }, 'restart').timeLeftPerQ, [30, 30, 30, 30, 30]);
});

test('floor never exceeds the new full time (a 5 s limit starts at 5 s, not 10 s)', () => {
  const st = state({ settings: { ...base, timerMode: 'per-question', timerValue: 60 }, timeLeftPerQ: [60, 1, 60, 60, 60] });
  const r = reconfigure(st, { ...st.settings, timerValue: 5 }, 'keep');
  assert.ok(r.timeLeftPerQ.every(v => v <= 5 && v > 0));
});

test('minutes unit is honoured', () => {
  assert.equal(perQuestionSeconds({ timerMode: 'per-question', timerValue: 2, timerUnit: 'min' }), 120);
  assert.equal(perQuestionSeconds({ timerMode: 'off', timerValue: 2, timerUnit: 'min' }), 0);
});

test('no timer -> total: the time already used is taken off, with a floor', () => {
  const r = reconfigure(state({ accumulatedTime: 600, questionCount: 5 }), { ...base, timerMode: 'total', totalTimerValue: 30, totalTimerUnit: 'min' });
  assert.equal(r.totalTimeLeft, 1800 - 600);
  const tight = reconfigure(state({ accumulatedTime: 1790 }), { ...base, timerMode: 'total', totalTimerValue: 30, totalTimerUnit: 'min' });
  assert.equal(tight.totalTimeLeft, TOTAL_FLOOR_SECONDS);
  const tiny = reconfigure(state({ accumulatedTime: 100 }), { ...base, timerMode: 'total', totalTimerValue: 30, totalTimerUnit: 'sec' });
  assert.equal(tiny.totalTimeLeft, 30); // floor is capped by the new total
});

test('total -> total keep shifts the budget; restart gives the whole new budget', () => {
  const st = state({ settings: { ...base, timerMode: 'total', totalTimerValue: 30, totalTimerUnit: 'min' }, totalTimeLeft: 900, accumulatedTime: 900 });
  assert.equal(reconfigure(st, { ...st.settings, totalTimerValue: 40 }, 'keep').totalTimeLeft, 900 + 600);
  assert.equal(reconfigure(st, { ...st.settings, totalTimerValue: 10 }, 'keep').totalTimeLeft, Math.max(900 - 1200, TOTAL_FLOOR_SECONDS));
  assert.equal(reconfigure(st, { ...st.settings, totalTimerValue: 40 }, 'restart').totalTimeLeft, 2400);
});

test('scaled total (minutes x questions) uses the question count', () => {
  const r = reconfigure(state({ questionCount: 20 }), { ...base, timerMode: 'total', totalMinutesPerQuestion: 1 }, 'restart');
  assert.equal(r.totalTimeLeft, 20 * 60);
});

test('timer off leaves no total clock and a hand-edited timer drops the scaled preset', () => {
  const r = reconfigure(state({ settings: { ...base, timerMode: 'total', totalMinutesPerQuestion: 1 }, totalTimeLeft: 500 }), { ...base, timerMode: 'off', totalMinutesPerQuestion: 1 });
  assert.equal(r.totalTimeLeft, 0);
  assert.equal(r.settings.totalMinutesPerQuestion, undefined);
});

test('normalize: instant feedback switches mock exam off; bad numbers are repaired', () => {
  assert.equal(normalizeSettings({ ...base, mode: 'live', mockExamMode: true }).mockExamMode, false);
  assert.equal(normalizeSettings({ ...base, mode: 'submit', mockExamMode: true }).mockExamMode, true);
  const bad = normalizeSettings({ ...base, marksPerQuestion: NaN, negativeMarks: -3, passMark: 250 });
  assert.equal(bad.marksPerQuestion, 1); assert.equal(bad.negativeMarks, 0); assert.equal(bad.passMark, 100);
});

test('describeChanges lists only what differs, in plain words', () => {
  assert.deepEqual(describeChanges(base, base, 5), []);
  const rows = describeChanges(base, { ...base, mode: 'live', timerMode: 'per-question', timerValue: 90, marksPerQuestion: 4, negativeMarks: 1 }, 5);
  const by = Object.fromEntries(rows.map(r => [r.key, r]));
  assert.equal(by.mode.to, 'Instant feedback');
  assert.equal(by.timer.from, 'Off'); assert.equal(by.timer.to, '1:30 per question');
  assert.equal(by.marks.to, '4'); assert.equal(by.neg.to, '−1');
  assert.equal(by.title, undefined);
});

test('mmss formats minutes and hours', () => {
  assert.equal(mmss(75), '1:15'); assert.equal(mmss(3725), '1:02:05'); assert.equal(mmss(-4), '0:00');
});

test('reconfigure is pure: the input state is not changed', () => {
  const st = state({ settings: { ...base, timerMode: 'per-question', timerValue: 60 }, timeLeftPerQ: [60, 20, 5, 60, 60] });
  const copy = JSON.parse(JSON.stringify(st));
  reconfigure(st, { ...st.settings, timerValue: 10 }, 'keep');
  assert.deepEqual(JSON.parse(JSON.stringify(st)), copy);
});

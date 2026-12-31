import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { flattenAttempts } from '../src/utils/attemptStats';
import { MAX_PARTS, MAX_TITLE, buildPracticePool, buildSeries, createSeriesDrafts, kindLabel, planParts, practiceTitle, questionKey, shuffled, splitEqual } from '../src/utils/practiceSeries';
import { MAX_DRAFTS, draftIdFor, listDrafts, upsertDraft, type SessionBlob } from '../src/utils/drafts';

const DEFAULT_SETTINGS: any = {
  difficulty: 'all', mode: 'submit', timerMode: 'off', timerEnabled: false, timerValue: 30, timerUnit: 'sec', totalTimerValue: 0, totalTimerUnit: 'min',
  instantFeedbackDelay: 0, marksPerQuestion: 1, negativeMarking: false, negativeMarks: 0, shuffleQuestions: false, shuffleOptions: false, quizTitle: '', passMark: 50, subject: '',
};

beforeEach(() => { localStorage.clear(); });

const Q = (n: number, stem = 'Question'): any => ({ question: `${stem} ${n}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: 'a', difficulty: 'medium' });
/** attempt: status per question: c = correct, w = wrong, s = skipped */
const attempt = (id: string, ts: number, subject: string, pattern: string, from = 1): any => {
  const quizData = [...pattern].map((_, i) => Q(from + i));
  const userAnswers = [...pattern].map(ch => (ch === 'c' ? 'a' : ch === 'w' ? 'b' : null));
  return { id, timestamp: ts, subject, quizTitle: `T ${id}`, quizData, userAnswers, totalQuestions: pattern.length, correct: 0, wrong: 0, skipped: 0 };
};

test('splitEqual: equal parts, remainder spread over the first parts, capped', () => {
  assert.deepEqual(splitEqual(100, 4), [25, 25, 25, 25]);
  assert.deepEqual(splitEqual(10, 3), [4, 3, 3]);
  assert.deepEqual(splitEqual(7, 10), [1, 1, 1, 1, 1, 1, 1], 'never more parts than questions');
  assert.deepEqual(splitEqual(100, 50).length, MAX_PARTS);
  assert.deepEqual(splitEqual(0, 4), []);
  assert.deepEqual(splitEqual(5, 0), [5]);
  for (const [t, p] of [[173, 4], [99, 7], [11, 3], [1000, 10]]) assert.equal(splitEqual(t, p).reduce((a, b) => a + b, 0), t);
});

test('planParts gives the 1-based Q ranges that cover everything exactly once', () => {
  assert.deepEqual(planParts(100, 4).map(p => [p.from, p.to]), [[1, 25], [26, 50], [51, 75], [76, 100]]);
  assert.deepEqual(planParts(10, 3).map(p => [p.from, p.to, p.size]), [[1, 4, 4], [5, 7, 3], [8, 10, 3]]);
  assert.equal(planParts(10, 3)[2].parts, 3);
});

test('titles: filter words, kind and range; they shrink but keep range and kind', () => {
  assert.equal(practiceTitle(['OBG', 'Last 7 days', 'Low % first'], ['wrong', 'skipped'], 1, 25), 'OBG · Last 7 days · Low % first · Wrong+Skip (Q 1-25)');
  assert.equal(practiceTitle(['All subjects', 'All time'], ['wrong'], 26, 50), 'All subjects · All time · Wrong (Q 26-50)');
  assert.equal(kindLabel(['skipped']), 'Skipped');
  const long = practiceTitle(['Obstetrics & Gynaecological Nursing', 'Date 12 Nov - 20 Nov', 'Low % first'], ['wrong', 'skipped'], 101, 150);
  assert.ok(long.length <= MAX_TITLE, long);
  assert.ok(long.endsWith('Wrong+Skip (Q 101-150)'), long);
  const huge = practiceTitle(['X'.repeat(80)], ['wrong', 'skipped'], 1, 25);
  assert.ok(huge.length <= MAX_TITLE && huge.endsWith('Wrong+Skip (Q 1-25)') && huge.includes('…'), huge);
});

test('pool: wrong + skipped of the scope, scope order, each question once', () => {
  const items = flattenAttempts([attempt('n', 2000, 'OBG', 'cwsc'), attempt('o', 1000, 'OBG', 'wcc', 10)]);
  const pool = buildPracticePool(items, ['wrong', 'skipped']);
  assert.deepEqual(pool.questions.map(q => q.question), ['Question 2?', 'Question 3?', 'Question 10?']);
  assert.equal(pool.wrong, 2); assert.equal(pool.skipped, 1); assert.equal(pool.subject, 'OBG');
  assert.deepEqual(buildPracticePool(items, ['wrong']).questions.map(q => q.question), ['Question 2?', 'Question 10?']);
  assert.deepEqual(buildPracticePool(items, ['skipped']).questions.map(q => q.question), ['Question 3?']);
  assert.deepEqual(buildPracticePool(items, []).questions, []);
});

test('pool: the LATEST attempt decides (a mistake fixed on a retake is not practised again)', () => {
  const old = attempt('old', 1000, 'FON', 'ww');   // Q1, Q2 wrong
  const retake = attempt('new', 2000, 'FON', 'cw'); // Q1 right now, Q2 still wrong
  const pool = buildPracticePool(flattenAttempts([retake, old]), ['wrong', 'skipped']);
  assert.deepEqual(pool.questions.map(q => q.question), ['Question 2?']);
  assert.equal(pool.corrected, 1); assert.equal(pool.merged, 1, 'Q2 wrong twice counts once');
});

test('pool: same stem with different options is a different question; mixed subjects say Mixed', () => {
  const a: any = attempt('a', 1, 'FON', 'w'); const b: any = attempt('b', 2, 'OBG', 'w');
  b.quizData[0] = { ...b.quizData[0], options: ['x', 'y', 'z', 'w'] };
  assert.notEqual(questionKey(a.quizData[0]), questionKey(b.quizData[0]));
  const pool = buildPracticePool(flattenAttempts([a, b]), ['wrong']);
  assert.equal(pool.questions.length, 2); assert.equal(pool.subject, 'Mixed');
});

test('pool: shuffle changes the order, not the content; input is never mutated', () => {
  const items = Object.freeze(flattenAttempts([attempt('n', 2000, 'OBG', 'wwwwwwww')]));
  let seed = 7; const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const plain = buildPracticePool(items, ['wrong']).questions.map(q => q.question);
  const mixed = buildPracticePool(items, ['wrong'], 'shuffle', rand).questions.map(q => q.question);
  assert.deepEqual([...mixed].sort(), [...plain].sort());
  assert.notDeepEqual(mixed, plain);
  assert.deepEqual(shuffled([1, 2, 3], () => 0.5).length, 3);
});

test('series: 100 questions in 4 parts -> 4 drafts of 25, named by range, part 1 newest; own drafts untouched', () => {
  const settings: any = { ...DEFAULT_SETTINGS, shuffleQuestions: false };
  const questions = Array.from({ length: 100 }, (_, i) => Q(i + 1));
  // five drafts the person left themselves must survive
  for (let i = 0; i < MAX_DRAFTS; i++) upsertDraft({ quizData: [Q(900 + i)], settings: { quizTitle: `Mine ${i}` } as any, currentIndex: 0, userAnswers: [null], flaggedQuestions: [false], accumulatedTime: 0, timeLeftPerQ: [], forcedNext: [], totalTimeLeft: 0, savedAt: 1 } as SessionBlob, 100 + i);
  const series = buildSeries({ questions, parts: 4, kinds: ['wrong', 'skipped'], scopeWords: ['OBG', 'Last 7 days', 'Low % first'], subject: 'OBG', settings, now: 5000 });
  assert.equal(series.drafts.length, 4);
  assert.deepEqual(series.drafts.map(d => d.title), [
    'OBG · Last 7 days · Low % first · Wrong+Skip (Q 1-25)', 'OBG · Last 7 days · Low % first · Wrong+Skip (Q 26-50)',
    'OBG · Last 7 days · Low % first · Wrong+Skip (Q 51-75)', 'OBG · Last 7 days · Low % first · Wrong+Skip (Q 76-100)',
  ]);
  assert.ok(series.drafts.every(d => d.total === 25 && d.answered === 0 && d.subject === 'OBG' && d.session.settings.quizTitle === d.title && d.session.settings.subject === 'OBG'));
  assert.equal(new Set(series.drafts.map(d => d.id)).size, 4, 'every part has its own id');
  assert.ok(series.drafts.every(d => d.series && d.series.id === series.id && d.series.parts === 4));
  // each question lands in exactly one part
  const all = series.drafts.flatMap(d => d.session.quizData.map(q => q.question)).sort();
  assert.deepEqual(all, questions.map(q => q.question).sort());
  assert.deepEqual(series.drafts[0].session.userAnswers, new Array(25).fill(null));
  assert.equal(series.drafts[0].id, draftIdFor(questions.slice(0, 25)));

  createSeriesDrafts(series, 9000);
  const list = listDrafts();
  assert.equal(list.length, MAX_DRAFTS + 4, `${MAX_DRAFTS} own + 4 practice parts`);
  assert.equal(list.filter(d => !d.series).length, MAX_DRAFTS);
  assert.deepEqual(list.filter(d => d.series).map(d => d.series!.part), [1, 2, 3, 4], 'Part 1 is the newest, so it reads first');
});

test('series: leaving a part keeps it a practice part; finishing frees it (like any draft)', () => {
  const questions = Array.from({ length: 6 }, (_, i) => Q(i + 1));
  const series = buildSeries({ questions, parts: 2, kinds: ['wrong'], scopeWords: [], subject: 'FON', settings: { ...DEFAULT_SETTINGS, shuffleQuestions: false } as any, now: 1000 });
  createSeriesDrafts(series, 1000);
  const part2 = listDrafts().find(d => d.series?.part === 2)!;
  const left = upsertDraft({ ...part2.session, userAnswers: ['a', null, null], currentIndex: 1 }, 5000)!;
  assert.equal(left.answered, 1); assert.equal(left.series?.part, 2, 'still a practice part after being saved again');
  assert.equal(listDrafts().find(d => d.id === part2.id)!.series?.part, 2);
});

test('series: more than 20 practice parts keeps the newest 20 (storage stays bounded)', () => {
  for (let k = 0; k < 3; k++) {
    const s = buildSeries({ questions: Array.from({ length: 10 }, (_, i) => Q(k * 100 + i)), parts: 10, kinds: ['wrong'], scopeWords: [], subject: 'X', settings: { ...DEFAULT_SETTINGS } as any, now: 1000 + k * 10 });
    createSeriesDrafts(s, 1000 + k * 10);
  }
  assert.equal(listDrafts().filter(d => d.series).length, 20);
});

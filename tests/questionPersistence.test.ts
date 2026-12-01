import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { __resetIdbForTests } from '../src/platform/idb';
import { createBackup, restoreBackup } from '../src/platform/autoBackup';
import { __resetBaseCacheForTests, applySectionsToDevice, readAllLocalSections } from '../src/platform/cloud/sections';
import { __resetHistoryTrashForTests, withoutHistoryTrash } from '../src/utils/historyTrash';
import { getHistory, setHistory } from '../src/utils/historyStore';
import { idbGet, idbSet } from '../src/utils/indexedDB';
import { parseQuestions, TYPE_EXAMPLES, ALL_KINDS } from '../src/question';
import { calculateScore } from '../src/utils/scoring';
import { inferScoring, rescoreResult } from '../src/utils/questionFix';
import type { QuizResult } from '../src/types/quiz';

beforeEach(() => { localStorage.clear(); __resetIdbForTests(); __resetBaseCacheForTests(); __resetHistoryTrashForTests(); withoutHistoryTrash(() => setHistory([])); });

const all = parseQuestions(ALL_KINDS.map(k => TYPE_EXAMPLES[k].text).join('\n\n'), { IMAGE_001: 'data:image/png;base64,iVBORw0KGgo=' }).questions;

function resultOf(questions = all, partial = false): QuizResult {
  const ua = questions.map(q => q.correctAnswer);
  const s = calculateScore(questions, ua, 1, true, 0.25, { partialMarking: partial });
  return { id: 'r1', timestamp: Date.UTC(2026, 10, 5), quizTitle: 'Mixed', totalQuestions: questions.length, quizData: questions, userAnswers: ua, scoring: { marksPerQuestion: 1, negativeMarking: true, negativeMarks: 0.25, ...(partial ? { partialMarking: true } : {}) }, ...s } as unknown as QuizResult;
}

test('every kind of question survives history storage, a backup and a restore with all its fields', async () => {
  const r = resultOf();
  assert.equal(r.correct, 17);
  withoutHistoryTrash(() => setHistory([{ ...r, quizData: [], userAnswers: [] } as QuizResult]));      // the app keeps a light summary here and the questions in IndexedDB
  await idbSet('qmp_detail_' + r.timestamp, { id: r.id, timestamp: r.timestamp, quizData: r.quizData, userAnswers: r.userAnswers });
  const snap = (await createBackup('manual'))!;
  assert.ok(snap);

  withoutHistoryTrash(() => setHistory([]));
  await idbSet('qmp_detail_' + r.timestamp, undefined);
  await restoreBackup(snap.id);
  const back = await idbGet<{ quizData: typeof all }>('qmp_detail_' + r.timestamp);
  assert.deepEqual(back?.quizData, all, 'questions identical after restore (kind, parts, passage, caseId, correctSet, image)');
  assert.equal((await getHistory()).length, 1);
});

test('cloud sections carry the question fields unchanged and reapply them', async () => {
  const r = resultOf();
  withoutHistoryTrash(() => setHistory([{ ...r, quizData: [], userAnswers: [] } as QuizResult]));
  await idbSet('qmp_detail_' + r.timestamp, { id: r.id, timestamp: r.timestamp, quizData: r.quizData, userAnswers: r.userAnswers });
  const sections = await readAllLocalSections();
  const text = JSON.stringify(sections);
  for (const needle of ['"kind":"multiple"', '"correctSet"', '"parts"', '"caseId"', '"imageUrl":"data:image']) assert.ok(text.includes(needle), needle);
  await idbSet('qmp_detail_' + r.timestamp, undefined);
  await applySectionsToDevice(JSON.parse(text), new Set(), { allowEmptyTree: true, overwriteDetails: true });
  const back = await idbGet<{ quizData: typeof all }>('qmp_detail_' + r.timestamp);
  assert.deepEqual(back?.quizData, all);
});

test('a finished result with a multiple-answer question re-scores identically (heal / dispute path keeps part marks)', () => {
  const multi = all.find(q => q.kind === 'multiple')!;
  const half = multi.options.filter(o => multi.correctSet!.includes(o)).slice(0, 2);
  const enc = half.join(' ‖ ');
  const base = resultOf([multi], true);
  const edited = { ...base, userAnswers: [enc] } as QuizResult;
  const healed = rescoreResult(edited, inferScoring(edited));
  const direct = calculateScore([multi], [enc], 1, true, 0.25, { partialMarking: true });
  assert.equal(healed.netScore, direct.netScore, 'part marks are kept when a result is re-scored');
  assert.ok(direct.netScore > 0 && direct.netScore < 1);
});

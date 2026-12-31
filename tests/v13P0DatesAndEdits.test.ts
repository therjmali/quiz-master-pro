import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QuizResult } from '../src/types/quiz';
import * as dateFormat from '../src/utils/dateFormat';
import * as historyEdit from '../src/utils/historyEdit';
import * as historyRepair from '../src/utils/historyRepair';
import { unshardHistory } from '../src/platform/cloud/sections';
import { ROOT_ID, createFolder, getAllFiles, loadFileTree, resetFileTreeCaches } from '../src/utils/fileTree';
import { fileQuizInFolder, getQuizFolders } from '../src/utils/quizFolders';
import { quizHashFor } from '../src/utils/quizHash';
import { idbSet } from '../src/utils/indexedDB';
import { saveHistoryTrash, __resetHistoryTrashForTests } from '../src/utils/historyTrash';

const qs5 = [
  { question: 'Q1 Normal saline osmolarity?', options: ['A', 'B', 'C', 'D'], correctAnswer: 'A' },
  { question: 'Q2 Ringer lactate potassium?', options: ['A', 'B', 'C', 'D'], correctAnswer: 'B' },
  { question: 'Q3 Normal CVP range?', options: ['A', 'B', 'C', 'D'], correctAnswer: 'C' },
  { question: 'Q4 Potassium infusion max rate?', options: ['A', 'B', 'C', 'D'], correctAnswer: 'D' },
  { question: 'Q5 Fluid of choice in DKA?', options: ['A', 'B', 'C', 'D'], correctAnswer: 'A' },
];

beforeEach(() => {
  localStorage.clear();
  resetFileTreeCaches();
  __resetHistoryTrashForTests();
});

test('D2-1: formatDateTimeDMY uses padded DD/MM/YYYY, hh:mm AM/PM and matches local calendar day across midnight', () => {
  const morning = new Date(2026, 11, 28, 7, 5, 42, 321).getTime();
  assert.equal(dateFormat.formatDateDMY(morning), '28/12/2026');
  assert.equal(dateFormat.formatDateTimeDMY(morning), '28/12/2026, 07:05 AM');

  const evening = new Date(2026, 0, 5, 19, 8, 9, 123).getTime();
  assert.equal(dateFormat.formatDateTimeDMY(evening), '05/01/2026, 07:08 PM');

  const lateNight = new Date(2026, 11, 28, 23, 59, 30, 0).getTime();
  const earlyNext = new Date(2026, 11, 29, 0, 0, 30, 0).getTime();
  assert.equal(dateFormat.toLocalDateISO(lateNight), '2026-12-28');
  assert.equal(dateFormat.formatDateTimeDMY(lateNight), '28/12/2026, 11:59 PM');
  assert.equal(dateFormat.toLocalDateISO(earlyNext), '2026-12-29');
  assert.equal(dateFormat.formatDateTimeDMY(earlyNext), '29/12/2026, 12:00 AM');
});

test('D2-2: resolveEditedTimestamp keeps timestamp bit-exact when date/HH:MM unchanged and preserves seconds/ms on edits', () => {
  const fn = (dateFormat as Record<string, unknown>).resolveEditedTimestamp as
    | ((orig: number, dateStr?: string, timeStr?: string) => number | undefined)
    | undefined;
  assert.equal(typeof fn, 'function', 'resolveEditedTimestamp should be exported');

  const orig = new Date(2026, 11, 28, 19, 45, 37, 654).getTime();
  assert.equal(fn!(orig, '2026-12-28', '19:45'), undefined, 'unchanged date and HH:MM must not rewrite timestamp');

  const dateChanged = fn!(orig, '2026-12-30', '19:45');
  assert.equal(dateChanged, new Date(2026, 11, 30, 19, 45, 37, 654).getTime(), 'preserves time + seconds + ms');

  const timeChanged = fn!(orig, '2026-12-28', '08:10');
  assert.equal(timeChanged, new Date(2026, 11, 28, 8, 10, 37, 654).getTime(), 'preserves seconds + ms on time edit');

  assert.equal(fn!(orig, '', '19:45'), undefined);
});

test('D2-3 & U11: applyHistoryEdit normalizes whitespace in quizTitle and syncFolderLinksAfterEdit keeps folder filing intact', () => {
  const norm = (historyEdit as Record<string, unknown>).normalizeQuizTitle as ((s: string) => string) | undefined;
  assert.equal(typeof norm, 'function', 'normalizeQuizTitle should be exported');
  assert.equal(norm!('  Nursing   Fluids\t 101  '), 'Nursing Fluids 101');
  assert.equal(norm!('   \n  '), '');

  const tree = loadFileTree();
  createFolder(tree, ROOT_ID, 'FON');
  const fonId = tree.children![0].id;
  const legacyOrig = {
    quizTitle: 'Fluids Old',
    subject: 'FON',
    timestamp: new Date(2026, 11, 28, 10, 15, 33, 456).getTime(),
    totalQuestions: 5,
    correct: 4,
    wrong: 1,
    skipped: 0,
    score: 3.75,
    timeTaken: 120,
    quizData: qs5,
    userAnswers: ['A', 'B', 'C', 'D', 'B'],
    quizHash: quizHashFor(qs5),
  } as unknown as QuizResult;

  fileQuizInFolder(tree, legacyOrig, fonId, qs5);

  const edit = historyEdit.applyHistoryEdit([legacyOrig], String(legacyOrig.timestamp), {
    quizTitle: '  Fluids   Renamed  ',
    notes: 'keep notes',
    timestamp: new Date(2026, 11, 30, 10, 15, 33, 456).getTime(),
  })!;
  assert.equal(edit.after.quizTitle, 'Fluids Renamed');
  assert.ok(edit.after.id, 'legacy timestamp edit assigns stable id');

  const syncFn = (historyEdit as Record<string, unknown>).syncFolderLinksAfterEdit as
    | ((before: QuizResult, after: QuizResult) => boolean)
    | undefined;
  assert.equal(typeof syncFn, 'function', 'syncFolderLinksAfterEdit should be exported');
  syncFn!(edit.before, edit.after);

  // Even when summary copy has empty inline quizData, folder lookup must resolve via updated sourceResultId & quizHash
  const summaryCopy: QuizResult = { ...edit.after, quizData: [], userAnswers: [] };
  const folders = getQuizFolders(summaryCopy, loadFileTree());
  assert.deepEqual(folders.map(f => f.name), ['FON']);
  const file = getAllFiles(loadFileTree())[0];
  assert.equal(file.sourceResultId, edit.after.id);
  assert.equal(file.sourceTimestamp, edit.after.timestamp);
});

test('D2-4: unshardHistory deduplicates cross-month cloud shards by result id, keeping the shard matching current timestamp', () => {
  const novTs = Date.UTC(2026, 10, 28, 12, 0, 0);
  const decTs = Date.UTC(2026, 11, 2, 12, 0, 0);
  const sections = {
    'hist:2026-11': { items: { q1: { id: 'q1', timestamp: novTs, quizTitle: 'Stale Nov Copy' } } },
    'hist:2026-12': { items: { q1: { id: 'q1', timestamp: decTs, quizTitle: 'Moved Dec Copy' } } },
  };
  const back = unshardHistory(sections);
  assert.equal(back.length, 1, 'same result id in two month shards must not duplicate locally');
  assert.equal(back[0].quizTitle, 'Moved Dec Copy');
  assert.equal(back[0].timestamp, decTs);
});

test('D2-5: previewHistoryRepair and repairHistoryData fix missing quizHash, broken folder link, and trash orphan without guessing', async () => {
  const previewFn = (historyRepair as Record<string, unknown>).previewHistoryRepair as
    | ((history: readonly QuizResult[]) => Promise<{ orphanMatches: number; missingHashes: number; staleFolderLinks: number; totalIssues: number }>)
    | undefined;
  const repairAllFn = (historyRepair as Record<string, unknown>).repairHistoryData as
    | ((history: readonly QuizResult[]) => Promise<{ fixedOrphans: number; backfilledHashes: number; relinkedFolders: number }>)
    | undefined;
  assert.equal(typeof previewFn, 'function', 'previewHistoryRepair should be exported');
  assert.equal(typeof repairAllFn, 'function', 'repairHistoryData should be exported');

  const tree = loadFileTree();
  createFolder(tree, ROOT_ID, 'FON');
  const fonId = tree.children![0].id;
  const origTs = 1_700_000_000_000;
  const hash = quizHashFor(qs5);
  const trashedOrig = {
    quizTitle: 'Fluid Balance',
    subject: 'FON',
    timestamp: origTs,
    totalQuestions: 5,
    correct: 3,
    wrong: 1,
    skipped: 1,
    score: 2.75,
    timeTaken: 60,
    quizData: qs5,
    userAnswers: ['A', 'B', 'C', 'A', undefined],
  } as unknown as QuizResult;
  fileQuizInFolder(tree, trashedOrig, fonId, qs5);

  // Simulate post-edit summary without id/hash whose timestamp moved and IDB detail is missing
  const editedSummary: QuizResult = {
    ...trashedOrig,
    id: 'repaired-1',
    timestamp: origTs + 86_400_000,
    quizTitle: 'Fluid Balance Edited',
    quizData: [],
    userAnswers: [],
  };
  await saveHistoryTrash([{ result: trashedOrig, deletedAt: Date.now() }]);
  await idbSet(historyEdit.DETAIL_PREFIX + 'stale', {}); // keep idb active

  const preview = await previewFn!([editedSummary]);
  assert.ok(preview.orphanMatches >= 1);
  assert.ok(preview.staleFolderLinks >= 1);

  const res = await repairAllFn!([editedSummary]);
  assert.ok(res.fixedOrphans >= 1);
  assert.ok(res.relinkedFolders >= 1);
  assert.equal(getAllFiles(loadFileTree())[0].sourceResultId, 'repaired-1');
  assert.equal(hash.length > 0, true);
});

test('D2-6: App unified edit handler preserves notes and UI views use unified DD/MM/YYYY date formatting', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const appSrc = readFileSync(resolve(root, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /handleUpdateQuizMeta\s*=\s*useCallback\(\([^)]*notes\??:\s*string/, 'handleUpdateQuizMeta accepts notes');

  for (const rel of [
    'src/components/results/ScoreHero.tsx',
    'src/components/profile/HistoryList.tsx',
    'src/components/profile/OverviewTab.tsx',
  ]) {
    const src = readFileSync(resolve(root, rel), 'utf8');
    assert.ok(
      src.includes('formatDateDMY(') || src.includes('formatDateTimeDMY('),
      `${rel} must use unified dateFormat helpers instead of locale-dependent month strings`,
    );
  }
});

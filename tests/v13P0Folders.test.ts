import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { addFolder, buildFolderIndex, buildFolderMembership, fileQuizInFolder, getQuizFolders } from '../src/utils/quizFolders';
import { ROOT_ID, createFile, createFolder, findDuplicateFile, findNode, getAllFiles, loadFileTree, resetFileTreeCaches, type FileNode } from '../src/utils/fileTree';
import { quizHashFor } from '../src/utils/quizHash';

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
});

test('D1-1: two attempts with same question set (even shuffled) share one quizHash and both resolve via buildFolderIndex / getQuizFolders', () => {
  const tree = loadFileTree();
  createFolder(tree, ROOT_ID, 'FON');
  const fonId = findNode(tree, ROOT_ID)!.children!.find(c => c.name === 'FON')!.id;

  const attempt1: any = {
    id: 'a1',
    timestamp: 100000,
    quizTitle: 'Fluids Test',
    subject: 'FON',
    quizData: qs5,
    userAnswers: ['A', 'B', 'C', 'D', 'A'],
    totalQuestions: 5,
    correct: 5, wrong: 0, skipped: 0,
    quizHash: quizHashFor(qs5),
  };
  const shuffledQs = [qs5[3], qs5[0], qs5[4], qs5[1], qs5[2]];
  // Cloud summary row for attempt2 (no inline quizData, only summary quizHash preserved)
  const attempt2: any = {
    id: 'a2',
    timestamp: 200000,
    quizTitle: 'Fluids Test',
    subject: 'FON',
    quizData: [],
    userAnswers: [],
    totalQuestions: 5,
    correct: 3, wrong: 1, skipped: 1,
    quizHash: quizHashFor(shuffledQs),
  };

  assert.equal(attempt1.quizHash, attempt2.quizHash, 'Order-insensitive hash matches across shuffles');

  // File attempt1 once in FON
  const r1 = fileQuizInFolder(tree, attempt1, fonId, qs5);
  assert.equal(r1.action, 'added');

  // Re-filing attempt2 in the same folder must NOT silently drop it or duplicate it; it returns 'same' and Organizer holds ONE file
  const r2 = fileQuizInFolder(tree, attempt2, fonId, shuffledQs);
  assert.equal(r2.action, 'same');
  assert.equal(getAllFiles(findNode(tree, fonId)!).length, 1, 'Organizer holds exactly one file');

  // Both attempt1 and attempt2 (summary without quizData) must show FON in buildFolderIndex, buildFolderMembership, and getQuizFolders!
  const idx = buildFolderIndex(tree, [attempt1, attempt2]);
  assert.deepEqual(idx.get('a1')?.map(f => f.name), ['FON']);
  assert.deepEqual(idx.get('a2')?.map(f => f.name), ['FON'], 'Second attempt shows the filed folder immediately');
  assert.deepEqual(getQuizFolders(attempt2, tree, [attempt1, attempt2]).map(f => f.name), ['FON']);

  const mem = buildFolderMembership(tree, [attempt1, attempt2]);
  assert.ok(mem[0].keys.has('a1') && mem[0].keys.has('a2'), 'Folder filter matches every attempt of the quiz');
});

test('D1-2: findDuplicateFile hashes ALL questions, not just first/middle/last', () => {
  const tree = loadFileTree();
  createFolder(tree, ROOT_ID, 'MedSurg');
  const folderId = tree.children![0].id;
  createFile(tree, folderId, 'Quiz 1', qs5, ['MSN'], '📄', 1000, 'r1', 1000);

  // Swap Q2 (index 1 — NOT first, middle=2, or last=4) with a totally different question!
  const modifiedQ2 = [
    qs5[0],
    { question: 'DIFFERENT Q2 not in original quiz', options: ['A', 'B'], correctAnswer: 'A' },
    qs5[2],
    qs5[3],
    qs5[4],
  ];
  assert.equal(findDuplicateFile(tree, folderId, { questions: modifiedQ2 }), null, 'Middle-non-center difference is a distinct quiz');

  // Shuffled identical questions MUST match as duplicate even without identical indices
  const shuffled = [qs5[4], qs5[2], qs5[0], qs5[3], qs5[1]];
  assert.ok(findDuplicateFile(tree, folderId, { questions: shuffled }), 'Reordered identical set is recognized as the same quiz');
});

test('D1-3: filing directly into root "Home" is rejected (action = failed) and FolderPickerSheet uses unified filing & notifyOrganizerChanged', () => {
  const tree = loadFileTree();
  const attempt: any = { id: 'x1', timestamp: 5000, quizTitle: 'X', totalQuestions: 5, quizData: qs5 };
  const res = fileQuizInFolder(tree, attempt, ROOT_ID, qs5);
  assert.equal(res.action, 'failed');
  assert.equal(getAllFiles(tree).length, 0);

  const picker = readFileSync(resolve(process.cwd(), 'src/components/shared/FolderPickerSheet.tsx'), 'utf8');
  assert.match(picker, /fileQuizInFolder/);
  assert.match(picker, /addFolder/);
  const lib = readFileSync(resolve(process.cwd(), 'src/components/library/LibraryScreen.tsx'), 'utf8');
  assert.doesNotMatch(lib, /function FolderPickerSheet\(/, 'Duplicate inline picker removed from LibraryScreen');
});

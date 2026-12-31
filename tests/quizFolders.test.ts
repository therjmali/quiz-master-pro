import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { addFolder, buildFolderIndex, buildFolderMembership, fileQuizInFolder, listFolders } from '../src/utils/quizFolders';
import { ROOT_ID, createFile, createFolder, findNode, getAllFiles, loadFileTree, resetFileTreeCaches, type FileNode } from '../src/utils/fileTree';

const R = (id: string | undefined, ts: number, title: string, subject = 'FON'): any => ({ id, timestamp: ts, quizTitle: title, subject, quizData: [], userAnswers: [], totalQuestions: 10, correct: 5, wrong: 3, skipped: 2 });
const H = [R('r1', 1000, 'Specimen'), R('r2', 2000, 'Ulcer'), R(undefined, 3000, 'Triage'), R('r4', 4000, 'Orphan')];

let tree: FileNode;
const idOf = (name: string) => { const hit = (function find(n: FileNode): FileNode | null { if (n.name === name) return n; for (const c of n.children ?? []) { const f = find(c); if (f) return f; } return null; })(tree); return hit!.id; };

beforeEach(() => {
  localStorage.clear(); resetFileTreeCaches();
  tree = loadFileTree();
  createFolder(tree, ROOT_ID, 'Nursing');
  createFolder(tree, idOf('Nursing'), 'FON');
  createFolder(tree, idOf('FON'), 'Unit 2');
  createFolder(tree, ROOT_ID, 'Empty');
  // r1 -> FON, r2 -> Unit 2 (by timestamp link), r3 (no id) -> FON by timestamp, r4 is in no folder
  createFile(tree, idOf('FON'), 'Specimen', [], [], '📄', 1000, 'r1', 1000);
  createFile(tree, idOf('Unit 2'), 'Ulcer', [], [], '📄', 2000, undefined, 2000);
  createFile(tree, idOf('FON'), 'Triage', [], [], '📄', 3000, '3000', 3000);
  createFile(tree, ROOT_ID, 'Loose file', [], [], '📄', 4000, 'r4', 4000);
});

test('index: a quiz maps to the folder its linked file sits directly in (root files = no folder)', () => {
  const idx = buildFolderIndex(tree, H);
  assert.deepEqual(idx.get('r1')!.map(f => f.name), ['FON']);
  assert.deepEqual(idx.get('r1')![0].path, ['Nursing', 'FON']);
  assert.deepEqual(idx.get('r2')!.map(f => f.path.join('/')), ['Nursing/FON/Unit 2'], 'linked by timestamp');
  assert.deepEqual(idx.get('3000')!.map(f => f.name), ['FON'], 'a quiz without a cloud id is keyed by its timestamp');
  assert.equal(idx.has('r4'), false, 'a file in the root Home counts as no folder');
});

test('index: the same quiz in two folders lists both; a file whose quiz is gone matches nothing', () => {
  createFile(tree, idOf('Empty'), 'Specimen copy', [], [], '📄', 1000, 'r1', 1000);
  createFile(tree, idOf('Empty'), 'Ghost', [], [], '📄', 9999, 'ghost', 9999);
  const idx = buildFolderIndex(tree, H);
  assert.deepEqual(idx.get('r1')!.map(f => f.name).sort(), ['Empty', 'FON']);
  assert.equal(idx.size, 3, 'r1, r2 and 3000 only');
});

test('options: every folder in tree order with its path label, empty ones too', () => {
  const opts = listFolders(tree);
  assert.deepEqual(opts.map(o => o.label), ['Nursing', 'Nursing / FON', 'Nursing / FON / Unit 2', 'Empty']);
  assert.deepEqual(opts.map(o => o.depth), [0, 1, 2, 0]);
});

test('membership: a folder holds its own quizzes and its sub-folders\' quizzes; empty folders are left out', () => {
  const m = buildFolderMembership(tree, H);
  const by = Object.fromEntries(m.map(f => [f.label, [...f.keys].sort()]));
  assert.deepEqual(by['Nursing / FON / Unit 2'], ['r2']);
  assert.deepEqual(by['Nursing / FON'], ['3000', 'r1', 'r2']);
  assert.deepEqual(by['Nursing'], ['3000', 'r1', 'r2']);
  assert.equal('Empty' in by, false);
});

test('fileQuizInFolder: added when unfiled, moved when filed elsewhere, same when already there', () => {
  const orphan = H[3];
  // r4 only has a file in the root -> counts as linked, so it MOVES into the folder
  let res = fileQuizInFolder(tree, orphan, idOf('Empty'));
  assert.equal(res.action, 'moved');
  assert.deepEqual(getAllFiles(findNode(tree, idOf('Empty'))!).map(f => f.name), ['Loose file']);
  assert.equal(fileQuizInFolder(tree, orphan, idOf('Empty')).action, 'same');

  const fresh = R('r9', 9000, 'Brand new', 'OBG');
  res = fileQuizInFolder(tree, fresh, idOf('Unit 2'), [{ question: 'Q?', options: ['a', 'b'], correctAnswer: 'a' } as any]);
  assert.equal(res.action, 'added');
  const file = getAllFiles(findNode(tree, idOf('Unit 2'))!).find(f => f.name === 'Brand new')!;
  assert.equal(file.sourceResultId, 'r9'); assert.equal(file.sourceTimestamp, 9000); assert.deepEqual(file.tags, ['OBG']); assert.equal(file.questions!.length, 1);

  assert.equal(fileQuizInFolder(tree, fresh, idOf('Unit 2')).action, 'same');
  assert.equal(fileQuizInFolder(tree, fresh, 'nope').action, 'failed');

  const mv = fileQuizInFolder(tree, H[0], idOf('Unit 2'));
  assert.equal(mv.action, 'moved');
  assert.equal(buildFolderIndex(tree, H).get('r1')!.map(f => f.name).join(), 'Unit 2', 'the card now shows one folder');
  assert.equal(getAllFiles(tree).filter(f => f.sourceResultId === 'r1').length, 1, 'moved, not copied');
});

test('addFolder: creates under a parent, trims, de-duplicates by name, refuses empty', () => {
  const id = addFolder(tree, idOf('Nursing'), '  Pharma   notes ')!;
  assert.ok(id);
  assert.equal(findNode(tree, id)!.name, 'Pharma notes');
  assert.equal(addFolder(tree, idOf('Nursing'), 'pharma NOTES'), id, 'same name (any case) returns the existing folder');
  assert.equal(addFolder(tree, idOf('Nursing'), '   '), null);
  assert.equal(addFolder(tree, 'missing', 'X'), null);
});

/**
 * Which Organizer folder does a quiz live in?
 *
 * Folder membership belongs to the QUIZ (normalized question set `quizHash`), not just one attempt.
 * Every attempt sharing the same question set resolves to the same filed folder(s) via one selector
 * (`getQuizFolders`), `buildFolderIndex`, and `buildFolderMembership`.
 */
import type { QuizQuestion, QuizResult } from '../types/quiz';
import {
  ROOT_ID, createFile, createFolder, findDuplicateFile, findNode, isBookmarksFolder,
  loadFileTree, moveNode, notifyOrganizerChanged, saveFileTree, type FileNode,
} from './fileTree';
import { hasHardLink, resolveLinkedResult } from './historyLink';
import { quizHashFor } from './quizHash';

export interface FolderRef {
  id: string;
  name: string;
  /** folder names from the top, without the hidden "Home" root */
  path: string[];
}

export interface FolderOption extends FolderRef {
  /** "Nursing / FON / Unit 2" */
  label: string;
  depth: number;
}

export interface FolderMembership extends FolderOption {
  /** result keys (id, else timestamp) of every quiz in this folder or below it */
  keys: ReadonlySet<string>;
}

/** Same identity the whole app uses for a history record (id, else the timestamp). */
export const keyOfResult = (r: Pick<QuizResult, 'id' | 'timestamp'>): string => r.id || String(r.timestamp);

export const folderLabel = (path: readonly string[]): string => path.join(' / ');

/** Full order-insensitive hash of a result (stored summary hash OR computed from inline quizData). */
export const hashOfResult = (r: Pick<QuizResult, 'quizHash' | 'quizData'>): string =>
  r.quizHash || (r.quizData?.length ? quizHashFor(r.quizData) : '');

/** Full order-insensitive hash of a tree file (stored hash OR computed from file questions). */
export const hashOfFile = (f: Pick<FileNode, 'quizHash' | 'questions'>): string =>
  f.quizHash || (f.questions?.length ? quizHashFor(f.questions) : '');

interface HistoryLookup {
  byId: Map<string, QuizResult>;
  byTs: Map<string, QuizResult>;
  byHash: Map<string, QuizResult[]>;
}

function lookupOf(history: readonly QuizResult[]): HistoryLookup {
  const byId = new Map<string, QuizResult>();
  const byTs = new Map<string, QuizResult>();
  const byHash = new Map<string, QuizResult[]>();
  for (const r of history) {
    if (r.id) byId.set(r.id, r);
    byTs.set(String(r.timestamp), r);
    const h = hashOfResult(r);
    if (h) {
      const bucket = byHash.get(h);
      if (bucket) bucket.push(r);
      else byHash.set(h, [r]);
    }
  }
  return { byId, byTs, byHash };
}

/** All history records that match this Organizer file (hard link + any attempt sharing its question-set hash). */
function recordsOf(file: FileNode, lk: HistoryLookup, history: readonly QuizResult[]): QuizResult[] {
  const matched: QuizResult[] = [];
  const seen = new Set<string>();
  const add = (r: QuizResult) => {
    const k = keyOfResult(r);
    if (!seen.has(k)) { seen.add(k); matched.push(r); }
  };

  // 1) Direct hard link
  let direct: QuizResult | null = null;
  if (file.sourceResultId) {
    direct = lk.byId.get(file.sourceResultId) ?? lk.byTs.get(file.sourceResultId) ?? null;
  }
  if (!direct && file.sourceTimestamp) {
    direct = lk.byTs.get(String(file.sourceTimestamp)) ?? null;
  }
  if (direct) add(direct);

  // 2) Full question-set hash matches ALL attempts of the same quiz
  const fHash = hashOfFile(file) || (direct ? hashOfResult(direct) : '');
  if (fHash) {
    const sameSet = lk.byHash.get(fHash);
    if (sameSet) for (const r of sameSet) add(r);
  }

  // 3) Unlinked legacy files only: fall back conservatively
  if (matched.length === 0 && !hasHardLink(file)) {
    const legacy = resolveLinkedResult(file, history as QuizResult[]);
    if (legacy) add(legacy);
  }
  return matched;
}

/** Folder(s) each quiz attempt sits directly in (root "Home" counts as Unfiled). */
export function buildFolderIndex(root: FileNode, history: readonly QuizResult[]): Map<string, FolderRef[]> {
  const out = new Map<string, FolderRef[]>();
  if (!root || !history.length) return out;
  const lk = lookupOf(history);
  const walk = (node: FileNode, path: string[]) => {
    if (node.id !== ROOT_ID && isBookmarksFolder(node)) return;
    const here = node.id === ROOT_ID ? path : [...path, node.name];
    for (const c of node.children ?? []) {
      if (c.type === 'folder') { if (!isBookmarksFolder(c)) walk(c, here); continue; }
      if (c.type !== 'file' || node.id === ROOT_ID) continue;
      const ref: FolderRef = { id: node.id, name: node.name, path: here };
      for (const r of recordsOf(c, lk, history)) {
        const key = keyOfResult(r);
        const list = out.get(key);
        if (!list) out.set(key, [ref]);
        else if (!list.some(x => x.id === ref.id)) list.push(ref);
      }
    }
  };
  walk(root, []);
  return out;
}

/** Single unified selector: which Organizer folder(s) does this quiz belong to? */
export function getQuizFolders(
  record: Pick<QuizResult, 'id' | 'timestamp' | 'quizHash' | 'quizData'>,
  root?: FileNode | null,
  history?: readonly QuizResult[],
): FolderRef[] {
  const tree = root ?? loadFileTree();
  if (!tree) return [];
  if (history && history.length > 0) {
    const hit = buildFolderIndex(tree, history).get(keyOfResult(record));
    if (hit && hit.length > 0) return hit;
  }
  const targetHash = hashOfResult(record);
  const targetId = record.id;
  const targetTs = String(record.timestamp);
  const out: FolderRef[] = [];

  const walk = (node: FileNode, path: string[]) => {
    if (node.id !== ROOT_ID && isBookmarksFolder(node)) return;
    const here = node.id === ROOT_ID ? path : [...path, node.name];
    for (const c of node.children ?? []) {
      if (c.type === 'folder') { if (!isBookmarksFolder(c)) walk(c, here); continue; }
      if (c.type !== 'file' || node.id === ROOT_ID) continue;
      const fHash = hashOfFile(c);
      const matchLink =
        (targetId && c.sourceResultId === targetId) ||
        c.sourceResultId === targetTs ||
        (c.sourceTimestamp !== undefined && String(c.sourceTimestamp) === targetTs);
      const matchHash = !!(targetHash && fHash && targetHash === fHash);
      if (matchLink || matchHash) {
        if (!out.some(f => f.id === node.id)) out.push({ id: node.id, name: node.name, path: here });
      }
    }
  };
  walk(tree, []);
  return out;
}

/** Every folder of the tree, in tree order, for a dropdown (empty folders included; Bookmarks & root Home excluded). */
export function listFolders(root: FileNode): FolderOption[] {
  const out: FolderOption[] = [];
  const walk = (node: FileNode, path: string[]) => {
    for (const c of node.children ?? []) {
      if (c.type !== 'folder' || isBookmarksFolder(c)) continue;
      const p = [...path, c.name];
      out.push({ id: c.id, name: c.name, path: p, label: folderLabel(p), depth: p.length - 1 });
      walk(c, p);
    }
  };
  if (root) walk(root, []);
  return out;
}

/** Folders that hold at least one quiz of the history (sub-folders count for their parents; Bookmarks excluded), for filtering. */
export function buildFolderMembership(root: FileNode, history: readonly QuizResult[]): FolderMembership[] {
  const out: FolderMembership[] = [];
  if (!root || !history.length) return out;
  const lk = lookupOf(history);
  const collect = (node: FileNode, path: string[]): Set<string> => {
    const keys = new Set<string>();
    if (node.id !== ROOT_ID && isBookmarksFolder(node)) return keys;
    const here = node.id === ROOT_ID ? path : [...path, node.name];
    if (node.id !== ROOT_ID) out.push({ id: node.id, name: node.name, path: here, label: folderLabel(here), depth: here.length - 1, keys });
    for (const c of node.children ?? []) {
      if (c.type === 'folder') { if (!isBookmarksFolder(c)) for (const k of collect(c, here)) keys.add(k); }
      else if (c.type === 'file') {
        for (const r of recordsOf(c, lk, history)) keys.add(keyOfResult(r));
      }
    }
    return keys;
  };
  collect(root, []);
  return out.filter(f => f.keys.size > 0).sort((a, b) => a.label.localeCompare(b.label));
}

/** All Organizer files (anywhere except Bookmarks) that belong to this quiz (by hard link OR full question-set hash). */
function linkedFiles(root: FileNode, result: Pick<QuizResult, 'id' | 'timestamp' | 'quizHash' | 'quizData'>, targetHash?: string): { file: FileNode; parent: FileNode }[] {
  const out: { file: FileNode; parent: FileNode }[] = [];
  const id = result.id;
  const ts = String(result.timestamp);
  const qHash = targetHash || hashOfResult(result);
  const walk = (node: FileNode) => {
    if (node.id !== ROOT_ID && isBookmarksFolder(node)) return;
    for (const c of node.children ?? []) {
      if (c.type === 'folder') { if (!isBookmarksFolder(c)) walk(c); continue; }
      if (c.type !== 'file') continue;
      const fHash = hashOfFile(c);
      const hitLink = (id && c.sourceResultId === id) || c.sourceResultId === ts || (c.sourceTimestamp && String(c.sourceTimestamp) === ts);
      const hitHash = !!(qHash && fHash && qHash === fHash);
      if (hitLink || hitHash) out.push({ file: c, parent: node });
    }
  };
  walk(root);
  return out;
}

export type FileInFolderAction = 'added' | 'moved' | 'same' | 'failed';

/**
 * Files a quiz in `folderId` cleanly using quiz-set identity:
 *  - invalid folder / root "Home" / Bookmarks -> 'failed' (never pretends to file unfiled);
 *  - already linked (by id/ts OR matching `quizHash`) in `folderId` -> backfills hash/qs if missing, returns 'same';
 *  - linked from a file in another folder -> moves that single file into `folderId` ('moved'), never creating duplicates;
 *  - not in any folder yet -> creates one linked file with `quizHash` ('added'), verifying insertion before reporting 'added'.
 */
export function fileQuizInFolder(
  root: FileNode,
  result: QuizResult,
  folderId: string,
  questions: QuizQuestion[] = [],
  customName?: string,
): { tree: FileNode; action: FileInFolderAction } {
  if (!folderId || folderId === ROOT_ID) return { tree: root, action: 'failed' };
  const target = findNode(root, folderId);
  if (!target || target.type !== 'folder' || isBookmarksFolder(target)) return { tree: root, action: 'failed' };

  const effectiveQuestions = questions.length > 0 ? questions : (result.quizData || []);
  const qHash = hashOfResult(result) || (effectiveQuestions.length > 0 ? quizHashFor(effectiveQuestions) : '');
  const links = linkedFiles(root, result, qHash);

  const enrichFile = (file: FileNode): boolean => {
    let dirty = false;
    if (qHash && !file.quizHash) { file.quizHash = qHash; dirty = true; }
    if ((!file.questions || file.questions.length === 0) && effectiveQuestions.length > 0) {
      file.questions = effectiveQuestions;
      dirty = true;
    }
    return dirty;
  };

  if (links.some(l => l.parent.id === folderId)) {
    const match = links.find(l => l.parent.id === folderId)!;
    if (enrichFile(match.file)) {
      saveFileTree(root);
      notifyOrganizerChanged();
    }
    return { tree: root, action: 'same' };
  }

  if (links.length > 0) {
    // Move the existing copy (even if from another attempt of the same quiz or sitting loose in Home)
    enrichFile(links[0].file);
    moveNode(root, links[0].file.id, folderId);
    saveFileTree(root);
    notifyOrganizerChanged();
    return { tree: root, action: 'moved' };
  }

  const name = (customName || result.quizTitle || '').trim() || `Quiz · ${result.totalQuestions} Questions`;
  const beforeCount = (target.children ?? []).length;
  const dup = findDuplicateFile(root, folderId, {
    questions: effectiveQuestions,
    sourceResultId: result.id || String(result.timestamp),
    sourceTimestamp: result.timestamp,
    quizHash: qHash,
  });
  if (dup) {
    if (enrichFile(dup)) { saveFileTree(root); notifyOrganizerChanged(); }
    return { tree: root, action: 'same' };
  }

  createFile(
    root,
    folderId,
    name,
    effectiveQuestions,
    result.subject ? [result.subject] : [],
    '📄',
    result.timestamp,
    result.id || String(result.timestamp),
    result.timestamp,
    qHash,
  );
  const afterCount = (findNode(root, folderId)?.children ?? []).length;
  if (afterCount <= beforeCount) return { tree: root, action: 'failed' };

  saveFileTree(root);
  notifyOrganizerChanged();
  return { tree: root, action: 'added' };
}

/** Creates a folder under `parentId` and returns its id (null when the name is empty or the parent is missing/Bookmarks). */
export function addFolder(root: FileNode, parentId: string, name: string): string | null {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (clean.toLowerCase() === 'bookmarks') return null;
  const parent = findNode(root, parentId);
  if (!clean || !parent || parent.type !== 'folder' || isBookmarksFolder(parent)) return null;
  const dup = (parent.children ?? []).find(c => c.type === 'folder' && c.name.toLowerCase() === clean.toLowerCase());
  if (dup) return dup.id;
  createFolder(root, parentId, clean);
  const added = (findNode(root, parentId)?.children ?? []).filter(c => c.type === 'folder' && c.name === clean).pop();
  if (added) notifyOrganizerChanged();
  return added ? added.id : null;
}

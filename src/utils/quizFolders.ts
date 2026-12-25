/**
 * Which Organizer folder does a quiz live in?
 *
 * A quiz of the History is "in" a folder when an Organizer file inside that folder links to it
 * (sourceResultId / sourceTimestamp, see utils/historyLink.ts - the one place that decides the link).
 * Everything here is pure data work on the tree and the history list; nothing touches storage except
 * `fileQuizInFolder` / `addFolder`, which change the tree they are given and save it like the Organizer does.
 *
 * Two views of the same fact, because the screens need two different answers:
 *  - `buildFolderIndex`      -> the folder(s) a quiz sits DIRECTLY in (what a Library card shows);
 *  - `buildFolderMembership` -> every folder with the quizzes under it, sub-folders included
 *                               (what a "filter by folder" picks, same rule as the Library folder filter).
 */
import type { QuizQuestion, QuizResult } from '../types/quiz';
import { ROOT_ID, createFile, createFolder, findNode, isBookmarksFolder, moveNode, notifyOrganizerChanged, saveFileTree, type FileNode } from './fileTree';
import { hasHardLink, resolveLinkedResult } from './historyLink';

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

interface HistoryLookup { byId: Map<string, QuizResult>; byTs: Map<string, QuizResult> }

function lookupOf(history: readonly QuizResult[]): HistoryLookup {
  const byId = new Map<string, QuizResult>();
  const byTs = new Map<string, QuizResult>();
  for (const r of history) {
    if (r.id) byId.set(r.id, r);
    byTs.set(String(r.timestamp), r);
  }
  return { byId, byTs };
}

/** The history record an Organizer file belongs to: hard link first, then (unlinked legacy files only) the shared resolver. */
function recordOf(file: FileNode, lk: HistoryLookup, history: readonly QuizResult[]): QuizResult | null {
  if (file.sourceResultId) {
    const hit = lk.byId.get(file.sourceResultId) ?? lk.byTs.get(file.sourceResultId);
    if (hit) return hit;
  }
  if (file.sourceTimestamp) {
    const hit = lk.byTs.get(String(file.sourceTimestamp));
    if (hit) return hit;
  }
  if (hasHardLink(file)) return null; // linked, but that quiz is gone: never guess by title
  return resolveLinkedResult(file, history as QuizResult[]);
}

/** Folder(s) each quiz sits directly in (files that live in the root "Home" count as "no folder"). */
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
      const r = recordOf(c, lk, history);
      if (!r) continue;
      const key = keyOfResult(r);
      const list = out.get(key);
      const ref: FolderRef = { id: node.id, name: node.name, path: here };
      if (!list) out.set(key, [ref]);
      else if (!list.some(x => x.id === ref.id)) list.push(ref);
    }
  };
  walk(root, []);
  return out;
}

/** Every folder of the tree, in tree order, for a dropdown (empty folders included; Bookmarks excluded). */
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
    // the set is filled below; the entry shares it, so a parent ends up holding its sub-folders' quizzes too
    if (node.id !== ROOT_ID) out.push({ id: node.id, name: node.name, path: here, label: folderLabel(here), depth: here.length - 1, keys });
    for (const c of node.children ?? []) {
      if (c.type === 'folder') { if (!isBookmarksFolder(c)) for (const k of collect(c, here)) keys.add(k); }
      else if (c.type === 'file') {
        const r = recordOf(c, lk, history);
        if (r) keys.add(keyOfResult(r));
      }
    }
    return keys;
  };
  collect(root, []);
  return out.filter(f => f.keys.size > 0).sort((a, b) => a.label.localeCompare(b.label));
}

/** All Organizer files (anywhere except Bookmarks) that link to this result. */
function linkedFiles(root: FileNode, result: QuizResult): { file: FileNode; parent: FileNode }[] {
  const out: { file: FileNode; parent: FileNode }[] = [];
  const id = result.id;
  const ts = String(result.timestamp);
  const walk = (node: FileNode) => {
    if (node.id !== ROOT_ID && isBookmarksFolder(node)) return;
    for (const c of node.children ?? []) {
      if (c.type === 'folder') { if (!isBookmarksFolder(c)) walk(c); continue; }
      if (c.type !== 'file') continue;
      const hit = (id && c.sourceResultId === id) || c.sourceResultId === ts || (c.sourceTimestamp && String(c.sourceTimestamp) === ts);
      if (hit) out.push({ file: c, parent: node });
    }
  };
  walk(root);
  return out;
}

export type FileInFolderAction = 'added' | 'moved' | 'same' | 'noop';

/**
 * Files a quiz in `folderId`, the way the Edit window does:
 *  - already linked from a file in that folder   -> nothing to do ('same');
 *  - linked from a file somewhere else           -> that file moves ('moved'), so the card shows one folder;
 *  - not in any folder yet                       -> a new linked file is created ('added').
 * Never deletes anything. `questions` fills a newly created file (the caller loads them from the device).
 */
export function fileQuizInFolder(root: FileNode, result: QuizResult, folderId: string, questions: QuizQuestion[] = []): { tree: FileNode; action: FileInFolderAction } {
  const target = findNode(root, folderId);
  if (!target || target.type !== 'folder' || isBookmarksFolder(target)) return { tree: root, action: 'noop' };
  const links = linkedFiles(root, result);
  if (links.some(l => l.parent.id === folderId)) return { tree: root, action: 'same' };
  if (links.length > 0) {
    // the first one in tree order is "the" folder of the quiz; a copy kept elsewhere stays where it is
    moveNode(root, links[0].file.id, folderId);
    saveFileTree(root);
    notifyOrganizerChanged();
    return { tree: root, action: 'moved' };
  }
  const name = result.quizTitle || `Quiz · ${result.totalQuestions} Questions`;
  createFile(root, folderId, name, questions, result.subject ? [result.subject] : [], '📄', result.timestamp, result.id || String(result.timestamp), result.timestamp);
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

/**
 * Repair for quizzes damaged by the old Library edit (date / time changed on a record without an id):
 * the original ended up in Trash holding its questions, and the edited copy in the Library had none, so it
 * would not open. This re-attaches the questions to the edited copy and takes the leftover out of Trash.
 *
 * A trashed record is only used when it matches exactly ONE history record that has no saved questions, on
 * every number of the attempt (question count, correct, wrong, skipped, score, time taken). Idempotent.
 */
import type { QuizResult } from '../types/quiz';
import { idbGetMulti, idbSet } from './indexedDB';
import { loadHistoryTrash, deleteFromHistoryTrash, resultKey, type TrashedResult } from './historyTrash';
import { DETAIL_PREFIX, resultKeyOf } from './historyEdit';
import { getAllFiles, loadFileTree, notifyOrganizerChanged, updateNode, type FileNode } from './fileTree';
import { quizHashFor } from './quizHash';

const same = (a: QuizResult, b: QuizResult) =>
  a.totalQuestions === b.totalQuestions && a.correct === b.correct && a.wrong === b.wrong && a.skipped === b.skipped &&
  Math.round(a.score ?? 0) === Math.round(b.score ?? 0) && Math.abs((a.timeTaken ?? 0) - (b.timeTaken ?? 0)) < 1;

/** Pure matching step (unit-tested): which trash entries belong to which orphaned history record. */
export function matchOrphans(orphans: readonly QuizResult[], trash: readonly TrashedResult[]): Array<{ orphan: QuizResult; from: TrashedResult }> {
  const out: Array<{ orphan: QuizResult; from: TrashedResult }> = [];
  const used = new Set<string>();
  for (const orphan of orphans) {
    const cands = trash.filter(t =>
      (t.result.quizData?.length ?? 0) > 0 && !used.has(resultKey(t.result)) &&
      t.result.timestamp !== orphan.timestamp && same(t.result, orphan));
    if (cands.length !== 1) continue; // none, or ambiguous: never guess
    const rivals = orphans.filter(o => o !== orphan && same(cands[0].result, o));
    if (rivals.length) continue;
    used.add(resultKey(cands[0].result));
    out.push({ orphan, from: cands[0] });
  }
  return out;
}

/** Returns how many quizzes were repaired. */
export async function repairOrphanedEdits(history: readonly QuizResult[]): Promise<number> {
  const trash = await loadHistoryTrash();
  if (!trash.length || !history.length) return 0;
  const lite = history.filter(r => !(r.quizData?.length));
  if (!lite.length) return 0;
  const keys = [...new Set(lite.flatMap(r => [DETAIL_PREFIX + r.timestamp, ...(r.id ? [DETAIL_PREFIX + r.id] : [])]))];
  const have = await idbGetMulti<QuizResult>(keys);
  const hasQuestions = (k: string) => ((have.get(k)?.quizData?.length) ?? 0) > 0;
  const orphans = lite.filter(r => !hasQuestions(DETAIL_PREFIX + r.timestamp) && !(r.id && hasQuestions(DETAIL_PREFIX + r.id)));
  if (!orphans.length) return 0;
  const matches = matchOrphans(orphans, trash);
  for (const { orphan, from } of matches) {
    const repaired: QuizResult = { ...from.result, id: orphan.id ?? from.result.id, timestamp: orphan.timestamp, quizTitle: orphan.quizTitle, subject: orphan.subject, notes: orphan.notes };
    await idbSet(DETAIL_PREFIX + orphan.timestamp, repaired);
    if (orphan.id) await idbSet(DETAIL_PREFIX + orphan.id, repaired);
  }
  if (matches.length) await deleteFromHistoryTrash(matches.map(m => resultKey(m.from.result)));
  return matches.length;
}

export interface HistoryRepairPreview {
  orphanMatches: number;
  missingHashes: number;
  staleFolderLinks: number;
  invalidEntries: number;
  totalIssues: number;
  details: string[];
}

export interface HistoryRepairResult {
  fixedOrphans: number;
  backfilledHashes: number;
  relinkedFolders: number;
  updatedHistory: QuizResult[];
  details: string[];
}

function findStaleFolderRepairs(
  history: readonly QuizResult[],
  recoveredHashes: Map<string, string>,
  orphanByOldTs: Map<number, QuizResult>,
): Array<{ file: FileNode; target: QuizResult; hash: string }> {
  const tree = loadFileTree();
  const files = getAllFiles(tree);
  if (!files.length || !history.length) return [];

  const byId = new Set(history.map(r => r.id).filter(Boolean));
  const byTs = new Set(history.map(r => r.timestamp));
  const byHash = new Map<string, QuizResult[]>();
  for (const r of history) {
    const h = r.quizHash || recoveredHashes.get(resultKeyOf(r)) || (r.quizData?.length ? quizHashFor(r.quizData) : '');
    if (!h) continue;
    const arr = byHash.get(h);
    if (arr) arr.push(r);
    else byHash.set(h, [r]);
  }

  const out: Array<{ file: FileNode; target: QuizResult; hash: string }> = [];
  for (const f of files) {
    const hasIdRef = !!(f.sourceResultId && (byId.has(f.sourceResultId) || byTs.has(Number(f.sourceResultId))));
    const hasTsRef = !!(f.sourceTimestamp && byTs.has(f.sourceTimestamp));
    if (hasIdRef && (!f.sourceTimestamp || hasTsRef)) continue;

    // 1) Try orphan link matched directly by trashed original timestamp
    const viaOrphan = f.sourceTimestamp ? orphanByOldTs.get(f.sourceTimestamp) : undefined;
    if (viaOrphan) {
      const hash = viaOrphan.quizHash || recoveredHashes.get(resultKeyOf(viaOrphan)) || f.quizHash || '';
      out.push({ file: f, target: viaOrphan, hash });
      continue;
    }

    // 2) Try exact quizHash (or file question hash) when target id/timestamp is missing
    const fHash = f.quizHash || (f.questions?.length ? quizHashFor(f.questions) : '');
    if (!fHash) continue;
    const cands = byHash.get(fHash) || [];
    if (cands.length > 0) {
      const sorted = [...cands].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      const target = sorted[0];
      if (!hasIdRef || !hasTsRef || f.sourceResultId !== resultKeyOf(target) || f.sourceTimestamp !== target.timestamp) {
        out.push({ file: f, target, hash: fHash });
      }
    }
  }
  return out;
}

async function inspectHistoryState(history: readonly QuizResult[]) {
  const details: string[] = [];
  const trash = await loadHistoryTrash();
  const keys = history.length
    ? [...new Set(history.flatMap(r => [DETAIL_PREFIX + r.timestamp, ...(r.id ? [DETAIL_PREFIX + r.id] : [])]))]
    : [];
  const have = keys.length ? await idbGetMulti<QuizResult>(keys) : new Map<string, QuizResult>();
  const getDetail = (r: QuizResult) => have.get(DETAIL_PREFIX + r.timestamp) ?? (r.id ? have.get(DETAIL_PREFIX + r.id) : undefined);

  const lite = history.filter(r => !(r.quizData?.length));
  const orphans = lite.filter(r => !(getDetail(r)?.quizData?.length));
  const matches = orphans.length && trash.length ? matchOrphans(orphans, trash) : [];

  const recoveredHashes = new Map<string, string>();
  const orphanByOldTs = new Map<number, QuizResult>();
  for (const m of matches) {
    if (m.from.result.quizData?.length) {
      recoveredHashes.set(resultKeyOf(m.orphan), quizHashFor(m.from.result.quizData));
    }
    orphanByOldTs.set(m.from.result.timestamp, m.orphan);
  }
  if (matches.length) details.push(`${matches.length} orphaned edited quiz(zes) can recover questions from Trash`);

  const missingHashes: Array<{ index: number; hash: string; detailKey?: string; detail?: QuizResult }> = [];
  for (let i = 0; i < history.length; i++) {
    const r = history[i];
    if (r.quizHash) continue;
    const d = getDetail(r);
    const qs = r.quizData?.length ? r.quizData : d?.quizData?.length ? d.quizData : undefined;
    const hash = qs ? quizHashFor(qs) : recoveredHashes.get(resultKeyOf(r)) || '';
    if (hash) {
      missingHashes.push({ index: i, hash, detailKey: d ? (r.id ? DETAIL_PREFIX + r.id : DETAIL_PREFIX + r.timestamp) : undefined, detail: d });
    }
  }
  if (missingHashes.length) details.push(`${missingHashes.length} quiz record(s) missing question hash can be backfilled`);

  const folderRepairs = findStaleFolderRepairs(history, recoveredHashes, orphanByOldTs);
  if (folderRepairs.length) details.push(`${folderRepairs.length} folder link(s) point to outdated quiz ID/date`);

  let invalidEntries = 0;
  for (const r of history) {
    const badTs = !Number.isFinite(r.timestamp) || r.timestamp <= 0;
    const badPct = typeof r.percentage === 'number' && (!Number.isFinite(r.percentage) || r.percentage < 0 || r.percentage > 100);
    const badCounts = (r.totalQuestions ?? 0) > 0 && ((r.correct ?? 0) + (r.wrong ?? 0) + (r.skipped ?? 0)) > (r.totalQuestions ?? 0);
    if (badTs || badPct || badCounts) invalidEntries++;
  }
  if (invalidEntries) details.push(`${invalidEntries} entry(s) have anomalous timestamp or count metadata`);

  return { matches, missingHashes, folderRepairs, invalidEntries, recoveredHashes, details };
}

/** Non-destructive health scan for D2 / Settings Data Self-Check & Repair. */
export async function previewHistoryRepair(history: readonly QuizResult[]): Promise<HistoryRepairPreview> {
  const { matches, missingHashes, folderRepairs, invalidEntries, details } = await inspectHistoryState(history);
  return {
    orphanMatches: matches.length,
    missingHashes: missingHashes.length,
    staleFolderLinks: folderRepairs.length,
    invalidEntries,
    totalIssues: matches.length + missingHashes.length + folderRepairs.length + invalidEntries,
    details,
  };
}

/** Repairs orphan Trash matches, backfills missing quiz hashes, and relinks stale Organizer folder links. */
export async function repairHistoryData(history: readonly QuizResult[]): Promise<HistoryRepairResult> {
  const { matches, missingHashes, folderRepairs, recoveredHashes, details } = await inspectHistoryState(history);
  for (const { orphan, from } of matches) {
    const qHash = from.result.quizData?.length ? quizHashFor(from.result.quizData) : orphan.quizHash;
    const repaired: QuizResult = {
      ...from.result,
      id: orphan.id ?? from.result.id,
      timestamp: orphan.timestamp,
      quizTitle: orphan.quizTitle,
      subject: orphan.subject,
      notes: orphan.notes,
      ...(qHash ? { quizHash: qHash } : {}),
    };
    await idbSet(DETAIL_PREFIX + orphan.timestamp, repaired);
    if (orphan.id) await idbSet(DETAIL_PREFIX + orphan.id, repaired);
  }
  if (matches.length) {
    await deleteFromHistoryTrash(matches.map(m => resultKey(m.from.result)));
  }

  const updatedHistory = [...history];
  let backfilledHashes = 0;
  for (const item of missingHashes) {
    const cur = updatedHistory[item.index];
    if (!cur.quizHash) {
      updatedHistory[item.index] = { ...cur, quizHash: item.hash };
      backfilledHashes++;
    }
    if (item.detail && item.detailKey && !item.detail.quizHash) {
      await idbSet(item.detailKey, { ...item.detail, quizHash: item.hash });
    }
  }
  // Ensure newly orphan-recovered items carry their hash on updatedHistory too
  for (let i = 0; i < updatedHistory.length; i++) {
    if (!updatedHistory[i].quizHash) {
      const rec = recoveredHashes.get(resultKeyOf(updatedHistory[i]));
      if (rec) {
        updatedHistory[i] = { ...updatedHistory[i], quizHash: rec };
        backfilledHashes++;
      }
    }
  }

  let relinkedFolders = 0;
  if (folderRepairs.length) {
    const tree = loadFileTree();
    for (const rep of folderRepairs) {
      const patch: Partial<Pick<FileNode, 'sourceResultId' | 'sourceTimestamp' | 'quizHash'>> = {
        sourceResultId: resultKeyOf(rep.target),
        sourceTimestamp: rep.target.timestamp,
      };
      if (rep.hash && rep.file.quizHash !== rep.hash) patch.quizHash = rep.hash;
      updateNode(tree, rep.file.id, patch);
      relinkedFolders++;
    }
    if (relinkedFolders) notifyOrganizerChanged();
  }

  return {
    fixedOrphans: matches.length,
    backfilledHashes,
    relinkedFolders,
    updatedHistory,
    details,
  };
}

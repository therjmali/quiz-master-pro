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
import { listBackups, readBackupSections } from '../platform/backup/engine';
import { unshardHistory } from '../platform/cloud/sections';
import { formatDateDMY } from './dateFormat';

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

export interface DateRepairCandidate {
  resultKey: string;
  id?: string;
  title?: string;
  currentTs: number;
  recoveredTs: number;
  backupId: string;
}

export interface TitleRepairCandidate {
  resultKey: string;
  id?: string;
  timestamp: number;
  currentTitle?: string;
  currentSubject?: string;
  suggestedTitle: string;
  suggestedSubject?: string;
  quizHash: string;
}

export interface HistoryRepairPreview {
  orphanMatches: number;
  missingHashes: number;
  staleFolderLinks: number;
  overwrittenDates: number;
  leftoverTitles: number;
  invalidEntries: number;
  totalIssues: number;
  dateRepairs: DateRepairCandidate[];
  titleRepairs: TitleRepairCandidate[];
  details: string[];
}

export interface HistoryRepairResult {
  fixedOrphans: number;
  backfilledHashes: number;
  relinkedFolders: number;
  restoredDates: number;
  restoredTitles: number;
  updatedHistory: QuizResult[];
  details: string[];
}

const normTitleCmp = (s?: string) =>
  String(s || '')
    .replace(/\s*—\s*(Practice|Round)\s*#?\d+$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * Pure scanner (unit-tested): compare current history against a backup history array by `id`,
 * flagging overwritten timestamps (especially midnight/zero-second overwrites or earlier backup originals).
 */
export function scanBackupDateConflicts(
  history: readonly QuizResult[],
  backupHistory: readonly { id?: string; timestamp?: number; quizTitle?: string }[],
  backupId = '',
): DateRepairCandidate[] {
  if (!history.length || !backupHistory.length) return [];
  const byId = new Map<string, { id: string; timestamp: number; quizTitle?: string }>();
  for (const r of backupHistory) {
    if (r.id && typeof r.timestamp === 'number' && Number.isFinite(r.timestamp) && r.timestamp > 0) {
      byId.set(r.id, { id: r.id, timestamp: r.timestamp, quizTitle: r.quizTitle });
    }
  }
  const out: DateRepairCandidate[] = [];
  for (const cur of history) {
    if (!cur.id) continue;
    const bak = byId.get(cur.id);
    if (!bak || bak.timestamp === cur.timestamp) continue;
    const dCur = new Date(cur.timestamp);
    const dBak = new Date(bak.timestamp);
    const zeroedOverwrite = dCur.getSeconds() === 0 && dCur.getMilliseconds() === 0 && (dBak.getSeconds() !== 0 || dBak.getMilliseconds() !== 0);
    const movedEarlier = Math.abs(cur.timestamp - bak.timestamp) >= 60_000;
    if (zeroedOverwrite || (movedEarlier && bak.timestamp < cur.timestamp)) {
      out.push({
        resultKey: resultKeyOf(cur),
        id: cur.id,
        title: cur.quizTitle || bak.quizTitle,
        currentTs: cur.timestamp,
        recoveredTs: bak.timestamp,
        backupId,
      });
    }
  }
  return out;
}

/**
 * Pure scanner (unit-tested): match attempts against saved quiz FileNodes by `quizHash` to spot
 * leftover titles/subjects copied from a prior session.
 */
export function findLeftoverTitleRepairs(
  history: readonly QuizResult[],
  files: readonly FileNode[],
): TitleRepairCandidate[] {
  if (!history.length || !files.length) return [];
  const byHash = new Map<string, FileNode[]>();
  for (const f of files) {
    if (f.type !== 'file') continue;
    const h = f.quizHash || (f.questions?.length ? quizHashFor(f.questions) : '');
    if (!h) continue;
    const arr = byHash.get(h);
    if (arr) arr.push(f);
    else byHash.set(h, [f]);
  }
  const out: TitleRepairCandidate[] = [];
  for (const r of history) {
    const h = r.quizHash || (r.quizData?.length ? quizHashFor(r.quizData) : '');
    if (!h) continue;
    const matches = byHash.get(h);
    if (!matches || matches.length !== 1) continue;
    const f = matches[0];
    const baseCur = normTitleCmp(r.quizTitle);
    const baseFile = normTitleCmp(f.name);
    if (!baseFile) continue;
    const titleMismatch = !baseCur || (baseCur !== baseFile && !baseFile.startsWith(baseCur) && !baseCur.startsWith(baseFile));
    const fileSubj = f.tags?.[0]?.trim();
    if (titleMismatch) {
      out.push({
        resultKey: resultKeyOf(r),
        id: r.id,
        timestamp: r.timestamp,
        currentTitle: r.quizTitle,
        currentSubject: r.subject,
        suggestedTitle: f.name,
        suggestedSubject: fileSubj || r.subject,
        quizHash: h,
      });
    }
  }
  return out;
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
  if (folderRepairs.length) details.push(`${folderRepairs.length} folder link(s) missing or pointing to outdated quiz ID/date`);

  // Scan auto/manual backups for earlier timestamps matched by id (non-destructive preview)
  const dateRepairMap = new Map<string, DateRepairCandidate>();
  try {
    const backups = (await listBackups()).slice(0, 8);
    for (const b of backups) {
      if (b.problem) continue;
      const sections = await readBackupSections(b.id, 'hist:').catch(() => null);
      if (!sections || !Object.keys(sections).length) continue;
      const bakHistory = unshardHistory(sections);
      for (const c of scanBackupDateConflicts(history, bakHistory, b.id)) {
        if (!dateRepairMap.has(c.resultKey)) dateRepairMap.set(c.resultKey, c);
      }
    }
  } catch { /* ignore backup read errors during self-check */ }
  const dateRepairs = Array.from(dateRepairMap.values());
  if (dateRepairs.length) {
    const sample = dateRepairs.slice(0, 2).map(d => `"${d.title || 'Quiz'}" (${formatDateDMY(d.currentTs)} → ${formatDateDMY(d.recoveredTs)})`).join(', ');
    details.push(`${dateRepairs.length} attempt date(s) differ from earlier backup (${sample})`);
  }

  // Scan leftover titles/subjects against saved Organizer quiz files by quizHash
  const workingHistory = history.map((r, i) => {
    const mh = missingHashes.find(x => x.index === i);
    const rec = recoveredHashes.get(resultKeyOf(r));
    const h = r.quizHash || mh?.hash || rec;
    return h ? { ...r, quizHash: h } : r;
  });
  let titleRepairs: TitleRepairCandidate[] = [];
  try {
    titleRepairs = findLeftoverTitleRepairs(workingHistory, getAllFiles(loadFileTree()));
    if (titleRepairs.length) {
      details.push(`${titleRepairs.length} attempt(s) matched by quizHash appear to carry another quiz's title/subject`);
    }
  } catch { /* ignore */ }

  let invalidEntries = 0;
  for (const r of history) {
    const badTs = !Number.isFinite(r.timestamp) || r.timestamp <= 0;
    const badPct = typeof r.percentage === 'number' && (!Number.isFinite(r.percentage) || r.percentage < 0 || r.percentage > 100);
    const badCounts = (r.totalQuestions ?? 0) > 0 && ((r.correct ?? 0) + (r.wrong ?? 0) + (r.skipped ?? 0)) > (r.totalQuestions ?? 0);
    if (badTs || badPct || badCounts) invalidEntries++;
  }
  if (invalidEntries) details.push(`${invalidEntries} entry(s) have anomalous timestamp or count metadata`);

  return { matches, missingHashes, folderRepairs, dateRepairs, titleRepairs, invalidEntries, recoveredHashes, details };
}

/** Non-destructive health scan for D2 / Settings Data Self-Check & Repair. */
export async function previewHistoryRepair(history: readonly QuizResult[]): Promise<HistoryRepairPreview> {
  const { matches, missingHashes, folderRepairs, dateRepairs, titleRepairs, invalidEntries, details } = await inspectHistoryState(history);
  return {
    orphanMatches: matches.length,
    missingHashes: missingHashes.length,
    staleFolderLinks: folderRepairs.length,
    overwrittenDates: dateRepairs.length,
    leftoverTitles: titleRepairs.length,
    invalidEntries,
    totalIssues: matches.length + missingHashes.length + folderRepairs.length + dateRepairs.length + titleRepairs.length + invalidEntries,
    dateRepairs,
    titleRepairs,
    details,
  };
}

/** Repairs orphan Trash matches, missing quiz hashes, stale folder links, and optional backup date/title repairs. */
export async function repairHistoryData(
  history: readonly QuizResult[],
  opts: { fixDates?: boolean; fixTitles?: boolean } = {},
): Promise<HistoryRepairResult> {
  const { matches, missingHashes, folderRepairs, dateRepairs, titleRepairs, recoveredHashes, details } = await inspectHistoryState(history);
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

  let restoredDates = 0;
  if (opts.fixDates && dateRepairs.length) {
    const byKey = new Map(dateRepairs.map(d => [d.resultKey, d]));
    for (let i = 0; i < updatedHistory.length; i++) {
      const hit = byKey.get(resultKeyOf(updatedHistory[i]));
      if (hit && updatedHistory[i].timestamp !== hit.recoveredTs) {
        updatedHistory[i] = { ...updatedHistory[i], timestamp: hit.recoveredTs };
        restoredDates++;
      }
    }
  }

  let restoredTitles = 0;
  if (opts.fixTitles && titleRepairs.length) {
    const byKey = new Map(titleRepairs.map(t => [t.resultKey, t]));
    for (let i = 0; i < updatedHistory.length; i++) {
      const hit = byKey.get(resultKeyOf(updatedHistory[i]));
      if (hit) {
        updatedHistory[i] = {
          ...updatedHistory[i],
          quizTitle: hit.suggestedTitle,
          ...(hit.suggestedSubject ? { subject: hit.suggestedSubject } : {}),
        };
        restoredTitles++;
      }
    }
  }

  if (restoredDates > 0) updatedHistory.sort((a, b) => b.timestamp - a.timestamp);

  return {
    fixedOrphans: matches.length,
    backfilledHashes,
    relinkedFolders,
    restoredDates,
    restoredTitles,
    updatedHistory,
    details,
  };
}

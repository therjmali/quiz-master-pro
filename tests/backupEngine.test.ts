import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { STORE, __resetIdbForTests, __snapshotIdbForTests, idbPut } from '../src/platform/idb';
import {
  BackupError, checksumOf, computeHealth, createBackup, currentSummary, deleteAllBackups, deleteBackup, exportBackup, getBackupSettings, getBackupStatus,
  importBackupFile, inspectBackup, listBackups, parseBackupBytes, parseBackupText, restoreBackup, runAutoBackupIfDue, saveBackupSettings,
  setBackupPinned, verifyBackup, DEFAULT_BACKUP_SETTINGS, type BackupMeta,
} from '../src/platform/autoBackup';
import { __forceJsHashForTests, sha256Hex, sha256Js, toHex } from '../src/platform/backup/hash';
import { gunzipToString, gzipString } from '../src/platform/gzip';
import { __resetBaseCacheForTests } from '../src/platform/cloud/sections';
import { __resetHistoryTrashForTests, withoutHistoryTrash } from '../src/utils/historyTrash';
import { getHistory, setHistory } from '../src/utils/historyStore';
import { idbSet } from '../src/utils/indexedDB';
import { initBookmarkStore, saveBookmarkStore } from '../src/utils/bookmarkStore';
import { initFileTreeStore, saveFileTree } from '../src/utils/fileTree';
import type { QuizResult } from '../src/types/quiz';

const result = (id: string, timestamp: number, extra: Record<string, unknown> = {}) => ({ id, timestamp, totalQuestions: 5, score: 4, quizData: { title: id, questions: [] }, ...extra }) as unknown as QuizResult;
const nov = Date.UTC(2026, 10, 3);
const chunkKeys = () => __snapshotIdbForTests().backups.map(([k]) => k).filter(k => k.startsWith('c2:'));
const settle = () => new Promise(r => setTimeout(r, 25));

beforeEach(() => {
  localStorage.clear(); __resetIdbForTests(); __resetBaseCacheForTests(); __resetHistoryTrashForTests(); __forceJsHashForTests(false);
  saveBackupSettings({ ...DEFAULT_BACKUP_SETTINGS });
  withoutHistoryTrash(() => setHistory([]));
  localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'dark' }));
});

/* ---- the bug that stopped every backup --------------------------------------------------- */

test('REGRESSION: a field JSON cannot hold (undefined, Date, NaN) no longer makes backups "damaged"', async () => {
  saveBookmarkStore({ version: 2, folders: [{ id: 'f1', name: 'Hard ones', questions: [{ question: 'Q?', note: undefined, saved: new Date(5), score: NaN }] }] } as never);
  const meta = await createBackup('manual');
  assert.ok(meta, 'the backup is created');
  assert.equal((await listBackups()).length, 1, 'and it is listed');
  assert.equal(meta!.counts.folders, 1);
  assert.equal(meta!.counts.bookmarks, 1);
  assert.equal((await verifyBackup(meta!.id)).ok, true);

  const { blob } = await exportBackup();                                  // the old export produced files that could never be imported
  const file = await parseBackupBytes(new Uint8Array(await blob.arrayBuffer()));
  assert.equal(file.integrity, 'verified');

  saveBookmarkStore({ version: 2, folders: [] });
  await restoreBackup(meta!.id);
  const store = await initBookmarkStore();
  assert.equal(store.folders.length, 1);
  assert.equal((store.folders[0] as { questions: unknown[] }).questions.length, 1);
});

/* ---- integrity --------------------------------------------------------------------------- */

test('a flipped byte in storage is caught: Check fails, Restore refuses and leaves the device untouched, Export refuses', async () => {
  withoutHistoryTrash(() => setHistory([result('keep', nov)]));
  const meta = (await createBackup('manual'))!;
  withoutHistoryTrash(() => setHistory([result('now', nov + 1)]));
  const entry = __snapshotIdbForTests().backups.find(([k]) => k.startsWith('c2:'))!;
  (entry[1] as Uint8Array)[Math.floor((entry[1] as Uint8Array).length / 2)] ^= 0xff;

  const quick = await verifyBackup(meta.id, { deep: false });
  assert.equal(quick.ok, false);
  assert.ok(quick.damaged.length >= 1);
  assert.match(quick.message, /Damaged/);
  await assert.rejects(restoreBackup(meta.id), (e: unknown) => e instanceof BackupError && e.code === 'damaged');
  assert.deepEqual((await getHistory()).map(r => r.id), ['now'], 'nothing was changed by the refused restore');
  await assert.rejects(exportBackup(meta.id), /damaged/i);
});

test('a missing chunk is reported as missing, not silently skipped', async () => {
  const meta = (await createBackup('manual'))!;
  const { idbDelete } = await import('../src/platform/idb');
  await idbDelete(STORE.backups, chunkKeys()[0]);
  const r = await verifyBackup(meta.id);
  assert.equal(r.ok, false);
  await assert.rejects(restoreBackup(meta.id), (e: unknown) => e instanceof BackupError && e.code === 'missing');
});

test('a damaged snapshot record is listed with a problem and cannot be restored', async () => {
  const meta = (await createBackup('manual'))!;
  const rec = __snapshotIdbForTests().backups.find(([k]) => k === `m2:${meta.id}`)![1] as { counts: { history: number } };
  rec.counts.history = 999;                                              // tamper with the index record
  const [listed] = await listBackups();
  assert.ok(listed.problem);
  await assert.rejects(restoreBackup(meta.id), /damaged/i);
  await deleteBackup(meta.id);
  assert.equal((await listBackups()).length, 0);
  assert.equal(chunkKeys().length, 0, 'its chunks are swept too');
});

test('a truncated or non-gzip file is rejected with a clear message', async () => {
  const { blob } = await exportBackup();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await assert.rejects(parseBackupBytes(bytes.slice(0, Math.floor(bytes.length / 2))), (e: unknown) => e instanceof BackupError && (e.code === 'damaged' || e.code === 'invalid-file'));
});

test('a file with a part removed or altered is damaged and names the part', async () => {
  withoutHistoryTrash(() => setHistory([result('a', nov)]));
  const { blob } = await exportBackup();
  const data = JSON.parse(await gunzipToString(new Uint8Array(await blob.arrayBuffer())));
  const key = Object.keys(data.sections).find(k => k.startsWith('hist:'))!;
  const missing = structuredClone(data); delete missing.sections[key];
  await assert.rejects(parseBackupText(JSON.stringify(missing)), (e: unknown) => e instanceof BackupError && e.code === 'damaged' && e.details.length === 1);
  const altered = structuredClone(data); altered.sections[key].items.a.score = 5;
  await assert.rejects(parseBackupText(JSON.stringify(altered)), /Quiz history/);
});

/* ---- scale and sharing ------------------------------------------------------------------- */

test('unchanged parts are stored once and shared between snapshots; deleting frees only what nothing else uses', async () => {
  withoutHistoryTrash(() => setHistory([result('a', nov), result('b', nov + 1)]));
  const first = (await createBackup('manual'))!;
  const afterFirst = chunkKeys().length;
  localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'light' }));      // only the settings part changes
  const second = (await createBackup('manual'))!;
  assert.equal(chunkKeys().length, afterFirst + 1, 'one new chunk, everything else shared');

  await deleteBackup(first.id);
  assert.equal(chunkKeys().length, afterFirst, 'the old settings chunk went, the shared ones stayed');
  assert.equal((await verifyBackup(second.id)).ok, true, 'the remaining snapshot is still complete');
  await deleteAllBackups();
  assert.equal(chunkKeys().length, 0);
});

test('identical data is never backed up twice by the automatic run', async () => {
  const t0 = new Date();
  assert.ok(await runAutoBackupIfDue(t0));
  assert.equal(await runAutoBackupIfDue(new Date(t0.getTime() + 30 * 3_600_000)), null, 'due again, but nothing changed');
  assert.equal((await listBackups()).length, 1);
  assert.equal(getBackupStatus().lastOkKind, 'unchanged', 'the run is recorded as a confirmed-unchanged check');
});

test('SCALE: a 20,000-question library plus quiz history backs up, verifies, restores and shares unchanged parts', async () => {
  const q = (i: number) => ({ question: `Question ${i}: which of the following is the correct management of case ${i}?`, options: ['Alpha ' + i, 'Beta ' + i, 'Gamma ' + i, 'Delta ' + i], correctAnswer: 'Beta ' + i, rationale: 'Because ' + 'reasoning '.repeat(20) + i, difficulty: 'medium', subject: 'OBG' });
  const files = Array.from({ length: 8 }, (_, f) => ({ id: 'file' + f, name: 'Bank ' + f, type: 'file', createdAt: 1, updatedAt: 1, questions: Array.from({ length: 2500 }, (_, i) => q(f * 2500 + i)) }));
  saveFileTree({ id: 'root', name: 'Home', type: 'folder', createdAt: 1, updatedAt: 1, children: files } as never);
  const rows = Array.from({ length: 400 }, (_, i) => result('r' + i, nov + i * 3_600_000, { totalQuestions: 50 }));
  withoutHistoryTrash(() => setHistory(rows));
  for (let i = 0; i < 100; i++) await idbSet('qmp_detail_' + rows[i].timestamp, { id: rows[i].id, timestamp: rows[i].timestamp, quizData: Array.from({ length: 50 }, (_, k) => q(k)) });

  const t0 = performance.now();
  const meta = (await createBackup('manual'))!;
  const tCreate = performance.now() - t0;
  assert.equal(meta.counts.libraryQuestions, 20_000);
  assert.equal(meta.counts.library, 8);
  assert.equal(meta.counts.history, 400);
  assert.equal(meta.counts.questions, 400 * 50);

  const t1 = performance.now();
  const v = await verifyBackup(meta.id);
  const tVerify = performance.now() - t1;
  assert.equal(v.ok, true);

  localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'light' }));
  const before = chunkKeys().length;
  const second = (await createBackup('manual'))!;
  assert.equal(chunkKeys().length, before + 1, 'the 20k-question library is NOT stored again');
  assert.equal(second.counts.libraryQuestions, 20_000);

  saveFileTree({ id: 'root', name: 'Home', type: 'folder', createdAt: 1, updatedAt: 1, children: [] } as never);
  withoutHistoryTrash(() => setHistory([]));
  const t2 = performance.now();
  const res = await restoreBackup(meta.id);
  const tRestore = performance.now() - t2;
  assert.equal(res.verified, true, res.warnings.join('; '));
  const tree = await initFileTreeStore();
  assert.equal(tree.children?.reduce((n, f) => n + (f.questions?.length ?? 0), 0), 20_000);
  assert.equal((await getHistory()).length, 400);

  const t3 = performance.now();
  const { blob } = await exportBackup(meta.id);
  const file = await parseBackupBytes(new Uint8Array(await blob.arrayBuffer()));
  const tFile = performance.now() - t3;
  assert.equal(file.counts?.libraryQuestions, 20_000);
  console.log(`SCALE 20k questions: raw ${(meta.rawBytes! / 1e6).toFixed(1)} MB -> stored ${(meta.bytes / 1e6).toFixed(1)} MB | create ${tCreate.toFixed(0)} ms, deep check ${tVerify.toFixed(0)} ms, restore ${tRestore.toFixed(0)} ms, export+read file ${tFile.toFixed(0)} ms (${(blob.size / 1e6).toFixed(1)} MB)`);
});

/* ---- restore ----------------------------------------------------------------------------- */

test('selective restore changes only the chosen groups', async () => {
  withoutHistoryTrash(() => setHistory([result('old', nov)]));
  localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'dark' }));
  const snap = (await createBackup('manual'))!;
  withoutHistoryTrash(() => setHistory([result('new', nov + 1)]));
  localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'light' }));

  const res = await restoreBackup(snap.id, { groups: ['preferences'] });
  assert.deepEqual(res.groups, ['preferences']);
  assert.deepEqual(JSON.parse(localStorage.getItem('qmp_settings')!), { theme: 'dark' }, 'settings came back');
  assert.deepEqual((await getHistory()).map(r => r.id), ['new'], 'quiz history was left alone');

  await restoreBackup(snap.id, { groups: ['quiz'] });
  assert.deepEqual((await getHistory()).map(r => r.id), ['old']);
});

test('restore reports a verified result and keeps an undo', async () => {
  withoutHistoryTrash(() => setHistory([result('keep', nov)]));
  const snap = (await createBackup('manual'))!;
  withoutHistoryTrash(() => setHistory([result('x', nov + 1), result('y', nov + 2)]));
  const res = await restoreBackup(snap.id);
  assert.equal(res.verified, true, res.warnings.join('; '));
  assert.ok(res.safetyBackupId);
  assert.equal((await listBackups()).find(m => m.id === res.safetyBackupId)?.reason, 'before-restore');
  await restoreBackup(res.safetyBackupId!);
  assert.deepEqual((await getHistory()).map(r => r.id).sort(), ['x', 'y']);
});

test('inspect shows what a backup holds per group, and the device summary uses the same terms', async () => {
  withoutHistoryTrash(() => setHistory([result('a', nov), result('b', nov + 1)]));
  saveBookmarkStore({ version: 2, folders: [{ id: 'f', name: 'F', questions: [{ question: 'q' }, { question: 'r' }] }] } as never);
  const snap = (await createBackup('manual'))!;
  const info = await inspectBackup(snap.id);
  assert.equal(info.groups.quiz.items, 2);
  assert.equal(info.groups.library.items >= 1, true);
  assert.equal(info.groups.preferences.parts >= 1, true);
  const now = await currentSummary();
  assert.equal(now.counts.history, 2);
  assert.equal(now.counts.bookmarks, 2);
});

test('import of a verified file replaces the device data and takes a safety copy first', async () => {
  withoutHistoryTrash(() => setHistory([result('file-data', nov)]));
  const { blob } = await exportBackup();
  const file = await parseBackupBytes(new Uint8Array(await blob.arrayBuffer()));
  withoutHistoryTrash(() => setHistory([result('device-data', nov + 1)]));
  const res = await importBackupFile(file);
  assert.deepEqual((await getHistory()).map(r => r.id), ['file-data']);
  assert.equal((await listBackups()).find(m => m.id === res.safetyBackupId)?.reason, 'before-import');
});

/* ---- older (schema 1) data stays usable --------------------------------------------------- */

async function plantV1Snapshot(sections: Record<string, unknown>, brokenChecksum = false): Promise<string> {
  const createdAt = '2026-11-20T10:00:00.000Z';
  const id = '20261120100000-ab12';
  const file = { format: 'quiz-master-pro-backup', schema: 1, createdAt, appVersion: '3.14.0', checksum: brokenChecksum ? '9-zzz' : checksumOf(sections), sections };
  const payload = await (async () => { const s = JSON.stringify(file); return { gz: await gzipString(s) }; })();
  const meta: BackupMeta = { id, createdAt, reason: 'auto', appVersion: '3.14.0', bytes: payload.gz.byteLength, checksum: file.checksum, counts: { sections: Object.keys(sections).length, history: 0, folders: 0, bookmarks: 0 }, compressed: true, schema: 1 };
  await idbPut(STORE.backups, { meta, payload: payload.gz }, id);
  await idbPut(STORE.kv, [meta], 'autobackup-index-v1');
  return id;
}

test('an older snapshot is listed, can be checked, restored and exported', async () => {
  const id = await plantV1Snapshot({ qmp_settings: { theme: 'amoled' } });
  const [m] = await listBackups();
  assert.equal(m.schema, 1);
  assert.equal((await verifyBackup(id)).ok, true);
  localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'light' }));
  await restoreBackup(id);
  assert.deepEqual(JSON.parse(localStorage.getItem('qmp_settings')!), { theme: 'amoled' });
  const { blob } = await exportBackup(id);
  assert.equal((await parseBackupBytes(new Uint8Array(await blob.arrayBuffer()))).integrity, 'verified', 'rewritten in the new, provable format');
  await deleteBackup(id);
  assert.ok((await listBackups()).every(m => m.id !== id), 'the older snapshot is gone (the restore added a safety copy of its own)');
});

test('an older file whose checksum cannot match is readable but flagged, not rejected', async () => {
  const sections = { qmp_settings: { a: 1 } };
  const good = await parseBackupText(JSON.stringify({ format: 'quiz-master-pro-backup', schema: 1, createdAt: 'x', appVersion: '1', checksum: checksumOf(sections), sections }));
  assert.equal(good.integrity, 'verified');
  const odd = await parseBackupText(JSON.stringify({ format: 'quiz-master-pro-backup', schema: 1, createdAt: 'x', appVersion: '1', checksum: '1-nope', sections }));
  assert.equal(odd.integrity, 'unverified-legacy');
});

/* ---- health, failures, scheduling -------------------------------------------------------- */

test('a failing backup is recorded, shown as failing, retried only after a pause, and clears itself when it works again', async () => {
  const RealCS = (globalThis as { CompressionStream?: unknown }).CompressionStream;
  (globalThis as { CompressionStream?: unknown }).CompressionStream = class { constructor() { throw new Error('codec exploded'); } };
  try {
    const t0 = new Date('2026-11-03T08:00:00Z');
    assert.equal(await runAutoBackupIfDue(t0), null);
    const st = getBackupStatus();
    assert.equal(st.failures, 1);
    assert.match(st.lastError ?? '', /codec exploded/);
    assert.equal((await listBackups()).length, 0, 'a failed attempt leaves nothing behind');
    assert.equal(chunkKeys().length, 0);
    assert.equal(computeHealth(getBackupSettings(), st, [], t0.getTime()).level, 'failing');
  } finally { (globalThis as { CompressionStream?: unknown }).CompressionStream = RealCS; }

  const t0 = new Date('2026-11-03T08:00:00Z');
  assert.equal(await runAutoBackupIfDue(new Date(t0.getTime() + 60_000)), null, 'inside the 10 minute pause: no new attempt');
  assert.equal(getBackupStatus().failures, 1);
  assert.ok(await runAutoBackupIfDue(new Date(t0.getTime() + 11 * 60_000)), 'after the pause it works');
  assert.equal(getBackupStatus().failures, 0);
  assert.equal(getBackupStatus().lastError, null);
});

test('health verdicts', () => {
  const s = { ...DEFAULT_BACKUP_SETTINGS };
  const st = { lastOkAt: null, lastOkKind: null, lastSnapshotId: null, lastError: null, lastErrorAt: null, failures: 0, lastExportAt: null };
  const hour = 3_600_000; const now = Date.parse('2026-11-10T12:00:00Z');
  const snap = (agoH: number) => ({ id: 'a', createdAt: new Date(now - agoH * hour).toISOString(), reason: 'auto', counts: {} }) as unknown as BackupMeta;
  assert.equal(computeHealth(s, st, [], now).level, 'none');
  assert.equal(computeHealth(s, st, [snap(3)], now).level, 'ok');
  assert.equal(computeHealth(s, { ...st, failures: 2, lastError: 'x' }, [snap(3)], now).level, 'failing');
  assert.equal(computeHealth({ ...s, enabled: false }, st, [snap(3)], now).level, 'off');
  assert.equal(computeHealth(s, st, [snap(24 * 5)], now).level, 'stale');
  assert.equal(computeHealth(s, { ...st, lastOkAt: new Date(now - hour).toISOString(), lastOkKind: 'unchanged' }, [snap(24 * 5)], now).level, 'ok', 'a recent unchanged check counts');
});

test('concurrent backups never lose each other (the old index could drop entries)', async () => {
  saveBackupSettings({ ...DEFAULT_BACKUP_SETTINGS, keep: 30 });
  await Promise.all([1, 2, 3, 4, 5, 6].map(async n => {
    localStorage.setItem('qmp_settings', JSON.stringify({ n }));
    await createBackup('manual');
  }));
  const list = await listBackups();
  assert.equal(list.length, 6);
  for (const m of list) assert.equal((await verifyBackup(m.id)).ok, true);
});

test('pinned backups survive rotation; unpinned ones beyond "keep" go and their chunks are swept', async () => {
  saveBackupSettings({ ...DEFAULT_BACKUP_SETTINGS, keep: 2 });
  localStorage.setItem('qmp_settings', JSON.stringify({ n: 0 }));
  const pinned = (await createBackup('manual'))!;
  await setBackupPinned(pinned.id, true);
  for (let n = 1; n <= 5; n++) { localStorage.setItem('qmp_settings', JSON.stringify({ n })); await createBackup('manual'); await settle(); }
  const list = await listBackups();
  assert.equal(list.length, 3, 'two newest + the pinned one');
  assert.ok(list.find(m => m.id === pinned.id)?.pinned);
  assert.equal((await verifyBackup(pinned.id)).ok, true);
  assert.equal(chunkKeys().length, 3, 'one chunk per kept snapshot, no orphans left by the dropped ones');
});

test('exporting with nothing saved yet says so', async () => {
  localStorage.clear();
  await assert.rejects(exportBackup(), (e: unknown) => e instanceof BackupError && e.code === 'empty');
});

/* ---- hashing ----------------------------------------------------------------------------- */

test('the fallback SHA-256 matches the platform one for every length, and backups work with it', async () => {
  for (const len of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 100_000]) {
    const b = new Uint8Array(randomBytes(len));
    assert.equal(toHex(sha256Js(b)), createHash('sha256').update(b).digest('hex'), `length ${len}`);
  }
  assert.equal(await sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  __forceJsHashForTests(true);
  withoutHistoryTrash(() => setHistory([result('z', nov)]));
  const meta = (await createBackup('manual'))!;
  assert.equal((await verifyBackup(meta.id)).ok, true);
});

test('JSON text is stable through parse and stringify, so a file part always re-hashes to what was stored', async () => {
  const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
  const tricky = ['', 'plain', 'हिंदी प्रश्न', '✅ ❌ ⏭️ 🔖', '\ud83d', 'a\u2028b', '"quoted" \\ back', '\u0000\u001f', 'é'.normalize('NFD')];
  const gen = (d: number): unknown => {
    const t = Math.floor(Math.random() * (d > 3 ? 4 : 6));
    if (t === 0) return pick(tricky);
    if (t === 1) return pick([0, -0, 1, -1.5, 1e21, 1e-7, 123456789.123456789, Number.MAX_SAFE_INTEGER]);
    if (t === 2) return pick([true, false, null]);
    if (t === 3) return pick(tricky) + String(Math.random());
    if (t === 4) return Array.from({ length: Math.floor(Math.random() * 4) }, () => gen(d + 1));
    return Object.fromEntries(Array.from({ length: Math.floor(Math.random() * 4) }, () => [pick(['b', 'a', '10', '2', 'id', '__x', 'हिं']) + Math.floor(Math.random() * 3), gen(d + 1)]));
  };
  for (let i = 0; i < 3000; i++) {
    const text = JSON.stringify(gen(0));
    assert.equal(JSON.stringify(JSON.parse(text)), text);
  }
});

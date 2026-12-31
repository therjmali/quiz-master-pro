/**
 * Backup engine (schema 2).
 *
 * Design - built for libraries of 15-20 thousand questions, and for never failing silently:
 *
 *  - A snapshot is a small MANIFEST plus one CHUNK per data part (a part = one synced section such as
 *    "Quiz history - November 2026", "Bookmarks", "Library folders & quizzes").
 *  - A chunk is the part's JSON, gzip-compressed, and stored under the SHA-256 of its content. A part that did
 *    not change since the previous snapshot is therefore stored ONCE and shared, so 30 snapshots of a big
 *    library cost little more than one (and an unchanged part is not even re-compressed).
 *  - Integrity = SHA-256 over the exact stored bytes (and over the unpacked bytes on a deep check). Nothing is
 *    ever hashed from a live object, so values JSON cannot hold (undefined, Date ...) can no longer make a
 *    backup "damaged" the way the old checksum did.
 *  - Verify BEFORE commit: chunks are written, read back and hashed, only then is the manifest written.
 *    A snapshot that cannot be read back never appears in the list.
 *  - Restore decodes and verifies everything first (nothing is touched if a part is bad), takes a safety
 *    snapshot, applies, then re-reads the device and compares counts. It can restore everything or only chosen
 *    groups (Quiz data / Library / Progress / Preferences).
 *  - Every run records its result (status.ts), so failures show up in the UI instead of being swallowed.
 *  - One lock serialises create / restore / delete / cleanup (Web Locks across tabs when available).
 *  - Garbage collection is mark-and-sweep over the manifests (no reference counts that can drift).
 *
 * Older schema-1 snapshots and files stay readable (legacy.ts logic lives at the bottom of this file).
 */
import { STORE, idbDelete, idbGet, idbKeys, idbPut } from '../idb';
import { applySectionsToDevice, describeSection, fingerprint, readAllLocalSections } from '../cloud/sections';
import { AssetStorageService, type SerializedAssetBackup } from '../../storage/AssetStorageService';
import { gunzipBytes, gunzipToString, gzipBlob, gzipBytes, gzipSupported, looksGzipped } from '../gzip';
import { appVersion } from '../native';
import { fromUtf8, sha256Hex, sha256OfText, utf8, yieldToUi } from './hash';
import { getBackupSettings } from './settings';
import { getBackupStatus, recordExport, recordRunFail, recordRunOk } from './status';
import { requestPersistence } from './storage';
import {
  BACKUP_GROUPS, BackupError,
  type BackupCounts, type BackupFile, type BackupGroup, type BackupInspection, type BackupMeta, type BackupReason,
  type ProgressFn, type RestoreOptions, type RestoreResult, type VerifyResult,
} from './types';

export const BACKUP_FORMAT = 'quiz-master-pro-backup';
export const BACKUP_SCHEMA = 2;

const MANIFEST_PREFIX = 'm2:';
const CHUNK_PREFIX = 'c2:';
const V1_INDEX_KEY = 'autobackup-index-v1';
const PINS_KEY = 'autobackup-pins-v2';
const VERIFIED_KEY = 'autobackup-verified-v2';
const BACKUP_ASSET_KEY = 'mcq_assets_backup';
const MAX_SAFETY = 5;

/* ---- types private to the engine ----------------------------------------------------------- */

interface PartEntry {
  key: string;
  rawHash: string;
  storedHash: string;
  rawBytes: number;
  storedBytes: number;
  gz: boolean;
  items: number;
}

interface Manifest {
  v: 2;
  id: string;
  createdAt: string;
  reason: BackupReason;
  appVersion: string;
  root: string;
  counts: BackupCounts;
  parts: PartEntry[];
  hash: string;
}

interface StoredV1 { meta: BackupMeta; payload: Uint8Array | string }

/* ---- lock ---------------------------------------------------------------------------------- */

let chain: Promise<unknown> = Promise.resolve();

/** One backup operation at a time (in this tab, and across tabs where the Web Locks API exists). */
export function withBackupLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (typeof navigator !== 'undefined' ? (navigator as unknown as { locks?: { request: <R>(name: string, cb: () => Promise<R>) => Promise<R> } }).locks : undefined);
  const inner = (): Promise<T> => (locks?.request ? locks.request('qm-backup', fn) : fn());
  const p = chain.then(inner, inner);
  chain = p.catch(() => undefined);
  return p;
}

/* ---- keys / small helpers ------------------------------------------------------------------ */

const manifestKey = (id: string): string => MANIFEST_PREFIX + id;
const chunkKey = (rawHash: string, gz: boolean): string => `${CHUNK_PREFIX}${rawHash}:${gz ? 'z' : 'r'}`;
const noop: ProgressFn = () => undefined;
const labelOf = (key: string): string => describeSection(key).label;
const groupOf = (key: string): BackupGroup => describeSection(key).group as BackupGroup;
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function emptyCounts(): BackupCounts {
  return { sections: 0, history: 0, folders: 0, bookmarks: 0, questions: 0, library: 0, libraryQuestions: 0, mistakes: 0 };
}

/** Adds one part's numbers to `c` and returns how many "items" the part holds (for the UI). */
function accumulate(key: string, value: unknown, c: BackupCounts): number {
  const obj = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (key.startsWith('hist:')) {
    const rows = Object.values((obj.items ?? {}) as Record<string, { totalQuestions?: unknown }>);
    c.history += rows.length;
    for (const r of rows) c.questions = (c.questions ?? 0) + (Number(r?.totalQuestions) || 0);
    return rows.length;
  }
  if (key.startsWith('qd:')) return Object.keys((obj.items ?? {}) as object).length;
  if (key === 'bookmarks') {
    const folders = Object.values((obj.folders ?? {}) as Record<string, { questions?: unknown[] }>);
    c.folders += folders.length;
    for (const f of folders) c.bookmarks += Array.isArray(f?.questions) ? f.questions.length : 0;
    return folders.length;
  }
  if (key === 'mistakes') {
    const n = Object.keys((obj.entries ?? {}) as object).length;
    c.mistakes = (c.mistakes ?? 0) + n;
    return n;
  }
  if (key === 'library_tree') {
    let files = 0; let questions = 0;
    const stack: Array<{ type?: string; questions?: unknown[]; children?: unknown[] }> = [obj as never];
    while (stack.length) {
      const node = stack.pop()!;
      if (node.type === 'file') { files++; questions += Array.isArray(node.questions) ? node.questions.length : 0; }
      if (Array.isArray(node.children)) for (const ch of node.children) if (ch && typeof ch === 'object') stack.push(ch as never);
    }
    c.library = (c.library ?? 0) + files;
    c.libraryQuestions = (c.libraryQuestions ?? 0) + questions;
    return files;
  }
  if (key === BACKUP_ASSET_KEY) {
    const items = (obj as { items?: unknown[] }).items;
    return Array.isArray(items) ? items.length : 0;
  }
  return 1;
}

/** Numbers for any set of sections (used for file previews and for the post-restore comparison). */
export function countSections(sections: Record<string, unknown>): BackupCounts {
  const c = emptyCounts();
  let parts = 0;
  for (const [k, v] of Object.entries(sections)) { if (v === undefined) continue; accumulate(k, v, c); parts++; }
  c.sections = parts;
  return c;
}

/** The old (schema 1) checksum - kept only to read old files and snapshots. */
export function checksumOf(sections: Record<string, unknown>): string {
  return `${Object.keys(sections).length}-${fingerprint(sections)}`;
}

function canonicalManifest(m: Manifest): string {
  const c = m.counts;
  return JSON.stringify([
    2, m.id, m.createdAt, m.reason, m.appVersion, m.root,
    [c.sections, c.history, c.folders, c.bookmarks, c.questions ?? 0, c.library ?? 0, c.libraryQuestions ?? 0, c.mistakes ?? 0],
    m.parts.map(p => [p.key, p.rawHash, p.storedHash, p.rawBytes, p.storedBytes, p.gz ? 1 : 0, p.items]),
  ]);
}
const manifestHash = (m: Manifest): Promise<string> => sha256OfText(canonicalManifest(m));

async function manifestIntact(m: Manifest | undefined): Promise<boolean> {
  if (!m || m.v !== 2 || !Array.isArray(m.parts) || typeof m.hash !== 'string') return false;
  try { return (await manifestHash(m)) === m.hash; } catch { return false; }
}

function metaFromManifest(m: Manifest): BackupMeta {
  return {
    id: m.id, createdAt: m.createdAt, reason: m.reason, appVersion: m.appVersion,
    bytes: m.parts.reduce((n, p) => n + p.storedBytes, 0),
    rawBytes: m.parts.reduce((n, p) => n + p.rawBytes, 0),
    checksum: m.root, counts: m.counts, compressed: m.parts.some(p => p.gz), schema: 2, sectionCount: m.parts.length,
  };
}

/* ---- pins and "last verified" (small device records) --------------------------------------- */

async function readList(key: string): Promise<string[]> {
  const v = await idbGet<string[]>(STORE.kv, key);
  return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
}
async function readMap(key: string): Promise<Record<string, string>> {
  const v = await idbGet<Record<string, string>>(STORE.kv, key);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

export function setBackupPinned(id: string, pinned: boolean): Promise<void> {
  return withBackupLock(async () => {
    const pins = new Set(await readList(PINS_KEY));
    if (pinned) pins.add(id); else pins.delete(id);
    await idbPut(STORE.kv, [...pins], PINS_KEY);
  });
}

async function markVerified(id: string, ok: boolean): Promise<void> {
  const map = await readMap(VERIFIED_KEY);
  if (ok) map[id] = new Date().toISOString(); else delete map[id];
  await idbPut(STORE.kv, map, VERIFIED_KEY);
}

/* ---- listing ------------------------------------------------------------------------------- */

async function readManifests(): Promise<Array<{ key: string; manifest: Manifest | undefined }>> {
  const keys = (await idbKeys(STORE.backups)).filter(k => k.startsWith(MANIFEST_PREFIX));
  const out: Array<{ key: string; manifest: Manifest | undefined }> = [];
  for (const key of keys) out.push({ key, manifest: await idbGet<Manifest>(STORE.backups, key) });
  return out;
}

export async function listBackups(): Promise<BackupMeta[]> {
  const metas: BackupMeta[] = [];
  for (const { key, manifest } of await readManifests()) {
    if (await manifestIntact(manifest)) { metas.push(metaFromManifest(manifest!)); continue; }
    metas.push({
      id: key.slice(MANIFEST_PREFIX.length), createdAt: typeof manifest?.createdAt === 'string' ? manifest.createdAt : new Date(0).toISOString(),
      reason: manifest?.reason ?? 'manual', appVersion: manifest?.appVersion ?? '', bytes: 0, checksum: '',
      counts: { sections: 0, history: 0, folders: 0, bookmarks: 0 }, compressed: true, schema: 2,
      problem: 'The record that describes this backup is damaged. It cannot be restored; delete it.',
    });
  }
  const v1 = await idbGet<BackupMeta[]>(STORE.kv, V1_INDEX_KEY);
  if (Array.isArray(v1)) for (const m of v1) if (m && typeof m.id === 'string') metas.push({ ...m, schema: 1 });
  const pins = new Set(await readList(PINS_KEY));
  const verified = await readMap(VERIFIED_KEY);
  return metas
    .map(m => ({ ...m, pinned: pins.has(m.id) || undefined, verifiedAt: verified[m.id] }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** How much room the snapshots take, and how much sharing unchanged parts saves. */
export async function backupFootprint(): Promise<{ stored: number; logical: number; snapshots: number }> {
  const seen = new Set<string>();
  let stored = 0; let logical = 0; let snapshots = 0;
  for (const { manifest } of await readManifests()) {
    if (!manifest || !Array.isArray(manifest.parts)) continue;
    snapshots++;
    for (const p of manifest.parts) {
      logical += p.storedBytes;
      const k = chunkKey(p.rawHash, p.gz);
      if (!seen.has(k)) { seen.add(k); stored += p.storedBytes; }
    }
  }
  const v1 = await idbGet<BackupMeta[]>(STORE.kv, V1_INDEX_KEY);
  if (Array.isArray(v1)) for (const m of v1) { snapshots++; stored += Number(m.bytes) || 0; logical += Number(m.bytes) || 0; }
  return { stored, logical, snapshots };
}

/* ---- serialising data into parts ----------------------------------------------------------- */

interface Prepared { key: string; rawHash: string; rawBytes: number; items: number; bytes?: Uint8Array }

async function prepareParts(
  sections: Record<string, unknown>,
  retain: (rawHash: string) => boolean,
  onProgress: ProgressFn,
): Promise<{ parts: Prepared[]; counts: BackupCounts; root: string }> {
  const keys = Object.keys(sections).filter(k => sections[k] !== undefined).sort();
  const counts = emptyCounts();
  const parts: Prepared[] = [];
  let done = 0;
  for (const key of keys) {
    let text: string | undefined;
    try { text = JSON.stringify(sections[key]); } catch (e) { throw new BackupError('verify-failed', `"${labelOf(key)}" could not be written into the backup (${errMsg(e)}).`); }
    if (typeof text !== 'string') continue;
    const bytes = utf8(text);
    const rawHash = await sha256Hex(bytes);
    const items = accumulate(key, sections[key], counts);
    parts.push({ key, rawHash, rawBytes: bytes.byteLength, items, bytes: retain(rawHash) ? bytes : undefined });
    onProgress({ phase: 'reading', done: ++done, total: keys.length, label: labelOf(key) });
    await yieldToUi();
  }
  counts.sections = parts.length;
  const root = await sha256OfText(parts.map(p => `${p.key}=${p.rawHash}`).join('\n'));
  return { parts, counts, root };
}

/* ---- garbage collection and rotation ------------------------------------------------------- */

/** Remove chunks no manifest refers to. Mark-and-sweep: nothing to keep in sync. */
async function collectGarbage(protect: ReadonlySet<string> = new Set()): Promise<number> {
  const referenced = new Set<string>(protect);
  const keys = await idbKeys(STORE.backups);
  for (const k of keys) {
    if (!k.startsWith(MANIFEST_PREFIX)) continue;
    const m = await idbGet<Manifest>(STORE.backups, k);
    // Even a manifest that failed its own check still protects the chunks it names (conservative).
    if (m && Array.isArray(m.parts)) for (const p of m.parts) if (p && typeof p.rawHash === 'string') referenced.add(chunkKey(p.rawHash, !!p.gz));
  }
  let removed = 0;
  for (const k of keys) {
    if (k.startsWith(CHUNK_PREFIX) && !referenced.has(k)) { await idbDelete(STORE.backups, k); removed++; }
  }
  return removed;
}

async function deleteInner(id: string): Promise<void> {
  if (await idbGet(STORE.backups, manifestKey(id))) {
    await idbDelete(STORE.backups, manifestKey(id));
  } else {
    await idbDelete(STORE.backups, id);                                   // schema 1 payload
    const idx = await idbGet<BackupMeta[]>(STORE.kv, V1_INDEX_KEY);
    if (Array.isArray(idx)) await idbPut(STORE.kv, idx.filter(m => m.id !== id), V1_INDEX_KEY);
  }
  const pins = (await readList(PINS_KEY)).filter(p => p !== id);
  await idbPut(STORE.kv, pins, PINS_KEY);
  await markVerified(id, false);
}

async function rotateInner(): Promise<void> {
  const { keep } = getBackupSettings();
  const list = (await listBackups()).filter(m => !m.pinned && !m.problem);
  const routine = list.filter(m => m.reason === 'auto' || m.reason === 'manual');
  const safety = list.filter(m => m.reason !== 'auto' && m.reason !== 'manual');
  const drop = [...routine.slice(keep), ...safety.slice(MAX_SAFETY)];
  for (const m of drop) await deleteInner(m.id);
  if (drop.length) await collectGarbage();
}

/** Last resort when the device is full: drop the oldest unpinned snapshots (never the newest one). */
async function freeSpace(protectChunks: ReadonlySet<string>): Promise<boolean> {
  const all = await listBackups();
  const victim = all.filter(m => !m.pinned).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (all.length < 2 || !victim || victim.id === all[0].id) return false;           // never the newest one
  await deleteInner(victim.id);
  await collectGarbage(protectChunks);
  return true;
}

async function putChunk(key: string, value: Uint8Array, protect: Set<string>): Promise<void> {
  if (await idbPut(STORE.backups, value, key)) return;
  while (await freeSpace(protect)) { if (await idbPut(STORE.backups, value, key)) return; }
  throw new BackupError('storage-full', 'There is not enough free space on this device to save a backup. Free some space or delete old backups, then try again.');
}

/* ---- create -------------------------------------------------------------------------------- */

export interface CreateOptions {
  onProgress?: ProgressFn;
  /** return null (nothing saved) when the data is identical to the newest snapshot */
  skipIfUnchanged?: boolean;
  /** use these sections instead of reading the device again */
  sections?: Record<string, unknown>;
  /** timestamp recorded in the backup health (tests and the scheduler pass their own clock) */
  recordAt?: Date;
}

async function createSnapshotInner(reason: BackupReason, opts: CreateOptions = {}): Promise<BackupMeta | null> {
  const progress = opts.onProgress ?? noop;
  progress({ phase: 'reading', done: 0, total: 1, label: 'Reading your data' });
  const sections = opts.sections ?? await readAllLocalSections();
  if (Object.keys(sections).filter(k => sections[k] !== undefined).length === 0) return null;     // nothing worth saving yet
  if (!opts.sections && !sections[BACKUP_ASSET_KEY]) {
    const exportedAssets = await AssetStorageService.exportAssetsForBackup().catch(() => []);
    if (exportedAssets.length > 0) sections[BACKUP_ASSET_KEY] = { items: exportedAssets };
  }

  const manifests = (await readManifests()).filter(x => x.manifest && Array.isArray(x.manifest.parts)).map(x => x.manifest!);
  const existing = new Set(await idbKeys(STORE.backups));
  const known = new Map<string, PartEntry>();
  for (const m of manifests) for (const p of m.parts) if (existing.has(chunkKey(p.rawHash, p.gz))) known.set(`${p.rawHash}:${p.gz ? 'z' : 'r'}`, p);
  const reusable = (rawHash: string): PartEntry | undefined => known.get(`${rawHash}:z`) ?? known.get(`${rawHash}:r`);

  const { parts, counts, root } = await prepareParts(sections, h => !reusable(h), progress);
  if (opts.skipIfUnchanged) {
    const newest = [...manifests].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (newest && newest.root === root) return null;
  }

  const gzOk = gzipSupported();
  const entries: PartEntry[] = [];
  const written = new Map<string, PartEntry>();          // chunk key -> entry, for read-back verification
  const protect = new Set<string>();
  const toWrite = parts.filter(p => p.bytes).length;
  let wrote = 0;
  const reused: string[] = [];
  for (const p of parts) { const r = reusable(p.rawHash); if (r) { const ck = chunkKey(p.rawHash, r.gz); protect.add(ck); reused.push(ck); } }   // freeing space must never remove a chunk this snapshot shares
  try {
    for (const p of parts) {
      const reuse = reusable(p.rawHash);
      if (reuse) {
        entries.push({ key: p.key, rawHash: p.rawHash, storedHash: reuse.storedHash, rawBytes: p.rawBytes, storedBytes: reuse.storedBytes, gz: reuse.gz, items: p.items });
        protect.add(chunkKey(p.rawHash, reuse.gz));
        continue;
      }
      const stored = gzOk ? await gzipBytes(p.bytes!) : p.bytes!;
      const entry: PartEntry = { key: p.key, rawHash: p.rawHash, storedHash: await sha256Hex(stored), rawBytes: p.rawBytes, storedBytes: stored.byteLength, gz: gzOk, items: p.items };
      const ck = chunkKey(p.rawHash, gzOk);
      protect.add(ck);
      await putChunk(ck, stored, protect);
      written.set(ck, entry);
      entries.push(entry);
      p.bytes = undefined;
      progress({ phase: 'saving', done: ++wrote, total: toWrite, label: labelOf(p.key) });
      await yieldToUi();
    }

    // Read every NEW chunk back from storage and prove it: a backup that cannot be read is worse than none.
    let checked = 0;
    for (const [ck, entry] of written) {
      progress({ phase: 'verifying', done: checked++, total: written.size, label: labelOf(entry.key) });
      const stored = await idbGet<Uint8Array>(STORE.backups, ck);
      if (!stored) throw new BackupError('verify-failed', `"${labelOf(entry.key)}" could not be read back after saving.`);
      if ((await sha256Hex(stored)) !== entry.storedHash) throw new BackupError('verify-failed', `"${labelOf(entry.key)}" changed while it was being saved (the device storage may be failing).`);
      const raw = entry.gz ? await gunzipBytes(stored) : stored;
      if ((await sha256Hex(raw)) !== entry.rawHash) throw new BackupError('verify-failed', `"${labelOf(entry.key)}" does not unpack to the same data.`);
      await yieldToUi();
    }

    if (reused.length) {
      const now = new Set(await idbKeys(STORE.backups));
      const gone = reused.filter(k => !now.has(k));
      if (gone.length) throw new BackupError('verify-failed', 'A part shared with an earlier backup went missing while saving. Nothing was changed; try again.');
    }

    const createdAt = new Date().toISOString();
    const id = `${createdAt.replace(/[^0-9]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`;
    const manifest: Manifest = { v: 2, id, createdAt, reason, appVersion: appVersion(), root, counts, parts: entries, hash: '' };
    manifest.hash = await manifestHash(manifest);
    if (!(await idbPut(STORE.backups, manifest, manifestKey(id)))) throw new BackupError('storage-full', 'The device refused to store the backup index (storage full?).');
    const back = await idbGet<Manifest>(STORE.backups, manifestKey(id));
    if (!(await manifestIntact(back))) { await idbDelete(STORE.backups, manifestKey(id)); throw new BackupError('verify-failed', 'The backup index could not be verified after saving.'); }

    progress({ phase: 'cleaning', done: 1, total: 1, label: 'Tidying old backups' });
    await markVerified(id, true);
    await rotateInner();
    return metaFromManifest(manifest);
  } catch (e) {
    await collectGarbage().catch(() => 0);                                // drop any chunks this failed attempt wrote
    throw e;
  }
}

/** Take a snapshot. Every outcome is written to the backup health, so a failure is visible and a success clears it. */
export async function createBackup(reason: BackupReason = 'manual', opts: CreateOptions = {}): Promise<BackupMeta | null> {
  const at = opts.recordAt ?? new Date();
  try {
    const meta = await withBackupLock(() => createSnapshotInner(reason, opts));
    if (meta) recordRunOk('created', meta.id, at);
    else if (opts.skipIfUnchanged) recordRunOk('unchanged', null, at);
    return meta;
  } catch (e) {
    recordRunFail(e, at);
    throw e;
  }
}

/* ---- scheduling ---------------------------------------------------------------------------- */

export function isBackupDue(now: Date, latestAuto: Pick<BackupMeta, 'createdAt'> | undefined, settings = getBackupSettings()): boolean {
  if (!settings.enabled) return false;
  if (!latestAuto) return true;
  return now.getTime() - new Date(latestAuto.createdAt).getTime() >= settings.intervalHours * 3_600_000;
}

const RETRY_AFTER_FAILURE_MS = 10 * 60_000;
let autoRunning = false;

/** Take an automatic snapshot if one is due and the data changed. Cheap to call often; failures are recorded, not hidden. */
export async function runAutoBackupIfDue(now = new Date()): Promise<BackupMeta | null> {
  if (autoRunning || !getBackupSettings().enabled) return null;
  autoRunning = true;
  try {
    const status = getBackupStatus();
    if (status.failures > 0 && status.lastErrorAt && now.getTime() - Date.parse(status.lastErrorAt) < RETRY_AFTER_FAILURE_MS) return null;   // do not hammer a failing backup
    const list = await listBackups();
    if (!isBackupDue(now, list.find(m => m.reason === 'auto' && !m.problem))) return null;
    try {
      const meta = await createBackup('auto', { skipIfUnchanged: true, recordAt: now });   // records its own outcome
      void requestPersistence();
      return meta;
    } catch {
      return null;                                                                          // already recorded as a failure
    }
  } finally {
    autoRunning = false;
  }
}

/* ---- reading a snapshot back --------------------------------------------------------------- */

async function loadPartBytes(p: PartEntry, deep: boolean): Promise<Uint8Array | null> {
  const stored = await idbGet<Uint8Array>(STORE.backups, chunkKey(p.rawHash, p.gz));
  if (!stored) throw new BackupError('missing', `"${labelOf(p.key)}" is missing from this backup.`);
  if ((await sha256Hex(stored)) !== p.storedHash) throw new BackupError('damaged', `"${labelOf(p.key)}" is damaged (its stored bytes changed).`);
  if (!deep) return null;
  let raw: Uint8Array;
  try { raw = p.gz ? await gunzipBytes(stored) : stored; } catch { throw new BackupError('damaged', `"${labelOf(p.key)}" could not be unpacked.`); }
  if ((await sha256Hex(raw)) !== p.rawHash) throw new BackupError('damaged', `"${labelOf(p.key)}" does not unpack to the data that was saved.`);
  return raw;
}

async function readManifestChecked(id: string): Promise<Manifest> {
  const m = await idbGet<Manifest>(STORE.backups, manifestKey(id));
  if (!m) throw new BackupError('missing', 'That backup no longer exists.');
  if (!(await manifestIntact(m))) throw new BackupError('damaged', 'The record that describes this backup is damaged, so it cannot be restored.');
  return m;
}

/** Non-destructively read matching sections (e.g. `hist:` shards) from a stored snapshot. */
export function readBackupSections(id: string, keyPrefix = 'hist:'): Promise<Record<string, unknown>> {
  return withBackupLock(async () => {
    if (!(await idbGet(STORE.backups, manifestKey(id))) && await idbGet(STORE.backups, id)) {
      const v1 = await decodeV1(id);
      return Object.fromEntries(Object.entries(v1.sections).filter(([k]) => !keyPrefix || k.startsWith(keyPrefix)));
    }
    const m = await readManifestChecked(id);
    const out: Record<string, unknown> = {};
    for (const p of m.parts) {
      if (keyPrefix && !p.key.startsWith(keyPrefix)) continue;
      const raw = (await loadPartBytes(p, true))!;
      out[p.key] = JSON.parse(fromUtf8(raw));
    }
    return out;
  });
}

export function verifyBackup(id: string, opts: { deep?: boolean } = {}): Promise<VerifyResult> {
  const deep = opts.deep !== false;
  return withBackupLock(async () => {
    try {
      if (!(await idbGet(STORE.backups, manifestKey(id))) && await idbGet(STORE.backups, id)) {
        const file = await decodeV1(id);
        await markVerified(id, true);
        return { ok: true, deep, legacy: true, checked: Object.keys(file.sections).length, damaged: [],
          message: file.integrity === 'verified' ? `Backup is intact (${Object.keys(file.sections).length} sections).` : 'This older backup opens fine, but its checksum cannot prove it is complete.' };
      }
      const m = await readManifestChecked(id);
      const damaged: string[] = [];
      let bytes = 0;
      for (const p of m.parts) {
        try { await loadPartBytes(p, deep); bytes += p.rawBytes; } catch { damaged.push(labelOf(p.key)); }
        await yieldToUi();
      }
      if (damaged.length) {
        await markVerified(id, false);
        return { ok: false, deep, checked: m.parts.length, damaged, message: `Damaged: ${damaged.length} of ${m.parts.length} parts (${damaged.slice(0, 3).join(', ')}${damaged.length > 3 ? ', ...' : ''}). Do not restore this one.` };
      }
      await markVerified(id, true);
      return { ok: true, deep, checked: m.parts.length, damaged: [], message: `Backup is intact: ${m.parts.length} parts${deep ? ', fully unpacked and matched' : ' present and matched'}.` };
    } catch (e) {
      await markVerified(id, false).catch(() => undefined);
      return { ok: false, deep, checked: 0, damaged: [], message: errMsg(e) };
    }
  });
}

/* ---- inspecting ---------------------------------------------------------------------------- */

function emptyGroups(): BackupInspection['groups'] {
  return { quiz: { parts: 0, items: 0 }, library: { parts: 0, items: 0 }, progress: { parts: 0, items: 0 }, preferences: { parts: 0, items: 0 } };
}

export function groupSummary(sections: Record<string, unknown>): BackupInspection['groups'] {
  const g = emptyGroups();
  const scratch = emptyCounts();
  for (const [k, v] of Object.entries(sections)) {
    if (v === undefined) continue;
    const group = groupOf(k);
    g[group].parts++; g[group].items += accumulate(k, v, scratch);
  }
  return g;
}

export async function inspectBackup(id: string): Promise<BackupInspection> {
  const meta = (await listBackups()).find(m => m.id === id);
  if (!meta) throw new BackupError('missing', 'That backup no longer exists.');
  if (meta.schema === 2) {
    const m = await readManifestChecked(id);
    const groups = emptyGroups();
    for (const p of m.parts) { groups[groupOf(p.key)].parts++; groups[groupOf(p.key)].items += p.items; }
    return { meta, groups };
  }
  const file = await decodeV1(id);
  return { meta, groups: groupSummary(file.sections) };
}

/** What is on the device right now, in the same terms as a backup. */
export async function currentSummary(): Promise<{ counts: BackupCounts; groups: BackupInspection['groups'] }> {
  const sections = await readAllLocalSections();
  return { counts: countSections(sections), groups: groupSummary(sections) };
}

/* ---- restore ------------------------------------------------------------------------------- */

interface RestoreSource {
  keys: string[];
  load: (keys: string[], progress: ProgressFn) => Promise<Record<string, unknown>>;
}

async function restoreFrom(source: RestoreSource, safetyReason: BackupReason, opts: RestoreOptions): Promise<RestoreResult> {
  const progress = opts.onProgress ?? noop;
  const groups = (opts.groups && opts.groups.length ? [...new Set(opts.groups)] : [...BACKUP_GROUPS]) as BackupGroup[];
  const full = BACKUP_GROUPS.every(g => groups.includes(g));
  const wanted = source.keys.filter(k => groups.includes(groupOf(k)));

  // 1. decode + verify everything first: if any part is bad, the device is not touched.
  progress({ phase: 'preparing', done: 0, total: Math.max(1, wanted.length), label: 'Checking the backup' });
  const loaded = await source.load(wanted, progress);

  // 2. safety copy of what is on the device now
  progress({ phase: 'saving', done: 0, total: 1, label: 'Saving a safety copy of your current data' });
  const current = await readAllLocalSections();
  let safetyId: string | null = null;
  try {
    safetyId = (await createSnapshotInner(safetyReason, { sections: current }))?.id ?? null;
  } catch (e) {
    if (!opts.skipSafety) throw new BackupError('safety-failed', `Could not save a safety copy of your current data first (${errMsg(e)}). Nothing was changed.`);
  }

  // 3. apply
  const target: Record<string, unknown> = full ? loaded : { ...current };
  if (!full) {
    for (const k of Object.keys(current)) if (groups.includes(groupOf(k))) delete target[k];
    Object.assign(target, loaded);
  }
  progress({ phase: 'restoring', done: 0, total: 1, label: 'Putting your data back' });
  const applied = await applySectionsToDevice(target, new Set(), { allowEmptyTree: true, overwriteDetails: true });
  const assetBundle = loaded[BACKUP_ASSET_KEY] as { items?: SerializedAssetBackup[] } | SerializedAssetBackup[] | undefined;
  const assetEntries = Array.isArray(assetBundle) ? assetBundle : Array.isArray(assetBundle?.items) ? assetBundle.items : [];
  if (assetEntries.length > 0) {
    await AssetStorageService.importAssetsFromBackup(assetEntries).catch(() => 0);
    applied.push(BACKUP_ASSET_KEY);
  }

  // 4. read the device again and compare with what the backup holds
  const warnings: string[] = [];
  const after = await readAllLocalSections();
  const pick = (s: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(s).filter(([k]) => groups.includes(groupOf(k))));
  const want = countSections(loaded); const got = countSections(pick(after));
  const diffs: Array<[string, number, number]> = [
    ['quiz results', want.history, got.history], ['bookmark folders', want.folders, got.folders], ['bookmarked questions', want.bookmarks, got.bookmarks],
    ['library quizzes', want.library ?? 0, got.library ?? 0], ['library questions', want.libraryQuestions ?? 0, got.libraryQuestions ?? 0], ['mistakes', want.mistakes ?? 0, got.mistakes ?? 0],
  ];
  for (const [label, a, b] of diffs) if (a !== b) warnings.push(`${label}: the backup has ${a}, the device now has ${b}`);
  progress({ phase: 'restoring', done: 1, total: 1, label: 'Done' });
  return { applied, safetyBackupId: safetyId, verified: warnings.length === 0, groups, warnings };
}

export function restoreBackup(id: string, opts: RestoreOptions = {}): Promise<RestoreResult> {
  return withBackupLock(async () => {
    if (!(await idbGet(STORE.backups, manifestKey(id))) && await idbGet(STORE.backups, id)) {
      return restoreParsedInner(await decodeV1(id), 'before-restore', opts);
    }
    const m = await readManifestChecked(id);
    return restoreFrom({
      keys: m.parts.map(p => p.key),
      load: async (keys, progress) => {
        const out: Record<string, unknown> = {};
        let n = 0;
        for (const p of m.parts) {
          if (!keys.includes(p.key)) continue;
          const raw = (await loadPartBytes(p, true))!;
          try { out[p.key] = JSON.parse(fromUtf8(raw)); } catch { throw new BackupError('damaged', `"${labelOf(p.key)}" is not readable.`); }
          progress({ phase: 'preparing', done: ++n, total: keys.length, label: labelOf(p.key) });
          await yieldToUi();
        }
        return out;
      },
    }, 'before-restore', opts);
  });
}

function restoreParsedInner(file: BackupFile, reason: BackupReason, opts: RestoreOptions): Promise<RestoreResult> {
  return restoreFrom({ keys: Object.keys(file.sections), load: async keys => Object.fromEntries(keys.map(k => [k, file.sections[k]])) }, reason, opts);
}

export function importBackupFile(file: BackupFile, opts: RestoreOptions = {}): Promise<RestoreResult> {
  return withBackupLock(() => restoreParsedInner(file, 'before-import', opts));
}

/* ---- delete -------------------------------------------------------------------------------- */

export function deleteBackup(id: string): Promise<void> {
  return withBackupLock(async () => { await deleteInner(id); await collectGarbage(); });
}

export function deleteAllBackups(): Promise<void> {
  return withBackupLock(async () => {
    for (const m of await listBackups()) await deleteInner(m.id);
    for (const k of await idbKeys(STORE.backups)) await idbDelete(STORE.backups, k);
    await idbPut(STORE.kv, [], V1_INDEX_KEY);
  });
}

/* ---- export / import files ----------------------------------------------------------------- */

function stamp(createdAt: string): string { return createdAt.replace(/[:T]/g, '-').slice(0, 16); }

async function buildFile(createdAt: string, ver: string, counts: BackupCounts, root: string, pieces: Array<{ key: string; rawHash: string; bytes: Uint8Array }>): Promise<Blob> {
  const integrity = { algo: 'sha256', root, sections: Object.fromEntries(pieces.map(p => [p.key, p.rawHash])) };
  const head = `{"format":"${BACKUP_FORMAT}","schema":${BACKUP_SCHEMA},"createdAt":${JSON.stringify(createdAt)},"appVersion":${JSON.stringify(ver)},"counts":${JSON.stringify(counts)},"integrity":${JSON.stringify(integrity)},"sections":{`;
  const parts: BlobPart[] = [head];
  pieces.forEach((p, i) => { parts.push(`${i ? ',' : ''}${JSON.stringify(p.key)}:`); parts.push(p.bytes as BlobPart); });
  parts.push('}}');
  const plain = new Blob(parts, { type: 'application/json' });
  return gzipSupported() ? new Blob([await gzipBlob(plain)], { type: 'application/gzip' }) : plain;
}

export function exportBackup(id?: string, opts: { onProgress?: ProgressFn } = {}): Promise<{ filename: string; blob: Blob; meta: { createdAt: string; counts: BackupCounts } }> {
  return withBackupLock(async () => {
    const progress = opts.onProgress ?? noop;
    let createdAt: string; let ver: string; let counts: BackupCounts; let root: string;
    const pieces: Array<{ key: string; rawHash: string; bytes: Uint8Array }> = [];

    if (id && !(await idbGet(STORE.backups, manifestKey(id))) && await idbGet(STORE.backups, id)) {
      const file = await decodeV1(id);                                     // an old snapshot: rewrite it in the new format
      const prep = await prepareParts(file.sections, () => true, progress);
      createdAt = file.createdAt; ver = file.appVersion; counts = prep.counts; root = prep.root;
      for (const p of prep.parts) pieces.push({ key: p.key, rawHash: p.rawHash, bytes: p.bytes! });
    } else if (id) {
      const m = await readManifestChecked(id);
      createdAt = m.createdAt; ver = m.appVersion; counts = m.counts; root = m.root;
      let n = 0;
      for (const p of m.parts) {
        const raw = (await loadPartBytes(p, true))!;                       // refuses to export a damaged part
        pieces.push({ key: p.key, rawHash: p.rawHash, bytes: raw });
        progress({ phase: 'reading', done: ++n, total: m.parts.length, label: labelOf(p.key) });
        await yieldToUi();
      }
    } else {
      const sections = await readAllLocalSections();
      if (!sections[BACKUP_ASSET_KEY]) {
        const exportedAssets = await AssetStorageService.exportAssetsForBackup().catch(() => []);
        if (exportedAssets.length > 0) sections[BACKUP_ASSET_KEY] = { items: exportedAssets };
      }
      const prep = await prepareParts(sections, () => true, progress);
      if (prep.parts.length === 0) throw new BackupError('empty', 'There is nothing to export yet.');
      createdAt = new Date().toISOString(); ver = appVersion(); counts = prep.counts; root = prep.root;
      for (const p of prep.parts) pieces.push({ key: p.key, rawHash: p.rawHash, bytes: p.bytes! });
    }
    const blob = await buildFile(createdAt, ver, counts, root, pieces);
    recordExport();
    return { filename: `quiz-master-backup-${stamp(createdAt)}.json${blob.type === 'application/gzip' ? '.gz' : ''}`, blob, meta: { createdAt, counts } };
  });
}

/** Read a backup file's text. Schema 2 files are proven part by part; schema 1 files by their old checksum. */
export async function parseBackupText(text: string): Promise<BackupFile> {
  let data: Record<string, unknown>;
  try { data = JSON.parse(text) as Record<string, unknown>; } catch { throw new BackupError('invalid-file', 'This file is not a valid backup (it could not be read).'); }
  if (!data || typeof data !== 'object' || data.format !== BACKUP_FORMAT) throw new BackupError('invalid-file', 'This file is not a Quiz Master Pro backup.');
  if (typeof data.schema !== 'number' || data.schema > BACKUP_SCHEMA) throw new BackupError('newer-version', 'This backup was made by a newer version of the app. Update the app and try again.');
  const sections = data.sections as Record<string, unknown> | undefined;
  if (!sections || typeof sections !== 'object') throw new BackupError('invalid-file', 'This backup has no data in it.');

  const base = { format: BACKUP_FORMAT as typeof BACKUP_FORMAT, schema: data.schema, createdAt: String(data.createdAt ?? ''), appVersion: String(data.appVersion ?? ''), sections };

  if (data.schema >= 2) {
    const integrity = data.integrity as { sections?: Record<string, string>; root?: string } | undefined;
    if (!integrity?.sections || typeof integrity.sections !== 'object') throw new BackupError('damaged', 'This backup file has lost its integrity record, so it cannot be trusted.');
    const bad: string[] = [];
    const keys = new Set([...Object.keys(sections), ...Object.keys(integrity.sections)]);
    for (const k of keys) {
      if (!(k in sections) || !(k in integrity.sections)) { bad.push(labelOf(k)); continue; }
      const h = await sha256OfText(JSON.stringify(sections[k]));
      if (h !== integrity.sections[k]) bad.push(labelOf(k));
      await yieldToUi();
    }
    if (bad.length) throw new BackupError('damaged', `This backup file is damaged: ${bad.length === 1 ? '1 part does' : `${bad.length} parts do`} not match ${bad.length === 1 ? 'its' : 'their'} checksum (${bad.slice(0, 3).join(', ')}${bad.length > 3 ? ', ...' : ''}). Nothing was restored.`, bad);
    const root = await sha256OfText([...keys].sort().map(k => `${k}=${integrity.sections![k]}`).join('\n'));
    if (integrity.root && integrity.root !== root) throw new BackupError('damaged', 'This backup file is damaged (its parts do not add up to the recorded total). Nothing was restored.');
    return { ...base, counts: (data.counts as BackupCounts | undefined) ?? countSections(sections), integrity: 'verified' };
  }

  // schema 1: the old checksum hashed live objects, so some perfectly good files can never match it.
  const ok = typeof data.checksum === 'string' && data.checksum === checksumOf(sections);
  return { ...base, checksum: typeof data.checksum === 'string' ? data.checksum : undefined, counts: countSections(sections), integrity: ok ? 'verified' : 'unverified-legacy' };
}

export async function parseBackupBytes(bytes: Uint8Array): Promise<BackupFile> {
  let text: string;
  try { text = looksGzipped(bytes) ? await gunzipToString(bytes) : fromUtf8(bytes); } catch { throw new BackupError('damaged', 'This file looks cut off or damaged (it could not be unpacked).'); }
  return parseBackupText(text);
}

/* ---- schema 1 (older snapshots) ------------------------------------------------------------ */

async function decodeV1(id: string): Promise<BackupFile> {
  const stored = await idbGet<StoredV1>(STORE.backups, id);
  if (!stored) throw new BackupError('missing', 'That backup no longer exists.');
  let text: string;
  try { text = typeof stored.payload === 'string' ? stored.payload : await gunzipToString(stored.payload); } catch { throw new BackupError('damaged', 'This older backup could not be unpacked.'); }
  return parseBackupText(text);
}

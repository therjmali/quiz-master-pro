/**
 * Cloud sync engine (SyncEngine Service).
 *
 * Offline-first architecture:
 * - Device IndexedDB & localStorage are the local source of truth for offline speed and reliability.
 * - Cloud (Supabase) acts as the synchronized remote replica.
 * - Bidirectional synchronization:
 *   1. Foreground lifecycle sync (appStateChange / visibilitychange / online) pulls remote changes.
 *   2. Supabase Realtime WebSockets push remote updates across devices authenticated under the same user.
 *   3. Outbox sync queue with exponential backoff guarantees mutations are never dropped during network drops.
 *   4. Last-Write-Wins (LWW) conflict resolution using timestamps + 3-way merge.
 *   5. Client-generated UUIDv4 prevents primary key collisions across devices.
 *
 * Safety rules:
 * - First contact with an account that already has data prompts the user (merge / cloud / device);
 * - Untouched copy of local data is backed up before first merge;
 * - Mid-sync writes on the local device are never overwritten;
 * - Account separation ensures switching users clears state.
 */
import { useSyncExternalStore } from 'react';
import { STORE, idbGet, idbPut } from '../idb';
import { CloudError, toCloudError } from './http';
import { getCloudEndpoint } from './config';
import { getDeviceIdentity } from './device';
import { getCloudUser } from './cloudUser';
import { onLocalChange, setSyncWriteGuard, isSyncWriteGuarded } from './changeBus';
import {
  ASSET_INDEX_KEY,
  describeSection,
  applySectionsToDevice,
  readAllLocalSections,
  clearBase,
  clearMeta,
  fingerprint,
  isSyncKey,
  loadBase,
  loadMeta,
  saveBase,
  saveMeta,
  toCloudWireSections,
  withDeviceOnlyFieldsPreserved,
  type SyncMeta,
} from './sections';
import { AssetStorageService } from '../../storage/AssetStorageService';
import { mergeSections, onlySyncable, planPush, remoteFromDoc, type Sections } from './syncCore';
import type { MergeConflict } from './merge3';
import * as remoteApi from './remote';
import type { RemoteDoc, RevisionRow } from './remote';
import { subscribeToRealtime, unsubscribeFromRealtime, sendSyncPing, isRealtimeConnected } from './realtimeSync';
import {
  enqueueMutation,
  dequeueQueuedBefore,
  resetBackoff,
  getStuckItems,
  getEligibleItems,
  getPendingQueueCount,
  recordFailure,
  clearOutbox,
} from './syncQueue';
import { generateUUID } from './uuid';

export type SyncPhase =
  | 'disabled'
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'paused'
  | 'pending'
  | 'offline'
  | 'error'
  | 'needs-choice'
  | 'not-set-up';

export interface SyncConflictRecord {
  id: string;
  at: string;
  key: string;
  label: string;
  path: string;
  resolution: 'local' | 'remote';
  localPreview: string;
  remotePreview: string;
  basePreview: string;
}

export interface PendingChoice {
  localSections: number;
  remoteSections: number;
  remoteVersion: number;
  remoteUpdatedAt: string | null;
}

export interface SyncState {
  phase: SyncPhase;
  deviceId: string;
  lastSyncAt: string | null;
  lastPushAt: string | null;
  lastReason: string | null;
  version: number;
  pendingCount: number;
  conflicts: SyncConflictRecord[];
  error: string | null;
  online: boolean;
  autoSync: boolean;
  needsChoice: PendingChoice | null;
  dataAppliedAt: string | null;
  appliedKeys: string[];
}

export interface SyncResult {
  ok: boolean;
  reason: string;
  version?: number;
  pushed?: string[];
  pulled?: string[];
  conflicts?: number;
  error?: string;
  skipped?: boolean;
}

export const DATA_APPLIED_EVENT = 'qm:cloud-data-applied';

const CONFLICTS_KEY = 'qm-sync-conflicts-v1';
const AUTOSYNC_KEY = 'qm-cloud-autosync-v1';
/** Poll interval while Realtime is connected (a safety net) and while it is not (the main way changes arrive). */
const POLL_MS_REALTIME = 120_000;
const POLL_MS_FALLBACK = 20_000;
/** One resume / focus / reconnect usually fires several events at once: they become a single sync. */
const FOREGROUND_DEBOUNCE_MS = 1_200;
const LOCAL_DEBOUNCE_MS = 2500;
const QUEUE_WORKER_INTERVAL_MS = 5000;
const MAX_CONFLICTS = 40;
const MAX_PUSH_ATTEMPTS = 4;

/* ---- dependency seam (production defaults, replaceable in tests) --------------------------- */

export interface EngineDeps {
  getUserId: () => string | null;
  getEndpoint: () => string;
  remote: Pick<typeof remoteApi, 'pullDoc' | 'pushDoc' | 'listRevisions' | 'restoreRevisionRemote' | 'wipeRemote'>;
  now: () => string;
  readLocal: () => Promise<Sections>;
  applyLocal: (target: Sections, skip: ReadonlySet<string>) => Promise<string[]>;
}

const defaultDeps: EngineDeps = {
  getUserId: () => getCloudUser()?.id ?? null,
  getEndpoint: getCloudEndpoint,
  remote: remoteApi,
  now: () => new Date().toISOString(),
  readLocal: readAllLocalSections,
  applyLocal: applySectionsToDevice,
};

let deps: EngineDeps = defaultDeps;
export function __setEngineDepsForTests(next: Partial<EngineDeps> | null): void {
  deps = next ? { ...defaultDeps, ...next } : defaultDeps;
}

/* ---- state management ---------------------------------------------------------------------- */

function readConflicts(): SyncConflictRecord[] {
  try {
    const v = JSON.parse(localStorage.getItem(CONFLICTS_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function readAutoSync(): boolean {
  try {
    return localStorage.getItem(AUTOSYNC_KEY) !== 'off';
  } catch {
    return true;
  }
}

let state: SyncState = {
  phase: 'disabled',
  deviceId: '',
  lastSyncAt: null,
  lastPushAt: null,
  lastReason: null,
  version: 0,
  pendingCount: 0,
  conflicts: [],
  error: null,
  online: true,
  autoSync: true,
  needsChoice: null,
  dataAppliedAt: null,
  appliedKeys: [],
};

function initState(): void {
  const meta = loadMeta();
  const queueCount = getPendingQueueCount();
  state = {
    ...state,
    deviceId: getDeviceIdentity().id,
    conflicts: readConflicts(),
    autoSync: readAutoSync(),
    lastSyncAt: meta.lastSyncAt,
    version: meta.version,
    pendingCount: queueCount,
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  };
}

const listeners = new Set<() => void>();
function emit(): void {
  listeners.forEach((cb) => {
    try { cb(); } catch { /* ignore */ }
  });
}

function setState(patch: Partial<SyncState>): void {
  state = { ...state, ...patch };
  emit();
}

export function getSyncState(): SyncState {
  return state;
}

export function subscribeSync(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribeSync, getSyncState, getSyncState);
}

function persistConflicts(list: SyncConflictRecord[]): void {
  try {
    localStorage.setItem(CONFLICTS_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function clearConflicts(): void {
  persistConflicts([]);
  setState({ conflicts: [] });
}

function preview(value: unknown): string {
  if (value === undefined) return '(nothing)';
  let s: string;
  try {
    s = typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    s = String(value);
  }
  return s.length > 140 ? `${s.slice(0, 137)}...` : s;
}

function recordConflicts(key: string, conflicts: MergeConflict[]): SyncConflictRecord[] {
  const at = deps.now();
  return conflicts.slice(0, 8).map((c, i) => ({
    id: `${at}-${key}-${i}`,
    at,
    key,
    label: describeSection(key).label,
    path: c.path,
    resolution: c.resolution,
    localPreview: preview(c.local),
    remotePreview: preview(c.remote),
    basePreview: preview(c.base),
  }));
}

/* ---- local change tracking & lifecycle ----------------------------------------------------- */

let dirty = true; // device may differ from last sync
let changeSeq = 0;
let started = false;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let queueWorkerTimer: ReturnType<typeof setInterval> | null = null;
let localTimer: ReturnType<typeof setTimeout> | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
/** A slow server is not an error: the engine waits (5, 10, 20, 40, then 60 s) and tries again by itself. */
let slowTimer: ReturnType<typeof setTimeout> | null = null;
let slowRetries = 0;
let unsubscribers: Array<() => void> = [];
let running: Promise<SyncResult> | null = null;
let queued = false;
let pendingChoice: { remote: Sections; local: Sections; base: Sections; doc: RemoteDoc } | null = null;

/** Remember local modifications and queue them for synchronization */
export function noteLocalChange(sectionKey?: string, value?: unknown): void {
  dirty = true;
  changeSeq++;

  if (sectionKey && isSyncKey(sectionKey)) {
    enqueueMutation(sectionKey, value, 'upsert', deps.now());
  }

  const count = Math.max(getPendingQueueCount(), 1);
  setState({
    pendingCount: count,
    phase: state.autoSync && state.phase !== 'needs-choice' && state.phase !== 'disabled' ? 'pending' : state.phase,
  });
}

/**
 * Start the synchronization engine:
 * 1. Hooks Capacitor native appStateChange and document.visibilitychange for foreground resume.
 * 2. Establishes Supabase Realtime WebSocket subscription for live multi-device syncing.
 * 3. Launches exponential-backoff queue worker to retry failed outbox items.
 */
export function startSyncEngine(): void {
  if (started) return;
  initState();
  const userId = deps.getUserId();
  if (!userId) {
    setState({ phase: 'disabled' });
    return;
  }

  started = true;
  dirty = true;
  setState({
    phase: state.autoSync ? 'idle' : 'paused',
    deviceId: getDeviceIdentity().id,
    error: null,
  });

  // ── 1. Foreground lifecycle: one coalesced sync per resume, whichever event fires first ──
  const onVisibility = () => { if (document.visibilityState === 'visible') requestForegroundSync('foreground-resume'); };
  const onWindowFocus = () => requestForegroundSync('window-focus');
  const onOnline = () => {
    setState({ online: true });
    requestForegroundSync('online-reconnect');
  };
  const onOffline = () => {
    setState({ online: false, phase: 'offline', pendingCount: getPendingQueueCount() });
  };
  const onLocal = (key?: string) => {
    noteLocalChange(key);
    if (!state.autoSync) return;
    if (localTimer) clearTimeout(localTimer);
    localTimer = setTimeout(() => { void syncNow('local-change'); }, LOCAL_DEBOUNCE_MS);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    unsubscribers.push(() => document.removeEventListener('visibilitychange', onVisibility));
    unsubscribers.push(() => window.removeEventListener('focus', onWindowFocus));
    unsubscribers.push(() => window.removeEventListener('online', onOnline));
    unsubscribers.push(() => window.removeEventListener('offline', onOffline));
  }

  // Capacitor (Android / iOS): the WebView does not always fire visibilitychange on resume, so listen natively too.
  const myRun = ++runGeneration;
  void import('@capacitor/app').then(({ App }) => {
    const handle = App.addListener('appStateChange', ({ isActive }) => { if (isActive) requestForegroundSync('capacitor-app-resume'); });
    const remove = () => { void handle.then(h => h.remove()).catch(() => undefined); };
    if (!started || myRun !== runGeneration) remove();   // the engine was stopped while the plugin loaded
    else unsubscribers.push(remove);
  }).catch(() => undefined);

  unsubscribers.push(onLocalChange(onLocal));

  // ── 2. Realtime: a ping from another device (Broadcast) or a row change (Postgres Changes) pulls at once ──
  try {
    const unsubRealtime = subscribeToRealtime(userId, getDeviceIdentity().id, {
      onRemoteChange: (source) => requestForegroundSync(`realtime:${source}`, 250),
      onStatusChange: () => schedulePoll(),   // connected: relax the poll; not connected: poll faster
    });
    unsubscribers.push(unsubRealtime);
  } catch { /* Realtime is an accelerator, never a requirement */ }

  // ── 3. Poll (adaptive) and the outbox retry worker (exponential backoff) ──
  schedulePoll();
  queueWorkerTimer = setInterval(() => {
    if (!state.online || !state.autoSync || running) return;
    if (getEligibleItems().length > 0) void syncNow('queue-backoff-retry');
    else if (getStuckItems().length > 0 && state.phase !== 'error') setState({ phase: 'error', error: 'Some changes could not be uploaded. Tap to retry.' });
  }, QUEUE_WORKER_INTERVAL_MS);

  // Initial sync on startup
  void syncNow('boot');
}

let runGeneration = 0;
let foregroundTimer: ReturnType<typeof setTimeout> | null = null;

/** Several resume / focus / realtime events inside a short window become one sync. */
export function requestForegroundSync(reason: string, delayMs = FOREGROUND_DEBOUNCE_MS): void {
  if (!started || !state.autoSync || !deps.getUserId()) return;
  if (foregroundTimer) return;   // one is already waiting
  foregroundTimer = setTimeout(() => { foregroundTimer = null; void syncNow(reason); }, delayMs);
}

function schedulePoll(): void {
  if (!started) return;
  if (pollTimer) clearTimeout(pollTimer);
  const every = isRealtimeConnected() ? POLL_MS_REALTIME : POLL_MS_FALLBACK;
  pollTimer = setTimeout(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') { if (state.autoSync) void syncNow('poll'); }
    schedulePoll();
  }, every);
}

/** Stop the synchronization engine and clean up all listeners/subscriptions */
export function stopSyncEngine(): void {
  started = false;
  if (pollTimer) clearTimeout(pollTimer);
  if (foregroundTimer) clearTimeout(foregroundTimer);
  foregroundTimer = null;
  runGeneration++;
  if (queueWorkerTimer) clearInterval(queueWorkerTimer);
  if (localTimer) clearTimeout(localTimer);
  if (settleTimer) clearTimeout(settleTimer);
  if (slowTimer) clearTimeout(slowTimer);
  pollTimer = null;
  queueWorkerTimer = null;
  localTimer = null;
  settleTimer = null;
  slowTimer = null;
  slowRetries = 0;

  unsubscribers.forEach((u) => u());
  unsubscribers = [];
  unsubscribeFromRealtime();

  pendingChoice = null;
  setState({
    phase: 'disabled',
    needsChoice: null,
    pendingCount: 0,
    error: null,
  });
}

export function setAutoSync(enabled: boolean): void {
  try {
    localStorage.setItem(AUTOSYNC_KEY, enabled ? 'on' : 'off');
  } catch {
    /* ignore */
  }
  setState({ autoSync: enabled, phase: enabled ? 'idle' : 'paused' });
  if (enabled) void syncNow('autosync-on');
}

/**
 * Foreground Lifecycle Sync:
 * Non-blocking sync called on app resume, visibility change, or Realtime notification.
 * Pulls all records from Supabase where updated_at > last_local_sync_timestamp,
 * reconciles with local IndexedDB/localStorage, and dispatches DATA_APPLIED_EVENT.
 */
export async function syncFromCloud(reason = 'cloud-sync'): Promise<SyncResult> {
  if (!deps.getUserId()) {
    return { ok: false, reason, skipped: true, error: 'Not signed in' };
  }
  return syncNow(reason);
}

/** Trigger synchronization immediately */
export function syncNow(reason = 'manual'): Promise<SyncResult> {
  // A manual retry (tap, Force sync, manual-retry) starts from a clean slate: no waiting out a backoff
  if (/^(manual|force)/.test(reason)) resetBackoff();
  if (!deps.getUserId()) {
    return Promise.resolve({ ok: false, reason, skipped: true, error: 'Not signed in' });
  }
  if (running) {
    queued = true;
    return running;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setState({ phase: 'offline', online: false, pendingCount: getPendingQueueCount() });
    return Promise.resolve({ ok: false, reason, skipped: true, error: 'Offline' });
  }

  running = (async () => {
    try {
      const res = await performSync(reason);
      if (res.ok) slowRetries = 0;
      return res;
    } catch (err) {
      const e = toCloudError(err);
      const notSetUp = e.code === 'not_set_up';
      const isNetwork = e.code === 'network' || e.code === 'offline';
      const isSlow = e.code === 'timeout';

      // Record failure for pending outbox items so exponential backoff engages
      const pendingItems = getEligibleItems();
      pendingItems.forEach((item) => recordFailure(item.id, e.message));

      setState({
        phase: notSetUp ? 'not-set-up' : isNetwork ? 'offline' : isSlow ? 'pending' : 'error',
        // A slow server is only "waiting": no red error, the engine retries by itself (see scheduleSlowRetry).
        error: isSlow ? null : e.message,
        online: isNetwork ? false : state.online,
        pendingCount: Math.max(getPendingQueueCount(), isSlow ? 1 : 0),
      });
      if (isSlow) scheduleSlowRetry();
      saveMeta({ ...loadMeta(), lastError: e.message });
      return { ok: false, reason, error: e.message };
    } finally {
      running = null;
      if (queued) {
        queued = false;
        setTimeout(() => {
          void syncNow('queued');
        }, 300);
      }
    }
  })();

  return running;
}

function scheduleSlowRetry(): void {
  if (!started || !state.autoSync || slowTimer) return;
  const delay = Math.min(60_000, 5_000 * 2 ** Math.min(slowRetries, 4));
  slowRetries++;
  slowTimer = setTimeout(() => { slowTimer = null; void syncNow('slow-server-retry'); }, delay);
}

/** Exposed for the tests: how many automatic retries the slow-server backoff has made so far. */
export function __slowRetriesForTests(): number { return slowRetries; }

/* ---- Core Sync Execution ------------------------------------------------------------------- */

async function createPreMigrationBackup(userId: string, local: Sections): Promise<void> {
  const key = `premigration:${userId}`;
  if (await idbGet(STORE.kv, key)) return; // keep very first backup
  await idbPut(STORE.kv, { at: deps.now(), sections: local, verified: false }, key);
}

async function markMigrationVerified(userId: string): Promise<void> {
  const key = `premigration:${userId}`;
  const saved = await idbGet<{ at: string; sections: Sections; verified: boolean }>(STORE.kv, key);
  if (saved) await idbPut(STORE.kv, { ...saved, verified: true }, key);
}

function haveHeader(meta: SyncMeta): string {
  return Object.entries(meta.serverHashes)
    .map(([k, h]) => `${k}:${h}`)
    .join(',');
}

async function performSync(reason: string): Promise<SyncResult> {
  const userId = deps.getUserId();
  if (!userId) return { ok: false, reason, skipped: true, error: 'Not signed in' };
  const startSeq = changeSeq;
  const startedAtMs = Date.now();   // outbox items queued before this moment are covered by this sync
  setState({ phase: 'syncing', error: null, lastReason: reason });

  let meta = loadMeta();
  const endpoint = deps.getEndpoint();
  if ((meta.userId && meta.userId !== userId) || (meta.endpoint && meta.endpoint !== endpoint)) {
    // Different account or endpoint: clear previous base
    await clearBase();
    clearMeta();
    clearOutbox();
    meta = loadMeta();
  }
  const base = toCloudWireSections(onlySyncable(await loadBase()));

  // ── Pull remote state from Supabase ──
  const doc = await deps.remote.pullDoc(haveHeader(meta));
  const remote = toCloudWireSections(onlySyncable(remoteFromDoc(doc, base)));
  const remoteChanged =
    Object.keys(doc.data ?? {}).length > 0 ||
    (doc.changedKeys ?? []).length > 0 ||
    doc.version !== meta.version;

  // Fast path: nothing changed anywhere since the last sync
  const pendingQueueCount = getPendingQueueCount();
  if (!dirty && pendingQueueCount === 0 && !remoteChanged && meta.userId === userId && !meta.firstSyncDecision) {
    const nextMeta: SyncMeta = { ...meta, lastSyncAt: deps.now(), lastError: null, version: doc.version };
    saveMeta(nextMeta);
    setState({
      phase: 'synced',
      online: true,
      lastSyncAt: nextMeta.lastSyncAt,
      version: doc.version,
      error: null,
      pendingCount: 0,
    });
    return { ok: true, reason, version: doc.version, pushed: [], pulled: [], conflicts: 0 };
  }

  // Upload pending visual assets to Supabase Storage first so mcq_assets_index captures their cloudPath
  if (deps.readLocal === defaultDeps.readLocal) {
    try { await AssetStorageService.syncPendingAssets(); } catch { /* media retry stays queued */ }
  }

  // Read local device data (stripping device-only styling fields before cloud comparison/push)
  const rawLocal = onlySyncable(await deps.readLocal());
  const local = toCloudWireSections(rawLocal);
  const localCount = Object.keys(local).length;
  const remoteCount = Object.keys(remote).length;
  const localDiffers = [...new Set([...Object.keys(local), ...Object.keys(remote)])].some(
    (k) => fingerprint(local[k] ?? null) !== fingerprint(remote[k] ?? null)
  );

  // First contact conflict check: if account already has data, ask before overwriting
  if (!meta.userId && localCount > 0 && remoteCount > 0 && localDiffers && !meta.firstSyncDecision) {
    pendingChoice = { remote, local, base, doc };
    setState({
      phase: 'needs-choice',
      version: doc.version,
      lastReason: reason,
      needsChoice: {
        localSections: localCount,
        remoteSections: remoteCount,
        remoteVersion: doc.version,
        remoteUpdatedAt: doc.updatedAt ?? null,
      },
    });
    return { ok: false, reason, skipped: true, error: 'Choose how to combine this device with the cloud copy.' };
  }

  const firstContact = !meta.userId;
  if (firstContact && localCount > 0) await createPreMigrationBackup(userId, local);

  const decision = meta.firstSyncDecision ?? (remoteCount === 0 ? 'device' : 'merge');
  let merged: Sections;
  const newConflicts: SyncConflictRecord[] = [];

  if (decision === 'cloud') {
    merged = { ...remote };
  } else if (decision === 'device') {
    merged = { ...local };
  } else {
    // ── Last-Write-Wins (LWW) + 3-Way Merge ──
    const outcome = mergeSections(base, local, remote);
    merged = outcome.merged;
    for (const c of outcome.conflicts) {
      newConflicts.push(...recordConflicts(c.key, c.conflicts));
    }
  }

  // Plan push to Supabase
  let plan = planPush(merged, remote, { forceAll: decision === 'device', now: deps.now() });
  let version = doc.version;
  let serverSections = doc.sections ?? {};
  let appliedToServer: string[] = [];

  for (let attempt = 0; attempt < MAX_PUSH_ATTEMPTS; attempt++) {
    if (Object.keys(plan.sections).length === 0 && plan.deletions.length === 0) break;
    try {
      const res = await deps.remote.pushDoc({
        baseVersion: version,
        sections: plan.sections,
        deletions: plan.deletions,
      });
      version = res.version;
      serverSections = res.sections ?? serverSections;
      appliedToServer = res.applied ?? [];
      const rejected = res.rejected ?? [];
      if (rejected.length) {
        throw new CloudError(
          `The cloud rejected "${describeSection(rejected[0].key).label}" (${rejected[0].reason.replace(/_/g, ' ')}).`,
          'rejected',
          400
        );
      }
      break;
    } catch (err) {
      const e = toCloudError(err);
      if (e.status !== 409 || attempt === MAX_PUSH_ATTEMPTS - 1) throw e;

      // Optimistic concurrency: another device pushed first. Merge its document and retry push.
      const details = (e.details ?? {}) as Partial<RemoteDoc>;
      const retryRemote = toCloudWireSections(onlySyncable({ ...(details.data ?? {}) }));
      version = Number(details.version) || version + 1;
      serverSections = details.sections ?? serverSections;
      const outcome = mergeSections(base, local, retryRemote);
      merged = outcome.merged;
      for (const c of outcome.conflicts) {
        newConflicts.push(...recordConflicts(c.key, c.conflicts));
      }
      plan = planPush(merged, retryRemote, { now: deps.now() });
      Object.assign(remote, retryRemote);
    }
  }

  // Pull, merge and push all succeeded: everything queued before this sync started is now in the cloud.
  // (The old code removed outbox items by section key although they are identified by id, so nothing was
  // ever removed: "pending" never cleared and the retry worker re-synced every few seconds, forever.)
  dequeueQueuedBefore(startedAtMs);

  if (firstContact && localCount > 0) {
    const missing = Object.keys(local).filter((k) => !(k in serverSections) && merged[k] !== undefined);
    if (missing.length) {
      throw new CloudError(
        `Upload check failed for: ${missing.map((k) => describeSection(k).label).join(', ')}. Local data preserved.`,
        'migration_unverified',
        0
      );
    }
    await markMigrationVerified(userId);
  }

  // Preserve any local edits made mid-sync
  const sig = (v: unknown): string => (v === undefined ? '\u2205' : fingerprint(v));
  const rawFreshNow = onlySyncable(await deps.readLocal());
  const freshNow = toCloudWireSections(rawFreshNow);
  const touched = new Set<string>();
  for (const key of new Set([...Object.keys(local), ...Object.keys(freshNow)])) {
    if (sig(freshNow[key]) !== sig(local[key])) touched.add(key);
  }

  const deviceMerged = withDeviceOnlyFieldsPreserved(merged, rawFreshNow);
  let appliedKeys: string[] = [];
  setSyncWriteGuard(true);
  try {
    appliedKeys = await deps.applyLocal(deviceMerged, touched);
  } finally {
    setSyncWriteGuard(false);
  }
  if (deps.applyLocal === defaultDeps.applyLocal) {
    const idxItems = (merged[ASSET_INDEX_KEY] as { items?: Record<string, unknown> } | undefined)?.items;
    if (idxItems && Object.keys(idxItems).length > 0) {
      void AssetStorageService.prefetchAssets(Object.keys(idxItems)).catch(() => undefined);
    }
  }

  const nextMeta: SyncMeta = {
    ...meta,
    userId,
    endpoint,
    version,
    serverHashes: Object.fromEntries(Object.entries(serverSections).map(([k, s]) => [k, s.hash])),
    localFingerprints: Object.fromEntries(
      Object.keys(merged).map((k) => [k, touched.has(k) ? sig(local[k]) : fingerprint(merged[k])])
    ),
    lastSyncAt: deps.now(),
    lastError: null,
    firstSyncDecision: null,
  };

  const baseToSave: Sections = { ...merged };
  for (const key of touched) {
    if (merged[key] === undefined || sig(merged[key]) === sig(local[key])) continue;
    if (base[key] === undefined) delete baseToSave[key];
    else baseToSave[key] = base[key];
  }
  await saveBase(baseToSave);
  saveMeta(nextMeta);

  dirty = changeSeq !== startSeq || touched.size > 0;
  const remainingOutbox = getPendingQueueCount();

  const allConflicts = [...newConflicts, ...state.conflicts].slice(0, MAX_CONFLICTS);
  if (newConflicts.length) persistConflicts(allConflicts);
  const pushed = appliedToServer.filter((k) => !k.startsWith('-'));
  if (appliedToServer.length > 0) sendSyncPing({ d: getDeviceIdentity().id, v: version });   // other devices pull straight away

  setState({
    phase: 'synced',
    online: true,
    lastSyncAt: nextMeta.lastSyncAt,
    lastPushAt: pushed.length ? nextMeta.lastSyncAt : state.lastPushAt,
    version,
    error: null,
    needsChoice: null,
    pendingCount: remainingOutbox + (dirty ? 1 : 0),
    conflicts: allConflicts,
    dataAppliedAt: appliedKeys.length ? nextMeta.lastSyncAt : state.dataAppliedAt,
    appliedKeys,
  });

  if (appliedKeys.length && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DATA_APPLIED_EVENT, { detail: { keys: appliedKeys, reason } }));
  } else if (touched.size > 0) {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      void syncNow('settle');
    }, 700);
  }

  return { ok: true, reason, version, pushed, pulled: appliedKeys, conflicts: newConflicts.length };
}

/* ---- First-sync resolution & manual actions ------------------------------------------------ */

export async function resolveFirstSync(choice: 'merge' | 'cloud' | 'device'): Promise<SyncResult> {
  const meta = loadMeta();
  saveMeta({ ...meta, firstSyncDecision: choice, userId: meta.userId ?? null });
  pendingChoice = null;
  setState({ needsChoice: null, phase: 'syncing' });
  dirty = true;
  try {
    return await syncNow(`first-sync:${choice}`);
  } finally {
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

/** Replace everything on this device with the cloud copy */
export async function pullCloudOverDevice(): Promise<SyncResult> {
  await clearBase();
  clearOutbox();
  saveMeta({ ...loadMeta(), serverHashes: {}, firstSyncDecision: 'cloud' });
  dirty = true;
  try {
    return await syncNow('cloud-over-device');
  } finally {
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

/** Replace the cloud copy with this device's data */
export async function pushDeviceOverCloud(): Promise<SyncResult> {
  await clearBase();
  saveMeta({ ...loadMeta(), serverHashes: {}, firstSyncDecision: 'device' });
  dirty = true;
  try {
    return await syncNow('device-over-cloud');
  } finally {
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

export async function fetchRevisions(): Promise<RevisionRow[]> {
  return deps.remote.listRevisions();
}

export async function restoreRevision(version: number): Promise<SyncResult> {
  if (!deps.getUserId()) return { ok: false, reason: 'restore', skipped: true, error: 'Not signed in' };
  try {
    const rawLocal = onlySyncable(await deps.readLocal());
    const doc = await deps.remote.restoreRevisionRemote(version);
    const remote = toCloudWireSections(onlySyncable(doc.data ?? {}));
    const deviceTarget = withDeviceOnlyFieldsPreserved(remote, rawLocal);
    await clearBase();
    clearOutbox();
    let appliedKeys: string[] = [];
    setSyncWriteGuard(true);
    try {
      appliedKeys = await deps.applyLocal(deviceTarget, new Set());
    } finally {
      setSyncWriteGuard(false);
    }
    await saveBase(remote);
    saveMeta({
      ...loadMeta(),
      userId: deps.getUserId(),
      endpoint: deps.getEndpoint(),
      version: doc.version,
      serverHashes: Object.fromEntries(Object.entries(doc.sections ?? {}).map(([k, s]) => [k, s.hash])),
      lastSyncAt: deps.now(),
      lastError: null,
    });
    dirty = false;
    setState({
      phase: 'synced',
      version: doc.version,
      lastSyncAt: deps.now(),
      appliedKeys,
      dataAppliedAt: appliedKeys.length ? deps.now() : state.dataAppliedAt,
      pendingCount: 0,
    });
    if (appliedKeys.length && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(DATA_APPLIED_EVENT, { detail: { keys: appliedKeys, reason: 'restore' } }));
    }
    return { ok: true, reason: 'restore', version: doc.version, pulled: appliedKeys };
  } catch (err) {
    const e = toCloudError(err);
    setState({ error: e.message });
    return { ok: false, reason: 'restore', error: e.message };
  }
}

/** Delete cloud copy only; this device keeps its data */
export async function wipeCloudCopy(): Promise<void> {
  await deps.remote.wipeRemote();
  await clearBase();
  clearOutbox();
  saveMeta({ ...loadMeta(), serverHashes: {}, version: 0, lastSyncAt: null });
  dirty = true;
  setState({ version: 0, lastSyncAt: null, pendingCount: 0 });
}

export async function forgetCloudState(): Promise<void> {
  await clearBase();
  clearMeta();
  clearOutbox();
  dirty = true;
  setState({ lastSyncAt: null, lastPushAt: null, version: 0, pendingCount: 0 });
}

export async function detachCloudAccount(): Promise<void> {
  stopSyncEngine();
  await clearBase();
  clearMeta();
  clearOutbox();
  dirty = true;
  setSyncWriteGuard(false);
  setState({
    lastSyncAt: null,
    lastPushAt: null,
    version: 0,
    conflicts: state.conflicts,
    pendingCount: 0,
  });
}

export function refreshEngineForAccount(): void {
  stopSyncEngine();
  started = false;
  startSyncEngine();
}

/** Test reset hook */
export function __resetEngineForTests(): void {
  stopSyncEngine();
  started = false;
  running = null;
  queued = false;
  slowRetries = 0;
  dirty = true;
  changeSeq = 0;
  pendingChoice = null;
  listeners.clear();
  setSyncWriteGuard(false);
  clearOutbox();
  state = {
    ...state,
    phase: 'disabled',
    error: null,
    conflicts: [],
    pendingCount: 0,
    needsChoice: null,
    appliedKeys: [],
    dataAppliedAt: null,
    lastSyncAt: null,
    lastPushAt: null,
    version: 0,
  };
  deps = defaultDeps;
}

export { isSyncWriteGuarded, isSyncKey, generateUUID };

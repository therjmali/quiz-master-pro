/**
 * Backup health: what happened the last time a backup ran. Persisted on the device so a failure is never
 * silent (the old engine swallowed every error, so backups could stop for days without any sign).
 */
import type { BackupMeta, BackupSettings } from './types';

const KEY = 'qm-backup-status-v1';
export const BACKUP_STATUS_EVENT = 'qm-backup-changed';

export interface BackupStatus {
  /** last time a run finished: a snapshot was taken, or the data was confirmed unchanged */
  lastOkAt: string | null;
  lastOkKind: 'created' | 'unchanged' | null;
  lastSnapshotId: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  /** failures in a row since the last good run */
  failures: number;
  lastExportAt: string | null;
}

const EMPTY: BackupStatus = { lastOkAt: null, lastOkKind: null, lastSnapshotId: null, lastError: null, lastErrorAt: null, failures: 0, lastExportAt: null };

export function getBackupStatus(): BackupStatus {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<BackupStatus>;
    return { ...EMPTY, ...raw, failures: Math.max(0, Number(raw.failures) || 0) };
  } catch { return { ...EMPTY }; }
}

function save(patch: Partial<BackupStatus>): BackupStatus {
  const next = { ...getBackupStatus(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(BACKUP_STATUS_EVENT)); } catch { /* ignore */ }
  return next;
}

export const recordRunOk = (kind: 'created' | 'unchanged', snapshotId: string | null = null, at = new Date()): BackupStatus =>
  save({ lastOkAt: at.toISOString(), lastOkKind: kind, lastSnapshotId: snapshotId ?? getBackupStatus().lastSnapshotId, lastError: null, lastErrorAt: null, failures: 0 });

export const recordRunFail = (err: unknown, at = new Date()): BackupStatus => {
  const message = err instanceof Error ? err.message : String(err || 'Unknown error');
  return save({ lastError: message.slice(0, 300), lastErrorAt: at.toISOString(), failures: getBackupStatus().failures + 1 });
};

export const recordExport = (at = new Date()): BackupStatus => save({ lastExportAt: at.toISOString() });

export type HealthLevel = 'ok' | 'none' | 'failing' | 'off' | 'stale';
export interface BackupHealth {
  level: HealthLevel;
  title: string;
  detail: string;
  /** newest snapshot of any kind */
  latest: BackupMeta | undefined;
}

const HOUR = 3_600_000;

/** Pure: turns settings + status + the snapshot list into the one verdict shown everywhere. */
export function computeHealth(settings: BackupSettings, status: BackupStatus, list: readonly BackupMeta[], now = Date.now()): BackupHealth {
  const latest = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const ageH = latest ? (now - Date.parse(latest.createdAt)) / HOUR : Infinity;
  if (status.failures > 0) {
    return { level: 'failing', title: 'Backups are failing', detail: status.lastError || 'The last backup could not be saved.', latest };
  }
  if (!settings.enabled) {
    return latest && ageH < 24 * 7
      ? { level: 'off', title: 'Automatic backups are off', detail: 'Turn them on to stay protected.', latest }
      : { level: 'off', title: 'Automatic backups are off', detail: latest ? 'Your newest backup is more than a week old.' : 'You have no backup yet.', latest };
  }
  if (!latest) return { level: 'none', title: 'No backup yet', detail: 'The first one is taken automatically soon, or tap Back up now.', latest };
  const lastOk = status.lastOkAt ? Date.parse(status.lastOkAt) : Date.parse(latest.createdAt);
  if ((now - lastOk) / HOUR > Math.max(48, settings.intervalHours * 2)) {
    return { level: 'stale', title: 'Backups have not run lately', detail: 'Open the app for a moment, or tap Back up now.', latest };
  }
  return { level: 'ok', title: 'Protected', detail: status.lastOkKind === 'unchanged' ? 'Nothing changed since the last backup.' : 'Your data is backed up and verified.', latest };
}

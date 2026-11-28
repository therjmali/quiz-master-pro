/**
 * Backups - public entry point. The engine lives in ./backup (see engine.ts for the design).
 *
 * Honest limit: snapshots live inside the app's storage, so uninstalling the app or clearing its data
 * deletes them. Cloud sync and exported files are the copies that survive that - the Backup screen shows
 * which of the three protections are in place.
 */
export {
  BACKUP_FORMAT, BACKUP_SCHEMA, backupFootprint, checksumOf, countSections, createBackup, currentSummary, deleteAllBackups, deleteBackup, exportBackup, groupSummary,
  importBackupFile, inspectBackup, isBackupDue, listBackups, parseBackupBytes, parseBackupText, restoreBackup, runAutoBackupIfDue, setBackupPinned,
  verifyBackup, withBackupLock, type CreateOptions,
} from './backup/engine';
export { DEFAULT_BACKUP_SETTINGS, getBackupSettings, saveBackupSettings } from './backup/settings';
export {
  BACKUP_STATUS_EVENT, computeHealth, getBackupStatus, recordExport, recordRunFail, recordRunOk,
  type BackupHealth, type BackupStatus, type HealthLevel,
} from './backup/status';
export { estimateStorage, requestPersistence, type StorageInfo } from './backup/storage';
export {
  BACKUP_GROUPS, BackupError,
  type BackupCounts, type BackupErrorCode, type BackupFile, type BackupGroup, type BackupInspection, type BackupMeta, type BackupProgress,
  type BackupReason, type BackupSettings, type ProgressFn, type RestoreOptions, type RestoreResult, type VerifyResult,
} from './backup/types';

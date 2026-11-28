export type BackupReason = 'auto' | 'manual' | 'before-restore' | 'before-import' | 'before-reset' | 'before-cloud';

export interface BackupSettings { enabled: boolean; intervalHours: number; keep: number }

export interface BackupCounts {
  sections: number;
  /** finished quizzes */
  history: number;
  /** bookmark folders */
  folders: number;
  /** bookmarked questions */
  bookmarks: number;
  /** questions answered across all finished quizzes */
  questions?: number;
  /** quizzes (files) in the Library */
  library?: number;
  /** questions stored in the Library */
  libraryQuestions?: number;
  /** entries in the mistake book */
  mistakes?: number;
}

/** What the UI lists. Works for current (schema 2) and older (schema 1) snapshots. */
export interface BackupMeta {
  id: string;
  createdAt: string;
  reason: BackupReason;
  appVersion: string;
  /** stored (compressed) size of everything this snapshot needs */
  bytes: number;
  /** uncompressed size */
  rawBytes?: number;
  /** content fingerprint: same data -> same value */
  checksum: string;
  counts: BackupCounts;
  compressed: boolean;
  schema: 1 | 2;
  sectionCount?: number;
  /** pinned snapshots are never rotated out */
  pinned?: boolean;
  /** set when the snapshot's own index record failed its check; only Delete is offered */
  problem?: string;
  /** last time a Check passed on this device */
  verifiedAt?: string;
}

export type BackupErrorCode =
  | 'damaged' | 'missing' | 'storage-full' | 'verify-failed' | 'safety-failed'
  | 'invalid-file' | 'newer-version' | 'unsupported' | 'empty';

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  readonly details: string[];
  constructor(code: BackupErrorCode, message: string, details: string[] = []) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
    this.details = details;
  }
}

export interface BackupProgress {
  phase: 'reading' | 'saving' | 'verifying' | 'preparing' | 'restoring' | 'cleaning';
  done: number;
  total: number;
  label?: string;
}
export type ProgressFn = (p: BackupProgress) => void;

export type BackupGroup = 'quiz' | 'library' | 'progress' | 'preferences';
export const BACKUP_GROUPS: readonly BackupGroup[] = ['quiz', 'library', 'progress', 'preferences'];

/** A backup file read into memory (from an exported file or a stored snapshot). */
export interface BackupFile {
  format: 'quiz-master-pro-backup';
  schema: number;
  createdAt: string;
  appVersion: string;
  /** legacy (schema 1) checksum; absent in newer files */
  checksum?: string;
  counts?: BackupCounts;
  sections: Record<string, unknown>;
  /**
   * verified            every part matched its SHA-256
   * unverified-legacy   made by an older version whose checksum was unreliable; readable but not provable
   */
  integrity: 'verified' | 'unverified-legacy';
}

export interface RestoreResult {
  applied: string[];
  safetyBackupId: string | null;
  /** counts re-read from the device after the restore matched what the backup holds */
  verified: boolean;
  groups: BackupGroup[];
  warnings: string[];
}

export interface RestoreOptions {
  /** restore only these groups; others stay exactly as they are on the device */
  groups?: readonly BackupGroup[];
  onProgress?: ProgressFn;
  /** go on even when the safety copy of the current data could not be saved */
  skipSafety?: boolean;
}

export interface VerifyResult {
  ok: boolean;
  message: string;
  /** parts checked */
  checked: number;
  /** labels of damaged / missing parts */
  damaged: string[];
  deep: boolean;
  legacy?: boolean;
}

export interface BackupInspection {
  meta: BackupMeta;
  /** parts and items per group, straight from the snapshot index (no decoding needed) */
  groups: Record<BackupGroup, { parts: number; items: number }>;
}

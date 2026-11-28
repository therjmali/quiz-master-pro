import type { BackupSettings } from './types';

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { enabled: true, intervalHours: 24, keep: 7 };
const SETTINGS_KEY = 'qm-autobackup-v1';

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export function getBackupSettings(): BackupSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return {
      enabled: raw.enabled !== false,
      intervalHours: clamp(Number(raw.intervalHours) || DEFAULT_BACKUP_SETTINGS.intervalHours, 1, 24 * 14),
      keep: clamp(Math.floor(Number(raw.keep) || DEFAULT_BACKUP_SETTINGS.keep), 1, 30),
    };
  } catch { return { ...DEFAULT_BACKUP_SETTINGS }; }
}

export function saveBackupSettings(s: BackupSettings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

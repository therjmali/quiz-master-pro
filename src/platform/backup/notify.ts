/**
 * The one place the app triggers an automatic backup. After the run it tells the user - once per session -
 * if backups are failing, so a broken backup can never stay unnoticed (the old code swallowed every error).
 */
import { toast } from 'sonner';
import { runAutoBackupIfDue } from './engine';
import { getBackupStatus } from './status';

let told = false;

// Same key and event the Settings screen listens to (components/cloud/CloudGate.requestOpenSettingsSection).
function openBackupSettings(): void {
  try { sessionStorage.setItem('qm-open-section', 'autobackup'); } catch { /* ignore */ }
  window.dispatchEvent(new Event('qm:open-settings'));
}

export async function runBackupTick(): Promise<void> {
  await runAutoBackupIfDue().catch(() => undefined);
  const st = getBackupStatus();
  if (st.failures > 0 && !told) {
    told = true;
    toast.error('Automatic backup failed', {
      description: st.lastError ?? 'Your data was not backed up.',
      duration: 10_000,
      action: { label: 'Details', onClick: openBackupSettings },
    });
  }
}

export function __resetBackupToastForTests(): void { told = false; }

import { useCallback, useEffect, useState } from 'react';
import { listBackups } from './engine';
import { getBackupSettings } from './settings';
import { BACKUP_STATUS_EVENT, computeHealth, getBackupStatus, type BackupHealth } from './status';

/** Live backup verdict for any screen (Settings status card, Backups section). */
export function useBackupHealth(): BackupHealth & { loaded: boolean; refresh: () => void } {
  const [state, setState] = useState<BackupHealth & { loaded: boolean }>({ level: 'none', title: '', detail: '', latest: undefined, loaded: false });
  const refresh = useCallback(() => {
    void listBackups().catch(() => []).then(list => setState({ ...computeHealth(getBackupSettings(), getBackupStatus(), list), loaded: true }));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener(BACKUP_STATUS_EVENT, refresh);
    const id = window.setInterval(refresh, 60_000);
    return () => { window.removeEventListener(BACKUP_STATUS_EVENT, refresh); window.clearInterval(id); };
  }, [refresh]);
  return { ...state, refresh };
}

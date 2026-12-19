/**
 * Boots the platform features once, at app start:
 *   storage hook -> account (Supabase) -> cloud sync engine -> soft refresh on remote change,
 *   automatic backups, trash retention, reminders, custom app icon, PWA update/install plumbing.
 * Every step is independent and failure-tolerant: a problem in one never stops the app or the others.
 */
import { installStorageHook } from './storageHook';
import { initCloudAuth, onAuthChange } from './cloud/authStore';
import { DATA_APPLIED_EVENT, detachCloudAccount, refreshEngineForAccount } from './cloud/syncEngine';
import { isCloudConfigured } from './cloud/config';
import { runBackupTick } from './backup/notify';
import { purgeExpiredHistoryTrash } from '../utils/historyTrash';
import { rescheduleAll } from './notify/notifier';
import { REMINDER_CHANGED_EVENT } from '../utils/studyReminders';
import { applyAppIcon } from './appIcon';
import { retireLegacyShortcut, syncLauncherFromNative } from './launcherIcon';
import { onLocalChange } from './cloud/changeBus';
import { isNative } from './native';
import { initPwa } from './pwa';
import { requestSoftRefresh, type SoftRefreshDetail } from './softRefresh';
import { toast } from 'sonner';

let booted = false;

export function initPlatform(): void {
  if (booted || typeof window === 'undefined') return;
  booted = true;

  try { installStorageHook(); } catch { /* ignore */ }
  try { applyAppIcon(); } catch { /* ignore */ }
  try { initPwa(); } catch { /* ignore */ }
  // One icon only: the phone knows which launcher icon is showing; keep the app's own icon in line with it.
  void syncLauncherFromNative().catch(() => { /* ignore */ });
  // ...and an extra home-screen shortcut pinned by an older version is switched off once.
  void retireLegacyShortcut().then(found => {
    if (found) setTimeout(() => toast.info('The extra icon shortcut was switched off. Remove it from your home screen - the app icon is now one.', { duration: 9000 }), 2500);
  });

  if (isCloudConfigured()) {
    onAuthChange({
      signedIn: () => refreshEngineForAccount(),
      signedOut: () => { void detachCloudAccount(); },
    });
    // Remote data is shown in place (see softRefresh.ts): no reload, so a quiz, an AI chat or a half-typed
    // question is never thrown away because another device synced.
    window.addEventListener(DATA_APPLIED_EVENT, (event) => {
      const detail = (event as CustomEvent<Partial<SoftRefreshDetail>>).detail;
      requestSoftRefresh({ keys: detail?.keys ?? [], reason: detail?.reason ?? 'sync' });
    });
    void initCloudAuth();
  }

  // Housekeeping a moment after start so it never competes with the first paint.
  setTimeout(() => {
    void purgeExpiredHistoryTrash().catch(() => undefined);
    void runBackupTick();
    void rescheduleAll().catch(() => undefined);
  }, 8000);

  // Reminder inputs changed (daily reminder, exam dates): rebuild the background schedule.
  window.addEventListener(REMINDER_CHANGED_EVENT, () => { void rescheduleAll().catch(() => undefined); });
  // Finishing a quiz (history changes) or reviewing cards changes today's reminders: rebuild shortly after.
  let rescheduleTimer: ReturnType<typeof setTimeout> | null = null;
  onLocalChange(key => {
    if (key && !['qmp_history', 'qmp_spaced_rep_items', 'qmp_spaced_rep', 'qmp_exam_dates'].includes(key)) return;
    if (rescheduleTimer) clearTimeout(rescheduleTimer);
    rescheduleTimer = setTimeout(() => { void rescheduleAll().catch(() => undefined); }, 5000);
  });

  // Back up / refresh reminders and sync from cloud whenever the app is left or comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void runBackupTick();
    } else {
      void rescheduleAll().catch(() => undefined);
      // the sync engine owns the foreground sync (one coalesced run per resume)
    }
  });

  if (isNative()) {
    import('@capacitor/app').then(({ App }) => {
      App.addListener('resume', () => { void rescheduleAll().catch(() => undefined); });
      App.addListener('pause', () => {
        void runBackupTick();
      });
    }).catch(() => undefined);
  }
}

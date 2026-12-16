import { useState, useEffect, memo } from 'react';
import { useAccount } from '../platform/cloud/useAccount';
import { useCloudAuth } from '../platform/cloud/authStore';
import { useSyncState, syncNow } from '../platform/cloud/syncEngine';
import { toast } from 'sonner';
import {
  Cloud,
  CloudOff,
  Loader2,
  Search,
  Sun,
  Moon,
  Bell,
  UserRound,
  ShieldCheck,
} from 'lucide-react';
import type { AppTheme } from '../types/quiz';
import { ChoiceList, PopupShell } from './ui/ChoicePopup';
import type { SessionMode } from './SessionSelector';
import type { QuizResult } from '../types/quiz';
import { triggerOpenSettings } from './cloud/CloudGate';
import { AppIconMark } from './shared/AppIconMark';

import { syncBadgeCopy, type SyncStatus } from '../platform/cloud/syncBadge';
export type { SyncStatus };

interface SubjectOption {
  name: string;
  count: number;
  avg: number;
}

interface NavbarProps {
  onHome: () => void;
  /** Opens the Settings hub (the profile photo at the top right). */
  onOpenSettings: () => void;
  settingsActive?: boolean;
  updateAvailable?: boolean;
  syncStatus?: SyncStatus;
  quizCount?: number;
  theme: AppTheme;
  /** Opens a small window to pick Light or Dark (no tap-to-cycle). */
  onThemeChange: (t: AppTheme) => void;
  isDashboard?: boolean;
  profileAvatarEmoji?: string;
  profileAvatarUrl?: string;
  displayName?: string;
  subjectOptions?: SubjectOption[];
  subjectFilter?: string;
  onSubjectPopupOpen?: () => void;
  sessionMode?: SessionMode;
  onSessionModeChange?: (v: SessionMode) => void;
  sessionHistory?: QuizResult[];
  onOpenChatbot?: () => void;
  onOpenNotifications?: () => void;
  unreadNotificationCount?: number;
  onOpenSyncCenter?: () => void;
  onOpenSearch?: () => void;
}

function SyncBadge({ status, pending = 0, onClick, deviceMode = false }: { status: SyncStatus; pending?: number; onClick?: () => void; deviceMode?: boolean }) {
  const copy = syncBadgeCopy(status, pending);
  const tone = deviceMode || copy.tone === 'ok'
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
    : copy.tone === 'busy' ? 'border-primary/25 bg-primary/10 text-primary'
    : copy.tone === 'warn' ? 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300'
    : copy.tone === 'bad' ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300'
    : 'border-border/60 bg-card/40 text-muted-foreground';
  // Problems always say so in words; a healthy badge keeps to the icon on a narrow phone.
  const wordsOnPhone = copy.tone === 'bad' || copy.tone === 'warn';
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="sync-badge"
      data-status={deviceMode ? 'device' : status}
      className={`flex items-center gap-1.5 rounded-full border px-2 sm:px-2.5 py-1.5 text-[10px] font-black tracking-wide shadow-[0_8px_18px_-12px_rgba(0,0,0,0.7)] transition-all hover:scale-[1.03] active:scale-95 ${tone}`}
      title={deviceMode ? 'Signed in on this device: tap for account & backup' : copy.title}
      aria-label={deviceMode ? 'Open account and sync' : copy.label.replace(/^\S+\s/, '')}
    >
      {deviceMode && <ShieldCheck className="h-3 w-3" />}
      {!deviceMode && status === 'syncing' && <Loader2 className="h-3 w-3 animate-spin text-primary" />}
      {!deviceMode && (status === 'synced' || status === 'idle' || status === 'paused') && <Cloud className="h-3 w-3" />}
      {!deviceMode && (status === 'offline' || status === 'error') && <CloudOff className="h-3 w-3" />}
      {!deviceMode && (status === 'pending' || status === 'attention') && <Cloud className="h-3 w-3" />}
      {!deviceMode && <span className={wordsOnPhone ? '' : 'hidden sm:inline'}>{copy.label.replace(/^\S+\s/, '')}</span>}
    </button>
  );
}

const THEME_CONFIGS: Record<AppTheme, { label: string; nextLabel: string }> = {
  light: { label: 'Light', nextLabel: 'Switch to Dark mode' },
  dark: { label: 'Dark', nextLabel: 'Switch to Light mode' },
};

function NavbarInner({
  onHome,
  onOpenSettings,
  settingsActive,
  updateAvailable,
  syncStatus = 'idle',
  theme,
  onThemeChange,
  profileAvatarEmoji,
  profileAvatarUrl,
  onOpenNotifications,
  unreadNotificationCount,
  onOpenSyncCenter,
  onOpenSearch,
}: NavbarProps) {
  const account = useAccount();
  const cloudAuth = useCloudAuth();
  const syncEngine = useSyncState();
  const isLoading = account.loading;
  const user = account.signedIn ? account : null;
  const themeConf = THEME_CONFIGS[theme];
  const [themeOpen, setThemeOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Live status from the sync engine. Every phase maps to its own state: the old mapping showed "Saved"
  // for offline, waiting, undecided and not-set-up, which is how a device could say it was synced while it was not.
  const effectiveSyncStatus: SyncStatus = ((): SyncStatus => {
    if (cloudAuth.status === 'signed-in') {
      if (syncEngine.phase === 'syncing') return 'syncing';
      if (syncEngine.phase === 'error' || syncEngine.phase === 'not-set-up') return 'error';
      if (syncEngine.phase === 'offline' || !syncEngine.online) return 'offline';
      if (syncEngine.phase === 'needs-choice' || syncEngine.needsChoice) return 'attention';
      if (syncEngine.phase === 'paused') return 'paused';
      if (syncEngine.phase === 'pending' || (syncEngine.pendingCount ?? 0) > 0) return 'pending';
      if (syncEngine.phase === 'synced') return 'synced';
      return 'idle';
    }
    if (syncStatus === 'syncing') return 'syncing';
    return 'offline';
  })();
  // Tapping an error / offline badge retries right away (backoff reset); anything else opens Cloud sync.
  const onBadgeTap = () => {
    if (effectiveSyncStatus === 'error' || effectiveSyncStatus === 'offline' || effectiveSyncStatus === 'pending') {
      void syncNow('manual-retry').then(res => {
        if (res.ok) toast.success('☁️ Synced');
        else if (res.error) toast.error(res.error === 'Offline' ? 'Still offline. Your changes are safe on this device and upload automatically.' : `Sync: ${res.error}`);
      }).catch(() => undefined);
      return;
    }
    (onOpenSyncCenter || (() => { onOpenSettings(); triggerOpenSettings('cloud'); }))();
  };

  return (
    <>
      <header className="sticky top-0 z-50 px-0 pt-1 pb-2 pointer-events-auto">
        <div className="glass-header relative overflow-hidden rounded-[26px] sm:rounded-[28px] border border-black/[0.09] dark:border-white/[0.11] bg-white/82 dark:bg-[#0d0d0f]/84 px-3 sm:px-4 py-2 shadow-[0_12px_32px_-18px_rgba(0,0,0,0.20),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_16px_40px_-20px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-md w-full">
          <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/70 dark:via-white/35 to-transparent" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(250,45,72,0.08),transparent_38%),radial-gradient(circle_at_bottom_right,rgba(10,132,255,0.07),transparent_34%)]" />

          <div className="relative flex items-center justify-between gap-2">
            {/* Left: App icon + Brand */}
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onHome}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl overflow-hidden bg-gradient-to-br from-primary via-primary/90 to-primary/80 flex items-center justify-center shadow-[0_8px_20px_-10px_hsl(var(--primary))] shrink-0 hover:scale-105 active:scale-95 transition-all border border-primary/20"
                aria-label="Home"
                data-testid="brand-mark"
              >
                <AppIconMark />
              </button>
              <button
                type="button"
                onClick={onHome}
                className="font-heading text-foreground text-[15px] sm:text-[16px] font-black tracking-tight hover:text-primary transition-colors truncate"
              >
                Quiz Master
              </button>
              <span className="text-[8px] px-1.5 py-0.5 rounded-md bg-primary/10 text-primary font-black leading-none border border-primary/15 shrink-0 tracking-widest uppercase">
                PRO
              </span>
            </div>

            {/* Right: Controls & Profile */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Live Online/Offline network status indicator */}
              <div
                className={`hidden sm:flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-black border transition-all ${
                  isOnline
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-amber-500/35 bg-amber-500/15 text-amber-600 dark:text-amber-400 animate-pulse'
                }`}
                title={isOnline ? 'Online — Connected to Internet' : 'Offline — Changes safely stored locally'}
              >
                <span className="text-[11px] leading-none">{isOnline ? '📶' : '📵'}</span>
                <span className="text-[9px] tracking-wide uppercase font-black font-mono">
                  {isOnline ? 'NET' : 'OFF'}
                </span>
              </div>

              {/* Cloud Sync indicator — clickable */}
              <SyncBadge
                status={effectiveSyncStatus}
                // A device account has nothing to sync: show it as "signed in" rather than "never synced".
                deviceMode={cloudAuth.status === 'signed-in' && !cloudAuth.configured}
                pending={syncEngine.pendingCount ?? 0}
                onClick={onBadgeTap}
              />

              {/* Global App Search (Ctrl+K) */}
              {onOpenSearch && (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  title="Search entire app (Ctrl+K)"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-card/60 text-foreground/70 shadow-sm transition-all hover:border-foreground/20 hover:text-foreground active:scale-95 shrink-0"
                  aria-label="Search app"
                >
                  <Search className="h-4 w-4" />
                </button>
              )}


              {/* Notifications with badge */}
              {onOpenNotifications && (
                <button
                  type="button"
                  onClick={onOpenNotifications}
                  title="Command Center & Smart Alerts"
                  className="relative flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-card/60 text-foreground/70 shadow-sm transition-all hover:border-foreground/20 hover:text-foreground active:scale-95 shrink-0"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotificationCount !== undefined && unreadNotificationCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[8px] font-black text-white shadow-sm animate-pulse">
                      {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                    </span>
                  )}
                </button>
              )}

              {/* Theme toggle */}
              <button
                type="button"
                onClick={() => setThemeOpen(true)}
                title={`Display mode: ${themeConf.label}`}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-card/60 text-foreground/70 shadow-sm transition-all hover:border-foreground/20 hover:text-foreground active:scale-95 shrink-0"
                aria-label="Display mode"
                aria-haspopup="dialog"
                data-testid="theme-trigger"
              >
                {theme === 'light' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              {/* Profile photo: opens Settings (account, updates, backup, cloud, everything else) */}
              {isLoading ? (
                <div className="h-9 w-9 animate-pulse rounded-2xl bg-muted shrink-0" />
              ) : (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className={`relative w-9 h-9 rounded-2xl bg-gradient-to-br from-primary/20 via-primary/10 to-accent/20 flex items-center justify-center text-xs font-semibold text-primary shrink-0 border hover:scale-105 active:scale-95 transition-all shadow-sm ${settingsActive ? 'border-primary ring-2 ring-primary/30' : 'border-primary/25'}`}
                  aria-label={updateAvailable ? 'Open settings (update available)' : 'Open settings'}
                  title={user ? `${user.name} (${user.email}) · Settings` : 'Settings & sign in'}
                  data-testid="avatar-settings"
                >
                  <span className="absolute inset-0 rounded-2xl overflow-hidden flex items-center justify-center">
                    {profileAvatarUrl ? (
                      <img src={profileAvatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : profileAvatarEmoji ? (
                      <span className="text-base">{profileAvatarEmoji}</span>
                    ) : user ? (
                      <span className="text-xs font-black">{(user.name?.[0] || user.email?.[0] || 'U').toUpperCase()}</span>
                    ) : (
                      <UserRound className="h-4 w-4" />
                    )}
                  </span>
                  {updateAvailable && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-background bg-rose-500" aria-hidden="true" />}
                  {!user && !updateAvailable && <span className="absolute -right-1 -bottom-1 h-3 w-3 rounded-full border-2 border-background bg-amber-400" aria-hidden="true" />}
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <PopupShell open={themeOpen} onClose={() => setThemeOpen(false)} title="Display mode" subtitle="Light or Dark" icon={theme === 'light' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} testId="popup-theme">
        <ChoiceList label="Display mode" value={theme} onSelect={v => { onThemeChange(v); setThemeOpen(false); }} options={[
          { value: 'light', label: 'Light', hint: 'Pure white BitChord Liquid Glass', icon: '☀️' },
          { value: 'dark', label: 'Dark', hint: 'OLED pure black BitChord Glass', icon: '🌙' },
        ]} />
      </PopupShell>
    </>
  );
}

const Navbar = memo(NavbarInner);
export default Navbar;

import { hasUpdate, useUpdateState } from '../../platform/updater';
import { useEffect, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronRight, Cloud, HardDrive,
  Loader2, RefreshCw, ShieldCheck, Sparkles, UserRound,
} from 'lucide-react';
import { useCloudAuth } from '../../platform/cloud/authStore';
import { useSyncState } from '../../platform/cloud/syncEngine';
import { estimateStorage, type StorageInfo } from '../../platform/backup/storage';
import { useBackupHealth } from '../../platform/backup/useBackupHealth';
import { triggerOpenSettings } from '../cloud/CloudGate';

type Tone = 'good' | 'warn' | 'bad' | 'info' | 'busy';

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'never';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

const TONES: Record<Tone, { ring: string; chip: string; iconBox: string; dot: string; bar: string; label: string }> = {
  good: {
    ring: 'border-emerald-500/25 hover:border-emerald-500/45',
    chip: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
    iconBox: 'bg-emerald-500/14 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
    dot: 'bg-emerald-500',
    bar: 'bg-emerald-500',
    label: 'Ready',
  },
  warn: {
    ring: 'border-amber-500/30 hover:border-amber-500/50',
    chip: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
    iconBox: 'bg-amber-500/14 text-amber-600 dark:text-amber-400 border-amber-500/25',
    dot: 'bg-amber-500',
    bar: 'bg-amber-500',
    label: 'Check',
  },
  bad: {
    ring: 'border-destructive/35 hover:border-destructive/55',
    chip: 'bg-destructive/12 text-destructive border-destructive/25',
    iconBox: 'bg-destructive/14 text-destructive border-destructive/25',
    dot: 'bg-destructive',
    bar: 'bg-destructive',
    label: 'Action',
  },
  info: {
    ring: 'border-primary/25 hover:border-primary/45',
    chip: 'bg-primary/12 text-primary border-primary/25',
    iconBox: 'bg-primary/12 text-primary border-primary/25',
    dot: 'bg-primary/75',
    bar: 'bg-primary/75',
    label: 'Active',
  },
  busy: {
    ring: 'border-primary/35 hover:border-primary/55',
    chip: 'bg-primary/15 text-primary border-primary/30',
    iconBox: 'bg-primary/15 text-primary border-primary/30',
    dot: 'bg-primary',
    bar: 'bg-primary',
    label: 'Live',
  },
};

interface Tile {
  id: string;
  tone: Tone;
  icon: React.ReactNode;
  label: string;
  title: string;
  detail: string;
  section: string;
  pulse?: boolean;
  meterPct?: number | null;
}

export default function StatusStrip({ onJump }: { onJump?: (section: string) => void }) {
  const cloud = useCloudAuth();
  const sync = useSyncState();
  const backup = useBackupHealth();
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [, tick] = useState(0);
  const upd = useUpdateState();

  useEffect(() => {
    void estimateStorage().then(setStorage);
    const id = window.setInterval(() => tick(n => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const handleTileClick = (section: string) => {
    if (onJump) onJump(section);
    else triggerOpenSettings(section);
  };

  const tiles: Tile[] = [];
  const ic = 'w-4 h-4';

  // ── Cloud ──
  const C = 'Account';
  if (cloud.status !== 'signed-in') {
    tiles.push({
      id: 'cloud', tone: cloud.deviceEmail ? 'warn' : 'info', icon: <UserRound className={ic} />, label: C,
      title: cloud.deviceEmail ? 'Signed out' : 'Guest mode',
      detail: cloud.deviceEmail ? 'Tap to sign back in' : (cloud.configured ? 'Saved on this device' : 'Create an account'), section: 'cloud',
    });
  } else if (!cloud.configured) {
    // An on-device account: nothing to sync, nothing wrong - say so instead of "never synced".
    tiles.push({ id: 'cloud', tone: 'good', icon: <ShieldCheck className={ic} />, label: C, title: 'Account active', detail: 'Protected on this device', section: 'cloud' });
  } else if (sync.phase === 'syncing') {
    tiles.push({ id: 'cloud', tone: 'busy', icon: <Loader2 className={`${ic} animate-spin`} />, label: C, title: 'Syncing…', detail: 'Updating your devices', section: 'cloud', pulse: true });
  } else if (sync.phase === 'error') {
    tiles.push({ id: 'cloud', tone: 'bad', icon: <AlertTriangle className={ic} />, label: C, title: 'Sync problem', detail: sync.error?.slice(0, 35) || 'Tap for details', section: 'cloud' });
  } else if (sync.pendingCount > 0) {
    tiles.push({ id: 'cloud', tone: 'busy', icon: <RefreshCw className={ic} />, label: C, title: `${sync.pendingCount} to upload`, detail: 'Uploads automatically', section: 'cloud', pulse: true });
  } else {
    tiles.push({ id: 'cloud', tone: 'good', icon: <Cloud className={ic} />, label: C, title: 'Synced', detail: timeAgo(sync.lastSyncAt), section: 'cloud' });
  }

  // ── Backup (reads the real backup health: a failing backup must never show as "healthy") ──
  const latestBackup = backup.latest;
  const B = 'Backup';
  if (backup.level === 'failing') {
    tiles.push({ id: 'backup', tone: 'bad', icon: <AlertTriangle className={ic} />, label: B, title: 'Backup failing', detail: backup.detail.slice(0, 35), section: 'autobackup' });
  } else if (backup.level === 'ok' && latestBackup) {
    tiles.push({ id: 'backup', tone: 'good', icon: <HardDrive className={ic} />, label: B, title: 'Backed up', detail: timeAgo(latestBackup.createdAt), section: 'autobackup' });
  } else if (backup.level === 'off') {
    tiles.push({ id: 'backup', tone: 'warn', icon: <HardDrive className={ic} />, label: B, title: 'Backups off', detail: 'Tap to turn on', section: 'autobackup' });
  } else if (backup.level === 'stale') {
    tiles.push({ id: 'backup', tone: 'warn', icon: <HardDrive className={ic} />, label: B, title: 'Backup is old', detail: timeAgo(latestBackup?.createdAt), section: 'autobackup' });
  } else if (!backup.loaded) {
    tiles.push({ id: 'backup', tone: 'info', icon: <HardDrive className={ic} />, label: B, title: 'Checking…', detail: 'One moment', section: 'autobackup' });
  } else {
    tiles.push({ id: 'backup', tone: 'warn', icon: <HardDrive className={ic} />, label: B, title: 'No backup yet', detail: 'Tap to configure', section: 'autobackup' });
  }

  // ── Storage (real figures where the device reports them) ──
  const usedPct = storage?.usage != null && storage.quota ? Math.round((storage.usage / storage.quota) * 100) : null;
  tiles.push(usedPct != null && usedPct >= 90
    ? { id: 'storage', tone: 'warn', icon: <AlertTriangle className={ic} />, label: 'Storage', title: 'Almost full', detail: `${usedPct}% used`, section: 'data', meterPct: usedPct }
    : { id: 'storage', tone: 'good', icon: <ShieldCheck className={ic} />, label: 'Storage', title: 'Protected', detail: usedPct != null ? `${usedPct}% used` : 'Safe on device', section: 'data', meterPct: usedPct });

  // ── App ──
  const newer = hasUpdate(upd);
  tiles.push(newer && upd.info
    ? { id: 'version', tone: 'warn', icon: <Sparkles className={ic} />, label: 'App', title: 'Update ready', detail: `v${upd.info.version} available`, section: 'updates', pulse: true }
    : { id: 'version', tone: 'info', icon: <Sparkles className={ic} />, label: 'App', title: `v${upd.current}`, detail: upd.phase === 'uptodate' ? 'Latest version' : 'Installed version', section: 'updates' });

  const rank = (t: Tone) => (t === 'bad' ? 3 : t === 'warn' ? 2 : t === 'busy' ? 1 : 0);
  const worst = tiles.reduce<Tone>((w, t) => (rank(t.tone) > rank(w) ? t.tone : w), 'good');
  const healthyCount = tiles.filter(t => t.tone === 'good' || t.tone === 'info').length;
  const verdict = worst === 'bad'
    ? { tone: 'bad' as Tone, icon: <AlertTriangle className="w-4 h-4" />, title: 'Needs attention', sub: 'Something needs a quick look — tap a highlighted card.' }
    : worst === 'warn'
      ? { tone: 'warn' as Tone, icon: <AlertTriangle className="w-4 h-4" />, title: 'Almost optimal', sub: 'One quick tap will lock in full protection.' }
      : worst === 'busy'
        ? { tone: 'busy' as Tone, icon: <Loader2 className="w-4 h-4 animate-spin" />, title: 'Syncing activity…', sub: 'Your study data is updating seamlessly.' }
        : { tone: 'good' as Tone, icon: <CheckCircle2 className="w-4 h-4" />, title: 'All systems optimal', sub: 'Account, backups and device storage are protected.' };
  const V = TONES[verdict.tone];

  return (
    <section
      aria-label="System Status"
      data-testid="status-strip"
      className="glass-prismatic p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-border relative overflow-hidden space-y-3.5 mb-4"
    >
      {/* Theme-reactive top prism hairline */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary/75 via-[hsl(var(--ag-partner,var(--accent))/0.75)] to-primary/25" />
      <div className="pointer-events-none absolute -right-12 -top-12 w-36 h-36 rounded-full bg-primary/10 blur-2xl" />

      {/* Overall System Readiness Header */}
      <div className="relative flex items-center gap-3">
        <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border shadow-sm ${V.iconBox}`}>
          {verdict.icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-xs sm:text-sm font-black text-foreground tracking-tight">{verdict.title}</p>
            <span className={`inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${V.chip}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${V.dot} ${worst === 'busy' ? 'animate-pulse' : ''}`} />
              {healthyCount}/{tiles.length} Ready
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground truncate mt-0.5">{verdict.sub}</p>
        </div>
      </div>

      {/* Live Telemetry Segments */}
      <div className="relative grid grid-cols-4 gap-1.5" aria-hidden="true">
        {tiles.map(t => (
          <div key={t.id} className="h-1.5 rounded-full bg-foreground/[0.08] overflow-hidden">
            <div className={`h-full w-full rounded-full transition-all duration-500 ${TONES[t.tone].bar}`} />
          </div>
        ))}
      </div>

      {/* 4 Interactive Telemetry Cards */}
      <div className="relative grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {tiles.map(tile => {
          const T = TONES[tile.tone];
          return (
            <button
              key={tile.id}
              type="button"
              data-testid={`status-tile-${tile.id}`}
              onClick={() => handleTileClick(tile.section)}
              className={`text-left p-3 rounded-2xl border ${T.ring} bg-card/60 hover:bg-primary/[0.06] transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] group shadow-sm`}
            >
              <div className="flex items-center justify-between gap-1.5 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${T.iconBox}`}>
                    {tile.icon}
                  </span>
                  <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground truncate">{tile.label}</span>
                </div>
                <span className={`relative inline-flex w-2 h-2 rounded-full shrink-0 ${T.dot}`}>
                  {tile.pulse && <span className={`absolute inset-0 rounded-full ${T.dot} animate-ping opacity-75`} />}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <p className="text-xs font-black text-foreground truncate group-hover:text-primary transition-colors">{tile.title}</p>
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/45 shrink-0 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
              </div>
              <p className="text-[10px] text-muted-foreground truncate mt-0.5">{tile.detail}</p>
              {typeof tile.meterPct === 'number' && (
                <div className="mt-2 h-1 w-full rounded-full bg-foreground/[0.08] overflow-hidden">
                  <div className={`h-full rounded-full transition-all duration-500 ${T.bar}`} style={{ width: `${Math.min(100, Math.max(4, tile.meterPct))}%` }} />
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle, ArchiveRestore, Cloud, DatabaseBackup, Download, FileDown, HardDrive, Loader2, Lock, LockOpen, ShieldAlert, ShieldCheck,
  ShieldQuestion, Smartphone, Trash2, Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BACKUP_STATUS_EVENT, backupFootprint, computeHealth, createBackup, deleteAllBackups, deleteBackup, estimateStorage, exportBackup, getBackupSettings,
  getBackupStatus, listBackups, parseBackupBytes, saveBackupSettings, setBackupPinned, verifyBackup,
  type BackupMeta, type BackupProgress, type BackupSettings, type BackupStatus, type HealthLevel, type StorageInfo,
} from '../../../../platform/autoBackup';
import { saveBlobFile, readFileBytes } from '../../../../platform/files';
import { useCloudAuth } from '../../../../platform/cloud/authStore';
import { useSyncState } from '../../../../platform/cloud/syncEngine';
import { requestOpenSettingsSection } from '../../../cloud/CloudGate';
import { SettingsSection, SettingRow, SubHeading, Toggle, Segmented } from '../controls';
import { Btn, Card, Confirm, Pill, formatBytes, timeAgo } from '../platformUi';
import type { SectionProps } from '../sectionsA';
import RestoreSheet, { type RestoreSource } from './RestoreSheet';

const REASON_LABEL: Record<BackupMeta['reason'], string> = {
  auto: 'Automatic', manual: 'Manual', 'before-restore': 'Before restore', 'before-import': 'Before import', 'before-reset': 'Before reset', 'before-cloud': 'Before cloud change',
};
const fmt = (n: number): string => n.toLocaleString();
const HOUR = 3_600_000;

const HERO: Record<HealthLevel, { box: string; icon: ReactNode }> = {
  ok: { box: 'border-emerald-500/30 bg-gradient-to-br from-emerald-500/[0.12] to-emerald-500/[0.03]', icon: <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /> },
  failing: { box: 'border-destructive/40 bg-gradient-to-br from-destructive/[0.13] to-destructive/[0.03]', icon: <ShieldAlert className="h-5 w-5 text-destructive" /> },
  none: { box: 'border-primary/30 bg-gradient-to-br from-primary/[0.12] to-primary/[0.03]', icon: <ShieldQuestion className="h-5 w-5 text-primary" /> },
  off: { box: 'border-amber-500/35 bg-gradient-to-br from-amber-500/[0.13] to-amber-500/[0.03]', icon: <ShieldQuestion className="h-5 w-5 text-amber-600 dark:text-amber-400" /> },
  stale: { box: 'border-amber-500/35 bg-gradient-to-br from-amber-500/[0.13] to-amber-500/[0.03]', icon: <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" /> },
};

function nextBackupText(s: BackupSettings, list: readonly BackupMeta[], now = Date.now()): string {
  if (!s.enabled) return 'Off';
  const latestAuto = list.find(m => m.reason === 'auto' && !m.problem);
  if (!latestAuto) return 'Soon';
  const ms = Date.parse(latestAuto.createdAt) + s.intervalHours * HOUR - now;
  if (ms <= 0) return 'Due now';
  const h = ms / HOUR;
  return h < 1 ? `~${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `~${Math.round(h)} h` : `~${Math.round(h / 24)} d`;
}

const PHASE_LABEL: Record<BackupProgress['phase'], string> = { reading: 'Reading', saving: 'Saving', verifying: 'Verifying', preparing: 'Checking', restoring: 'Restoring', cleaning: 'Tidying' };
const PHASE_BASE: Record<BackupProgress['phase'], [number, number]> = { reading: [0, 30], preparing: [0, 30], saving: [30, 70], verifying: [70, 95], restoring: [30, 95], cleaning: [95, 100] };
function overall(p: BackupProgress): number {
  const [a, b] = PHASE_BASE[p.phase];
  return Math.round(a + (b - a) * (p.total > 0 ? Math.min(1, p.done / p.total) : 0));
}

const errText = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Something went wrong');

/* ═════════════════════════ small parts ═════════════════════════ */

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border/70 bg-card/60 px-2.5 py-2" data-testid={testId}>
      <p className="truncate text-[9.5px] font-black uppercase tracking-wide text-foreground/40">{label}</p>
      <p className="mt-0.5 truncate text-[13px] font-black tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function ProtectRow({ icon, title, detail, ok, action, testId }: { icon: ReactNode; title: string; detail: string; ok: boolean; action?: ReactNode; testId: string }) {
  return (
    <div className="flex items-center gap-3 py-2" data-testid={testId} data-ok={ok}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl border ${ok ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-black leading-tight text-foreground">{title}</span>
        <span className="block truncate text-[11px] text-foreground/50">{detail}</span>
      </span>
      {action ?? <Pill tone={ok ? 'good' : 'warn'}>{ok ? 'Done' : 'Missing'}</Pill>}
    </div>
  );
}

interface CardProps {
  b: BackupMeta; busyKey: string | null;
  onRestore: () => void; onExport: () => void; onCheck: () => void; onPin: () => void; onDelete: () => void;
}
const SnapshotCard = memo(function SnapshotCard({ b, busyKey, onRestore, onExport, onCheck, onPin, onDelete }: CardProps) {
  const c = b.counts;
  const bits = [
    `${fmt(c.history)} quiz results`,
    c.questions ? `${fmt(c.questions)} questions` : null,
    c.libraryQuestions ? `${fmt(c.libraryQuestions)} library questions` : null,
    `${fmt(c.folders)} bookmark folders`,
    formatBytes(b.bytes),
    timeAgo(b.createdAt),
  ].filter(Boolean);
  return (
    <li data-testid="backup-row" data-id={b.id} data-reason={b.reason} data-pinned={!!b.pinned} className="rounded-2xl border border-border bg-foreground/[0.03] px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[12.5px] font-black text-foreground">{new Date(b.createdAt).toLocaleString()}</span>
        <Pill tone={b.reason === 'auto' ? 'info' : b.reason === 'manual' ? 'neutral' : 'warn'}>{REASON_LABEL[b.reason]}</Pill>
        {b.pinned && <Pill tone="info"><Lock className="h-2.5 w-2.5" /> Kept</Pill>}
        {b.schema === 1 && <Pill>Older format</Pill>}
      </div>
      <p className="mt-0.5 text-[11px] leading-snug text-foreground/50" data-testid="backup-summary">{bits.join(' · ')}</p>
      <div className="mt-1.5" data-testid="backup-verified">
        {b.problem ? <Pill tone="bad"><ShieldAlert className="h-2.5 w-2.5" /> Damaged record</Pill>
          : b.verifiedAt ? <Pill tone="good"><ShieldCheck className="h-2.5 w-2.5" /> Verified {timeAgo(b.verifiedAt)}</Pill>
          : <Pill>Not checked yet</Pill>}
      </div>
      {b.problem && <p className="mt-1 text-[11px] text-destructive">{b.problem}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {!b.problem && <Btn small tone="primary" icon={<ArchiveRestore className="h-3 w-3" />} onClick={onRestore}><span data-testid="backup-restore">Restore</span></Btn>}
        {!b.problem && <Btn small icon={<Download className="h-3 w-3" />} busy={busyKey === `x${b.id}`} onClick={onExport}><span data-testid="backup-export-one">Export</span></Btn>}
        {!b.problem && <Btn small icon={<ShieldCheck className="h-3 w-3" />} busy={busyKey === `c${b.id}`} onClick={onCheck}><span data-testid="backup-check">Check</span></Btn>}
        {!b.problem && <Btn small icon={b.pinned ? <LockOpen className="h-3 w-3" /> : <Lock className="h-3 w-3" />} onClick={onPin}><span data-testid="backup-pin">{b.pinned ? 'Unkeep' : 'Keep'}</span></Btn>}
        <Btn small tone="danger" icon={<Trash2 className="h-3 w-3" />} onClick={onDelete}><span data-testid="backup-delete">Delete</span></Btn>
      </div>
    </li>
  );
});

/* ═════════════════════════ the section ═════════════════════════ */

const SHOWN = 6;

export const AutoBackupSection = memo(function AutoBackupSection({ open, onToggle }: SectionProps) {
  const [settings, setSettings] = useState<BackupSettings>(getBackupSettings);
  const [list, setList] = useState<BackupMeta[]>([]);
  const [status, setStatus] = useState<BackupStatus>(getBackupStatus);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [footprint, setFootprint] = useState<{ stored: number; logical: number; snapshots: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [sheet, setSheet] = useState<RestoreSource | null>(null);
  const [toDelete, setToDelete] = useState<BackupMeta | null>(null);
  const [wipe, setWipe] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [, tick] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const cloud = useCloudAuth();
  const sync = useSyncState();

  const refresh = useCallback(() => {
    setStatus(getBackupStatus());
    listBackups().then(setList).catch(() => setList([]));
    void backupFootprint().then(setFootprint).catch(() => undefined);
    void estimateStorage().then(setStorage);
  }, []);
  useEffect(() => {
    if (!open) return;
    refresh();
    window.addEventListener(BACKUP_STATUS_EVENT, refresh);
    const id = window.setInterval(() => tick(n => n + 1), 30_000);
    return () => { window.removeEventListener(BACKUP_STATUS_EVENT, refresh); window.clearInterval(id); };
  }, [open, refresh]);

  const update = (patch: Partial<BackupSettings>) => { const next = { ...settings, ...patch }; setSettings(next); saveBackupSettings(next); refresh(); };
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setProgress(null);
    try { await fn(); } catch (e) { toast.error(errText(e)); } finally { setBusy(null); setProgress(null); refresh(); }
  };

  const health = computeHealth(settings, status, list);
  const hero = HERO[health.level];
  const goodList = list.filter(m => !m.problem);
  const exportedRecently = !!status.lastExportAt && Date.now() - Date.parse(status.lastExportAt) < 30 * 24 * HOUR;
  const cloudOk = cloud.status === 'signed-in' && cloud.configured && sync.phase !== 'error';

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try { setSheet({ kind: 'file', file: await parseBackupBytes(await readFileBytes(file)) }); }
    catch (e) { toast.error(errText(e)); }
    if (fileInput.current) fileInput.current.value = '';
  };

  const backupNow = () => void run('now', async () => {
    const m = await createBackup('manual', { onProgress: setProgress });
    if (m) toast.success(`Backup saved and verified (${formatBytes(m.bytes)})`); else toast.info('Nothing to back up yet');
  });
  const exportFile = (id?: string) => void run(id ? `x${id}` : 'export', async () => {
    const f = await exportBackup(id, { onProgress: setProgress });
    await saveBlobFile(f.filename, f.blob);
    toast.success(`Backup file ready (${formatBytes(f.blob.size)})`);
  });
  const checkOne = (b: BackupMeta) => void run(`c${b.id}`, async () => { const r = await verifyBackup(b.id); toast[r.ok ? 'success' : 'error'](r.message); });
  const checkAll = () => void run('checkall', async () => {
    let bad = 0; let n = 0;
    for (const b of list.filter(m => !m.problem)) { n++; setProgress({ phase: 'verifying', done: n - 1, total: goodList.length, label: new Date(b.createdAt).toLocaleString() }); if (!(await verifyBackup(b.id)).ok) bad++; }
    toast[bad ? 'error' : 'success'](bad ? `${bad} of ${n} backups are damaged - delete them` : `All ${n} backups are intact`);
  });

  const shown = showAll ? list : list.slice(0, SHOWN);
  const pct = progress ? overall(progress) : 0;
  const savedPct = footprint && footprint.logical > 0 ? Math.round((1 - footprint.stored / footprint.logical) * 100) : 0;
  const usedPct = storage?.usage != null && storage.quota ? Math.round((storage.usage / storage.quota) * 100) : null;

  return (
    <SettingsSection id="autobackup" icon={<DatabaseBackup className="w-4 h-4" />} open={open} onToggle={onToggle}
      onReset={() => { update({ enabled: true, intervalHours: 24, keep: 7 }); toast.success('Backup settings reset'); }}>
      {/* health */}
      <div className="space-y-3 pt-3">
        <div data-testid="backup-health" data-level={health.level} className={`rounded-2xl border p-3.5 ${hero.box}`}>
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-border/60 bg-card/70">{hero.icon}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-black leading-tight text-foreground" data-testid="backup-health-title">{health.title}</p>
              <p className="mt-0.5 text-[11.5px] leading-snug text-foreground/60" data-testid="backup-health-detail">{health.detail}</p>
              {health.level === 'failing' && status.lastErrorAt && <p className="mt-1 text-[10.5px] text-foreground/45">Failed {timeAgo(status.lastErrorAt)}{status.failures > 1 ? ` · ${status.failures} attempts in a row` : ''}</p>}
            </div>
          </div>
          {health.level === 'failing' && <div className="mt-3"><Btn small tone="primary" busy={busy === 'now'} onClick={backupNow}>Try again now</Btn></div>}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Stat testId="backup-stat-kept" label="Backups" value={String(goodList.length)} />
            <Stat testId="backup-stat-newest" label="Newest" value={health.latest ? timeAgo(health.latest.createdAt) : 'none'} />
            <Stat testId="backup-stat-next" label="Next" value={nextBackupText(settings, list)} />
          </div>
        </div>

        {/* three safe places */}
        <div className="rounded-2xl border border-border bg-foreground/[0.02] px-3.5 py-1.5" data-testid="backup-protection">
          <p className="pt-2 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/40">Three safe places</p>
          <div className="divide-y divide-border/70">
            <ProtectRow testId="protect-device" icon={<Smartphone className="h-4 w-4" />} ok={goodList.length > 0} title="On this device"
              detail={goodList.length ? `${goodList.length} backup${goodList.length === 1 ? '' : 's'}, newest ${timeAgo(goodList[0].createdAt)}` : 'No backup yet'} />
            <ProtectRow testId="protect-file" icon={<FileDown className="h-4 w-4" />} ok={exportedRecently} title="A file you keep"
              detail={status.lastExportAt ? `Exported ${timeAgo(status.lastExportAt)}` : 'Not exported yet'}
              action={exportedRecently ? undefined : <Btn small busy={busy === 'export'} onClick={() => exportFile()}>Export</Btn>} />
            <ProtectRow testId="protect-cloud" icon={<Cloud className="h-4 w-4" />} ok={cloudOk} title="Cloud sync"
              detail={cloudOk ? `Synced ${timeAgo(sync.lastSyncAt)}` : cloud.status === 'signed-in' ? (cloud.configured ? 'Sync needs attention' : 'Not available in this build') : 'Sign in to keep a copy online'}
              action={cloudOk || (cloud.status === 'signed-in' && !cloud.configured) ? undefined : <Btn small onClick={() => requestOpenSettingsSection('cloud')}>{cloud.status === 'signed-in' ? 'Open' : 'Sign in'}</Btn>} />
          </div>
        </div>
      </div>

      <SubHeading>Schedule</SubHeading>
      <div><SettingRow id="autoBackup" title="Back up automatically" hint="A checked, compressed snapshot is saved on this device when your data changed since the last one"
        control={<Toggle checked={settings.enabled} onChange={v => update({ enabled: v })} label="Back up automatically" />}>
        {settings.enabled && (
          <div className="mt-3 space-y-3">
            <div>
              <p className="mb-1.5 text-[11px] font-bold text-foreground/55">How often</p>
              <Segmented label="Backup interval" value={String(settings.intervalHours)} onChange={v => update({ intervalHours: Number(v) })}
                options={[{ value: '6', label: '6 h' }, { value: '12', label: '12 h' }, { value: '24', label: 'Daily' }, { value: '168', label: 'Weekly' }]} />
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-bold text-foreground/55">Keep the latest</p>
              <Segmented label="Backups to keep" value={String(settings.keep)} onChange={v => update({ keep: Number(v) })}
                options={[{ value: '3', label: '3' }, { value: '7', label: '7' }, { value: '14', label: '14' }, { value: '30', label: '30' }]} />
            </div>
          </div>
        )}
      </SettingRow></div>

      {/* actions */}
      <div className="grid grid-cols-2 gap-2 py-3">
        <div className="col-span-2"><Btn full tone="primary" icon={<DatabaseBackup className="w-3.5 h-3.5" />} busy={busy === 'now'} disabled={!!busy && busy !== 'now'} onClick={backupNow}><span data-testid="backup-now">Back up now</span></Btn></div>
        <Btn full icon={<Download className="w-3.5 h-3.5" />} busy={busy === 'export'} disabled={!!busy && busy !== 'export'} onClick={() => exportFile()}><span data-testid="backup-export">Export to file</span></Btn>
        <Btn full icon={<Upload className="w-3.5 h-3.5" />} disabled={!!busy} onClick={() => fileInput.current?.click()}><span data-testid="backup-import">Import file</span></Btn>
        <input ref={fileInput} type="file" data-testid="backup-file-input" accept=".json,.gz,application/json,application/gzip,application/x-gzip,application/octet-stream" className="hidden" onChange={e => void pickFile(e.target.files?.[0])} />
      </div>
      {busy && progress && (
        <div data-testid="backup-progress" className="mb-3 rounded-2xl border border-primary/25 bg-primary/[0.06] p-3">
          <div className="mb-1.5 flex items-center gap-2 text-[12px] font-black text-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /><span className="truncate">{PHASE_LABEL[progress.phase]}{progress.label ? ` · ${progress.label}` : ''}</span></div>
          <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-foreground/[0.08]"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
        </div>
      )}

      {/* list */}
      <SubHeading>Saved on this device</SubHeading>
      {list.length === 0 ? <p className="py-2 text-[12px] text-foreground/45" data-testid="backup-empty">No backups yet. The first one is taken automatically soon after you start using the app, or tap Back up now.</p> : (
        <>
          <ul className="space-y-2 pb-1" data-testid="backup-list">
            {shown.map(b => (
              <SnapshotCard key={b.id} b={b} busyKey={busy}
                onRestore={() => setSheet({ kind: 'snapshot', meta: b })} onExport={() => exportFile(b.id)} onCheck={() => checkOne(b)}
                onPin={() => void setBackupPinned(b.id, !b.pinned).then(refresh)} onDelete={() => setToDelete(b)} />
            ))}
          </ul>
          {list.length > SHOWN && <div className="pb-1 pt-1"><Btn small onClick={() => setShowAll(v => !v)}>{showAll ? 'Show fewer' : `Show all ${list.length}`}</Btn></div>}
        </>
      )}

      {/* storage */}
      <SubHeading>Storage</SubHeading>
      <div className="rounded-2xl border border-border bg-foreground/[0.02] p-3.5" data-testid="backup-storage">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-border bg-foreground/[0.04] text-foreground/60"><HardDrive className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-black text-foreground" data-testid="backup-footprint">{footprint ? `Backups use ${formatBytes(footprint.stored)}` : 'Measuring…'}</p>
            <p className="text-[11px] leading-snug text-foreground/50">{footprint && savedPct >= 5 ? `Unchanged data is stored once and shared - ${savedPct}% smaller than ${formatBytes(footprint.logical)}.` : 'Unchanged data is stored once and shared between backups.'}</p>
          </div>
        </div>
        {usedPct != null && storage?.usage != null && storage.quota != null && (
          <div className="mt-2.5">
            <div role="progressbar" aria-label="Device storage used" aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.08]"><div className={`h-full rounded-full ${usedPct > 90 ? 'bg-destructive' : usedPct > 75 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${Math.max(2, usedPct)}%` }} /></div>
            <p className="mt-1 text-[10.5px] text-foreground/40">App storage: {formatBytes(storage.usage)} of {formatBytes(storage.quota)} available</p>
          </div>
        )}
        {storage?.persisted === false && <p className="mt-2 text-[10.5px] leading-snug text-amber-600 dark:text-amber-400" data-testid="backup-persist-warning">The browser may clear this app's storage if the device runs low on space. Export a file to be safe.</p>}
        {usedPct != null && usedPct >= 90 && <p className="mt-2 text-[10.5px] font-bold text-destructive">Storage is almost full. If it runs out, the oldest backups are removed first.</p>}
      </div>

      {/* advanced */}
      <SubHeading>Maintenance</SubHeading>
      <div className="flex flex-wrap gap-2 pb-2">
        <Btn small icon={<ShieldCheck className="h-3 w-3" />} busy={busy === 'checkall'} disabled={list.length === 0 || (!!busy && busy !== 'checkall')} onClick={checkAll}><span data-testid="backup-check-all">Check all backups</span></Btn>
        <Btn small tone="danger" icon={<Trash2 className="h-3 w-3" />} disabled={list.length === 0 || !!busy} onClick={() => setWipe(true)}><span data-testid="backup-delete-all">Delete all backups</span></Btn>
      </div>
      <Card tone="info"><p className="text-[11px] leading-relaxed text-foreground/60">Backups live inside this app&apos;s storage, so <b>uninstalling the app or clearing its data deletes them</b>. For a copy that survives, use cloud sync or <b>Export to file</b> and keep the file somewhere safe. API keys are never included.</p></Card>

      {sheet && <RestoreSheet source={sheet} onClose={() => { setSheet(null); refresh(); }} />}
      <Confirm open={!!toDelete} onOpenChange={v => !v && setToDelete(null)} title="Delete this backup?"
        body={<p>{toDelete ? `${new Date(toDelete.createdAt).toLocaleString()}${toDelete.pinned ? ' (marked Keep)' : ''}` : ''} will be removed from this device. This cannot be undone.</p>}
        confirmLabel="Delete" onConfirm={async () => { const t = toDelete!; setToDelete(null); await run(`d${t.id}`, async () => { await deleteBackup(t.id); toast.success('Backup deleted'); }); }} />
      <Confirm open={wipe} onOpenChange={setWipe} title="Delete ALL backups?" requireText="DELETE"
        body={<p>Every backup on this device is removed, including the ones marked Keep. Your quizzes and data are not touched.</p>}
        confirmLabel="Delete all" onConfirm={async () => { setWipe(false); await run('wipe', async () => { await deleteAllBackups(); toast.success('All backups deleted'); }); }} />
    </SettingsSection>
  );
});

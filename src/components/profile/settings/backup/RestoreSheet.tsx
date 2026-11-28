import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArchiveRestore, CheckCircle2, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../../../ui/Overlay';
import {
  BACKUP_GROUPS, BackupError, countSections, currentSummary, groupSummary, importBackupFile, inspectBackup, restoreBackup, verifyBackup,
  type BackupCounts, type BackupFile, type BackupGroup, type BackupInspection, type BackupMeta, type BackupProgress, type RestoreResult,
} from '../../../../platform/autoBackup';
import { Btn, Card, Pill, formatBytes } from '../platformUi';

export type RestoreSource =
  | { kind: 'snapshot'; meta: BackupMeta }
  | { kind: 'file'; file: BackupFile };

const GROUP_INFO: Record<BackupGroup, { emoji: string; title: string; hint: string }> = {
  quiz: { emoji: '📝', title: 'Quiz results & drafts', hint: 'Finished quizzes with their questions, drafts, history trash' },
  library: { emoji: '📚', title: 'Library & bookmarks', hint: 'Folders, quizzes, bookmarks, templates, subjects' },
  progress: { emoji: '📈', title: 'Study progress', hint: 'Spaced repetition, mistake book, streaks, ratings, exam dates' },
  preferences: { emoji: '⚙️', title: 'Settings & profile', hint: 'Theme, reminders, AI preferences, profile' },
};

const fmt = (n: number): string => n.toLocaleString();

type Check = { state: 'checking' } | { state: 'ok'; message: string } | { state: 'weak'; message: string } | { state: 'bad'; message: string };

interface Row { label: string; backup: number; now: number }
function rowsOf(b: BackupCounts, n: BackupCounts): Row[] {
  return ([
    { label: 'Quiz results', backup: b.history, now: n.history },
    { label: 'Questions answered', backup: b.questions ?? 0, now: n.questions ?? 0 },
    { label: 'Library quizzes', backup: b.library ?? 0, now: n.library ?? 0 },
    { label: 'Library questions', backup: b.libraryQuestions ?? 0, now: n.libraryQuestions ?? 0 },
    { label: 'Bookmarked questions', backup: b.bookmarks, now: n.bookmarks },
    { label: 'Mistakes', backup: b.mistakes ?? 0, now: n.mistakes ?? 0 },
  ] satisfies Row[]).filter(r => r.backup || r.now);
}

/**
 * Restore / import sheet. Shows what is inside, how it compares with the data on this device, lets the user
 * restore everything or only some groups, proves the backup is intact BEFORE offering the button, and keeps
 * an undo (a safety copy of the current data is saved first).
 */
export default function RestoreSheet({ source, onClose, onDone }: { source: RestoreSource; onClose: () => void; onDone?: () => void }) {
  const isFile = source.kind === 'file';
  const counts: BackupCounts = isFile ? (source.file.counts ?? countSections(source.file.sections)) : source.meta.counts;
  const createdAt = isFile ? source.file.createdAt : source.meta.createdAt;
  const version = isFile ? source.file.appVersion : source.meta.appVersion;

  const [info, setInfo] = useState<BackupInspection['groups'] | null>(null);
  const [now, setNow] = useState<BackupCounts | null>(null);
  const [nowGroups, setNowGroups] = useState<BackupInspection['groups'] | null>(null);
  const [check, setCheck] = useState<Check>(isFile
    ? (source.file.integrity === 'verified'
      ? { state: 'ok', message: 'Every part of this file matched its checksum.' }
      : { state: 'weak', message: 'Made by an older version whose checksum could not prove a file complete. It opens fine, but its integrity cannot be confirmed.' })
    : { state: 'checking' });
  const [sel, setSel] = useState<Record<BackupGroup, boolean>>({ quiz: true, library: true, progress: true, preferences: true });
  const [phase, setPhase] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [result, setResult] = useState<RestoreResult | null>(null);
  const [error, setError] = useState<BackupError | Error | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [g, cur] = await Promise.all([
          isFile ? Promise.resolve(groupSummary(source.file.sections)) : inspectBackup(source.meta.id).then(i => i.groups),
          currentSummary(),
        ]);
        if (cancelled) return;
        setInfo(g); setNow(cur.counts); setNowGroups(cur.groups);
        // Default: restore the groups this backup actually has. A group it does not have stays untouched unless the user opts in.
        setSel({ quiz: g.quiz.parts > 0, library: g.library.parts > 0, progress: g.progress.parts > 0, preferences: g.preferences.parts > 0 });
      } catch (e) { if (!cancelled) { setCheck({ state: 'bad', message: (e as Error).message }); } }
    })();
    if (!isFile) {
      void verifyBackup(source.meta.id, { deep: true }).then(r => {
        if (cancelled) return;
        setCheck(r.ok ? (r.legacy && /cannot prove/.test(r.message) ? { state: 'weak', message: r.message } : { state: 'ok', message: r.message }) : { state: 'bad', message: r.message });
      });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = BACKUP_GROUPS.filter(g => sel[g]);
  const rows = useMemo(() => (now ? rowsOf(counts, now) : []), [counts, now]);
  // What a restore removes: anything on the device that is newer than (or missing from) the backup, in the chosen groups.
  const losses = useMemo(() => {
    if (!now) return [] as string[];
    const all = rowsOf(counts, now).filter(r => r.now > r.backup);
    return all.map(r => `${fmt(r.now - r.backup)} ${r.label.toLowerCase()}`);
  }, [counts, now]);
  const blocked = check.state === 'checking' || check.state === 'bad' || chosen.length === 0 || (check.state === 'weak' && !acknowledged) || !info;

  const run = async (skipSafety = false) => {
    setPhase('running'); setError(null); setProgress(null);
    try {
      const opts = { groups: chosen, onProgress: (p: BackupProgress) => { if (alive.current) setProgress(p); }, skipSafety };
      const r = source.kind === 'file' ? await importBackupFile(source.file, opts) : await restoreBackup(source.meta.id, opts);
      if (!alive.current) return;
      setResult(r); setPhase('done');
      if (r.applied.length) setTimeout(() => { onDone?.(); window.location.reload(); }, 1600);
    } catch (e) {
      if (!alive.current) return;
      setError(e as Error); setPhase('error');
    }
  };

  const busy = phase === 'running' || phase === 'done';
  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;
  const code = error instanceof BackupError ? error.code : null;

  return (
    <Overlay open onClose={busy ? undefined : onClose} kind="sheet" label={isFile ? 'Import backup file' : 'Restore backup'} hideClose className="qmp-backup-panel">
      <div className="flex min-h-0 flex-1 flex-col" data-testid="restore-sheet" data-phase={phase}>
        <OverlayHeader title={isFile ? 'Import backup file' : 'Restore backup'} subtitle={new Date(createdAt).toLocaleString()} icon={<ArchiveRestore className="h-4 w-4" />} onClose={busy ? undefined : onClose} />
        <OverlayBody padded={false}>
          <div className="space-y-3 px-4 pt-3 pb-3">
            {/* integrity */}
            <div data-testid="restore-integrity" data-state={check.state}
              className={`flex items-start gap-2.5 rounded-2xl border p-3 ${check.state === 'ok' ? 'border-emerald-500/30 bg-emerald-500/[0.07]' : check.state === 'bad' ? 'border-destructive/35 bg-destructive/[0.07]' : check.state === 'weak' ? 'border-amber-500/35 bg-amber-500/[0.08]' : 'border-border bg-foreground/[0.03]'}`}>
              {check.state === 'checking' ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-foreground/50" />
                : check.state === 'ok' ? <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                : <ShieldAlert className={`mt-0.5 h-4 w-4 shrink-0 ${check.state === 'bad' ? 'text-destructive' : 'text-amber-600 dark:text-amber-400'}`} />}
              <div className="min-w-0">
                <p className="text-[12px] font-black text-foreground">
                  {check.state === 'checking' ? 'Checking this backup…' : check.state === 'ok' ? 'Verified - safe to restore' : check.state === 'weak' ? 'Readable, but not provable' : 'Do not restore this one'}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-foreground/55">{check.state === 'checking' ? 'Every part is unpacked and matched against its checksum.' : check.message}</p>
                {check.state === 'weak' && (
                  <label className="mt-2 flex items-center gap-2 text-[11px] font-bold text-foreground/70">
                    <input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} data-testid="restore-acknowledge" className="h-4 w-4 accent-[hsl(var(--primary))]" />
                    I understand and want to use it anyway
                  </label>
                )}
              </div>
            </div>

            {/* what is in it vs what is on the device */}
            <div>
              <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">This backup vs now</p>
              <div className="overflow-hidden rounded-2xl border border-border" data-testid="restore-compare">
                <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 bg-foreground/[0.04] px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-foreground/45">
                  <span>{version ? `Made with v${version}` : 'Contents'}</span><span className="text-right">Backup</span><span className="text-right">Now</span>
                </div>
                {!now ? <p className="px-3 py-3 text-[11px] text-foreground/45">Reading this device…</p>
                  : rows.length === 0 ? <p className="px-3 py-3 text-[11px] text-foreground/45">No quizzes or bookmarks yet - only settings.</p>
                  : rows.map(r => (
                    <div key={r.label} data-testid="restore-row" className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 border-t border-border/70 px-3 py-2 text-[12px]">
                      <span className="font-bold text-foreground">{r.label}</span>
                      <span className="text-right font-black tabular-nums text-foreground">{fmt(r.backup)}</span>
                      <span className={`text-right font-bold tabular-nums ${r.now > r.backup ? 'text-amber-600 dark:text-amber-400' : 'text-foreground/55'}`}>{fmt(r.now)}</span>
                    </div>
                  ))}
              </div>
              {!isFile && <p className="mt-1.5 text-[10.5px] text-foreground/40">{formatBytes(source.meta.bytes)} stored{source.meta.rawBytes ? ` (${formatBytes(source.meta.rawBytes)} unpacked)` : ''}</p>}
            </div>

            {/* groups */}
            <div>
              <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">What to restore</p>
              <div className="space-y-1.5" role="group" aria-label="Groups to restore">
                {BACKUP_GROUPS.map(g => {
                  const inBackup = info?.[g].parts ?? 0;
                  const onDevice = nowGroups?.[g].parts ?? 0;
                  const clears = sel[g] && inBackup === 0 && onDevice > 0;
                  return (
                    <label key={g} data-testid={`restore-group-${g}`} data-on={sel[g]}
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border px-3 py-2.5 transition ${sel[g] ? 'border-primary/40 bg-primary/[0.07]' : 'border-border bg-foreground/[0.02]'} ${busy ? 'pointer-events-none opacity-60' : ''}`}>
                      <input type="checkbox" checked={sel[g]} disabled={busy || !info} onChange={e => setSel(s => ({ ...s, [g]: e.target.checked }))} className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" aria-label={GROUP_INFO[g].title} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[13px] font-black text-foreground"><span aria-hidden>{GROUP_INFO[g].emoji}</span>{GROUP_INFO[g].title}</span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-foreground/45">{GROUP_INFO[g].hint}</span>
                        {info && (inBackup === 0
                          ? <span className="mt-1 block text-[10.5px] font-bold text-foreground/40">{clears ? 'Not in this backup - restoring clears it from this device' : 'Not in this backup - stays as it is'}</span>
                          : <span className="mt-1 block text-[10.5px] font-bold text-foreground/40">{inBackup} part{inBackup === 1 ? '' : 's'} in the backup</span>)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {losses.length > 0 && chosen.length > 0 && phase === 'idle' && (
              <Card tone="warn"><p className="text-[11px] leading-relaxed text-foreground/70" data-testid="restore-loss"><b>Newer data on this device will be replaced:</b> {losses.join(', ')}. A safety copy is saved first, so you can undo this.</p></Card>
            )}
            {losses.length === 0 && phase === 'idle' && <p className="px-1 text-[11px] text-foreground/45">A safety copy of your current data is saved first, so you can undo this.</p>}

            {/* progress / result / error */}
            {phase === 'running' && (
              <div data-testid="restore-progress" className="rounded-2xl border border-primary/25 bg-primary/[0.06] p-3">
                <div className="mb-1.5 flex items-center gap-2 text-[12px] font-black text-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />{progress?.label ?? 'Working…'}</div>
                <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-foreground/[0.08]"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
              </div>
            )}
            {phase === 'done' && result && (
              <div data-testid="restore-done" className={`flex items-start gap-2.5 rounded-2xl border p-3 ${result.verified ? 'border-emerald-500/30 bg-emerald-500/[0.07]' : 'border-amber-500/35 bg-amber-500/[0.08]'}`}>
                {result.verified ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />}
                <div className="min-w-0 text-[11.5px] leading-snug text-foreground/70">
                  <p className="text-[12px] font-black text-foreground">{result.applied.length ? 'Restored - refreshing the app' : 'Already identical - nothing changed'}</p>
                  {result.applied.length > 0 && (result.verified ? <p>Re-read from the device and it matches the backup.</p> : <p>Restored, but a re-check found differences: {result.warnings.join('; ')}.</p>)}
                  {result.safetyBackupId && <p className="mt-0.5">Undo is available: a safety copy of the previous data was saved.</p>}
                </div>
              </div>
            )}
            {phase === 'error' && error && (
              <div data-testid="restore-error" data-code={code ?? 'unknown'} className="rounded-2xl border border-destructive/35 bg-destructive/[0.07] p-3">
                <p className="flex items-center gap-1.5 text-[12px] font-black text-destructive"><AlertTriangle className="h-4 w-4" />{code === 'safety-failed' ? 'Could not save a safety copy' : 'Nothing was restored'}</p>
                <p className="mt-1 text-[11.5px] leading-snug text-foreground/70">{error.message}</p>
                {code === 'safety-failed' && <div className="mt-2"><Btn small tone="danger" onClick={() => void run(true)}>Restore without a safety copy</Btn></div>}
              </div>
            )}
          </div>
        </OverlayBody>
        <OverlayFooter>
          <div className="flex w-full items-center justify-end gap-2">
            {phase !== 'done' && <Btn onClick={onClose} disabled={phase === 'running'}>Cancel</Btn>}
            {phase !== 'done' && (
              <Btn tone="primary" icon={<ArchiveRestore className="h-3.5 w-3.5" />} busy={phase === 'running'} disabled={blocked || (phase === 'error' && (code === 'damaged' || code === 'missing' || code === 'newer-version'))} onClick={() => void run()}>
                <span data-testid="restore-confirm">{chosen.length === BACKUP_GROUPS.length ? (isFile ? 'Import everything' : 'Restore everything') : `${isFile ? 'Import' : 'Restore'} ${chosen.length} group${chosen.length === 1 ? '' : 's'}`}</span>
              </Btn>
            )}
            {phase === 'done' && <Pill tone="good">Refreshing…</Pill>}
          </div>
        </OverlayFooter>
      </div>
    </Overlay>
  );
}

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  DatabaseBackup, Download, Upload, ShieldCheck, Trash2, RotateCcw, BellRing, Smartphone, HardDrive, ImagePlus,
  Sparkles, Eye, EyeOff, CheckCircle2, ArchiveRestore, Loader2, Pin,
} from 'lucide-react';
import { toast } from 'sonner';
import { countSections, listBackups, verifyBackup } from '../../../platform/autoBackup';
import { saveBlobFile, readFileBytes } from '../../../platform/files';
import { readAllLocalSections } from '../../../platform/cloud/sections';
import {
  getNotifySettings, saveNotifySettings, getPermission, requestPermission, rescheduleAll, sendTestNotification, currentPlan,
  canDeliverInBackground, getNightlyPreviewStats, type PermissionState,
} from '../../../platform/notify/notifier';
import { nightlySummaryContent, type NotifySettings, type Planned } from '../../../platform/notify/planner';
import { loadReminderConfig } from '../../../utils/studyReminders';
import {
  loadHistoryTrash, deleteFromHistoryTrash, emptyHistoryTrash, resultKey, getTrashRetentionDays, setTrashRetentionDays,
  daysLeft, onHistoryTrashChange, type TrashedResult,
} from '../../../utils/historyTrash';
import { restoreFromHistoryTrash } from '../../../utils/historyTrashActions';
import { previewHistoryRepair, repairHistoryData, type HistoryRepairPreview } from '../../../utils/historyRepair';
import { getHistorySync, setHistory as setHistoryStore } from '../../../utils/historyStore';
import { withoutHistoryTrash } from '../../../utils/historyTrash';
import { appVersion, isNative, isStandalonePwa, platformName } from '../../../platform/native';
import { usePwaState, promptInstall } from '../../../platform/pwa';
import {
  useAppIcon, useAppIconArt, useIconStyle, useSavedCustomPhoto, saveAppIcon, applySavedCustomPhoto,
  clearSavedCustomPhoto, loadBitmap, renderIcon, renderIconWithBg, closeLoadedImage,
  getPhotoWidgetCount, canPinPhotoWidget, requestPinPhotoWidget,
  IconError, type CropState, type LoadedImage,
} from '../../../platform/appIcon';
import { ICON_STYLES, DEFAULT_ICON_STYLE, iconStyleArt, iconStyleLabel } from '../../../platform/iconStyles';
import { chooseIconStyle, resetIcon, getLauncherState, type LauncherState } from '../../../platform/launcherIcon';
import {
  PROVIDERS, PROVIDER_ORDER, getAiClientPrefs, saveAiClientPrefs, testProviderKey, type ProviderId,
} from '../../../platform/ai/providers';
import { getUserApiKeys, saveUserApiKeys, maskKey } from '../../../utils/apiKeys';
import { SettingsSection, SettingRow, SubHeading, Toggle, Segmented } from './controls';
import { Btn, Card, Confirm, Meter, Pill, TextField, formatBytes, timeAgo } from './platformUi';
import type { SectionProps } from './sectionsA';
import type { ProfileTabLink } from './sectionsB';

const reloadSoon = () => { setTimeout(() => window.location.reload(), 900); };

/* Automatic backups moved to ./backup/BackupSection.tsx (re-exported here so SettingsTab keeps its import). */
export { AutoBackupSection } from './backup/BackupSection';

/* ═════════════════════════ Reminders & alerts ═════════════════════════ */

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const RemindersSection = memo(function RemindersSection({ open, onToggle }: SectionProps) {
  const [s, setS] = useState<NotifySettings>(getNotifySettings);
  const [perm, setPerm] = useState<PermissionState>('prompt');
  const [plan, setPlan] = useState<Planned[]>([]);
  const [busy, setBusy] = useState(false);
  const background = canDeliverInBackground();

  const refresh = useCallback(() => { void getPermission().then(setPerm); setPlan(currentPlan().slice(0, 5)); }, []);
  useEffect(() => { if (open) refresh(); }, [open, refresh]);

  const commit = (next: NotifySettings) => { setS(next); saveNotifySettings(next); void rescheduleAll().then(refresh); };

  const toggleMaster = async (on: boolean) => {
    if (on) {
      const p = await requestPermission();
      setPerm(p);
      if (p !== 'granted') { toast.error(p === 'unsupported' ? 'This device does not support notifications.' : 'Notifications are blocked. Allow them in your device or browser settings.'); return; }
    }
    commit({ ...s, enabled: on });
    toast.success(on ? 'Reminders on' : 'Reminders off');
  };

  const timeInput = (value: string, onChange: (v: string) => void, label: string) => (
    <input type="time" value={value} aria-label={label} onChange={e => onChange(e.target.value)}
      className="h-9 bg-foreground/[0.04] border border-border rounded-xl px-3 text-sm text-foreground focus:outline-none focus:border-primary/50" />
  );
  const daily = loadReminderConfig();
  const nightlyPreview = nightlySummaryContent(getNightlyPreviewStats());

  return (
    <SettingsSection id="reminders" icon={<BellRing className="w-4 h-4" />} open={open} onToggle={onToggle}
      onReset={() => { commit({ ...getNotifySettings(), enabled: false, dueReviews: { on: true, time: '18:00' }, streak: { on: true, time: '20:30' }, exams: { on: true }, weekly: { on: false, day: 0, time: '18:00' }, nightlySummary: { on: false, time: '21:15' }, quiet: { on: true, start: '22:00', end: '07:00' } }); toast.success('Reminders reset'); }}>
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-extrabold text-foreground">Notification permission</span>
              <Pill tone={perm === 'granted' ? 'good' : perm === 'denied' ? 'warn' : 'neutral'}>
                {perm === 'granted' ? 'Allowed' : perm === 'denied' ? 'Blocked' : perm === 'unsupported' ? 'Unavailable' : 'Not requested'}
              </Pill>
            </div>
            <p className="text-[11px] text-foreground/50 mt-0.5 leading-snug">
              {perm === 'granted'
                ? 'Alerts display a single monochrome RJ QUIZ icon matching your theme.'
                : 'Allow permission to receive study streaks, exam countdowns & nightly recaps.'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {perm !== 'granted' && perm !== 'unsupported' && (
              <Btn small tone="primary" onClick={() => void requestPermission().then(setPerm)}>Allow</Btn>
            )}
            <Btn small busy={busy} onClick={() => { setBusy(true); void sendTestNotification().then(r => toast[r.ok ? 'success' : 'error'](r.message)).finally(() => setBusy(false)); }}>Test</Btn>
          </div>
        </div>
      </Card>
      <SettingRow id="remindersOn" title="Smart reminders" hint={background ? 'Delivered by Android even when the app is closed' : 'Shown while the app is open - install the Android app for background delivery'}
        control={<Toggle checked={s.enabled} onChange={v => void toggleMaster(v)} label="Smart reminders" />} />
      {!background && <Card tone="info"><p className="text-[11px] text-foreground/60 leading-relaxed">Browsers cannot wake a closed web app, so on the web a reminder only appears while Quiz Master is open. The Android app schedules real notifications that arrive on time.</p></Card>}
      {perm === 'denied' && <p className="text-[11px] font-semibold text-destructive pt-2">Notifications are blocked for this app. Turn them on in your device or browser settings.</p>}

      <div className={s.enabled ? '' : 'opacity-50 pointer-events-none select-none'} aria-disabled={!s.enabled}>
        <SubHeading>What to remind me about</SubHeading>
        <div className="py-2 text-[12px] text-foreground/55">Daily study reminder: <b className="text-foreground/80">{daily.enabled ? `${daily.time} on ${daily.days.length} day${daily.days.length === 1 ? '' : 's'}` : 'off'}</b> <span className="text-foreground/35">(set it in Notifications above)</span></div>
        <SettingRow id="dueReminder" title="Cards due for review" hint="A nudge when spaced-repetition cards are waiting"
          control={<Toggle checked={s.dueReviews.on} onChange={v => commit({ ...s, dueReviews: { ...s.dueReviews, on: v } })} label="Cards due for review" />}>
          {s.dueReviews.on && <div className="mt-2 flex items-center justify-between"><span className="text-xs font-bold text-foreground/60">Time</span>{timeInput(s.dueReviews.time, v => commit({ ...s, dueReviews: { ...s.dueReviews, time: v } }), 'Due review time')}</div>}
        </SettingRow>
        <SettingRow id="streakReminder" title="Streak saver" hint="Reminds you in the evening if you have a streak and have not studied yet"
          control={<Toggle checked={s.streak.on} onChange={v => commit({ ...s, streak: { ...s.streak, on: v } })} label="Streak saver" />}>
          {s.streak.on && <div className="mt-2 flex items-center justify-between"><span className="text-xs font-bold text-foreground/60">Time</span>{timeInput(s.streak.time, v => commit({ ...s, streak: { ...s.streak, time: v } }), 'Streak saver time')}</div>}
        </SettingRow>
        <SettingRow id="nightlySummary" title="Nightly progress summary" hint="Evening recap of today’s quizzes, questions solved, accuracy & due cards"
          control={<Toggle checked={!!s.nightlySummary?.on} onChange={v => commit({ ...s, nightlySummary: { on: v, time: s.nightlySummary?.time || '21:15' } })} label="Nightly progress summary" />}>
          {s.nightlySummary?.on && (
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground/60">Send at</span>
                {timeInput(s.nightlySummary.time, v => commit({ ...s, nightlySummary: { on: true, time: v } }), 'Nightly summary time')}
              </div>
              <div className="rounded-xl border border-border bg-foreground/[0.03] px-3 py-2 text-[11px]">
                <span className="block text-[9px] font-black uppercase tracking-wider text-primary mb-0.5">Live preview</span>
                <p className="font-bold text-foreground">{nightlyPreview.title}</p>
                <p className="text-foreground/60 mt-0.5 leading-snug">{nightlyPreview.body}</p>
              </div>
            </div>
          )}
        </SettingRow>
        <SettingRow id="examReminder" title="Exam countdown" hint="Alerts at 30, 14, 7, 3 and 1 days before each exam, and on the day"
          control={<Toggle checked={s.exams.on} onChange={v => commit({ ...s, exams: { on: v } })} label="Exam countdown" />} />
        <SettingRow id="weeklyReminder" title="Weekly summary" hint="A weekly nudge to review your progress"
          control={<Toggle checked={s.weekly.on} onChange={v => commit({ ...s, weekly: { ...s.weekly, on: v } })} label="Weekly summary" />}>
          {s.weekly.on && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <select value={s.weekly.day} aria-label="Weekly summary day" onChange={e => commit({ ...s, weekly: { ...s.weekly, day: Number(e.target.value) } })}
                className="h-9 bg-foreground/[0.04] border border-border rounded-xl px-2 text-sm text-foreground">{DAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
              {timeInput(s.weekly.time, v => commit({ ...s, weekly: { ...s.weekly, time: v } }), 'Weekly summary time')}
            </div>
          )}
        </SettingRow>
        <SettingRow id="quietHours" title="Quiet hours" hint="No reminders during these hours"
          control={<Toggle checked={s.quiet.on} onChange={v => commit({ ...s, quiet: { ...s.quiet, on: v } })} label="Quiet hours" />}>
          {s.quiet.on && <div className="mt-2 flex items-center gap-2 justify-end text-xs font-bold text-foreground/60">From {timeInput(s.quiet.start, v => commit({ ...s, quiet: { ...s.quiet, start: v } }), 'Quiet hours start')} to {timeInput(s.quiet.end, v => commit({ ...s, quiet: { ...s.quiet, end: v } }), 'Quiet hours end')}</div>}
        </SettingRow>

        <SubHeading>Coming up</SubHeading>
        {plan.length === 0 ? <p className="text-[12px] text-foreground/45">Nothing scheduled right now.</p> : (
          <ul className="space-y-1">
            {plan.map(p => <li key={p.id} className="flex justify-between gap-3 text-[12px]"><span className="text-foreground/75 truncate">{p.title}</span><span className="text-foreground/40 flex-shrink-0">{p.at.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span></li>)}
          </ul>
        )}
        <div className="pt-3"><Btn busy={busy} icon={<BellRing className="w-3.5 h-3.5" />} onClick={() => { setBusy(true); void sendTestNotification().then(r => toast[r.ok ? 'success' : 'error'](r.message)).finally(() => setBusy(false)); }}>Send a test</Btn></div>
        <p className="text-[11px] text-foreground/40 pt-2 leading-snug">Reminders refresh every time you open the app, so a quiet week never turns into a stream of nagging.</p>
      </div>
    </SettingsSection>
  );
});

/* ═════════════════════════ Data & Trash ═════════════════════════ */

export const DataSection = memo(function DataSection({ open, onToggle, onOpenTab }: SectionProps & { onOpenTab?: (t: ProfileTabLink) => void }) {
  const [trash, setTrash] = useState<TrashedResult[]>([]);
  const [retention, setRetention] = useState(getTrashRetentionDays);
  const [usage, setUsage] = useState<{ used: number; quota: number; persisted: boolean | null } | null>(null);
  const [counts, setCounts] = useState<ReturnType<typeof countSections> | null>(null);
  const [check, setCheck] = useState<string[] | null>(null);
  const [repairPreview, setRepairPreview] = useState<HistoryRepairPreview | null>(null);
  const [repairBusy, setRepairBusy] = useState(false);
  const [emptyOpen, setEmptyOpen] = useState(false);

  const refresh = useCallback(() => {
    void loadHistoryTrash().then(t => setTrash([...t]));
    void (async () => {
      try {
        const est = await navigator.storage?.estimate?.();
        const persisted = (await navigator.storage?.persisted?.()) ?? null;
        setUsage({ used: est?.usage ?? 0, quota: est?.quota ?? 0, persisted });
      } catch { setUsage(null); }
      try { setCounts(countSections(await readAllLocalSections())); } catch { /* ignore */ }
    })();
  }, []);
  useEffect(() => { if (!open) return; refresh(); return onHistoryTrashChange(() => { void loadHistoryTrash().then(t => setTrash([...t])); }); }, [open, refresh]);

  const protect = async () => {
    const ok = await navigator.storage?.persist?.();
    toast[ok ? 'success' : 'info'](ok ? 'Storage protected from automatic clean-up' : 'The browser did not grant protection (install the app to improve the odds)');
    refresh();
  };

  const runCheck = async () => {
    const lines: string[] = [];
    try {
      const sections = await readAllLocalSections();
      lines.push(`${Object.keys(sections).length} data groups readable`);
      let bad = 0; for (const v of Object.values(sections)) { try { JSON.stringify(v); } catch { bad++; } }
      lines.push(bad ? `${bad} groups could not be serialised` : 'All groups can be saved and synced');
      const latest = (await listBackups())[0];
      if (latest) { const r = await verifyBackup(latest.id); lines.push(`Latest backup: ${r.ok ? 'intact' : 'DAMAGED - ' + r.message}`); }
      else lines.push('No backup yet - make one in Automatic backups');
      const preview = await previewHistoryRepair(getHistorySync());
      setRepairPreview(preview);
      if (preview.totalIssues === 0) {
        lines.push('Self-check: 0 orphan/hash/folder issues found ✓');
      } else {
        lines.push(...preview.details);
      }
    } catch (e) { lines.push(`Check failed: ${(e as Error).message}`); }
    setCheck(lines);
  };

  const downloadSafetySnapshot = async () => {
    try {
      const sections = await readAllLocalSections();
      const json = JSON.stringify({ exportedAt: new Date().toISOString(), appVersion: appVersion(), sections }, null, 2);
      const saved = await saveBlobFile(`rj-quiz-pre-repair-${new Date().toISOString().slice(0, 10)}.json`, new Blob([json], { type: 'application/json' }));
      if (saved) toast.success('Safety backup downloaded');
    } catch (e) { toast.error(`Backup export failed: ${(e as Error).message}`); }
  };

  const runRepairAll = async () => {
    setRepairBusy(true);
    try {
      const res = await repairHistoryData(getHistorySync(), { fixDates: true, fixTitles: true });
      if (res.backfilledHashes > 0 || res.restoredDates > 0 || res.restoredTitles > 0) {
        withoutHistoryTrash(() => setHistoryStore(res.updatedHistory));
      }
      const totalFixed = res.fixedOrphans + res.backfilledHashes + res.relinkedFolders + res.restoredDates + res.restoredTitles;
      toast.success(totalFixed
        ? `Repaired ${res.fixedOrphans} orphan(s), ${res.backfilledHashes} hash(es), ${res.relinkedFolders} folder(s), ${res.restoredDates} date(s), ${res.restoredTitles} title(s)`
        : 'Nothing needed repair');
      await runCheck();
      refresh();
    } catch (e) {
      toast.error(`Repair failed: ${(e as Error).message}`);
    } finally {
      setRepairBusy(false);
    }
  };

  return (
    <SettingsSection id="data" icon={<HardDrive className="w-4 h-4" />} open={open} onToggle={onToggle}>
      <SubHeading>Storage on this device</SubHeading>
      {usage && usage.quota > 0 ? (
        <div className="space-y-1.5 py-1">
          <Meter value={usage.used} max={usage.quota} label="Storage used" />
          <p className="text-[11px] text-foreground/50">{formatBytes(usage.used)} used of about {formatBytes(usage.quota)} available</p>
          {usage.persisted === false && (
            <div className="flex items-center gap-2 pt-1"><Pill tone="warn">Not protected</Pill><Btn small onClick={() => void protect()}>Protect my data</Btn></div>
          )}
          {usage.persisted === true && <Pill tone="good">Protected from clean-up</Pill>}
        </div>
      ) : <p className="text-[12px] text-foreground/45 py-1">Storage details are not available on this browser.</p>}
      {counts && <p className="text-[11px] text-foreground/45 pb-1">{counts.history} quiz results - {counts.folders} bookmark folders ({counts.bookmarks} saved questions) - {counts.sections} data groups</p>}

      <SubHeading>Quiz history trash</SubHeading>
      <p className="text-[12px] text-foreground/55 leading-relaxed pb-2">Deleted quiz results wait here before they are gone for good. Trash syncs, so you can undo a delete from another device.</p>
      <SettingRow id="trashRetention" title="Keep deleted results for" hint="After this, they are removed automatically" inline={false}
        control={<Segmented label="Trash retention" value={String(retention)} onChange={v => { setRetention(Number(v)); setTrashRetentionDays(Number(v)); }}
          options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '0', label: 'Forever' }]} />} />
      {trash.length === 0 ? <p className="text-[12px] text-foreground/45 py-2">Trash is empty.</p> : (
        <>
          <ul className="space-y-1.5 py-2 max-h-72 overflow-y-auto">
            {trash.map(t => {
              const key = resultKey(t.result); const left = daysLeft(t.deletedAt);
              const firstQ = Array.isArray(t.result.quizData) ? t.result.quizData[0]?.question : undefined;
              const legacyTitle = !Array.isArray(t.result.quizData) ? (t.result.quizData as { title?: string } | undefined)?.title : undefined;
              const title = t.result.quizTitle || t.result.subject || legacyTitle || firstQ || 'Untitled quiz';
              return (
                <li key={key} className="rounded-xl border border-border bg-foreground/[0.03] px-3 py-2">
                  <p className="text-[12px] font-bold text-foreground truncate">{title}</p>
                  <p className="text-[10px] text-foreground/40">Deleted {timeAgo(t.deletedAt)}{left === null ? '' : ` - ${left} day${left === 1 ? '' : 's'} left`}</p>
                  <div className="flex gap-1.5 mt-1.5">
                    <Btn small icon={<RotateCcw className="w-3 h-3" />} onClick={() => void restoreFromHistoryTrash([key]).then(n => { toast.success(n ? 'Restored to history' : 'Already in history'); refresh(); })}>Restore</Btn>
                    <Btn small tone="danger" onClick={() => void deleteFromHistoryTrash([key]).then(refresh)}>Delete forever</Btn>
                  </div>
                </li>
              );
            })}
          </ul>
          <Btn tone="danger" small icon={<Trash2 className="w-3 h-3" />} onClick={() => setEmptyOpen(true)}>Empty history trash ({trash.length})</Btn>
        </>
      )}
      <Confirm open={emptyOpen} onOpenChange={setEmptyOpen} title="Empty the history trash?" body={<p>{trash.length} deleted quiz result{trash.length === 1 ? '' : 's'} will be removed permanently. This cannot be undone.</p>}
        confirmLabel="Empty trash" onConfirm={async () => { const n = await emptyHistoryTrash(); toast.success(`${n} removed permanently`); setEmptyOpen(false); refresh(); }} />

      <SubHeading>More</SubHeading>
      {onOpenTab && (
        <div className="grid gap-2 pb-2">
          <Btn full icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => onOpenTab('trash')}>Library trash (removed folders &amp; quizzes)</Btn>
        </div>
      )}
      <div className="flex flex-wrap gap-2 items-center pb-1">
        <Btn icon={<ShieldCheck className="w-3.5 h-3.5" />} onClick={() => void runCheck()}>Run a data check</Btn>
        <Btn icon={<Download className="w-3.5 h-3.5" />} onClick={() => void downloadSafetySnapshot()}>Safety backup JSON</Btn>
        {repairPreview && repairPreview.totalIssues > 0 && (
          <Btn tone="primary" busy={repairBusy} icon={<CheckCircle2 className="w-3.5 h-3.5" />} onClick={() => void runRepairAll()}>
            Repair issues ({repairPreview.totalIssues})
          </Btn>
        )}
      </div>
      {check && <ul className="text-[12px] text-foreground/65 space-y-0.5 pt-2">{check.map(l => <li key={l} className="flex gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-foreground/35 flex-shrink-0" />{l}</li>)}</ul>}
    </SettingsSection>
  );
});

/* ═════════════════════════ App icon & device ═════════════════════════ */

export const DeviceSection = memo(function DeviceSection({ open, onToggle }: SectionProps) {
  const pwa = usePwaState();
  const icon = useAppIcon();
  const savedPhoto = useSavedCustomPhoto();
  const art = useAppIconArt();
  const styleLocal = useIconStyle();
  const [launcher, setLauncher] = useState<LauncherState | null>(null);
  const [busy, setBusy] = useState(false);
  const [bmp, setBmp] = useState<LoadedImage | null>(null);
  const [crop, setCrop] = useState<CropState>({ zoom: 1, x: 0, y: 0 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const native = isNative();
  const canPinWidget = native && canPinPhotoWidget();
  const [photoWidgetCount, setPhotoWidgetCount] = useState<number>(() => getPhotoWidgetCount());

  useEffect(() => {
    let live = true;
    void getLauncherState().then(st => { if (live) setLauncher(st); });
    const refreshCount = () => setPhotoWidgetCount(getPhotoWidgetCount());
    window.addEventListener('focus', refreshCount);
    return () => { live = false; window.removeEventListener('focus', refreshCount); };
  }, []);

  useEffect(() => {
    return () => { closeLoadedImage(bmp); };
  }, [bmp]);

  useEffect(() => {
    if (!bmp || !canvas.current) return;
    const c = renderIcon(bmp, crop, 160, 'rounded');
    const ctx = canvas.current.getContext('2d');
    canvas.current.width = 160; canvas.current.height = 160;
    ctx?.clearRect(0, 0, 160, 160); ctx?.drawImage(c, 0, 0);
  }, [bmp, crop]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const next = await loadBitmap(f);
      closeLoadedImage(bmp);
      setBmp(next);
      setCrop({ zoom: 1, x: 0, y: 0 });
    } catch (e) { toast.error(e instanceof IconError ? e.message : 'Could not read that image'); }
    if (file.current) file.current.value = '';
  };
  const notifyHomePhotoFlow = (wasAlreadyPlaced: boolean) => {
    if (!native) {
      toast.success('Your picture is now the app icon inside the app');
      return;
    }
    if (wasAlreadyPlaced) {
      toast.success('Gallery photo updated live on your 1×1 Home Screen icon!');
      return;
    }
    if (canPinWidget && requestPinPhotoWidget()) {
      toast.success('Confirm on your phone to add the 1×1 Photo Icon to Home screen');
      return;
    }
    toast.success('Gallery photo applied as your app icon');
  };

  const save = () => {
    if (!bmp) return;
    const placed = getPhotoWidgetCount() > 0;
    const { dataUrl, bg } = renderIconWithBg(bmp, crop, 512);
    saveAppIcon(dataUrl, bg);
    closeLoadedImage(bmp);
    setBmp(null);
    setPhotoWidgetCount(getPhotoWidgetCount());
    notifyHomePhotoFlow(placed);
  };

  // The phone is the truth for the real launcher icon; on the web the remembered style is.
  const activeStyle = launcher ? launcher.current : (styleLocal ?? DEFAULT_ICON_STYLE);
  const chooseStyle = async (key: string) => {
    if (busy) return;
    if (!icon && styleLocal === key && (!launcher || launcher.current === key)) return; // already the one icon
    setBusy(true);
    const r = await chooseIconStyle(key);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    if (launcher) setLauncher({ ...launcher, current: key });
    toast.success(r.launcher ? `App icon changed to ${iconStyleLabel(key)}` : `Icon set to ${iconStyleLabel(key)}`);
  };
  const reset = async () => {
    if (busy) return;
    setBusy(true);
    const r = await resetIcon();
    setBusy(false);
    if (launcher && r.launcher) setLauncher({ ...launcher, current: DEFAULT_ICON_STYLE });
    toast.success('Default icon restored');
  };
  const BASE = import.meta.env.BASE_URL;
  const canReset = !!art || (!!launcher && launcher.current !== DEFAULT_ICON_STYLE);

  const where = native ? 'Android app' : isStandalonePwa() ? 'Installed web app' : 'Web browser';
  const platform = platformName();

  return (
    <SettingsSection id="device" icon={<Smartphone className="w-4 h-4" />} open={open} onToggle={onToggle}>
      <SubHeading>This app</SubHeading>
      <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 text-[12px] py-1">
        <dt className="text-foreground/45">Version</dt><dd className="font-bold text-foreground">{appVersion()}</dd>
        <dt className="text-foreground/45">Running as</dt><dd className="font-bold text-foreground">{where}{platform !== 'web' ? ` (${platform})` : ''}</dd>
        <dt className="text-foreground/45">Offline</dt><dd className="font-bold text-foreground">{native ? 'Whole app is inside the APK' : 'serviceWorker' in navigator ? 'Cached for offline use' : 'Not supported by this browser'}</dd>
      </dl>
      {!native && (
        <div className="flex flex-wrap gap-2 py-2">
          {pwa.canInstall && <Btn tone="primary" icon={<Download className="w-3.5 h-3.5" />} onClick={() => void promptInstall()}>Install app</Btn>}
          {pwa.installed && <Pill tone="good">Installed</Pill>}
        </div>
      )}
      {!pwa.canInstall && !pwa.installed && !native && <p className="text-[11px] text-foreground/40">To install: use your browser menu -&gt; "Install app" or "Add to Home Screen".</p>}
      <p className="text-[11px] text-foreground/40 pb-1">New versions: see <b>App updates</b> at the top of Settings.</p>

      <SubHeading>App icon</SubHeading>
      <div className="flex items-center gap-4 py-2">
        <div className="w-16 h-16 rounded-2xl overflow-hidden border border-border bg-card flex-shrink-0">
          <img src={art?.src ?? `${BASE}icons/icon-192.png`} alt="Current app icon" className="w-full h-full object-cover" />
        </div>
        <div className="min-w-0">
          <p data-testid="icon-current" className="text-sm font-bold text-foreground">{art ? (art.kind === 'picture' ? 'Your picture' : `${art.label} style`) : 'Default icon'}</p>
          <p className="text-[11px] text-foreground/45 leading-snug">One icon for the whole app: the header, the browser tab and the installed web app{launcher ? `. Home screen: ${iconStyleLabel(launcher.current)}` : ''}.</p>
        </div>
      </div>

      <p className="text-[11px] font-bold text-foreground/55 pt-1">Icon style</p>
      <div role="radiogroup" aria-label="Icon style" data-testid="icon-style-grid" className="grid grid-cols-3 sm:grid-cols-6 gap-2 py-2">
        {ICON_STYLES.map(st => {
          const active = !icon && st.key === activeStyle;
          return (
            <button key={st.key} type="button" role="radio" aria-checked={active} data-testid={`launcher-style-${st.key}`} data-active={active ? 'true' : 'false'} disabled={busy}
              onClick={() => void chooseStyle(st.key)}
              className={`relative flex flex-col items-center gap-1 rounded-2xl border p-1.5 transition-colors disabled:opacity-60 ${active ? 'border-primary bg-primary/10 ring-2 ring-primary/40' : 'border-border bg-card hover:bg-foreground/[0.04]'}`}>
              <img src={iconStyleArt(st.key, '192', BASE)} alt="" draggable={false} className="w-12 h-12 rounded-xl" />
              <span className="text-[10px] font-bold text-foreground/70 leading-none pb-0.5">{st.label}</span>
              {active && <CheckCircle2 className="absolute -top-1 -right-1 w-4 h-4 text-primary bg-background rounded-full" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {launcher
        ? <p data-testid="icon-native-note" className="text-[11px] text-foreground/45 leading-snug pb-2">This changes the real app icon on your phone - no extra shortcut is added. If your launcher moves the icon back to the app drawer, drag it to the home screen again.</p>
        : <p data-testid="icon-web-note" className="text-[11px] text-foreground/45 leading-snug pb-2">Used for the header, the browser tab and the installed web app.</p>}

      <p className="text-[11px] font-bold text-foreground/55 pt-1">Your own picture (Gallery)</p>
      {!bmp ? (
        <div className="space-y-2 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {savedPhoto && (
              <div className="flex items-center gap-1 rounded-2xl border p-1.5 pr-2 transition-colors border-border bg-card">
                <button
                  type="button"
                  onClick={() => {
                    const placed = getPhotoWidgetCount() > 0;
                    if (applySavedCustomPhoto()) {
                      setPhotoWidgetCount(getPhotoWidgetCount());
                      notifyHomePhotoFlow(placed);
                    }
                  }}
                  className={`relative flex items-center gap-2 rounded-xl pr-1 text-left ${icon ? 'text-primary' : 'text-foreground/75'}`}
                >
                  <img src={savedPhoto.dataUrl} alt="Saved custom photo" className={`w-10 h-10 rounded-xl object-cover border ${icon ? 'border-primary ring-2 ring-primary/40' : 'border-border'}`} />
                  <span className="text-xs font-extrabold">My Photo</span>
                </button>
                <button
                  type="button"
                  aria-label="Delete saved photo"
                  onClick={() => { clearSavedCustomPhoto(); toast.success('Saved photo removed'); }}
                  className="p-1.5 rounded-lg text-foreground/45 hover:text-destructive hover:bg-destructive/10 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <Btn icon={<ImagePlus className="w-3.5 h-3.5" />} onClick={() => file.current?.click()}>
              {savedPhoto ? '+ Gallery' : 'Choose from Gallery'}
            </Btn>
            {canPinWidget && icon && (
              <Btn
                icon={<Pin className="w-3.5 h-3.5" />}
                onClick={() => {
                  if (requestPinPhotoWidget()) toast.success('Confirm on your phone to add the 1×1 Photo Icon to Home screen');
                  else toast.error('Use your launcher widget picker ("Quiz Master - Custom Photo App Icon") if auto-pin is blocked.');
                }}
              >
                {photoWidgetCount > 0 ? 'Add another 1×1 Photo Icon' : 'Add 1×1 Photo Icon to Home'}
              </Btn>
            )}
            {canReset && <Btn tone="danger" onClick={() => void reset()}>Reset</Btn>}
          </div>
          <p className="text-[11px] text-foreground/40 leading-snug">
            Launch splash screen, recent-apps task card, widget avatar &amp; notification accent sync automatically with your icon.
          </p>
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={e => void pick(e.target.files?.[0])} />
        </div>
      ) : (
        <Card>
          <div className="flex gap-4 items-start">
            <canvas ref={canvas} width={160} height={160} className="rounded-2xl border border-border w-28 h-28 flex-shrink-0" aria-label="Icon preview" />
            <div className="flex-1 space-y-2">
              {([['zoom', 'Zoom', 1, 3, 0.05], ['x', 'Left / right', -1, 1, 0.02], ['y', 'Up / down', -1, 1, 0.02]] as const).map(([k, label, min, max, step]) => (
                <label key={k} className="block text-[11px] font-bold text-foreground/55">{label}
                  <input type="range" min={min} max={max} step={step} value={crop[k]} onChange={e => setCrop(c => ({ ...c, [k]: Number(e.target.value) }))} className="w-full accent-[hsl(var(--primary))]" />
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2 mt-3"><Btn tone="primary" onClick={save}>Use this icon</Btn><Btn onClick={() => { closeLoadedImage(bmp); setBmp(null); }}>Cancel</Btn></div>
        </Card>
      )}
      {launcher && (
        <p data-testid="icon-picture-note" className="text-[11px] text-foreground/40 leading-snug">
          Your picture stays inside the app (header, browser tab, web app). Android only allows the styles above as the home-screen icon — when you save a gallery photo, the badge-free 1×1 Photo App Icon widget places on your Home screen and updates automatically on future uploads (long-press the old default icon once and tap Remove if you only want the photo icon).
        </p>
      )}
    </SettingsSection>
  );
});

/* ═════════════════════════ AI on this device (used inside the AI section) ═════════════════════════ */

export const AiProvidersPanel = memo(function AiProvidersPanel() {
  const [keys, setKeys] = useState(getUserApiKeys);
  const [prefs, setPrefs] = useState(getAiClientPrefs);
  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [reveal, setReveal] = useState<ProviderId | null>(null);
  const [testing, setTesting] = useState<ProviderId | null>(null);

  const saved = (p: ProviderId) => !!(keys[p] || '').trim();
  const setKey = (p: ProviderId, value: string) => { const next = { ...keys, [p]: value.trim() || undefined, [`${p}Enabled`]: true }; setKeys(next); saveUserApiKeys(next); };
  const setPref = (next: typeof prefs) => { setPrefs(next); saveAiClientPrefs(next); };
  const test = async (p: ProviderId) => {
    setTesting(p);
    const key = (drafts[p] || keys[p] || '').trim();
    const r = key ? await testProviderKey(p, key) : { ok: false, message: 'Enter a key first.' };
    toast[r.ok ? 'success' : 'error'](r.message);
    setTesting(null);
  };

  return (
    <div id="setting-aiOnDevice" data-setting-id="aiOnDevice" className="setting-row py-3 scroll-mt-28 rounded-lg space-y-3">
      <div>
        <p className="text-sm font-bold text-foreground flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" /> AI on this device</p>
        <p className="text-[11px] text-foreground/45 leading-snug mt-0.5">Add your own key and quiz generation and explanations run straight from this device to your provider - no server of ours in between. Keys stay on this device and are never synced or backed up.</p>
      </div>
      <ul className="space-y-2">
        {PROVIDER_ORDER.map(p => (
          <li key={p} className="rounded-xl border border-border bg-foreground/[0.03] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-black text-foreground">{PROVIDERS[p].label}</span>
              {saved(p) ? <Pill tone="good">Key saved {maskKey(keys[p] || '').slice(0, 4)}...</Pill> : <a href={PROVIDERS[p].keyUrl} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-primary hover:underline">Get a key</a>}
            </div>
            <div className="flex gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input type={reveal === p ? 'text' : 'password'} value={drafts[p] ?? ''} placeholder={saved(p) ? 'Replace key...' : PROVIDERS[p].keyHint} autoComplete="off" spellCheck={false}
                  onChange={e => setDrafts(d => ({ ...d, [p]: e.target.value }))} aria-label={`${PROVIDERS[p].label} API key`}
                  className="w-full h-9 bg-foreground/[0.04] border border-border rounded-xl pl-3 pr-9 text-xs text-foreground placeholder:text-foreground/30 focus:outline-none focus:border-primary/50" />
                <button type="button" aria-label={reveal === p ? 'Hide key' : 'Show key'} onClick={() => setReveal(r => (r === p ? null : p))} className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground/40">{reveal === p ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}</button>
              </div>
              <Btn small tone="primary" disabled={!(drafts[p] || '').trim()} onClick={() => { setKey(p, drafts[p] || ''); setDrafts(d => ({ ...d, [p]: '' })); toast.success(`${PROVIDERS[p].label} key saved`); }}>Save</Btn>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Btn small busy={testing === p} onClick={() => void test(p)} icon={testing === p ? <Loader2 className="w-3 h-3 animate-spin" /> : undefined}>Test key</Btn>
              {saved(p) && <Btn small tone="danger" onClick={() => { setKey(p, ''); toast.success('Key removed'); }}>Remove</Btn>}
            </div>
            <TextField label={`Model (default ${PROVIDERS[p].defaultModel})`} value={prefs.models[p] ?? ''} onChange={v => setPref({ ...prefs, models: { ...prefs.models, [p]: v || undefined } })} placeholder={PROVIDERS[p].defaultModel} />
          </li>
        ))}
      </ul>
      <div>
        <p className="text-[11px] font-bold text-foreground/55 mb-1.5">Try this provider first</p>
        <Segmented label="Preferred AI provider" value={prefs.preferred ?? 'auto'} onChange={v => setPref({ ...prefs, preferred: v === 'auto' ? null : (v as ProviderId), only: v === 'auto' ? false : prefs.only })}
          options={[{ value: 'auto', label: 'Auto' }, ...PROVIDER_ORDER.map(p => ({ value: p, label: PROVIDERS[p].label.split(' ').pop() ?? p }))]} />
        <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-border bg-foreground/[0.03] px-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-foreground/70">Use only this provider</p>
            <p className="text-[10px] text-foreground/40">Off: if it is busy or rejects a request, the next saved key is tried automatically.</p>
          </div>
          <Toggle label="Use only this provider" checked={prefs.only === true && prefs.preferred !== null} onChange={v => setPref({ ...prefs, only: v })} />
        </div>
      </div>
    </div>
  );
});

import { memo, useMemo, useRef, useState } from 'react';
import { useAuth } from 'zitejs/auth';
import { sendWeeklyReport } from 'zitejs/api';
import {
  Sparkles, KeyRound, LayoutTemplate, Database, Trophy, BookOpenText, Trash2, Bell, Hand, UserRound, Settings2,
  LogIn, LogOut, Loader2, Send, Check, Smartphone, Plug, Camera,
} from 'lucide-react';
import { fileToSquareAvatarDataUrl } from '../../../utils/widgetConfig';
import { toast } from 'sonner';
import { useAccount } from '../../../platform/cloud/useAccount';
import { signOut, useCloudAuth } from '../../../platform/cloud/authStore';
import { openSignIn } from '../../../platform/cloud/signInWindow';
import { triggerOpenSettings } from '../../cloud/CloudGate';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@project/components/ui/alert-dialog';
import { useProfileStore } from '../../../hooks/useProfileStore';
import { getHapticsEnabled, setHapticsEnabled } from '../../../utils/haptics';
import { getStatusBarMode, setStatusBarMode, type StatusBarMode } from '../../../platform/immersive';
import {
  getPreferredEmail, setPreferredEmail, isValidEmail, getWeeklyEmailEnabled, setWeeklyEmailEnabled,
} from '../../../utils/preferredEmail';
import { loadReminderConfig, saveReminderConfig, requestNotificationPermission, type ReminderConfig } from '../../../utils/studyReminders';
import { clearAllPreferences } from '../../../hooks/usePersistedState';
import { clearHistoryCache } from '../../../hooks/useHistorySync';
import type { QuizResult } from '../../../types/quiz';
import BackupSection from '../BackupSection';
import GestureShortcutsPanel from '../../GestureShortcutsPanel';
import { SettingsSection, SettingRow, SubHeading, Toggle, LinkRow, Segmented } from './controls';
import { AiProvidersPanel } from './sectionsPlatform';
import { Pill } from './platformUi';
import { hasBackend } from '../../../platform/ai/caller';
import { useAiContextSettings } from '../../../platform/aiHub';
import ContextPreviewSheet from '../../ai/ContextPreviewSheet';
import ShareToAiSheet from '../../ai/ShareToAiSheet';
import type { QuestionContext } from '../../AIChatbot';
import type { SectionProps } from './sectionsA';

export type ProfileTabLink = 'apikeys' | 'templates' | 'trash' | 'awards' | 'notes' | 'widgets';
type Dirty = () => void;

/* ═════════ AI & Content ═════════ */
export const AISection = memo(function AISection({ open, onToggle, onOpenTab }: SectionProps & { onOpenTab?: (t: ProfileTabLink) => void }) {
  const { settings: ctxSettings, updateSettings: updateCtxSettings } = useAiContextSettings();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const sharePayload = useMemo(() => ({ kind: 'study' as const }), []);
  return (
    <SettingsSection id="ai" icon={<Sparkles className="w-4 h-4" />} open={open} onToggle={onToggle}>
      <SubHeading>AI on this device</SubHeading>
      <AiProvidersPanel />
      <SubHeading>AI source</SubHeading>
      <LinkRow id="apiKeys" icon={<KeyRound className="w-4 h-4" />} title="API keys" hint="Use your own Gemini/Claude/OpenAI keys for AI features" onClick={() => onOpenTab?.('apikeys')} />
      <SubHeading>AI Tutor Context &amp; External Sharing</SubHeading>
      <SettingRow
        id="aiContextTier"
        title="Default AI context depth"
        hint="How much quiz history, mistakes, bookmarks and exams are attached to AI Tutor"
        inline={false}
        control={
          <Segmented
            label="Default AI context depth"
            value={ctxSettings.tier}
            onChange={(tier) => updateCtxSettings({ tier })}
            options={[
              { value: 'compact', label: 'Compact (~15 KB)' },
              { value: 'smart', label: 'Smart (~60 KB)' },
              { value: 'full', label: 'Full' },
            ]}
          />
        }
      />
      <div className="flex flex-wrap gap-2 py-2">
        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          className="min-h-[40px] flex-1 rounded-xl border border-border bg-card hover:border-primary/35 px-3 py-2 text-xs font-bold text-foreground transition-colors cursor-pointer"
        >
          Preview My Study Data
        </button>
        <button
          type="button"
          onClick={() => setShareOpen(true)}
          className="min-h-[40px] flex-1 rounded-xl bg-primary/12 border border-primary/25 hover:bg-primary/18 px-3 py-2 text-xs font-extrabold text-primary transition-colors cursor-pointer"
        >
          Share Context to Claude / Gemini
        </button>
      </div>
      <SubHeading>Content</SubHeading>
      <LinkRow id="templates" icon={<LayoutTemplate className="w-4 h-4" />} title="Quiz templates" hint="Saved quiz configurations for one-tap setup" onClick={() => onOpenTab?.('templates')} />
      <p className="text-[11px] text-foreground/40 pt-2 leading-snug">Turn individual AI features on or off under Quiz &amp; Study → Feature visibility. Rationale style is chosen on the quiz setup screen.</p>
      <ContextPreviewSheet open={previewOpen} onClose={() => setPreviewOpen(false)} onOpenShareSheet={() => setShareOpen(true)} />
      <ShareToAiSheet open={shareOpen} onClose={() => setShareOpen(false)} payload={sharePayload as { kind: 'study'; questionContext?: QuestionContext }} />
    </SettingsSection>
  );
});

/* ═════════ Integrations ═════════ */
export const IntegrationsSection = memo(function IntegrationsSection({ open, onToggle, onOpenTab }: SectionProps & { onOpenTab?: (t: ProfileTabLink) => void }) {
  return (
    <SettingsSection id="integrations" icon={<Plug className="w-4 h-4" />} open={open} onToggle={onToggle}>
      <LinkRow id="androidWidgets" icon={<Smartphone className="w-4 h-4" />} title="Android Widgets" hint="Pin quiz progress, subject and exam widgets to your home screen" onClick={() => onOpenTab?.('widgets')} />
    </SettingsSection>
  );
});

/* ═════════ Library & Data ═════════ */
export const LibrarySection = memo(function LibrarySection({ open, onToggle, onOpenTab, isLoggedIn, history }: SectionProps & { onOpenTab?: (t: ProfileTabLink) => void; isLoggedIn: boolean; history: QuizResult[] }) {
  return (
    <SettingsSection id="library" icon={<Database className="w-4 h-4" />} open={open} onToggle={onToggle}>
      <SubHeading>Backup</SubHeading>
      <SettingRow id="backup" title="Backup & restore" hint="Export, import and restore your quiz data" inline={false}
        control={open ? <BackupSection isLoggedIn={isLoggedIn} history={history} /> : null} />
      <SubHeading>Collections</SubHeading>
      <LinkRow id="awards" icon={<Trophy className="w-4 h-4" />} title="Awards" hint="Badges and milestones you have earned" onClick={() => onOpenTab?.('awards')} />
      <LinkRow id="aiNotes" icon={<BookOpenText className="w-4 h-4" />} title="AI notes" hint="Study notes built from your quiz explanations" onClick={() => onOpenTab?.('notes')} />
      <LinkRow id="trash" icon={<Trash2 className="w-4 h-4" />} title="Trash" hint="Restore or permanently delete removed quizzes" onClick={() => onOpenTab?.('trash')} />
    </SettingsSection>
  );
});

/* ═════════ Notifications & Reminders ═════════ */
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const NotificationsSection = memo(function NotificationsSection({ open, onToggle, markDirty }: SectionProps & { markDirty: Dirty }) {
  const { user: ziteUser } = useAuth();
  const account = useAccount();
  const accountEmail = account.email || ziteUser?.email;
  const [email, setEmail] = useState(() => getPreferredEmail(accountEmail));
  const [savedEmail, setSavedEmail] = useState(email);
  const [weekly, setWeekly] = useState(getWeeklyEmailEnabled);
  const [sending, setSending] = useState(false);
  const [reminder, setReminder] = useState<ReminderConfig>(loadReminderConfig);

  const dirtyEmail = email.trim() !== savedEmail;
  const saveEmail = () => {
    const t = email.trim();
    if (!isValidEmail(t)) { toast.error('Enter a valid email address'); return; }
    setPreferredEmail(t); setEmail(t); setSavedEmail(t); markDirty();
    toast.success(`Reports will be sent to ${t}`);
  };
  const setRem = (r: ReminderConfig) => { setReminder(r); saveReminderConfig(r); };
  const toggleReminder = async (on: boolean) => {
    if (on && !(await requestNotificationPermission())) { toast.error('Notifications are blocked for this site. Allow them in your browser settings.'); return; }
    setRem({ ...reminder, enabled: on });
    toast.success(on ? 'Reminder enabled' : 'Reminder disabled');
  };
  const sendNow = async () => {
    if (!isValidEmail(savedEmail)) { toast.error('Save a report email first'); return; }
    setSending(true);
    try { await sendWeeklyReport({ email: savedEmail }); toast.success(`Report sent to ${savedEmail}`); }
    catch (e: any) { toast.error(e?.message || 'Failed to send'); }
    finally { setSending(false); }
  };
  const reset = () => {
    setRem({ enabled: false, time: '09:00', days: [1, 2, 3, 4, 5] });
    setWeekly(false); setWeeklyEmailEnabled(false);
    toast.success('Notifications reset — your report email was kept');
  };

  return (
    <SettingsSection id="notifications" icon={<Bell className="w-4 h-4" />} open={open} onToggle={onToggle} onReset={reset}>
      <SubHeading>Email</SubHeading>
      <SettingRow id="reportEmail" title="Report email" hint="Where email reports and weekly summaries are sent" inline={false}
        control={
          <div className="space-y-1.5">
            <div className="flex gap-2">
              <input type="email" inputMode="email" autoComplete="email" value={email} placeholder="you@example.com"
                onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === 'Enter' && saveEmail()}
                aria-label="Report email"
                className="flex-1 min-w-0 h-10 bg-foreground/[0.04] border border-border focus:border-primary/50 rounded-xl px-3 text-sm text-foreground placeholder:text-foreground/30 focus:outline-none transition-colors" />
              <button type="button" onClick={saveEmail} disabled={!dirtyEmail}
                className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-40 transition-opacity">
                {dirtyEmail ? 'Save' : <Check className="w-4 h-4" />}
              </button>
            </div>
            {accountEmail && savedEmail && savedEmail !== accountEmail && (
              <p className="text-[11px] text-foreground/45">
                Custom address · sign-in is {accountEmail}.{' '}
                <button type="button" className="font-bold text-primary hover:underline"
                  onClick={() => { setPreferredEmail(accountEmail); setEmail(accountEmail); setSavedEmail(accountEmail); markDirty(); toast.success('Using your sign-in email'); }}>
                  Use sign-in email
                </button>
              </p>
            )}
          </div>
        } />
      <SettingRow id="weeklyEmail" title="Weekly progress email" hint="A weekly summary of your progress, sent to your report email"
        control={<Toggle label="Weekly progress email" checked={weekly} onChange={v => { setWeekly(v); setWeeklyEmailEnabled(v); markDirty(); toast.success(v ? 'Weekly email enabled' : 'Weekly email disabled'); }} />}>
        {weekly && (
          <div className="mt-2.5 space-y-1.5">
            <button type="button" onClick={sendNow} disabled={sending}
              className="w-full h-9 inline-flex items-center justify-center gap-2 rounded-xl bg-primary/10 border border-primary/20 text-primary text-xs font-bold disabled:opacity-50">
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {sending ? 'Sending…' : 'Send a report now'}
            </button>
            <p className="text-[10px] text-foreground/35">Automatic weekly delivery requires a plan upgrade — use "Send a report now" meanwhile.</p>
          </div>
        )}
      </SettingRow>
      <SubHeading>Reminders</SubHeading>
      <SettingRow id="reminder" title="Daily study reminder" hint="A notification on chosen days at a set time"
        control={<Toggle label="Daily study reminder" checked={reminder.enabled} onChange={toggleReminder} />}>
        {reminder.enabled && (
          <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-foreground/60">Time</span>
              <input type="time" value={reminder.time} aria-label="Reminder time" onChange={e => setRem({ ...reminder, time: e.target.value })}
                className="h-9 bg-foreground/[0.04] border border-border rounded-xl px-3 text-sm text-foreground focus:outline-none focus:border-primary/50" />
            </div>
            <div className="flex justify-between gap-1">
              {DAYS.map((d, i) => {
                const on = reminder.days.includes(i);
                return (
                  <button key={i} type="button" aria-pressed={on} aria-label={DAY_NAMES[i]}
                    onClick={() => setRem({ ...reminder, days: on ? reminder.days.filter(x => x !== i) : [...reminder.days, i].sort() })}
                    className={`flex-1 max-w-10 aspect-square rounded-lg text-xs font-bold transition-colors ${on ? 'bg-primary text-primary-foreground' : 'bg-foreground/[0.05] text-foreground/45'}`}>
                    {d}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </SettingRow>
    </SettingsSection>
  );
});

/* ═════════ Gestures & Shortcuts ═════════ */
export const GesturesSection = memo(function GesturesSection({ open, onToggle }: SectionProps) {
  const [haptics, setHaptics] = useState(getHapticsEnabled);
  const apply = (v: boolean) => { setHaptics(v); setHapticsEnabled(v); if (v) navigator.vibrate?.(10); };
  const [barMode, setBarMode] = useState<StatusBarMode>(getStatusBarMode);
  const applyBarMode = (v: StatusBarMode) => { setBarMode(v); setStatusBarMode(v); };
  return (
    <SettingsSection id="gestures" icon={<Hand className="w-4 h-4" />} open={open} onToggle={onToggle}
      onReset={() => { apply(true); applyBarMode('always'); toast.success('Gestures reset to defaults'); }}>
      <SubHeading>Feedback</SubHeading>
      <SettingRow id="haptics" title="Vibration feedback" hint="Subtle vibrations on taps, swipes and actions"
        control={<Toggle label="Vibration feedback" checked={haptics} onChange={v => { apply(v); toast.success(v ? 'Haptics enabled' : 'Haptics disabled'); }} />} />
      <SettingRow id="immersive" title="Hide status bar" hint="Hides the clock, battery and network icons so nothing distracts you (Android app). Swipe down from the top edge to peek."
        control={<Segmented label="Hide status bar" value={barMode} onChange={v => { applyBarMode(v); toast.success(v === 'always' ? 'Status bar hidden everywhere' : v === 'quiz' ? 'Status bar hidden during quizzes only' : 'Status bar stays visible'); }}
          options={[{ value: 'always', label: 'Everywhere' }, { value: 'quiz', label: 'Quiz only' }, { value: 'off', label: 'Never' }]} />} />
      <SubHeading>Shortcuts</SubHeading>
      <div id="setting-gestureGuide" data-setting-id="gestureGuide" className="setting-row py-3 scroll-mt-28 rounded-lg">
        <GestureShortcutsPanel />
      </div>
    </SettingsSection>
  );
});

/* ═════════ Account & Sync ═════════ */
const EMOJIS = ['🧑‍⚕️', '👨‍🏫', '👩‍🏫', '🧠', '📚', '🎓', '🏥', '⚡', '🌟', '🔬', '💡', '🏆', '🩺', '🦁', '🐯', '🦊'];
interface BackupPrefs { autoDriveBackup?: boolean; allowDriveRestore?: boolean; autoCloudBackup: boolean; allowCloudRestore: boolean }
const DEFAULT_BACKUP: BackupPrefs = { autoDriveBackup: true, allowDriveRestore: true, autoCloudBackup: true, allowCloudRestore: true };
const loadBackup = (): BackupPrefs => { try { return { ...DEFAULT_BACKUP, ...JSON.parse(localStorage.getItem('qmp_backup_prefs') || '{}') }; } catch { return DEFAULT_BACKUP; } };

export const AccountSection = memo(function AccountSection({ open, onToggle, markDirty }: SectionProps & { markDirty: Dirty }) {
  // The real account: cloud when this build has a Supabase project, otherwise the one on this device.
  const account = useAccount();
  const cloud = useCloudAuth();
  const { profile, update } = useProfileStore();
  const [name, setName] = useState(profile.displayName);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const [backup, setBackup] = useState<BackupPrefs>(loadBackup);

  const handleAvatarPhotoPick = async (file?: File) => {
    if (!file) return;
    try {
      const url = await fileToSquareAvatarDataUrl(file, 256);
      update({ avatarUrl: url });
      toast.success('Profile photo updated (shown in app & widgets!)');
      markDirty();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not load image');
    }
  };

  const saveName = () => {
    const t = name.trim().slice(0, 24);
    if (!t) { toast.error('Name cannot be empty'); return; }
    update({ displayName: t }); setName(t); markDirty(); toast.success('Display name updated');
  };
  const setPref = (next: BackupPrefs) => { setBackup(next); try { localStorage.setItem('qmp_backup_prefs', JSON.stringify(next)); } catch {} markDirty(); };

  return (
    <SettingsSection id="account" icon={<UserRound className="w-4 h-4" />} open={open} onToggle={onToggle}
      onReset={() => { setPref({ ...DEFAULT_BACKUP }); toast.success('Sync preferences reset — your profile was kept'); }}>
      <SubHeading>Account</SubHeading>
      <SettingRow id="signIn" title="Account"
        hint={account.signedIn
          ? `Signed in as ${account.email}${account.source === 'device' ? ' · on this device' : ''}`
          : 'Guest mode — create an account to protect this device, or sign in to sync'}
        inline={false}
        control={account.signedIn ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-foreground/[0.03] p-2.5">
              <span className="w-9 h-9 rounded-xl bg-primary/15 border border-primary/25 text-primary font-black flex items-center justify-center shrink-0">
                {(account.name || account.email || 'U').slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-black text-foreground truncate">{account.name || 'Quiz Master Scholar'}</span>
                <span className="block text-[11px] text-foreground/50 truncate">{account.email}</span>
              </span>
              <Pill tone="good">{account.source === 'device' ? 'This device' : 'Synced'}</Pill>
            </div>
            {/* The account lives in Settings -> Cloud (name, password, sign out, delete). Never make
                the user hunt for it: jump straight to that section. */}
            <button type="button" onClick={() => triggerOpenSettings('cloud')}
              className="w-full h-9 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-foreground/[0.03] text-foreground/70 text-xs font-bold hover:bg-foreground/[0.06] transition-colors">
              <KeyRound className="w-3.5 h-3.5" /> Manage account · name, password
            </button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button type="button" className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-xl border border-destructive/30 text-destructive text-sm font-bold hover:bg-destructive/10 transition-colors">
                  <LogOut className="w-4 h-4" /> Sign out
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Sign out?</AlertDialogTitle>
                  <AlertDialogDescription>You can sign back in anytime. Nothing on this device is deleted, and your account stays here.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => { clearHistoryCache(); void signOut('local'); toast.success('Signed out'); }} className="bg-destructive hover:bg-destructive/90 text-destructive-foreground">Sign out</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        ) : (
          <button type="button" onClick={() => openSignIn('signin')} className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground text-sm font-bold">
            <LogIn className="w-4 h-4" /> {cloud.deviceEmail ? 'Sign in' : 'Create account or sign in'}
          </button>
        )} />
      <SubHeading>Profile</SubHeading>
      <SettingRow id="displayName" title="Display name" hint="The name shown on your dashboard and reports (max 24 characters)" inline={false}
        control={
          <div className="flex gap-2">
            <input value={name} maxLength={24} placeholder="Your name" aria-label="Display name"
              onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && saveName()}
              className="flex-1 min-w-0 h-10 bg-foreground/[0.04] border border-border focus:border-primary/50 rounded-xl px-3 text-sm text-foreground placeholder:text-foreground/30 focus:outline-none" />
            <button type="button" onClick={saveName} disabled={name.trim() === profile.displayName}
              className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-40">Save</button>
          </div>
        } />
      <SettingRow id="avatar" title="Avatar & Profile Photo" hint="Photo appears on your dashboard & Android main widget" inline={false}
        control={
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-primary/40 bg-foreground/[0.05] flex items-center justify-center shrink-0">
                {profile.avatarUrl
                  ? <img src={profile.avatarUrl} alt="Profile photo" className="w-full h-full object-cover" />
                  : <span className="text-xl leading-none">{profile.avatarEmoji}</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={avatarFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => handleAvatarPhotoPick(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => avatarFileRef.current?.click()}
                  className="h-9 px-3 rounded-xl bg-primary/15 border border-primary/30 text-primary text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {profile.avatarUrl ? 'Change Photo' : 'Upload Photo'}
                </button>
                {profile.avatarUrl && (
                  <button
                    type="button"
                    onClick={() => { update({ avatarUrl: '' }); toast.success('Profile photo removed'); markDirty(); }}
                    className="h-9 px-3 rounded-xl bg-destructive/15 text-destructive text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-8 gap-1.5">
              {EMOJIS.map(e => (
                <button key={e} type="button" aria-pressed={profile.avatarEmoji === e}
                  onClick={() => { update({ avatarEmoji: e }); markDirty(); }}
                  className={`aspect-square text-lg rounded-lg flex items-center justify-center transition-all ${profile.avatarEmoji === e ? 'bg-primary/15 ring-2 ring-primary' : 'bg-foreground/[0.04] hover:bg-foreground/[0.08]'}`}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        } />
      {hasBackend() && (
        <>
          <SubHeading>Cloud sync</SubHeading>
          <SettingRow id="autoCloudBackup" title="Auto cloud backup" hint="Keep your quiz data synced to the cloud automatically"
            control={<Toggle label="Auto cloud backup" checked={backup.autoCloudBackup} onChange={v => setPref({ ...backup, autoCloudBackup: v })} />} />
          <SettingRow id="allowCloudRestore" title="Allow cloud restore" hint="Let this device restore from cloud backups"
            control={<Toggle label="Allow cloud restore" checked={backup.allowCloudRestore} onChange={v => setPref({ ...backup, allowCloudRestore: v })} />} />
        </>
      )}
    </SettingsSection>
  );
});

/* ═════════ Advanced & About ═════════ */
export const AdvancedSection = memo(function AdvancedSection({ open, onToggle }: SectionProps) {
  return (
    <SettingsSection id="advanced" icon={<Settings2 className="w-4 h-4" />} open={open} onToggle={onToggle}>
      <SubHeading>Danger zone</SubHeading>
      <SettingRow id="resetAll" title="Reset all preferences" hint="Reset sort, filter and view choices — your quizzes are kept" inline={false}
        control={
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button type="button" className="w-full h-10 rounded-xl border border-destructive/30 text-destructive text-sm font-bold hover:bg-destructive/10 transition-colors">Reset all preferences</button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reset all preferences?</AlertDialogTitle>
                <AlertDialogDescription>Sort, filter and view choices go back to defaults and the app reloads. Your quiz data is not deleted.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => { clearAllPreferences(); toast.success('Preferences reset — reloading…'); setTimeout(() => window.location.reload(), 800); }}>Reset</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        } />
    </SettingsSection>
  );
});

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDebounce } from 'use-debounce';
import { useAuth } from 'zitejs/auth';
import { Search, X, CornerDownLeft } from 'lucide-react';
import { useCloudSync } from '../../hooks/useCloudSync';
import type { AppTheme, QuizResult } from '../../types/quiz';
import { SettingsQueryContext, Highlight } from './settings/controls';
import { scrollAndHighlightMatches } from '../../utils/domHighlight';
import { searchSettings, SECTION_META, SECTION_ORDER, type SectionId } from './settings/settingsSearch';
import { AppearanceSection, QuizStudySection } from './settings/sectionsA';
import { CloudSection } from './settings/sectionsCloud';
import { AccessibilitySection } from './settings/sectionsAccessibility';
import { UpdatesSection } from './settings/sectionsUpdates';
import { ReportsSection } from './settings/sectionsReports';
import { AutoBackupSection, RemindersSection, DataSection, DeviceSection } from './settings/sectionsPlatform';
import { AISection, LibrarySection, NotificationsSection, GesturesSection, AccountSection, AdvancedSection, IntegrationsSection, type ProfileTabLink } from './settings/sectionsB';

export interface BackupPrefs {
  autoDriveBackup?: boolean;
  allowDriveRestore?: boolean;
  autoCloudBackup: boolean;
  allowCloudRestore: boolean;
}

interface Props {
  theme: AppTheme;
  onThemeChange: (t: AppTheme) => void;
  isLoggedIn?: boolean;
  history?: QuizResult[];
  onCloudDirty?: (category: 'settings' | 'quiz' | 'flashcards' | 'filemanager' | 'library', priority?: 'background' | 'immediate' | 'critical') => void;
  /** Jump to another Profile tab (API keys, templates, trash, downloads) */
  onOpenTab?: (tab: ProfileTabLink) => void;
}

const OPEN_KEY = 'qmp_settings_open';
const EMPTY: QuizResult[] = [];
/** Status-tile / banner keys -> the Settings section that owns them. */
const DEEP_LINKS: Record<string, SectionId> = {
  updates: 'updates', about: 'updates', backup: 'autobackup', autobackup: 'autobackup', data: 'data', notifications: 'notifications', reminders: 'reminders',
  appearance: 'appearance', reports: 'reports', ai: 'ai', account: 'account', device: 'device',
};
type OpenMap = Record<SectionId, boolean>;
type ShelfGroupId = 'account' | 'study' | 'app' | 'data';
interface ShelfMeta { id: string; group: ShelfGroupId; icon: string; title: string; subtitle: string; sections: SectionId[] }

const SHELF_GROUPS: { id: ShelfGroupId; label: string }[] = [
  { id: 'account', label: 'Account' },
  { id: 'study', label: 'Study & Quiz' },
  { id: 'app', label: 'App & Display' },
  { id: 'data', label: 'Data & Support' },
];

const SHELVES: ShelfMeta[] = [
  { id: 'accountShelf', group: 'account', icon: '👤', title: 'Profile & Cloud Sync', subtitle: 'Display name, avatar, sign-in & multi-device sync', sections: ['account', 'cloud'] },
  { id: 'appearanceShelf', group: 'app', icon: '🎨', title: 'Themes, Wallpapers & Speed', subtitle: 'Auto/Light/Dark, 44+ themes, 18 scenic worlds, custom photo, zoom & smoothness', sections: ['appearance', 'accessibility'] },
  { id: 'quizShelf', group: 'study', icon: '🎓', title: 'Quiz, Study Goals & Reports', subtitle: 'Study targets, card layout, exam dates, PDF layout & Downloads', sections: ['quiz', 'reports'] },
  { id: 'toolsShelf', group: 'app', icon: '🔔', title: 'Alerts, AI & Device Tools', subtitle: 'Reminders, haptics, AI keys & templates, widgets & app icon', sections: ['notifications', 'reminders', 'gestures', 'ai', 'integrations', 'device'] },
  { id: 'dataShelf', group: 'data', icon: '💾', title: 'Backups, Library & Updates', subtitle: 'Auto backups, restore, awards, AI notes, trash, updates & reset', sections: ['autobackup', 'library', 'data', 'updates', 'advanced'] },
];

const QUICK_SEARCH_CHIPS = ['Themes', 'Wallpaper', 'Auto mode', 'Custom theme', 'Smoothness', 'Zoom', 'Backup', 'Updates'];

function loadOpen(): OpenMap {
  const base = Object.fromEntries(SECTION_ORDER.map(id => [id, id === 'appearance'])) as OpenMap;
  try { return { ...base, ...JSON.parse(sessionStorage.getItem(OPEN_KEY) || '{}') }; } catch { return base; }
}

export default function SettingsTab({ theme, onThemeChange, isLoggedIn = false, history = EMPTY, onOpenTab }: Props) {
  const { user } = useAuth();
  const cloudSync = useCloudSync(user, !!user);
  const syncRef = useRef(cloudSync.markDirty);
  syncRef.current = cloudSync.markDirty;
  const markDirty = useCallback(() => syncRef.current('settings', 'background'), []);
  const openTabRef = useRef(onOpenTab);
  openTabRef.current = onOpenTab;
  const openTab = useCallback((t: ProfileTabLink) => openTabRef.current?.(t), []);

  const [open, setOpen] = useState<OpenMap>(loadOpen);
  useEffect(() => { try { sessionStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch {} }, [open]);
  const toggle = useCallback((id: SectionId) => setOpen(p => ({ ...p, [id]: !p[id] })), []);

  // ── Search ──
  const [input, setInput] = useState('');
  const [query] = useDebounce(input, 150);
  const q = query.trim();
  const hits = useMemo(() => searchSettings(q), [q]);
  const matchedSections = useMemo(() => new Set(hits.map(h => h.entry.section)), [hits]);
  const inputRef = useRef<HTMLInputElement>(null);
  const searching = q.length > 0;

  const effectiveOpen = useCallback((id: SectionId) => (searching ? matchedSections.has(id) : open[id]), [searching, matchedSections, open]);
  const visible = useCallback((id: SectionId) => !searching || matchedSections.has(id), [searching, matchedSections]);

  const flashTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const goTo = useCallback((id: string, section: SectionId, explicitQuery?: string) => {
    const activeQ = (explicitQuery ?? input).trim();
    // Persist the section as open so it stays open after the search is cleared
    setOpen(p => ({ ...p, [section]: true }));
    setInput('');
    inputRef.current?.blur();
    // Expand section, auto-scroll directly to sub-section & highlight matched words in crisp yellow
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.getElementById(`setting-${id}`);
      if (!el) return;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      el.classList.remove('setting-flash');
      void el.offsetWidth;
      el.classList.add('setting-flash');
      clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => el.classList.remove('setting-flash'), 1800);
      if (activeQ) {
        scrollAndHighlightMatches({ targetSelector: `#setting-${id}`, query: activeQ, expandClosedAccordions: true });
      }
    }));
  }, [input]);

  // Deep links from elsewhere in the app (sign-in prompts, status tiles, global search, update banner) land here and open the right section.
  useEffect(() => {
    const run = () => {
      let jumpRaw: string | null = null;
      try { jumpRaw = sessionStorage.getItem('qm-search-jump'); sessionStorage.removeItem('qm-search-jump'); } catch { /* ignore */ }
      if (jumpRaw) {
        try {
          const parsed = JSON.parse(jumpRaw) as { id?: string; section?: SectionId; query?: string };
          if (parsed.id && parsed.section) {
            goTo(parsed.id, parsed.section, parsed.query || '');
            return;
          }
        } catch { /* ignore */ }
      }
      let wanted: string | null = null;
      try { wanted = sessionStorage.getItem('qm-open-section'); sessionStorage.removeItem('qm-open-section'); } catch { /* ignore */ }
      if (!wanted) return;
      if (wanted === 'cloud') { goTo('cloudAccount', 'cloud'); return; }
      const section = DEEP_LINKS[wanted];
      if (!section) return;
      setOpen(p => ({ ...p, [section]: true }));
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = document.getElementById(`section-${section}`);
        if (!el) return;
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      }));
    };
    run();
    window.addEventListener('qm:open-settings', run);
    return () => window.removeEventListener('qm:open-settings', run);
  }, [goTo]);

  const clear = () => { setInput(''); inputRef.current?.focus(); };
  const sectionProps = (id: SectionId) => ({ open: effectiveOpen(id), onToggle: toggle });

  const renderSection = (id: SectionId) => {
    switch (id) {
      case 'updates': return <UpdatesSection key={id} {...sectionProps(id)} />;
      case 'appearance': return <AppearanceSection key={id} {...sectionProps(id)} theme={theme} onThemeChange={onThemeChange} />;
      case 'accessibility': return <AccessibilitySection key={id} {...sectionProps(id)} />;
      case 'reports': return <ReportsSection key={id} {...sectionProps(id)} />;
      case 'quiz': return <QuizStudySection key={id} {...sectionProps(id)} />;
      case 'ai': return <AISection key={id} {...sectionProps(id)} onOpenTab={openTab} />;
      case 'library': return <LibrarySection key={id} {...sectionProps(id)} onOpenTab={openTab} isLoggedIn={isLoggedIn} history={history} />;
      case 'autobackup': return <AutoBackupSection key={id} {...sectionProps(id)} />;
      case 'data': return <DataSection key={id} {...sectionProps(id)} onOpenTab={openTab} />;
      case 'notifications': return <NotificationsSection key={id} {...sectionProps(id)} markDirty={markDirty} />;
      case 'reminders': return <RemindersSection key={id} {...sectionProps(id)} />;
      case 'integrations': return <IntegrationsSection key={id} {...sectionProps(id)} onOpenTab={openTab} />;
      case 'gestures': return <GesturesSection key={id} {...sectionProps(id)} />;
      case 'cloud': return <CloudSection key={id} {...sectionProps(id)} />;
      case 'account': return <AccountSection key={id} {...sectionProps(id)} markDirty={markDirty} />;
      case 'device': return <DeviceSection key={id} {...sectionProps(id)} />;
      case 'advanced': return <AdvancedSection key={id} {...sectionProps(id)} />;
    }
  };

  return (
    <SettingsQueryContext.Provider value={q}>
      <div className="space-y-4">
        {/* Sticky search */}
        <div className="sticky top-0 z-20 -mx-1 px-1 pt-1 pb-2 bg-background/85 backdrop-blur-md">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground/40 pointer-events-none" />
            <input
              ref={inputRef} type="search" value={input} onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') setInput('');
                if (e.key === 'Enter' && hits[0]) goTo(hits[0].entry.id, hits[0].entry.section);
              }}
              placeholder="Search settings — skin, dark mode, zoom, backup…" aria-label="Search settings"
              autoComplete="off" spellCheck={false}
              className="w-full h-11 pl-10 pr-10 rounded-2xl bg-card border border-border focus:border-primary/50 focus:ring-2 focus:ring-primary/15 text-sm text-foreground placeholder:text-foreground/35 focus:outline-none transition-shadow [&::-webkit-search-cancel-button]:hidden"
            />
            {input && (
              <button type="button" onClick={clear} aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-foreground/45 hover:text-foreground hover:bg-foreground/[0.06]">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {!searching && (
            <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {QUICK_SEARCH_CHIPS.map(term => (
                <button key={term} type="button" onClick={() => { setInput(term); inputRef.current?.focus(); }}
                  className="shrink-0 px-2.5 py-1 rounded-full border border-border/80 bg-card/75 text-[11px] font-bold text-foreground/70 hover:text-primary hover:border-primary/35 active:scale-95 transition">
                  {term}
                </button>
              ))}
            </div>
          )}

          {searching && (
            <div className="mt-2 rounded-2xl border border-border bg-card shadow-lg overflow-hidden" role="listbox" aria-label="Matching settings">
              {hits.length ? (
                <ul className="max-h-72 overflow-y-auto divide-y divide-border/70">
                  {hits.slice(0, 8).map(({ entry }, i) => (
                    <li key={entry.id}>
                      <button type="button" role="option" aria-selected={i === 0} onClick={() => goTo(entry.id, entry.section)}
                        className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06] focus-visible:outline-none">
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-bold text-foreground truncate"><Highlight text={entry.title} /></span>
                          <span className="block text-[11px] text-foreground/45 truncate">{SECTION_META[entry.section].title} · <Highlight text={entry.hint} /></span>
                        </span>
                        {i === 0 && <CornerDownLeft className="w-3.5 h-3.5 text-foreground/30 flex-shrink-0 hidden sm:block" />}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-4 py-6 text-center">
                  <p className="text-sm font-bold text-foreground">No settings match “{q}”</p>
                  <p className="text-[11px] text-foreground/45 mt-1">Try a different word, like “skin”, “dark”, “email” or “vibration”.</p>
                  <button type="button" onClick={clear} className="mt-3 h-8 px-4 rounded-lg bg-foreground/[0.06] text-xs font-bold text-foreground hover:bg-foreground/[0.1]">Clear search</button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Organized Categories & Tree Sub-Categories (RJ Study Tracker shelf hierarchy) */}
        <div className="space-y-5">
          {SHELF_GROUPS.map(group => {
            const groupShelves = SHELVES
              .filter(s => s.group === group.id)
              .map(s => ({ ...s, visibleSections: s.sections.filter(visible) }))
              .filter(s => s.visibleSections.length > 0);
            if (!groupShelves.length) return null;
            return (
              <div key={group.id} role="group" aria-label={group.label} className="space-y-2.5">
                <p className="flex items-center gap-2 px-1 text-[10px] font-black uppercase tracking-[0.2em] text-foreground/50">
                  {group.label}
                  <span className="h-px flex-1 bg-border/60" />
                </p>
                {groupShelves.map(shelf => (
                  <div key={shelf.id} className="rounded-3xl border border-border/80 bg-card/45 p-2.5 sm:p-3 space-y-2.5 shadow-sm">
                    <div className="flex items-center gap-3 px-1.5 pt-0.5">
                      <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary/15 to-primary/5 border border-primary/20 flex items-center justify-center text-xl shrink-0" aria-hidden="true">
                        {shelf.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[14px] font-black tracking-tight text-foreground leading-tight">{shelf.title}</h3>
                        <p className="text-[11px] text-foreground/50 truncate mt-0.5">{shelf.subtitle}</p>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-foreground/55 px-2 py-0.5 rounded-md bg-foreground/[0.06] shrink-0">
                        {shelf.visibleSections.length}
                      </span>
                    </div>
                    <div className="ml-3 pl-3 border-l-2 border-primary/25 space-y-2">
                      {shelf.visibleSections.map(renderSection)}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </SettingsQueryContext.Provider>
  );
}

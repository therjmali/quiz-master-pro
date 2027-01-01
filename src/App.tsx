import UpdateBanner from './components/update/UpdateBanner';
import { QuestionFixProvider, useQuestionFixEngine } from './hooks/useQuestionFix';
import { OPEN_UPDATES_EVENT, hasUpdate, scheduleUpdateCheck, useUpdateState } from './platform/updater';
import { requestOpenSettingsSection } from './components/cloud/CloudGate';
import { initReportNotificationTap, pruneMissingReports } from './platform/reportFiles';
import { nextOpenIndex, prevOpenIndex, canEnterQuestion } from './utils/quizNav';
import type { ClockPolicy } from './utils/quizReconfig';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, lazy, Suspense, startTransition } from 'react';
import { BrowserRouter, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from 'zitejs/auth';
import { Toaster } from '@project/components/ui/sonner';
import { markCreatedQuiz } from './utils/createForm';
import { purgeCompletedDrafts } from './utils/drafts';
import { hasBackend } from './platform/ai/caller';
import { applyHistoryEdit, migrateResultKeys, normalizeQuizTitle, resultKeyOf, syncFolderLinksAfterEdit } from './utils/historyEdit';
import { buildPracticeMistakesPlan, buildSavedQuizStartPlan } from './utils/savedQuizSession';
import type { FileNode } from './utils/fileTree';
import { weightedAveragePct } from './utils/scoring';
import { repairOrphanedEdits } from './utils/historyRepair';
import { withoutHistoryTrash } from './utils/historyTrash';
import { toast } from 'sonner';
import { useShakeDetection } from './hooks/useShakeDetection';
import { useImmersiveApp } from './hooks/useImmersiveApp';
import PullToRefresh from './components/PullToRefresh';
import GestureShortcutsPanel from './components/GestureShortcutsPanel';
import { hapticHeavy, hapticTap } from './utils/haptics';
import { useSwipeNavigation } from './hooks/useSwipeNavigation';
import { useOverlayCount } from './lib/overlayStack';
import { useScreenLocked } from './lib/screenLock';
import { registerBackHandler } from './platform/backButton';
import Navbar from './components/Navbar';
import BottomNav from './components/BottomNav';
import ErrorBoundary from './components/ErrorBoundary';
import OfflineIndicator from './components/OfflineIndicator';
import { FloatingProgressProvider } from './components/FloatingProgressPopup';
import CloudGate from './components/cloud/CloudGate';
import SignInWindow from './components/cloud/SignInWindow';
import ZoomShortcuts from './components/accessibility/ZoomShortcuts';
import { scrollAndHighlightMatches } from './utils/domHighlight';
import { openSignIn } from './platform/cloud/signInWindow';
import { useAccount } from './platform/cloud/useAccount';
import { requestForegroundSync } from './platform/cloud/syncEngine';
import { SOFT_REFRESH_EVENT, noteScreenChanged, takeSavedScroll, useDataEpoch, type SoftRefreshDetail } from './platform/softRefresh';
import { DashboardSkeleton, LibrarySkeleton } from './components/ScreenSkeleton';
import ReportPreviewPage from './components/reports/ReportPreviewPage';
import type { ReportPreviewData } from './components/reports/ReportPreviewPage';

// Retry wrapper for lazy imports — handles stale chunk URLs after deployments
function lazyRetry<T extends { default: React.ComponentType<any> }>(
  importFn: () => Promise<T>,
): React.LazyExoticComponent<T['default']> {
  return lazy(() =>
    importFn().catch(() =>
      // First retry: re-attempt the import (browser may have cached the failure)
      new Promise<T>((resolve) => setTimeout(resolve, 500)).then(() => importFn())
    ).catch(() => {
      // Second retry: force a full page reload to get fresh chunk URLs
      const key = 'chunk_reload';
      const reloaded = sessionStorage.getItem(key);
      if (!reloaded) {
        sessionStorage.setItem(key, '1');
        window.location.reload();
        return new Promise<T>(() => {});
      }
      sessionStorage.removeItem(key);
      // Final fallback: show an error message so the user knows something went wrong
      return { default: (() => {
        return (
          <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
            <p className="text-foreground/70 text-sm">Failed to load this section.</p>
            <button onClick={() => window.location.reload()} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
              Reload Page
            </button>
          </div>
        );
      }) as any } as T;
    })
  );
}

const OnboardingModal = lazyRetry(() => import('./components/onboarding/OnboardingModal'));
const SetupScreen = lazyRetry(() => import('./components/setup/SetupScreen'));
const QuizScreen = lazyRetry(() => import('./components/quiz/QuizScreen'));
const ResultsScreen = lazyRetry(() => import('./components/results/ResultsScreen'));
const SummaryModal = lazyRetry(() => import('./components/SummaryModal'));
const ProgressScreen = lazyRetry(() => import('./components/profile/ProgressScreen'));
const SettingsScreen = lazyRetry(() => import('./components/settings/SettingsScreen'));
const DashboardScreen = lazyRetry(() => import('./components/dashboard/DashboardScreen'));
const LibraryScreen = lazyRetry(() => import('./components/library/LibraryScreen'));
const StatsScreen = lazyRetry(() => import('./components/stats/StatsScreen'));
const FlashcardScreen = lazyRetry(() => import('./components/flashcards/FlashcardScreen'));
const AIChatbot = lazyRetry(() => import('./components/AIChatbot'));
const PracticeDashboardScreen = lazyRetry(() => import('./components/practice/PracticeDashboardScreen'));
const SyncCenter = lazyRetry(() => import('./components/cloud/SyncCenter'));
const NotificationCenter = lazyRetry(() => import('./components/NotificationCenter'));
const AppGlobalSearch = lazyRetry(() => import('./components/shared/AppGlobalSearch'));

// Warm the chunks of frequently-opened screens once the browser is idle, so the
// first visit renders instantly instead of flashing the Suspense skeleton.
// Same specifiers as the lazy() calls above, so the module cache is shared.
const PREFETCH_SCREENS: Array<() => Promise<unknown>> = [
  () => import('./components/library/LibraryScreen'),
  () => import('./components/stats/StatsScreen'),
  () => import('./components/profile/ProgressScreen'),
  () => import('./components/settings/SettingsScreen'),
  () => import('./components/setup/SetupScreen'),
  () => import('./components/results/ResultsScreen'),
  () => import('./components/flashcards/FlashcardScreen'),
];

function prefetchScreensWhenIdle(): () => void {
  let cancelled = false;
  const handles: number[] = [];
  const ric: (cb: () => void) => number =
    (window as any).requestIdleCallback
      ? (cb) => (window as any).requestIdleCallback(cb, { timeout: 4000 })
      : (cb) => window.setTimeout(cb, 1500);
  const cic: (h: number) => void =
    (window as any).cancelIdleCallback ? (h) => (window as any).cancelIdleCallback(h) : (h) => clearTimeout(h);
  // Respect data-saver / very slow connections
  const conn = (navigator as any).connection;
  if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || '')) return () => {};
  // One chunk per idle slot so we never monopolise the main thread
  const next = (i: number) => {
    if (cancelled || i >= PREFETCH_SCREENS.length) return;
    handles.push(ric(() => {
      if (cancelled) return;
      PREFETCH_SCREENS[i]().catch(() => {}).finally(() => next(i + 1));
    }));
  };
  const start = () => next(0);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener('load', start);
    handles.forEach(cic);
  };
}
import {
  QuizQuestion, QuizSettings, QuizResult, Screen,
  AIPrefs, AppTheme, DEFAULT_AI_PREFS,
  RationalePrefs, DEFAULT_RATIONALE_PREFS,
} from './types/quiz';
import { getHistorySync, setHistory as setHistoryStore } from './utils/historyStore';
import { updateQuizMeta } from 'zitejs/api';

// Context
import { QuizProvider, useQuiz } from './contexts/QuizProvider';
import { useProfileStore } from './hooks/useProfileStore';
import { usePersistedState } from './hooks/usePersistedState';
import type { SessionMode } from './components/SessionSelector';
import { filterBySession } from './components/SessionSelector';
import { loadMistakeStore, addMistakesFromResult } from './utils/globalMistakes';

// Hooks
import { useHistorySync } from './hooks/useHistorySync';
import { initLocalStores } from './utils/localStores';
import { applyThemeToDocument, resolveEffectiveDark, rotateThemeOnResume, setColorMode, useAntiGemTheme } from './utils/theme';
import WallpaperBackdrop from './components/theme/WallpaperBackdrop';
import { useCloudSync } from './hooks/useCloudSync';
import { SyncStatus } from './components/Navbar';
import { useTodos } from './hooks/useTodos';
import { updateNativeWidgets, subscribeWidgetActions } from './platform/widgetSync';
import { calculateStreak } from './utils/scoring';
import { getExamDates } from './utils/examDates';
import { examDaysLeft, formatExamDate, pickNextExam } from './utils/widgetLayoutModel';
import { REMINDER_CHANGED_EVENT } from './utils/studyReminders';
import { safeTimeTaken, normalizeTimestampMs } from './utils/statsHelpers';
import { isSameLocalDay } from './utils/dateFormat';
import {
  getDefaultSubjectEmoji,
  prepareWidgetImageDataUrl,
  useSubjectLogos,
  useWidgetConfig,
  useWidgetSubjectIds,
} from './utils/widgetConfig';
import type { SubjectStats } from './components/widgets/WidgetManagerModal';
import { computeSubjectRows } from './utils/subjectStats';
import { matchSubjectName, scopeForSubject, setProgressScope } from './utils/progressScope';

// Navigation config
import {
  SCREEN_PATHS, pathToScreen, SWIPEABLE_SCREENS,
  TAB_LABELS, BG_THEMES,
} from './utils/navigationConfig';

// Navigation stack
import { useNavigationStack } from './hooks/useNavigationStack';

export const DEFAULT_SETTINGS: QuizSettings = {
  difficulty: 'all', mode: 'submit',
  timerMode: 'off', timerEnabled: false,
  timerValue: 30, timerUnit: 'sec',
  totalTimerValue: 30, totalTimerUnit: 'min',
  instantFeedbackDelay: 3,
  marksPerQuestion: 1, negativeMarking: false,
  negativeMarks: 0.25, shuffleQuestions: false, shuffleOptions: true,
  quizTitle: '', passMark: 50, subject: '',
};

// ═══════════════════════════════════════════════════════════════
//  AppScreens — renders all screens, consumes QuizProvider context
// ═══════════════════════════════════════════════════════════════

function AppScreens({
  history, setHistory, syncStatus, historyRef, userRef,
  refreshHistory, saveResult, trashResult, undoLastTrash, markDirty,
  loadingOlder,
  settings, setSettings, currentResult, setCurrentResult,
  theme, setTheme, aiPrefs, setAiPrefs,
  rationalePrefs, setRationalePrefs, dataLoaded, onCloudDirty,
  fetchFullDetail, cacheDetail, invalidateDetail,
}: {
  history: QuizResult[];
  setHistory: React.Dispatch<React.SetStateAction<QuizResult[]>>;
  syncStatus: SyncStatus;
  historyRef: React.MutableRefObject<QuizResult[]>;
  userRef: React.MutableRefObject<any>;
  refreshHistory: () => Promise<void>;
  saveResult: (r: QuizResult) => Promise<string | undefined>;
  trashResult: (id: string) => Promise<void>;
  undoLastTrash: () => void;
  markDirty: () => void;
  loadingOlder: boolean;
  settings: QuizSettings;
  setSettings: React.Dispatch<React.SetStateAction<QuizSettings>>;
  currentResult: QuizResult | null;
  setCurrentResult: React.Dispatch<React.SetStateAction<QuizResult | null>>;
  theme: AppTheme;
  setTheme: React.Dispatch<React.SetStateAction<AppTheme>>;
  aiPrefs: AIPrefs;
  setAiPrefs: React.Dispatch<React.SetStateAction<AIPrefs>>;
  rationalePrefs: RationalePrefs;
  setRationalePrefs: React.Dispatch<React.SetStateAction<RationalePrefs>>;
  dataLoaded: boolean;
  onCloudDirty: (category: 'settings' | 'quiz' | 'flashcards' | 'filemanager' | 'library', priority?: 'background' | 'immediate' | 'critical') => void;
  fetchFullDetail: (id: string) => Promise<QuizResult | null>;
  cacheDetail: (id: string, result: QuizResult) => void;
  invalidateDetail: (id: string) => void;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const screen = useMemo(() => pathToScreen(location.pathname), [location.pathname]);
  const activeScreenRef = useRef(screen);
  useEffect(() => { activeScreenRef.current = screen; }, [screen]);

  const {
    quiz, settingsRef: quizSettingsRef, bgIdx, rationaleCache,
    doFinishQuiz, getAiRationale, handleMoreLikeThis, moreLikeThisLoading,
    startPracticeFromResult,
    saveSignal,
  } = useQuiz();

  const { profile } = useProfileStore();

  // Lifted dashboard state (shared between Navbar and DashboardScreen)
  const [dashSubjectFilter, setDashSubjectFilter] = usePersistedState('dash_subject', 'all');
  const [dashSessionMode, setDashSessionMode] = usePersistedState<SessionMode>('dash_session', 'main');
  const [dashSubjectPopupOpen, setDashSubjectPopupOpen] = useState(false);

  const account = useAccount();
  const authName = account.name || user?.firstName || user?.email?.split('@')[0] || 'Guest';
  const dashDisplayName = profile.displayName || authName;

  const dashSessionHistory = useMemo(() => filterBySession(history, dashSessionMode), [history, dashSessionMode]);

  const dashSubjectOptions = useMemo(() => {
    const map = new Map<string, QuizResult[]>();
    dashSessionHistory.forEach(r => {
      if (r.subject) {
        const list = map.get(r.subject);
        if (list) list.push(r);
        else map.set(r.subject, [r]);
      }
    });
    return Array.from(map.entries())
      .map(([name, quizzes]) => ({ name, count: quizzes.length, avg: weightedAveragePct(quizzes) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [dashSessionHistory]);
  const [resultOrigin, setResultOrigin] = useState<Screen | null>(null);
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const navStack = useNavigationStack();
  /** Sub-state metadata for current screen (e.g. profile tab, library folder) */
  const screenMetaRef = useRef<Record<string, string>>({});
  const [reportPreviewData, setReportPreviewData] = useState<ReportPreviewData | null>(null);
  /** True while the preview is being closed: the route guard must not bounce to the dashboard mid-transition. */
  const previewClosingRef = useRef(false);
  const [chatbotState, setChatbotState] = useState<{ open: boolean; questionContext?: import('./components/AIChatbot').QuestionContext }>({ open: false });
  const [flashcardInitFilter, setFlashcardInitFilter] = useState<'all' | 'known' | 'review' | 'unmarked'>('all');
  const [detailLoading, setDetailLoading] = useState(false);
  const [calendarFocusNonce, setCalendarFocusNonce] = useState(0);
  const [calendarFocusTarget, setCalendarFocusTarget] = useState<{ nonce: number; target: 'calendar' | 'daily-today' } | null>(null);
  const swipeRef = useRef<HTMLDivElement>(null);
  const reportPreviewOriginRef = useRef<Screen>('results');
  const screenRef = useRef<Screen>('dashboard');
  // lets platform code (e.g. the reload after remote data) know when the person is in the middle of a quiz
  useEffect(() => { document.documentElement.dataset.qmpScreen = screen; }, [screen]);
  // Soft refresh (platform/softRefresh.ts): fresh cloud data re-mounts the read-only screens in place. A screen
  // change mounts the next screen fresh anyway, so it also cancels a refresh that was waiting for the person.
  const dataEpoch = useDataEpoch();
  useEffect(() => { noteScreenChanged(); }, [screen]);
  const enterEpochRef = useRef({ screen, epoch: dataEpoch });
  if (enterEpochRef.current.screen !== screen) enterEpochRef.current = { screen, epoch: dataEpoch };
  const enterAnimation = enterEpochRef.current.epoch === dataEpoch;   // no fade-in when only the data refreshed
  useLayoutEffect(() => {
    const y = takeSavedScroll();
    if (y && y > 0) window.scrollTo(0, y);
  }, [dataEpoch]);
  useImmersiveApp(screen === 'quiz'); // distraction-free: status bar hidden on every screen (Settings -> Hide status bar)

  const [showOnboarding, setShowOnboarding] = useState(() => {
    try { return !localStorage.getItem('qmp_onboarding_done'); } catch { return false; }
  });

  // Modals for Cloud Sync, Notifications, and App-Wide Global Search
  const [syncCenterOpen, setSyncCenterOpen] = useState(false);
  const [notifCenterOpen, setNotifCenterOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen(v => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // To-Do / Task Management
  const { todos, addTodo, toggleTodo, deleteTodo, updateTodo } = useTodos();
  const pendingTaskCount = useMemo(() => todos.filter(t => !t.completed).length, [todos]);

  // Overall question stats, total spend time & streak calculation
  const totalQuestionsSolved = useMemo(() => history.reduce((sum, r) => sum + (r.totalQuestions || 0), 0), [history]);
  const streak = useMemo(() => calculateStreak(history.map(r => r.timestamp)), [history]);
  const { todayQuestionCount, todayQuizMinutes, totalQuizMinutes } = useMemo(() => {
    const nowDate = new Date();
    let tQs = 0;
    let tSec = 0;
    let allSec = 0;
    for (const r of history) {
      const sec = safeTimeTaken(r);
      allSec += sec;
      const ms = normalizeTimestampMs(r.timestamp);
      if (ms > 0 && isSameLocalDay(ms, nowDate)) {
        tQs += r.totalQuestions || 0;
        tSec += sec;
      }
    }
    return {
      todayQuestionCount: tQs,
      todayQuizMinutes: tSec > 0 ? Math.max(1, Math.round(tSec / 60)) : 0,
      totalQuizMinutes: allSec > 0 ? Math.max(1, Math.round(allSec / 60)) : 0,
    };
  }, [history]);
  const avgScore = useMemo(() => {
    if (history.length === 0) return 0;
    return Math.round(history.reduce((a, r) => a + (r.percentage || 0), 0) / history.length);
  }, [history]);

  const [widgetConfig] = useWidgetConfig();
  const [subjectLogos] = useSubjectLogos();
  const [widgetSubjectIds] = useWidgetSubjectIds();

  const [examTick, setExamTick] = useState(0);
  useEffect(() => {
    const onRemChange = () => setExamTick(t => t + 1);
    window.addEventListener(REMINDER_CHANGED_EVENT, onRemChange);
    return () => window.removeEventListener(REMINDER_CHANGED_EVENT, onRemChange);
  }, []);

  const subjectStats = useMemo<SubjectStats[]>(() => {
    // same numbers the Progress screen shows for a subject filter (see utils/subjectStats.ts)
    const palette = ['#38BDF8', '#34D399', '#FB7185', '#FBBF24', '#A78BFA', '#F472B6'];
    return computeSubjectRows(history, { timeOf: safeTimeTaken })
      .map((s, idx) => {
        const name = s.name;
        const words = name.split(/[\s/&_-]+/).filter(Boolean);
        const shortName = (words.length > 1 ? words.map(w => w[0]).join('') : name.slice(0, 4)).toUpperCase().slice(0, 5);
        const accuracy = s.accuracy;
        const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const custom = subjectLogos[id] || subjectLogos[name];
        return {
          id,
          name,
          shortName: shortName || 'SUBJ',
          icon: custom?.emoji || getDefaultSubjectEmoji(name),
          logoImage: custom?.image,
          color: palette[idx % palette.length],
          solvedQuestions: s.attempted,
          totalQuestions: s.total,
          totalMinutes: s.seconds > 0 ? Math.max(1, Math.round(s.seconds / 60)) : 0,
          accuracy,
          scorePct: s.scorePct,
          correct: s.correct, wrong: s.wrong, skipped: s.skipped,
          scoreNet: s.net, scoreMax: s.max,
          activeUnitName: s.lastTitle || `${s.total} Qs practiced`,
        };
      });
  }, [history, subjectLogos]);

  const userExams = useMemo(() => { void examTick; return getExamDates(); }, [examTick]);
  // The widget counts down to the nearest exam that is today or later (a finished exam must not stay on the widget)
  const nextExam = useMemo(() => {
    void examTick;
    const e = pickNextExam(getExamDates());
    return e ? { ...e, daysLeft: examDaysLeft(e.date) } : null;
  }, [examTick]);

  // Keep Android Home Screen Widgets synced with live history, profile photo, subject logos & customization
  useEffect(() => {
    let cancelled = false;
    const topSubj = subjectStats[0];
    const dailyTarget = profile.dailyQuestionGoal || 50;
    const examPace = nextExam && nextExam.daysLeft > 0
      ? Math.max(20, Math.round(1500 / nextExam.daysLeft))
      : dailyTarget;

    (async () => {
      const [avatarPhoto, customBgData] = await Promise.all([
        prepareWidgetImageDataUrl(profile.avatarUrl, 96, 0.84),
        widgetConfig.bgMode === 'image' ? prepareWidgetImageDataUrl(widgetConfig.customBgImage, 340, 0.8) : Promise.resolve(undefined),
      ]);

      const chosenSet = new Set(widgetSubjectIds.slice(0, 5));
      const encodedSubjects: import('./platform/widgetSync').ActiveSubjectWidgetData[] = await Promise.all(
        subjectStats.map(async (s, idx) => {
          const shouldEncode = Boolean(s.logoImage && (chosenSet.has(s.id) || (chosenSet.size === 0 && idx < 5)));
          const logoImage = shouldEncode ? await prepareWidgetImageDataUrl(s.logoImage, 80, 0.82) : undefined;
          return {
            id: s.id,
            name: s.name,
            shortName: s.shortName,
            icon: s.icon || getDefaultSubjectEmoji(s.name),
            logoImage,
            iconShape: widgetConfig.subjectLogoShape,
            color: s.color,
            percent: s.scorePct ?? s.accuracy,
            correct: s.correct, wrong: s.wrong, skipped: s.skipped, scoreNet: s.scoreNet, scoreMax: s.scoreMax,
            solvedQuestions: s.solvedQuestions,
            totalQuestions: s.totalQuestions,
            totalMinutes: s.totalMinutes,
            activeUnitName: s.activeUnitName,
          };
        }),
      );

      if (cancelled) return;
      const topEncoded = encodedSubjects[0];

      updateNativeWidgets({
        todayQuestions: todayQuestionCount,
        targetQuestions: dailyTarget,
        streakDays: streak,
        masteryPercent: avgScore,
        todayMinutes: todayQuizMinutes,
        totalMinutes: totalQuizMinutes,
        appTheme: theme === 'dark' ? 'dark' : 'light',
        userProfile: {
          name: profile.displayName || 'Scholar',
          avatarEmoji: profile.avatarEmoji,
          avatarPhoto,
        },
        widgetConfig: {
          ...widgetConfig,
          customBgImage: undefined,
          customBgData,
        },
        subjects: encodedSubjects,
        widgetSubjectIds: widgetSubjectIds.filter(id => encodedSubjects.some(s => s.id === id)).slice(0, 5),
        activeSubject: topEncoded || {
          id: topSubj?.id || 'general',
          name: topSubj?.name || 'Subject Mastery',
          shortName: topSubj?.shortName || 'QUIZ',
          icon: '📚',
          iconShape: widgetConfig.subjectLogoShape,
          percent: avgScore,
          solvedQuestions: todayQuestionCount,
          totalQuestions: dailyTarget,
          totalMinutes: totalQuizMinutes,
          activeUnitName: history.length > 0 ? `${history.length} quizzes completed` : 'Complete a quiz to track subjects',
        },
        examTarget: nextExam
          ? {
              title: nextExam.title || nextExam.label || nextExam.subject,
              date: nextExam.date,
              dateISO: nextExam.date,
              dateLabel: formatExamDate(nextExam.date),
              daysRemaining: nextExam.daysLeft,
              targetPace: nextExam.daysLeft > 0 ? `⚡ Target: ${examPace} Qs / day` : '⚡ Exam Day!',
            }
          : undefined,
      });
    })();

    return () => { cancelled = true; };
  }, [
    history,
    streak,
    todayQuestionCount,
    todayQuizMinutes,
    totalQuizMinutes,
    avgScore,
    profile.dailyQuestionGoal,
    profile.displayName,
    profile.avatarEmoji,
    profile.avatarUrl,
    theme,
    widgetConfig,
    widgetSubjectIds,
    subjectStats,
    nextExam,
  ]);

  useEffect(() => { screenRef.current = screen; }, [screen]);
  useEffect(() => prefetchScreensWhenIdle(), []);

  // ── Browser back button interception with navigation stack ──
  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      e.preventDefault();
      const cur = screenRef.current;

      // Try popping the navigation stack first
      const prev = navStack.pop();
      if (prev) {
        // Restore to exact previous screen + scroll + sub-state
        if (prev.meta) screenMetaRef.current = prev.meta;
        scrollPositionsRef.current[prev.screen] = prev.scrollY;
        if (cur === 'report-preview') { previewClosingRef.current = true; setReportPreviewData(null); }
        if (cur === 'results') setResultOrigin(null);
        navigate(SCREEN_PATHS[prev.screen], { replace: true });
        // Restore scroll after render
        requestAnimationFrame(() => {
          requestAnimationFrame(() => window.scrollTo(0, prev.scrollY));
        });
      } else {
        // Fallback for empty stack
        if (cur === 'summary') {
          navigate(SCREEN_PATHS['quiz'], { replace: true });
        } else if (cur !== 'dashboard') {
          navigate(SCREEN_PATHS['dashboard'], { replace: true });
        }
      }
      // Re-push state for next interception
      window.history.pushState({ intercepted: true }, '');
    };
    window.history.pushState({ intercepted: true }, '');
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [navigate]); // eslint-disable-line
  // Track feature usage for getting-started checklist
  useEffect(() => {
    if (screen === 'flashcards') { try { localStorage.setItem('qmp_used_flashcards', 'true'); } catch {} }
  }, [screen]);

  // Redirect guards
  useEffect(() => {
    const shouldRedirect =
      (screen === 'quiz' && !quiz.quizData.length && !quiz.hasSavedSession) ||
      (screen === 'results' && !currentResult) ||
      (screen === 'summary' && !quiz.quizData.length) ||
      (screen === 'report-preview' && !reportPreviewData && !previewClosingRef.current);
    if (shouldRedirect) {
      startTransition(() => { navigate('/', { replace: true }); });
    }
  }, [screen, quiz.quizData.length, quiz.hasSavedSession, currentResult, reportPreviewData, navigate]);

  // Scroll restoration
  useEffect(() => { restoreScrollPosition(screen); }, [location.pathname]); // eslint-disable-line

  // ── Navigation helpers ──
  const scrollTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Cleanup scroll timers on unmount
  useEffect(() => { return () => { scrollTimersRef.current.forEach(clearTimeout); }; }, []);
  const restoreScrollPosition = useCallback((targetScreen: Screen) => {
    // Clear any pending scroll timers to prevent memory leaks
    scrollTimersRef.current.forEach(clearTimeout);
    scrollTimersRef.current = [];
    const saved = scrollPositionsRef.current[targetScreen];
    const y = (saved != null && saved > 0) ? saved : 0;
    const doScroll = () => { window.scrollTo(0, y); };
    requestAnimationFrame(() => { requestAnimationFrame(doScroll); });
    [80, 200, 400].forEach(ms => {
      scrollTimersRef.current.push(setTimeout(doScroll, ms));
    });
  }, []);
  const goTo = useCallback((target: Screen) => { startTransition(() => { navigate(SCREEN_PATHS[target]); }); }, [navigate]);
  const setScreen = goTo;

  const navigateTo = useCallback((targetScreen: Screen, opts?: { restoreScroll?: boolean }) => {
    const currentScreen = screenRef.current;
    // Capture scroll NOW before any async work
    const currentScrollY = window.scrollY;
    // Push current screen + scroll + sub-state onto stack before leaving
    navStack.push({
      screen: currentScreen,
      scrollY: currentScrollY,
      meta: { ...screenMetaRef.current },
    });
    scrollPositionsRef.current[currentScreen] = currentScrollY;
    startTransition(() => { navigate(SCREEN_PATHS[targetScreen]); });
    if (opts?.restoreScroll !== false) {
      requestAnimationFrame(() => restoreScrollPosition(targetScreen));
    } else {
      scrollTimersRef.current.forEach(clearTimeout);
      scrollTimersRef.current = [];
    }
  }, [navigate, restoreScrollPosition, navStack]);

  const openStatsSection = useCallback((target: 'calendar' | 'daily-today' = 'daily-today') => {
    setCalendarFocusNonce(n => n + 1);
    setCalendarFocusTarget(prev => ({ nonce: (prev?.nonce ?? 0) + 1, target }));
    if (screenRef.current !== 'stats') {
      navigateTo('stats', { restoreScroll: false });
    }
  }, [navigateTo]);

  /** Opens the Settings hub (profile photo, status tiles, update banner); `section` jumps to one group of settings. */
  const openSettings = useCallback((section?: string) => {
    if (screenRef.current !== 'settings') {
      screenMetaRef.current = { ...screenMetaRef.current, settingsView: 'main' };
      navigateTo('settings');
    }
    if (section) requestOpenSettingsSection(section);
  }, [navigateTo]);

  /** Back from a screen that was opened on top of another: restores the previous screen, its scroll and sub-state. */
  const goBackFromScreen = useCallback(() => {
    const prev = navStack.pop();
    if (prev) {
      if (prev.meta) screenMetaRef.current = prev.meta;
      scrollPositionsRef.current[prev.screen] = prev.scrollY;
      navigate(SCREEN_PATHS[prev.screen], { replace: true });
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, prev.scrollY)));
    } else {
      navigate(SCREEN_PATHS['dashboard'], { replace: true });
      requestAnimationFrame(() => window.scrollTo(0, 0));
    }
  }, [navigate, navStack]);

  // In-app updates: quiet check on start-up (installed app), and "open the updates" requests from banners and toasts.
  useEffect(() => { initReportNotificationTap(); pruneMissingReports(); }, []);
  const updateState = useUpdateState();
  const updateAvailable = hasUpdate(updateState);
  useEffect(() => scheduleUpdateCheck(info => {
    toast.info(`Update available · v${info.version}`, {
      id: 'app-update', duration: 12000, description: 'Download and install it without leaving the app.',
      action: { label: 'View', onClick: () => openSettings('updates') },
    });
  }), [openSettings]);
  useEffect(() => {
    const open = () => openSettings('updates');
    window.addEventListener(OPEN_UPDATES_EVENT, open);
    return () => window.removeEventListener(OPEN_UPDATES_EVENT, open);
  }, [openSettings]);

  // Handle Android home-screen widget taps (Today's Practice Stats, Quick Quiz, Subject Mastery, Exam Countdown)
  useEffect(() => {
    return subscribeWidgetActions(({ action, subject }) => {
      if (action === 'open-stats-today' || action === 'open-stats') openStatsSection('daily-today');
      else if (action === 'quick-quiz') navigateTo('practice-dashboard');
      else if (action === 'open-subject') {
        // A Subject Mastery row opens Progress already filtered to that subject (main quizzes, all difficulties, nothing hand-picked),
        // i.e. the same numbers the row showed. The widget sends the subject name it was drawn with.
        const name = matchSubjectName(subject, historyRef.current) ?? (subject || '').trim();
        setProgressScope(scopeForSubject(name));
        try { localStorage.setItem('qmp_pref_profile_session', JSON.stringify('main')); localStorage.setItem('qmp_pref_profile_diff', JSON.stringify('all')); } catch { /* storage unavailable */ }
        window.dispatchEvent(new Event('qmp-progress-reset-extras'));
        navigateTo('profile');
      }
      else if (action === 'open-exam') navigateTo('dashboard');
    });
  }, [navigateTo, openStatsSection, historyRef]);

  /** Load full quiz detail and navigate to results */
  const viewResultWithDetail = useCallback(async (summary: QuizResult, origin?: Screen) => {
    // If currentResult already matches, just navigate
    if (currentResult && ((summary.id && currentResult.id === summary.id) || currentResult.timestamp === summary.timestamp)) {
      if (origin) setResultOrigin(origin);
      navigateTo('results');
      return;
    }
    // If it's a full QuizResult already (has quizData), use directly
    if (summary.quizData?.length) {
      setCurrentResult(summary);
      if (origin) setResultOrigin(origin);
      navigateTo('results');
      return;
    }
    // Offline build (no server): the questions are on this device, filed under the id or the date. Local first, no waiting.
    if (!hasBackend()) {
      setDetailLoading(true);
      try {
        const { getQuizDetailFromIDB } = await import('./hooks/useHistorySync');
        const local = (summary.id ? await getQuizDetailFromIDB(summary.id) : null) || await getQuizDetailFromIDB(String(summary.timestamp));
        if (local && local.quizData?.length) {
          // the Library record is the truth for name, subject, notes and date (they can be edited after the quiz)
          setCurrentResult({ ...local, id: summary.id ?? local.id, timestamp: summary.timestamp, quizTitle: summary.quizTitle ?? local.quizTitle, subject: summary.subject ?? local.subject, notes: summary.notes ?? local.notes });
          if (origin) setResultOrigin(origin);
          navigateTo('results');
          setDetailLoading(false);
          return;
        }
      } catch {}
      setDetailLoading(false);
    }
    // Fetch full detail from server/cache
    if (summary.id) {
      setDetailLoading(true);
      let full = await fetchFullDetail(summary.id);
      if (!full) {
        // Retry once after 1 second
        await new Promise(res => setTimeout(res, 1000));
        full = await fetchFullDetail(summary.id);
      }
      setDetailLoading(false);
      if (full) {
        setCurrentResult(full);
        if (origin) setResultOrigin(origin);
        navigateTo('results');
      } else {
        // Server failed — try IDB fallback by timestamp and cloud id
        try {
          const { getQuizDetailFromIDB } = await import('./hooks/useHistorySync');
          const local = await getQuizDetailFromIDB(String(summary.timestamp))
            || await getQuizDetailFromIDB(summary.id!);
          if (local && local.quizData?.length) {
            setCurrentResult(local);
            if (origin) setResultOrigin(origin);
            navigateTo('results');
            return;
          }
        } catch {}
        toast.error('Could not load quiz details. Please check your connection and try again.');
      }
    } else {
      // No cloud id — try loading full detail from local IDB cache (e.g. guest-mode imported backup)
      setDetailLoading(true);
      try {
        const { getQuizDetailFromIDB } = await import('./hooks/useHistorySync');
        const local = await getQuizDetailFromIDB(String(summary.timestamp));
        if (local && local.quizData?.length) {
          setCurrentResult(local);
          if (origin) setResultOrigin(origin);
          navigateTo('results');
          setDetailLoading(false);
          return;
        }
      } catch {}
      setDetailLoading(false);
      toast.error('Quiz details not available. The full question data may not have been included in the backup.');
    }
  }, [currentResult, fetchFullDetail, navigateTo, setCurrentResult]);

  /** Load full detail for practice */
  const loadDetailForPractice = useCallback(async (summary: QuizResult): Promise<QuizResult | null> => {
    if (summary.quizData?.length) return summary;
    if (summary.id) {
      const serverResult = await fetchFullDetail(summary.id);
      if (serverResult) return serverResult;
    }
    // Try IDB by timestamp for guest/offline data or server failure fallback
    try {
      const { getQuizDetailFromIDB } = await import('./hooks/useHistorySync');
      const local = await getQuizDetailFromIDB(String(summary.timestamp));
      if (local?.quizData?.length) return local;
    } catch {}
    return null;
  }, [fetchFullDetail]);

  // Pull-to-refresh
  const handlePullRefresh = useCallback(async () => {
    if (!userRef.current) return;
    await refreshHistory();
    toast.success('✅ Refreshed!');
  }, [refreshHistory, userRef]);

  // ── Change the settings / mode of the quiz that is running, then carry on (with Undo) ──
  const applyRunningSettings = useCallback((next: QuizSettings, policy: ClockPolicy) => {
    const res = quiz.reconfigureRunning(next, policy);
    setSettings(res.settings);
    const notes = res.notes.length ? res.notes.join(' ') : 'Your answers and position are kept.';
    toast.success('⚙️ Settings updated — quiz continues', {
      description: notes, duration: 6000,
      action: { label: 'Undo', onClick: () => { setSettings(quiz.restoreRunning(res.before)); toast('↩️ Back to the previous settings'); } },
    });
  }, [quiz, setSettings]);

  const handleHistoryChanged = useCallback(async () => {
    if (!userRef.current) return;
    await refreshHistory();
  }, [refreshHistory, userRef]);

  const handleOpenReportPreview = useCallback((data: ReportPreviewData) => {
    reportPreviewOriginRef.current = screenRef.current;
    // Push current screen + full sub-state onto nav stack so back restores everything
    navStack.push({
      screen: screenRef.current,
      scrollY: window.scrollY,
      meta: { ...screenMetaRef.current },
    });
    previewClosingRef.current = false;
    setReportPreviewData(data); setScreen('report-preview');
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }, [setScreen, navStack]);

  const handleCloseReportPreview = useCallback(() => {
    previewClosingRef.current = true;
    setReportPreviewData(null);
    // Pop from nav stack to restore exact previous screen + scroll + sub-state
    const prev = navStack.pop();
    if (prev) {
      if (prev.meta) screenMetaRef.current = prev.meta;
      scrollPositionsRef.current[prev.screen] = prev.scrollY;
      navigate(SCREEN_PATHS[prev.screen], { replace: true });
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, prev.scrollY)));
    } else {
      const origin = reportPreviewOriginRef.current;
      setScreen(origin);
      requestAnimationFrame(() => { restoreScrollPosition(origin); });
    }
  }, [restoreScrollPosition, setScreen, navStack, navigate]);

  // Hardware back: close panels and popups first, then walk the app's own screen stack, then leave the app.
  useEffect(() => {
    return registerBackHandler(() => {
      if (syncCenterOpen) { setSyncCenterOpen(false); return true; }
      if (notifCenterOpen) { setNotifCenterOpen(false); return true; }
      if (chatbotState.open) { setChatbotState({ open: false }); return true; }
      if (screenRef.current === 'report-preview') { handleCloseReportPreview(); return true; }
      if (screenRef.current !== 'dashboard') { goBackFromScreen(); return true; }
      return false;
    });
  }, [syncCenterOpen, notifCenterOpen, chatbotState.open, handleCloseReportPreview, goBackFromScreen]);


  const handleReportHelperChange = useCallback((mode: AIPrefs['reportHelper']) => { setAiPrefs(prev => ({ ...prev, reportHelper: mode })); }, [setAiPrefs]);

  const applyUnifiedQuizEdit = useCallback(
    (key: string, title: string, subject: string, notes?: string, timestamp?: number, toastLabel = 'Updated ✓') => {
      const cleanTitle = normalizeQuizTitle(title);
      const cleanSubject = normalizeQuizTitle(subject);
      const edit = applyHistoryEdit(historyRef.current, key, {
        quizTitle: cleanTitle || undefined,
        subject: cleanSubject || undefined,
        notes,
        timestamp,
      });
      if (!edit) return false;
      const { history: updated, before, after } = edit;
      setHistory(updated);
      // An edit must never park the record in Trash (the store trashes whatever "disappears")
      if (!userRef.current) { try { withoutHistoryTrash(() => setHistoryStore(updated)); } catch {} }
      setCurrentResult(prev => {
        if (!prev) return prev;
        const matches = (before.id && prev.id === before.id) || prev.timestamp === before.timestamp;
        if (!matches) return prev;
        return {
          ...prev,
          ...after,
          quizData: prev.quizData?.length ? prev.quizData : after.quizData,
          userAnswers: prev.userAnswers?.length ? prev.userAnswers : after.userAnswers,
        };
      });
      if (before.id) invalidateDetail(before.id);
      if (after.id && after.id !== before.id) invalidateDetail(after.id);
      // Questions, pin, rating, revision sheet, negative marking, practice attempts, and folder links follow the record
      void migrateResultKeys(before, after);
      syncFolderLinksAfterEdit(before, after);
      if (userRef.current && before.id && hasBackend()) {
        updateQuizMeta({
          id: before.id,
          quizTitle: cleanTitle || undefined,
          subject: cleanSubject || undefined,
          notes: notes !== undefined ? notes : undefined,
          ...(after.timestamp !== before.timestamp ? { localTimestamp: after.timestamp } : {}),
        })
          .then(res => { if (!res.success) toast.error('Cloud update failed'); })
          .catch(() => toast.error('Cloud update failed — change saved locally'));
      }
      markDirty();
      onCloudDirty('quiz', 'immediate');
      onCloudDirty('library', 'immediate');
      toast.success(toastLabel);
      return true;
    },
    [historyRef, setHistory, userRef, setCurrentResult, invalidateDetail, markDirty, onCloudDirty],
  );

  const handleUpdateQuizMeta = useCallback((title: string, subject: string, newTimestamp?: number, notes?: string) => {
    if (!currentResult) return;
    const key = resultKeyOf(currentResult);
    if (applyUnifiedQuizEdit(key, title, subject, notes, newTimestamp, 'Quiz info updated ✓')) return;
    // Fallback when editing a freshly completed result before it enters historyRef
    const cleanTitle = normalizeQuizTitle(title);
    const cleanSubject = normalizeQuizTitle(subject);
    const next: QuizResult = {
      ...currentResult,
      quizTitle: cleanTitle || currentResult.quizTitle,
      subject: cleanSubject || currentResult.subject,
      ...(notes !== undefined ? { notes } : {}),
      ...(newTimestamp && newTimestamp !== currentResult.timestamp ? { timestamp: newTimestamp } : {}),
    };
    setCurrentResult(next);
    void migrateResultKeys(currentResult, next);
    syncFolderLinksAfterEdit(currentResult, next);
    if (userRef.current && currentResult.id && hasBackend()) {
      updateQuizMeta({
        id: currentResult.id,
        quizTitle: cleanTitle || undefined,
        subject: cleanSubject || undefined,
        notes: notes !== undefined ? notes : undefined,
        ...(next.timestamp !== currentResult.timestamp ? { localTimestamp: next.timestamp } : {}),
      }).catch(() => toast.error('Cloud update failed — change saved locally'));
    }
    markDirty();
    onCloudDirty('quiz', 'immediate');
    toast.success('Quiz info updated ✓');
  }, [currentResult, applyUnifiedQuizEdit, setCurrentResult, userRef, markDirty, onCloudDirty]);

  // ── Practice/retry & saved-quiz helpers ──
  const handleRetry = useCallback(() => {
    if (!currentResult) return;
    const { title } = startPracticeFromResult(currentResult, history);
    const nextSettings = { ...quizSettingsRef.current, quizTitle: title, subject: currentResult.subject || '', mockExamMode: false, adaptiveMode: false };
    quizSettingsRef.current = nextSettings;
    setSettings(nextSettings);
    setScreen('quiz');
  }, [currentResult, history, startPracticeFromResult, setScreen, setSettings, quizSettingsRef]);

  const handlePracticeMistakes = useCallback(() => {
    if (!currentResult) return;
    const m = currentResult.quizData.filter((q, i) => currentResult.userAnswers[i] !== null && currentResult.userAnswers[i] !== q.correctAnswer);
    if (!m.length) { toast('No mistakes! Perfect! 🎉'); return; }
    const plan = buildPracticeMistakesPlan(currentResult, history, m, quizSettingsRef.current);
    quizSettingsRef.current = plan.settingsPatch;
    setSettings(plan.settingsPatch);
    quiz.startQuiz(plan.questions, plan.practiceMeta);
    setScreen('quiz');
  }, [currentResult, history, quiz, setScreen, setSettings, quizSettingsRef]);

  const handleRetryAll = useCallback(() => {
    if (!currentResult) return;
    const m = currentResult.quizData.filter((q, i) => currentResult.userAnswers[i] !== q.correctAnswer);
    if (!m.length) { toast('Everything correct! Amazing! 🎉'); return; }
    const { title } = startPracticeFromResult(currentResult, history, m);
    const nextSettings = { ...quizSettingsRef.current, quizTitle: title, subject: currentResult.subject || '', mockExamMode: false, adaptiveMode: false };
    quizSettingsRef.current = nextSettings;
    setSettings(nextSettings);
    setScreen('quiz');
    toast(`🔁 ${title}: ${m.length} question${m.length !== 1 ? 's' : ''}…`);
  }, [currentResult, history, startPracticeFromResult, setScreen, setSettings, quizSettingsRef]);

  const startFromSavedQuiz = useCallback((file: FileNode, opts?: { forceRestart?: boolean }) => {
    const plan = buildSavedQuizStartPlan(file, history, { forceRestart: opts?.forceRestart, currentSettings: quizSettingsRef.current });
    if (plan.kind === 'empty') {
      toast('📄 No questions in this collection');
      return;
    }
    if (plan.kind === 'resume-draft' && plan.draftId) {
      if (quiz.resumeFromDraft(plan.draftId)) {
        setSettings({ ...quizSettingsRef.current });
        setScreen('quiz');
      }
      return;
    }
    quizSettingsRef.current = plan.settingsPatch;
    setSettings(plan.settingsPatch);
    quiz.startQuiz(plan.questions, { sourceFileId: plan.sourceFileId, quizHash: plan.quizHash });
    setScreen('quiz');
  }, [history, quiz, quizSettingsRef, setScreen, setSettings]);

  const startPracticeMistakesFromLibrary = useCallback((qs: QuizQuestion[], source?: QuizResult) => {
    if (!qs.length) { toast('No mistakes to practice!'); return; }
    if (source) {
      const plan = buildPracticeMistakesPlan(source, history, qs, quizSettingsRef.current);
      quizSettingsRef.current = plan.settingsPatch;
      setSettings(plan.settingsPatch);
      quiz.startQuiz(plan.questions, plan.practiceMeta);
      setScreen('quiz');
      return;
    }
    quiz.startQuiz(qs, { attemptType: 'practice' });
    setScreen('quiz');
  }, [history, quiz, quizSettingsRef, setScreen, setSettings]);

  // Popups own the screen while they are open: swipe-navigation and shortcuts stay out of the way.
  const overlayCount = useOverlayCount();
  const screenLocked = useScreenLocked();
  // ── Keyboard ──
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (overlayCount > 0) return;                 // a popup is open: it handles Escape itself
      if (e.key === 'Escape' && screenRef.current === 'report-preview') handleCloseReportPreview();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handleCloseReportPreview, overlayCount]);

  // ── Swipe ──
  const swipeEnabled = SWIPEABLE_SCREENS.includes(screen) && overlayCount === 0 && !screenLocked;
  useSwipeNavigation(swipeRef, {
    onSwipeLeft: useCallback(() => { const idx = SWIPEABLE_SCREENS.indexOf(screenRef.current); if (idx < 0) return; const next = SWIPEABLE_SCREENS[(idx + 1) % SWIPEABLE_SCREENS.length]; hapticTap(); navigateTo(next); toast(`${TAB_LABELS[next]} →`, { duration: 1200 }); }, [navigateTo]),
    onSwipeRight: useCallback(() => { const idx = SWIPEABLE_SCREENS.indexOf(screenRef.current); if (idx < 0) return; const prev = SWIPEABLE_SCREENS[(idx - 1 + SWIPEABLE_SCREENS.length) % SWIPEABLE_SCREENS.length]; hapticTap(); navigateTo(prev); toast(`← ${TAB_LABELS[prev]}`, { duration: 1200 }); }, [navigateTo]),
    enabled: swipeEnabled,
    edgeOnly: true,
    headerZone: 60,
    footerZone: 70,
  });

  // Shake to undo
  useShakeDetection({ onShake: () => { hapticHeavy(); undoLastTrash(); }, enabled: true });

  const bgTheme = screen === 'quiz' && bgIdx > 0 && !document.documentElement.hasAttribute('data-ag-theme')
    ? `bg-gradient-to-br ${BG_THEMES[bgIdx]}`
    : 'bg-background';
  // Correcting a question (answer key, text, options) re-scores every attempt, saved quiz, bookmark and mistake that holds it.
  const fallbackScoring = useCallback(() => ({ negativeMarking: settings.negativeMarking, negativeMarks: settings.negativeMarks, marksPerQuestion: settings.marksPerQuestion }), [settings.negativeMarking, settings.negativeMarks, settings.marksPerQuestion]);
  const fixQuestion = useQuestionFixEngine({
    historyRef, setHistory, currentResult, setCurrentResult, markDirty, cacheDetail, invalidateDetail,
    onCloudDirty: onCloudDirty as (c: 'quiz' | 'library', p?: 'background' | 'immediate' | 'critical') => void, fallbackScoring,
  });

  const showBottomNav = screen !== 'quiz' && screen !== 'summary' && screen !== 'report-preview' && screen !== 'flashcards';

  return (
    <QuestionFixProvider fix={fixQuestion}>
    <div
      ref={swipeRef}
      className={`qmp-app-root ${bgTheme} ${theme === 'dark' ? 'app-dark' : 'app-light'} transition-colors duration-300 overflow-x-hidden`}
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      <Toaster position="top-center" closeButton swipeDirections={['left', 'right']} visibleToasts={1} offset={screen === 'quiz' ? 92 : 96} mobileOffset={screen === 'quiz' ? 90 : 94} />
      <WallpaperBackdrop />
      <OfflineIndicator />
      <CloudGate onSignIn={openSignIn} />
      <SignInWindow />
      <ZoomShortcuts />
      {showOnboarding && screen === 'dashboard' && (
        <Suspense fallback={null}>
          <OnboardingModal onComplete={() => {
            setShowOnboarding(false);
            try { localStorage.setItem('qmp_onboarding_done', 'true'); } catch {}
          }} />
        </Suspense>
      )}
      {chatbotState.open && (
        <Suspense fallback={null}>
          <AIChatbot onClose={() => setChatbotState({ open: false })} questionContext={chatbotState.questionContext} />
        </Suspense>
      )}

      <div
        className={`qmp-shell relative z-10 max-w-full overflow-x-clip ${screen === 'quiz' ? 'qmp-shell-quiz' : ''} ${showBottomNav ? 'qmp-has-nav' : ''}`}
        style={{ touchAction: 'pan-y' }}
      >
        {screen !== 'quiz' && screen !== 'report-preview' && (
          <Navbar
            onHome={() => navigateTo('dashboard')}
            onOpenSettings={() => openSettings()}
            settingsActive={screen === 'settings'}
            updateAvailable={updateAvailable}
            syncStatus={syncStatus}
            quizCount={history.length}
            theme={theme}
            onThemeChange={setTheme}
            onOpenNotifications={() => setNotifCenterOpen(true)}
            unreadNotificationCount={pendingTaskCount}
            onOpenSyncCenter={() => setSyncCenterOpen(true)}
            onOpenSearch={() => setGlobalSearchOpen(true)}
            isDashboard={screen === 'dashboard'}
            profileAvatarEmoji={profile.avatarEmoji}
            profileAvatarUrl={profile.avatarUrl}
            displayName={dashDisplayName}
            subjectOptions={dashSubjectOptions}
            subjectFilter={dashSubjectFilter}
            onSubjectPopupOpen={() => setDashSubjectPopupOpen(true)}
            sessionMode={dashSessionMode}
            onSessionModeChange={setDashSessionMode}
            sessionHistory={history}
            onOpenChatbot={screen === 'dashboard' ? () => startTransition(() => setChatbotState({ open: true })) : undefined}
          />
        )}

        {/* Report Preview: mounted outside the transformed `.animate-screen-enter` wrapper so `position: fixed; inset: 0` anchors to the viewport cleanly on frame 1 */}
        {screen === 'report-preview' && reportPreviewData && (
          <ErrorBoundary screenName="Report Preview" onReset={handleCloseReportPreview}>
            <ReportPreviewPage data={reportPreviewData} onBack={handleCloseReportPreview} />
          </ErrorBoundary>
        )}

        <Suspense fallback={<DashboardSkeleton />}>
        <div key={`${screen}:${dataEpoch}`} className={enterAnimation ? 'animate-screen-enter' : undefined}>


        {/* Dashboard */}
        {screen === 'dashboard' && (
          <ErrorBoundary screenName="Dashboard" onReset={() => navigateTo('dashboard')}>
            <UpdateBanner />
            {!dataLoaded && !history.length ? <DashboardSkeleton /> : (
              <PullToRefresh onRefresh={handlePullRefresh} enabled={!!user}>
                <DashboardScreen
                  history={history} hasSavedSession={quiz.hasSavedSession}
                  onResumeDraft={id => { if (quiz.resumeFromDraft(id)) setScreen('quiz'); }}
                  onResumeSession={() => { quiz.handleResumeSession(); setScreen('quiz'); }}
                  onDiscardSession={quiz.discardSession}
                  onStartCreate={() => navigateTo('setup')}
                  onViewResult={r => viewResultWithDetail(r, 'dashboard')}
                  onDeleteHistory={id => { trashResult(id); onCloudDirty('quiz', 'critical'); }}
                  onOpenProgress={() => navigateTo('profile')}
                  onOpenCalendar={() => openStatsSection('calendar')}
                  onOpenDailyLog={() => openStatsSection('daily-today')}
                  onOpenHistory={() => {
                    try { sessionStorage.setItem('qm-open-lib-tab', 'history'); } catch { /* ignore */ }
                    window.dispatchEvent(new Event('qm:library-jump'));
                    navigateTo('library');
                  }}
                  onLibrary={() => navigateTo('library')}
                  onPractice={qs => { quiz.startQuiz(qs); setScreen('quiz'); }}
                  onFlashcards={(filter?: 'review') => { if (filter) setFlashcardInitFilter(filter); else setFlashcardInitFilter('all'); navigateTo('flashcards'); }}
                  onOpenChatbot={() => startTransition(() => setChatbotState({ open: true }))}
                  onPracticeDashboard={() => navigateTo('practice-dashboard')}
                  loadingOlder={loadingOlder}
                  subjectFilter={dashSubjectFilter}
                  onSubjectFilterChange={setDashSubjectFilter}
                  sessionMode={dashSessionMode}
                  subjectPopupOpen={dashSubjectPopupOpen}
                  onSubjectPopupOpen={() => setDashSubjectPopupOpen(true)}
                  onSubjectPopupClose={() => setDashSubjectPopupOpen(false)}
                />
              </PullToRefresh>
            )}
          </ErrorBoundary>
        )}

        {/* Practice Dashboard */}
        {screen === 'practice-dashboard' && (
          <ErrorBoundary screenName="Practice Dashboard" onReset={() => navigateTo('dashboard')}>
            <PracticeDashboardScreen
              history={history}
              setHistory={setHistory}
              onViewResult={r => viewResultWithDetail(r, 'practice-dashboard')}
              onStartCreate={() => navigateTo('setup')}
              onPractice={qs => { quiz.startQuiz(qs); setScreen('quiz'); }}
              onBack={() => navigateTo('dashboard')}
            />
          </ErrorBoundary>
        )}

        {/* Setup */}
        {screen === 'setup' && (
          <ErrorBoundary screenName="Quiz Setup" onReset={() => navigateTo('dashboard')}>
            <SetupScreen
              settings={settings} onSettingsChange={setSettings}
              onStartQuiz={(qs, folderId) => { if (folderId) quiz.setTargetFolderId(folderId); markCreatedQuiz(qs); quiz.startQuiz(qs); setScreen('quiz'); }}
              history={history} hasSavedSession={quiz.hasSavedSession}
              onResumeSession={() => { quiz.handleResumeSession(); setScreen('quiz'); }}
              onDiscardSession={() => { quiz.discardSession(); }}
              aiPrefs={aiPrefs} onAiPrefsChange={setAiPrefs}
              rationalePrefs={rationalePrefs} onRationalePrefsChange={setRationalePrefs}
              onReportHelperChange={handleReportHelperChange}
              featureVisibility={profile.featureVisibility}
              onOpenTemplates={() => { screenMetaRef.current = { ...screenMetaRef.current, settingsView: 'templates' }; navigateTo('settings'); }}
              onOpenApiKeys={() => { screenMetaRef.current = { ...screenMetaRef.current, settingsView: 'apikeys' }; navigateTo('settings'); }}
            />
          </ErrorBoundary>
        )}

        {/* Library */}
        {screen === 'library' && (
          <ErrorBoundary screenName="Library" onReset={() => navigateTo('dashboard')}>
            {!dataLoaded && !history.length ? <LibrarySkeleton /> : (
              <PullToRefresh onRefresh={handlePullRefresh} enabled={!!user}>
                <LibraryScreen
                  history={history}
                  onViewResult={r => viewResultWithDetail(r, 'library')}
                  onDeleteHistory={id => {
                    // Library and Organizer are independent: deleting a quiz from the Library
                    // never touches Organizer files (and the reverse). The link is read-only.
                    trashResult(id); onCloudDirty('quiz', 'critical');
                  }}
                  onPracticeMistakes={startPracticeMistakesFromLibrary}
                  onStartSavedFile={startFromSavedQuiz}
                  onHistoryChanged={() => { if (userRef.current) handleHistoryChanged(); else { try { setHistory(getHistorySync()); } catch {} } }}
                  onOpenReportPreview={handleOpenReportPreview}
                  onOpenTrash={() => {
                    // Navigate first (it snapshots the Library's meta), then open Settings on its Trash page
                    navigateTo('settings');
                    screenMetaRef.current = { ...screenMetaRef.current, settingsView: 'trash' };
                  }}
                  onLibraryChanged={() => { markDirty(); onCloudDirty('library', 'immediate'); }}
                  onEditQuiz={(id, title, subject, notes, timestamp) => {
                    if (!applyUnifiedQuizEdit(id, title, subject, notes, timestamp, 'Updated ✓')) {
                      toast.error('Quiz not found');
                    }
                  }}
                />
              </PullToRefresh>
            )}
          </ErrorBoundary>
        )}

        {/* Statistics */}
        {screen === 'stats' && (
          <ErrorBoundary screenName="Statistics" onReset={() => navigateTo('dashboard')}>
            <StatsScreen
              history={history}
              onOpenChatbot={() => startTransition(() => setChatbotState({ open: true }))}
              onViewResult={r => viewResultWithDetail(r, 'stats')}
              calendarFocusNonce={calendarFocusNonce}
              focusTarget={calendarFocusTarget}
            />
          </ErrorBoundary>
        )}

        {/* Quiz */}
        {screen === 'quiz' && quiz.quizData.length > 0 && (
          <ErrorBoundary screenName="Quiz" onReset={() => { quiz.handleExitQuiz(); navigateTo('dashboard'); }}>
            <QuizScreen
              quizData={quiz.quizData} currentIndex={quiz.currentIndex}
              userAnswers={quiz.userAnswers} flaggedQuestions={quiz.flaggedQuestions}
              accumulatedTime={quiz.accumulatedTime} timeLeftPerQ={quiz.timeLeftPerQ}
              totalTimeLeft={quiz.totalTimeLeft} forcedNext={quiz.forcedNext}
              settings={settings} rationaleCache={rationaleCache} getAiRationale={getAiRationale}
              onAnswer={(idx, ans) => {
                quiz.setUserAnswers(prev => { const n = [...prev]; n[idx] = ans; return n; });
                if (settings.adaptiveMode && ans !== null) {
                  const isCorrect = ans === quiz.quizData[idx]?.correctAnswer;
                  quiz.setAdaptiveDifficulty(prev => {
                    const recent = [...quiz.userAnswers.slice(Math.max(0, idx - 1), idx), isCorrect ? 'c' : 'w'];
                    const lastTwo = recent.slice(-2);
                    if (lastTwo.length >= 2 && lastTwo.every(r => r === 'c')) return prev === 'easy' ? 'medium' : 'hard';
                    if (lastTwo.length >= 2 && lastTwo.every(r => r === 'w')) return prev === 'hard' ? 'medium' : 'easy';
                    return prev;
                  });
                }
              }}
              onNext={() => {
                quiz.recordCurrentQuestionTime();
                const n = nextOpenIndex(quiz.currentIndex, quiz.forcedNext, quiz.quizData.length);
                if (n >= 0) quiz.setCurrentIndex(n); else setScreen('summary');
              }}
              onPrev={() => {
                const n = prevOpenIndex(quiz.currentIndex, quiz.forcedNext, !settings.mockExamMode);
                if (n < 0) {
                  if (quiz.currentIndex > 0) toast(settings.mockExamMode ? '🔒 Going back is off in Mock Exam mode' : '🔒 Earlier questions are locked — their time was up');
                  return;
                }
                quiz.recordCurrentQuestionTime();
                quiz.setCurrentIndex(n);
              }}
              onJump={idx => {
                if (!canEnterQuestion(idx, quiz.currentIndex, quiz.forcedNext, !!settings.mockExamMode)) {
                  toast.error(quiz.forcedNext[idx] ? `⏱️ Time was up for Q${idx + 1} — it's locked` : 'Going back is off in Mock Exam mode');
                  return;
                }
                quiz.recordCurrentQuestionTime();
                quiz.setCurrentIndex(idx);
              }}
              onFinish={() => setScreen('summary')}
              onSubmitNow={() => doFinishQuiz(true)}
              onTimeExpired={quiz.handleTimeExpired}
              onAdvanceAfterExpiry={(idx) => {
                if (quiz.currentIdxRef.current !== idx) return;
                quiz.recordCurrentQuestionTime();
                const n = nextOpenIndex(idx, quiz.forcedNextRef.current, quiz.quizDataRef.current.length);
                if (n >= 0) quiz.setCurrentIndex(n); else quiz.doFinishQuizRef.current(true);
              }}
              onToggleFlag={quiz.handleToggleFlag}
              onExitQuiz={() => { quiz.handleExitQuiz(); navigateTo('dashboard'); }}
              onRestartQuiz={quiz.restartQuiz}
              isPaused={quiz.isPaused} onPauseChange={quiz.setIsPaused}
              onApplySettings={applyRunningSettings}
              studyStreak={streak}
              confidenceLevels={quiz.confidenceLevels}
              onConfidenceChange={(idx, level) => quiz.setConfidenceLevels(prev => { const n = [...prev]; n[idx] = level; return n; })}
              onEditQuestion={(idx, updated) => {
                quiz.setQuizData(prev => { const n = [...prev]; n[idx] = updated; return n; });
                quiz.setUserAnswers(prev => { const n = [...prev]; n[idx] = null; return n; });
                quiz.setFlaggedQuestions(prev => { const n = [...prev]; n[idx] = false; return n; });
              }}
              adaptiveDifficulty={settings.adaptiveMode ? quiz.adaptiveDifficulty : undefined}
              saveSignal={saveSignal}
            />
          </ErrorBoundary>
        )}

        {/* Summary */}
        {screen === 'summary' && (
          <SummaryModal
            total={quiz.quizData.length}
            attended={quiz.userAnswers.filter(a => a !== null).length}
            onBack={() => setScreen('quiz')}
            onSubmit={() => doFinishQuiz(true)}
          />
        )}

        {/* Results */}
        {screen === 'results' && currentResult && (() => {
          const resultIdx = resultOrigin ? history.findIndex(h => h.timestamp === currentResult.timestamp) : -1;
          const canNav = resultOrigin && resultIdx >= 0;
          return (
            <ErrorBoundary screenName="Results" onReset={() => navigateTo('dashboard')}>
              <ResultsScreen
                result={currentResult} settings={settings} rationaleCache={rationaleCache}
                history={history} rationalePrefs={rationalePrefs}
                onRationalePrefsChange={setRationalePrefs}
                reportHelper={aiPrefs.reportHelper} onReportHelperChange={handleReportHelperChange}
                onHome={() => navigateTo('dashboard')}
                onBackToProfile={resultOrigin ? () => {
                  const origin = resultOrigin;
                  setResultOrigin(null);
                  // Pop nav stack to restore exact previous screen + scroll + sub-state
                  const prev = navStack.pop();
                  if (prev) {
                    if (prev.meta) screenMetaRef.current = prev.meta;
                    scrollPositionsRef.current[prev.screen] = prev.scrollY;
                    navigate(SCREEN_PATHS[prev.screen], { replace: true });
                    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, prev.scrollY)));
                  } else {
                    navigate(SCREEN_PATHS[origin], { replace: true });
                    requestAnimationFrame(() => requestAnimationFrame(() => restoreScrollPosition(origin)));
                  }
                } : undefined}
                onViewResult={r => { viewResultWithDetail(r).then(() => { scrollPositionsRef.current['results'] = 0; window.scrollTo(0, 0); }); }}
                onMoreLikeThis={handleMoreLikeThis} moreLikeThisLoading={moreLikeThisLoading}
                onUpdateMeta={handleUpdateQuizMeta}
                historyIndex={canNav ? resultIdx : undefined} historyTotal={canNav ? history.length : undefined} historyList={canNav ? history : undefined}
                onNavigateResult={canNav ? (dir) => {
                  const newIdx = dir === 'next' ? resultIdx + 1 : resultIdx - 1;
                  if (newIdx >= 0 && newIdx < history.length) { viewResultWithDetail(history[newIdx]).then(() => { scrollPositionsRef.current['results'] = 0; window.scrollTo(0, 0); }); }
                } : undefined}
                onRetry={handleRetry} onNewQuiz={() => setScreen('setup')}
                onPracticeMistakes={handlePracticeMistakes}
                onOpenReportPreview={handleOpenReportPreview}
                onRetryAll={handleRetryAll}
                getAiRationale={getAiRationale}
                onAskAI={(ctx) => startTransition(() => setChatbotState({ open: true, questionContext: ctx }))}
              />
            </ErrorBoundary>
          );
        })()}

        {/* Flashcards */}
        {screen === 'flashcards' && (
          <ErrorBoundary screenName="Flashcards" onReset={() => navigateTo('dashboard')}>
            <FlashcardScreen history={history} onBack={() => navigateTo('dashboard')} initialProgressFilter={flashcardInitFilter} />
          </ErrorBoundary>
        )}

        {/* Progress (route id "profile"): lifetime score, report, overview */}
        {screen === 'profile' && (
          <ErrorBoundary screenName="Progress" onReset={() => navigateTo('dashboard')}>
            <ProgressScreen
              history={history} setHistory={setHistory} rationaleCache={rationaleCache} getAiRationale={getAiRationale}
              isSyncing={syncStatus === 'syncing'}
              onDeleteHistory={id => {
                // Independent from the Organizer - see Library delete handler.
                trashResult(id); onCloudDirty('quiz', 'critical');
              }}
              onPracticeMistakes={qs => { quiz.startQuiz(qs); setScreen('quiz'); }}
              onViewResult={r => viewResultWithDetail(r, 'profile')}
              rationalePrefs={rationalePrefs} onRationalePrefsChange={setRationalePrefs}
              reportHelper={aiPrefs.reportHelper} onReportHelperChange={handleReportHelperChange}
              onOpenReportPreview={handleOpenReportPreview}
              onOpenDailyLog={() => openStatsSection('daily-today')}
              onOpenSettings={openSettings}
              quizSettings={settings}
              onStartPracticeDraft={id => { if (quiz.resumeFromDraft(id)) setScreen('quiz'); }}
            />
          </ErrorBoundary>
        )}

        {/* Settings hub (profile photo, top right) */}
        {screen === 'settings' && (
          <ErrorBoundary screenName="Settings" onReset={() => navigateTo('dashboard')}>
            <SettingsScreen
              history={history} rationaleCache={rationaleCache}
              theme={theme} onThemeChange={setTheme}
              onBack={goBackFromScreen}
              onSignIn={() => openSignIn()}
              onHistoryChanged={handleHistoryChanged}
              initialView={screenMetaRef.current.settingsView}
              onViewChange={v => { screenMetaRef.current = { ...screenMetaRef.current, settingsView: v }; }}
              widgetProps={{
                todayQuestions: todayQuestionCount,
                targetQuestions: profile.dailyQuestionGoal || 50,
                streakDays: streak,
                masteryPercent: avgScore,
                todayMinutes: todayQuizMinutes,
                totalMinutes: totalQuizMinutes,
                subjects: subjectStats,
                exams: userExams,
                onStartSubjectQuiz: () => navigateTo('setup'),
                onStartQuickPractice: () => navigateTo('practice-dashboard'),
                userName: profile.displayName || 'Scholar',
                userAvatarUrl: profile.avatarUrl,
                userAvatarEmoji: profile.avatarEmoji,
                appTheme: theme === 'dark' ? 'dark' : 'light',
              }}
            />
          </ErrorBoundary>
        )}
        </div>
        </Suspense>
      </div>

      {/* GestureShortcutsPanel moved to Settings tab */}
      {showBottomNav && (
        <BottomNav
          screen={screen} resultOrigin={resultOrigin} onHome={() => navigateTo('dashboard')}
          onCreate={() => navigateTo('setup')} onLibrary={() => navigateTo('library')}
          onStats={() => navigateTo('stats')} onProfile={() => navigateTo('profile')}
          quizCount={history.length}
        />
      )}

      {/* Cloud Sync Center Modal */}
      <Suspense fallback={null}>
        <SyncCenter
          open={syncCenterOpen}
          onClose={() => setSyncCenterOpen(false)}
          onTriggerAuth={() => openSignIn()}
        />
      </Suspense>

      {/* Command Center & Smart Alerts */}
      <Suspense fallback={null}>
        <NotificationCenter
          open={notifCenterOpen}
          onClose={() => setNotifCenterOpen(false)}
          todos={todos}
          onAddTodo={addTodo}
          onToggleTodo={toggleTodo}
          onDeleteTodo={deleteTodo}
          onUpdateTodo={updateTodo}
          streakDays={streak}
          todayQuestionsDone={todayQuestionCount}
          targetQuestions={profile.dailyQuestionGoal || 50}
          totalQuestionsSolved={totalQuestionsSolved}
          onNavigate={(target) => {
            setNotifCenterOpen(false);
            if (target === 'practice-dashboard') navigateTo('practice-dashboard');
            else if (target === 'flashcards') navigateTo('flashcards');
            else if (target === 'library') navigateTo('library');
            else if (target === 'stats') navigateTo('stats');
          }}
        />
      </Suspense>

      {/* App-Wide Global Search with Yellow Highlights & Auto-Scroll */}
      <Suspense fallback={null}>
        <AppGlobalSearch
          open={globalSearchOpen}
          onClose={() => setGlobalSearchOpen(false)}
          history={history}
          rationaleCache={rationaleCache}
          onOpenSetting={(id, section, q) => {
            try { sessionStorage.setItem('qm-search-jump', JSON.stringify({ id, section, query: q })); } catch { /* ignore */ }
            openSettings();
            window.setTimeout(() => window.dispatchEvent(new Event('qm:open-settings')), 40);
          }}
          onOpenQuizResult={(r, q) => {
            viewResultWithDetail(r, screen).then(() => {
              scrollAndHighlightMatches({ targetSelector: '[data-review-list], .glass-card, main', query: q, expandClosedAccordions: true });
            });
          }}
          onNavigateScreen={(targetScreen, q, target) => {
            if (target === 'calendar' || target === 'daily-today') {
              openStatsSection(target);
            } else if (target === 'widgets') {
              screenMetaRef.current = { ...screenMetaRef.current, settingsView: 'widgets' };
              navigateTo('settings');
            } else {
              navigateTo(targetScreen);
              if (targetScreen === 'library') {
                window.setTimeout(() => window.dispatchEvent(new Event('qm:library-jump')), 40);
              }
            }
            scrollAndHighlightMatches({ targetSelector: 'main', query: q, expandClosedAccordions: true });
          }}
        />
      </Suspense>

    </div>
    </QuestionFixProvider>
  );
}

// ═══════════════════════════════════════════════════════════════
//  AppContent — manages state & wraps with QuizProvider
// ═══════════════════════════════════════════════════════════════

function AppContent() {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const screen = useMemo(() => pathToScreen(location.pathname), [location.pathname]);
  const activeScreenRef = useRef(screen);
  useEffect(() => { activeScreenRef.current = screen; }, [screen]);

  // ── Core state ──
  const [settings, setSettings] = useState<QuizSettings>(() => {
    try { const saved = localStorage.getItem('qmp_settings'); if (saved) return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) }; } catch {}
    return DEFAULT_SETTINGS;
  });
  const settingsRef = useRef<QuizSettings>(DEFAULT_SETTINGS);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  const [currentResult, setCurrentResult] = useState<QuizResult | null>(null);
  const agTheme = useAntiGemTheme();
  const theme: AppTheme = agTheme.effectiveDark ? 'dark' : 'light';
  const setTheme: React.Dispatch<React.SetStateAction<AppTheme>> = useCallback((next) => {
    const cur = resolveEffectiveDark() ? 'dark' : 'light';
    const val = typeof next === 'function' ? next(cur) : next;
    setColorMode(val);
  }, []);
  const [aiPrefs, setAiPrefs] = useState<AIPrefs>(() => {
    try { return { ...DEFAULT_AI_PREFS, ...JSON.parse(localStorage.getItem('qmp_ai_prefs') || '{}') }; } catch { return DEFAULT_AI_PREFS; }
  });
  const [rationalePrefs, setRationalePrefs] = useState<RationalePrefs>(() => {
    try { return { ...DEFAULT_RATIONALE_PREFS, ...JSON.parse(localStorage.getItem('qmp_rationale_prefs') || '{}') }; } catch { return DEFAULT_RATIONALE_PREFS; }
  });
  const [dataLoaded, setDataLoaded] = useState(false);

  // ── Hydrate IndexedDB-backed stores (history + folder tree) before any screen reads them ──
  const [storesReady, setStoresReady] = useState(false);
  useEffect(() => {
    let alive = true;
    initLocalStores().finally(() => { if (alive) setStoresReady(true); });
    return () => { alive = false; };
  }, []);

  // ── Foreground Lifecycle Sync & Fresh Theme Rotation (App Resume) ──
  useEffect(() => {
    // Coalesced with the engine's own resume handling: one sync per resume, not one per event.
    const triggerForegroundSync = () => {
      requestForegroundSync('app-foreground-resume');
    };

    let backgroundedAt = 0;
    const maybeRotateOnResume = () => {
      const awayMs = backgroundedAt > 0 ? Date.now() - backgroundedAt : 0;
      if (backgroundedAt > 0 && awayMs >= 600) {
        backgroundedAt = 0;
        const cur = activeScreenRef.current;
        const themeSheetOpen = typeof document !== 'undefined' && !!document.querySelector('[data-testid="popup-theme"]');
        if (cur !== 'quiz' && cur !== 'settings' && !themeSheetOpen) {
          rotateThemeOnResume();
        }
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        backgroundedAt = Date.now();
      } else if (document.visibilityState === 'visible') {
        triggerForegroundSync();
        maybeRotateOnResume();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', triggerForegroundSync);

    let removeCapacitorListener: (() => void) | undefined;
    try {
      import('@capacitor/app').then(({ App }) => {
        const listenerPromise = App.addListener('appStateChange', (state) => {
          if (state.isActive) {
            triggerForegroundSync();
            maybeRotateOnResume();
          } else {
            backgroundedAt = Date.now();
          }
        });
        removeCapacitorListener = () => {
          listenerPromise.then(h => h.remove()).catch(() => {});
        };
      }).catch(() => {});
    } catch {}

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', triggerForegroundSync);
      removeCapacitorListener?.();
    };
  }, []);

  // ── History ──
  const historySync = useHistorySync(user, isLoading);
  const cloudSync = useCloudSync(user, !!user && !isLoading);

  // ── Remote data arrived (soft refresh, no reload): re-read the App-level state that mirrors storage ──
  // Without this a stale in-memory copy would later be written back over what the other device saved.
  // Settings are held back while a quiz runs (the quiz keeps its own) and applied when it ends.
  const pendingPrefsRef = useRef(false);
  const rehydratePrefs = useCallback(() => {
    pendingPrefsRef.current = false;
    try {
      const saved = localStorage.getItem('qmp_settings');
      if (saved) setSettings(prev => { const next = { ...DEFAULT_SETTINGS, ...JSON.parse(saved) }; return JSON.stringify(next) === JSON.stringify(prev) ? prev : next; });
    } catch { /* keep the current settings */ }
    try {
      const next = { ...DEFAULT_AI_PREFS, ...JSON.parse(localStorage.getItem('qmp_ai_prefs') || '{}') };
      setAiPrefs(prev => JSON.stringify(next) === JSON.stringify(prev) ? prev : next);
    } catch { /* keep */ }
    try {
      const next = { ...DEFAULT_RATIONALE_PREFS, ...JSON.parse(localStorage.getItem('qmp_rationale_prefs') || '{}') };
      setRationalePrefs(prev => JSON.stringify(next) === JSON.stringify(prev) ? prev : next);
    } catch { /* keep */ }
  }, []);
  const reloadHistoryFromStore = historySync.reloadFromStore;
  useEffect(() => {
    const onSoftRefresh = (event: Event) => {
      const keys = (event as CustomEvent<SoftRefreshDetail>).detail?.keys ?? [];
      if (keys.some(k => k === 'qmp_settings' || k === 'qmp_ai_prefs' || k === 'qmp_rationale_prefs')) {
        if (document.documentElement.dataset.qmpScreen === 'quiz') pendingPrefsRef.current = true;
        else rehydratePrefs();
      }
      if (keys.some(k => k.startsWith('hist:') || k.startsWith('qd:') || k === 'history_trash')) void reloadHistoryFromStore();
    };
    window.addEventListener(SOFT_REFRESH_EVENT, onSoftRefresh);
    return () => window.removeEventListener(SOFT_REFRESH_EVENT, onSoftRefresh);
  }, [rehydratePrefs, reloadHistoryFromStore]);
  useEffect(() => { if (screen !== 'quiz' && pendingPrefsRef.current) rehydratePrefs(); }, [screen, rehydratePrefs]);

  useEffect(() => {
    applyThemeToDocument();
  }, [agTheme.mode, agTheme.lightId, agTheme.darkId, agTheme.wallpaperMode, agTheme.customThemes]);
  useEffect(() => { try { localStorage.setItem('qmp_settings', JSON.stringify(settings)); } catch {} }, [settings]);
  useEffect(() => { try { localStorage.setItem('qmp_ai_prefs', JSON.stringify(aiPrefs)); } catch {} }, [aiPrefs]);
  useEffect(() => { try { localStorage.setItem('qmp_rationale_prefs', JSON.stringify(rationalePrefs)); } catch {} }, [rationalePrefs]);
  useEffect(() => { try { const fs = localStorage.getItem('qmp_font_size'); if (fs) { const map: Record<string, string> = { small: '14px', medium: '16px', large: '18px' }; document.documentElement.style.setProperty('--font-size-base', map[fs] || '16px'); } } catch {} }, []);
  useEffect(() => { historySync.userRef.current = user; }, [user, historySync.userRef]);

  // Mark data loaded
  useEffect(() => {
    if (!isLoading) { const t = setTimeout(() => setDataLoaded(true), 600); return () => clearTimeout(t); }
  }, [isLoading, historySync.history.length]);

  // Seed global mistakes store from existing history (one-time migration)
  useEffect(() => {
    if (!dataLoaded || !historySync.history.length) return;
    const store = loadMistakeStore();
    if (store.entries.length > 0) return; // already seeded
    const seeded = localStorage.getItem('qmp_mistakes_seeded');
    if (seeded) return;
    historySync.history.forEach(r => addMistakesFromResult(r));
    localStorage.setItem('qmp_mistakes_seeded', '1');
  }, [dataLoaded, historySync.history.length]);

  // Drafts of quizzes that are already finished (older versions re-saved them when the app went to the
  // background on the results screen) are removed here, also after drafts arrive from another device.
  useEffect(() => {
    if (!dataLoaded) return;
    const run = () => { try { purgeCompletedDrafts(historySync.history); } catch { /* ignore */ } };
    run();
    window.addEventListener('qm:cloud-data-applied', run);
    return () => window.removeEventListener('qm:cloud-data-applied', run);
  }, [dataLoaded, historySync.history]);

  // Quizzes damaged by the old Library edit (date changed, original parked in Trash, edited copy unopenable) are
  // re-attached to their questions once; see utils/historyRepair.ts.
  useEffect(() => {
    if (!dataLoaded || !historySync.history.length) return;
    let cancelled = false;
    repairOrphanedEdits(historySync.history).then(n => {
      if (!cancelled && n > 0) toast.success(n === 1 ? 'Repaired 1 quiz that would not open' : `Repaired ${n} quizzes that would not open`);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [dataLoaded, historySync.history.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // QuizProvider callbacks
  const handleResultReady = useCallback((result: QuizResult, id?: string) => {
    if (id) setCurrentResult(prev => prev && prev.timestamp === result.timestamp ? { ...result, id } : result);
    else setCurrentResult(result);
    // Critical cloud sync on quiz complete — syncs history to Drive immediately
    cloudSync.markDirty('quiz', 'critical');
  }, [cloudSync]);

  if (!storesReady) return <DashboardSkeleton />;

  return (
    <QuizProvider
      settingsRef={settingsRef}
      aiPrefs={aiPrefs}
      onSaveResult={historySync.saveResult}
      onResultReady={handleResultReady}
      screen={screen}
      onCreateFormReset={() => {
        try { localStorage.removeItem('qmp_input'); } catch {}
      }}
    >
      <AppScreens
        history={historySync.history} setHistory={historySync.setHistory}
        syncStatus={historySync.syncStatus}
        historyRef={historySync.historyRef} userRef={historySync.userRef}
        refreshHistory={historySync.refreshHistory} saveResult={historySync.saveResult}
        trashResult={historySync.trashResult} undoLastTrash={historySync.undoLastTrash}
        markDirty={historySync.markDirty}
        loadingOlder={historySync.loadingOlder}
        settings={settings} setSettings={setSettings}
        currentResult={currentResult} setCurrentResult={setCurrentResult}
        theme={theme} setTheme={setTheme}
        aiPrefs={aiPrefs} setAiPrefs={setAiPrefs}
        rationalePrefs={rationalePrefs} setRationalePrefs={setRationalePrefs}
        dataLoaded={dataLoaded}
        onCloudDirty={cloudSync.markDirty}
        fetchFullDetail={historySync.fetchFullDetail}
        cacheDetail={historySync.cacheDetail}
        invalidateDetail={historySync.invalidateDetail}
      />
    </QuizProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <FloatingProgressProvider>
        <AppContent />
      </FloatingProgressProvider>
    </BrowserRouter>
  );
}

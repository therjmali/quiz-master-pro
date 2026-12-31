import { useState, useMemo, useCallback, useEffect } from 'react';
import { Trophy, Target, Clock, Zap, Flame, BarChart2, Loader2, Filter, Calculator, Cloud, CloudOff, Crosshair, Settings, X, ChevronRight, ListChecks, Share2 } from 'lucide-react';
import ShareToAiSheet, { type ShareToAiPayload } from '../ai/ShareToAiSheet';
import { usePersistedState } from '../../hooks/usePersistedState';
import { loadFileTree, ORGANIZER_CHANGED_EVENT } from '../../utils/fileTree';
import { buildFolderIndex, buildFolderMembership } from '../../utils/quizFolders';
import {
  DEFAULT_SCOPE, activeFilterCount, dateLabel, folderFacts, isScopeActive, practiceScopeWords, resolveScope, scopeParts, SCOPE_SORTS, useProgressScope, NO_FOLDER, type ProgressScope,
} from '../../utils/progressScope';
import { buildPracticePool } from '../../utils/practiceSeries';
import ProgressFilterSheet from './ProgressFilterSheet';
import PracticeSetupSheet from './PracticeSetupSheet';
import { useAccount } from '../../platform/cloud/useAccount';
import { useCloudAuth } from '../../platform/cloud/authStore';
import { useSyncState } from '../../platform/cloud/syncEngine';
import PremiumSpeedometer from '../results/PremiumSpeedometer';
import { QuestionBreakdownStrip, DifficultyDistributionBar } from '../results/ScoreAnalyticsStrip';
import LifetimeNegMarkingPanel from './LifetimeNegMarkingPanel';
import { applyNegativeMarkingToAll, removeNegativeMarkingFromAll, applyNegativeMarkingToFiltered, removeNegativeMarkingFromFiltered, getQuizKey } from '../../utils/negativeMarkingStore';
import { toast } from 'sonner';
import { QuizQuestion, QuizResult, QuizSettings, RationalePrefs, AIMode, ReportOrder } from '../../types/quiz';
import { formatTime, calculateStreak } from '../../utils/scoring';
import { computeRank } from '../../utils/rank';
import { useProfileStore } from '../../hooks/useProfileStore';
import { getActiveMistakes, mistakesToQuizQuestions } from '../../utils/globalMistakes';
import HistoryList from './HistoryList';
import StatusFilterBar, { type BarCounts } from '../shared/StatusFilterBar';
import { useQuestionBookmarks } from '../../hooks/useQuestionBookmarks';
import { useHydratedResults } from '../../hooks/useHydratedResults';
import { useStatusFilter } from '../../hooks/useStatusFilter';
import { flattenAttempts, normalizeFacets, readLegacyFacets, summarizeResults, toCounts, type AttemptItem, type FacetKey } from '../../utils/attemptStats';
import ReportDownloadPanel from '../reports/ReportDownloadPanel';
import { ReportPreviewData } from '../reports/ReportPreviewPage';
import SessionSelector, { SessionMode, filterBySession, getSessionLabel } from '../SessionSelector';

type DiffFilter = 'all' | 'easy' | 'medium' | 'hard';

interface Props {
  history: QuizResult[];
  setHistory?: (h: QuizResult[] | ((prev: QuizResult[]) => QuizResult[])) => void;
  rationaleCache: Record<string, string>;
  getAiRationale: (q: string, ca: string, ua: string | null, s: 'correct' | 'wrong' | 'skipped') => Promise<string>;
  onDeleteHistory: (id: string) => void;
  onPracticeMistakes: (questions: QuizQuestion[]) => void;
  onViewResult: (r: QuizResult) => void;
  isSyncing?: boolean;
  rationalePrefs: RationalePrefs;
  onRationalePrefsChange: (p: RationalePrefs) => void;
  reportHelper: AIMode;
  onReportHelperChange: (m: AIMode) => void;
  onOpenReportPreview?: (data: ReportPreviewData) => void;
  onOpenDailyLog?: () => void;
  /** Opens Settings (optionally at one section, e.g. "updates", "backup", "cloud"). */
  onOpenSettings: (section?: string) => void;
  /** The quiz settings new quizzes use (a practice series is made with them). */
  quizSettings: QuizSettings;
  /** A practice series was saved to Drafts: open this draft (part 1) as the running quiz. */
  onStartPracticeDraft: (draftId: string) => void;
}

/** Compute question-level stats respecting difficulty filter */
function computeFilteredStats(
  quizzes: QuizResult[],
  diffFilter: DiffFilter
) {
  let totalQ = 0, totCorrect = 0, totWrong = 0, totSkipped = 0;
  let totalGain = 0, totalPenalty = 0, totalTime = 0, bestPct = 0;
  let totalMaxScore = 0;
  const diffCounts = { easy: 0, medium: 0, hard: 0 };

  if (diffFilter === 'all') {
    // Fast path — use aggregate quiz-level data
    quizzes.forEach(r => {
      totalQ += r.totalQuestions;
      totalTime += r.timeTaken;
      const rPct = r.maxScore > 0 ? Math.max(0, Math.min(100, Math.round(((r.netScore ?? r.score ?? 0) / r.maxScore) * 100))) : r.percentage;
      if (rPct > bestPct) bestPct = rPct;
      totCorrect += r.correct;
      totWrong += r.wrong;
      totSkipped += r.skipped;
      totalGain += r.gain ?? 0;
      totalPenalty += r.penalty ?? 0;
      totalMaxScore += r.maxScore || r.totalQuestions;
      (r.quizData || []).forEach(q => {
        if (diffCounts[q.difficulty as keyof typeof diffCounts] !== undefined) {
          diffCounts[q.difficulty as keyof typeof diffCounts]++;
        }
      });
    });
  } else {
    // Slow path — filter per-question by difficulty
    quizzes.forEach(r => {
      totalTime += r.timeTaken;
      const marksPerQ = r.maxScore && r.totalQuestions ? r.maxScore / r.totalQuestions : 1;
      const negMarks = r.wrong > 0 && r.penalty > 0 ? r.penalty / r.wrong : 0;

      (r.quizData || []).forEach((q, i) => {
        if (diffCounts[q.difficulty as keyof typeof diffCounts] !== undefined) {
          diffCounts[q.difficulty as keyof typeof diffCounts]++;
        }
        if (q.difficulty !== diffFilter) return;
        totalQ++;
        totalMaxScore += marksPerQ;
        const ua = r.userAnswers[i];
        if (ua === null) {
          totSkipped++;
        } else if (ua === q.correctAnswer) {
          totCorrect++;
          totalGain += marksPerQ;
        } else {
          totWrong++;
          totalPenalty += negMarks;
        }
      });
    });
    totalPenalty = parseFloat(totalPenalty.toFixed(2));
    // Recalculate best percentage per quiz (filtered by difficulty)
    quizzes.forEach(r => {
      let qCorrect = 0, qTotal = 0;
      (r.quizData || []).forEach((q, i) => {
        if (q.difficulty !== diffFilter) return;
        qTotal++;
        if (r.userAnswers[i] === q.correctAnswer) qCorrect++;
      });
      if (qTotal > 0) {
        const pct = Math.round((qCorrect / qTotal) * 100);
        if (pct > bestPct) bestPct = pct;
      }
    });
  }

  const avgAcc = (totCorrect + totWrong) > 0 ? Math.round((totCorrect / (totCorrect + totWrong)) * 100) : 0;
  const netScore = Math.max(0, totalGain - totalPenalty);

  // ── WEIGHTED percentage from raw aggregated totals ──
  // This matches what the Lifetime Negative Marking panel computes,
  // so the speedometer and the neg-marking dashboard always agree.
  const effectiveMax = totalMaxScore > 0 ? totalMaxScore : totalQ;
  const avgPct = effectiveMax > 0 ? Math.max(0, Math.min(100, Math.round((netScore / effectiveMax) * 100))) : 0;
  // Precise version with 2 decimals for the decimal toggle
  const avgPctDecimal = effectiveMax > 0 ? Math.max(0, Math.min(100, Math.round(((netScore / effectiveMax) * 100) * 100) / 100)) : 0;

  return { totalQ, totCorrect, totWrong, totSkipped, totalGain, totalPenalty, totalTime, bestPct, avgAcc, netScore, avgPct, avgPctDecimal, totalMaxScore: effectiveMax, diffCounts };
}

export default function ProgressScreen({
  history, setHistory, rationaleCache, getAiRationale, onDeleteHistory,
  onPracticeMistakes, onViewResult, isSyncing, rationalePrefs,
  onRationalePrefsChange, reportHelper, onReportHelperChange,
  onOpenReportPreview, onOpenDailyLog, onOpenSettings, quizSettings, onStartPracticeDraft,
}: Props) {
  const account = useAccount();
  const cloudAuth = useCloudAuth();
  const syncState = useSyncState();
  // Selected pills (any mix of ✅ ❌ ⏭️ 🔖, empty = All). The single filter of older versions is carried over once.
  const [storedSel, setStoredSel] = usePersistedState<FacetKey[]>('progress_filters_v2', readLegacyFacets('progress_view'));
  const [profileReportOrder, setProfileReportOrder] = usePersistedState<ReportOrder>('profile_report_order', 'attempt');
  const { profile } = useProfileStore();

  // The scope (filters + ticked quizzes) lives in one tiny store so a widget tap can set it before this screen is on screen.
  const [scope, setScope] = useProgressScope();
  const [profileDiffFilter, setProfileDiffFilter] = usePersistedState<DiffFilter>('profile_diff', 'all');
  const [sessionMode, setSessionMode] = usePersistedState<SessionMode>('profile_session', 'main');
  const [showFilters, setShowFilters] = useState(false);
  const [showPractice, setShowPractice] = useState(false);
  const [shareAiOpen, setShareAiOpen] = useState(false);
  const shareAiPayload: ShareToAiPayload = useMemo(() => ({ kind: 'backup', history }), [history]);
  // a widget tap asks for a clean view of one subject: main quizzes, every difficulty
  useEffect(() => {
    const reset = () => { setSessionMode('main'); setProfileDiffFilter('all'); };
    window.addEventListener('qmp-progress-reset-extras', reset);
    return () => window.removeEventListener('qmp-progress-reset-extras', reset);
  }, [setSessionMode, setProfileDiffFilter]);

  const authName = cloudAuth.user?.name || account.name || 'Student';
  const displayName = profile.displayName || authName;

  // session -> filters + ticks. Folder facts come from the Organizer tree (refreshed when the Organizer changes).
  const sessionFiltered = useMemo(() => filterBySession(history, sessionMode), [history, sessionMode]);
  const [orgTick, setOrgTick] = useState(0);
  useEffect(() => {
    const on = () => setOrgTick(t => t + 1);
    window.addEventListener(ORGANIZER_CHANGED_EVENT, on);
    return () => window.removeEventListener(ORGANIZER_CHANGED_EVENT, on);
  }, []);
  const tree = useMemo(() => { void orgTick; try { return loadFileTree(); } catch { return null; } }, [orgTick, history]);
  const membership = useMemo(() => (tree ? buildFolderMembership(tree, sessionFiltered) : []), [tree, sessionFiltered]);
  const folderIndex = useMemo(() => (tree ? buildFolderIndex(tree, sessionFiltered) : new Map()), [tree, sessionFiltered]);
  const facts = useMemo(() => folderFacts(membership), [membership]);
  const folderNames = useMemo(() => new Map(membership.map(f => [f.id, f.name] as const)), [membership]);
  const resolved = useMemo(() => resolveScope(sessionFiltered, scope, facts), [sessionFiltered, scope, facts]);
  const masterFiltered = resolved.scoped;

  // Attempts of the current scope with their questions loaded from this device (never mutated).
  const { results: master, missing: missingDetails, loading: loadingDetails } = useHydratedResults(masterFiltered);

  const [showNegPanel, setShowNegPanel] = useState(false);
  const filteredQuizIds = useMemo(() => masterFiltered.map(r => getQuizKey(r)), [masterFiltered]);
  /** true when the scope leaves some quizzes out (a filter or hand-picked quizzes) */
  const isNarrowed = masterFiltered.length < sessionFiltered.length;

  const scopeOn = isScopeActive(scope);
  const hasActiveFilter = scopeOn || sessionMode !== 'main' || profileDiffFilter !== 'all';
  const masterFilterCount = activeFilterCount(scope) + (resolved.tickedCount > 0 ? 1 : 0) + (sessionMode !== 'main' ? 1 : 0) + (profileDiffFilter !== 'all' ? 1 : 0) + (scope.sort !== 'new' ? 1 : 0);

  const stats = useMemo(() => computeFilteredStats(master, profileDiffFilter), [master, profileDiffFilter]);
  // Streak counts ALL quiz attempts - any daily attempt keeps the streak alive
  const streak = calculateStreak(history.map(r => r.timestamp));
  const rank = computeRank(masterFiltered.length, stats.avgAcc);

  const filterLabel = useMemo(() => {
    const parts: string[] = [];
    if (sessionMode !== 'main') parts.push(getSessionLabel(sessionMode));
    parts.push(...scopeParts(scope, folderNames));
    if (resolved.tickedCount > 0) parts.push(`${resolved.tickedCount} picked`);
    if (profileDiffFilter !== 'all') parts.push(`${profileDiffFilter === 'easy' ? '🟢' : profileDiffFilter === 'medium' ? '🟡' : '🔴'} ${profileDiffFilter}`);
    if (parts.length === 0) return '';
    return `${parts.join(' · ')} (${masterFiltered.length} results)`;
  }, [sessionMode, scope, folderNames, resolved.tickedCount, profileDiffFilter, masterFiltered.length]);

  const handlePracticeMistakes = () => {
    const activeMistakes = getActiveMistakes();
    if (!activeMistakes.length) { toast('No mistakes to practice! Amazing! 🎉'); return; }
    const questions = mistakesToQuizQuestions(activeMistakes.slice(0, 50).sort(() => Math.random() - 0.5));
    onPracticeMistakes(questions);
  };

  const clearAllFilters = () => {
    setSessionMode('main');
    setScope(DEFAULT_SCOPE);
    setProfileDiffFilter('all');
  };

  // ── One master list for everything below: pills, report tiles, breakdown strip and question lists ──
  // `master` = the attempts in the current dashboard scope (session -> subject -> unit), with their questions
  // loaded from this device. It is never changed; the status filter only decides what is shown.
  const summary = useMemo(() => summarizeResults(master, profileDiffFilter), [master, profileDiffFilter]);
  const scopeCounts = useMemo(() => toCounts(summary), [summary]);
  const attemptItems = useMemo(() => flattenAttempts(master, profileDiffFilter), [master, profileDiffFilter]);
  // Bookmarks are per question text, so 🔖 lists each bookmarked question once (its latest attempt in scope).
  const { bookmarkedSet, toggleBookmark } = useQuestionBookmarks();
  const isBookmarked = useCallback((it: AttemptItem) => bookmarkedSet.has(it.q.question), [bookmarkedSet]);
  const { selected, toggle, counts: statusCounts, displayed: displayedItems } = useStatusFilter<AttemptItem>(attemptItems, {
    selected: storedSel, onSelectedChange: setStoredSel, isBookmarked, totals: scopeCounts,
  });
  const bookmarkedItems = useMemo(() => {
    const seen = new Set<string>();
    return attemptItems.filter(it => bookmarkedSet.has(it.q.question) && !seen.has(it.q.question) && (seen.add(it.q.question), true));
  }, [attemptItems, bookmarkedSet]);
  const barCounts = useMemo<BarCounts>(() => ({ ...statusCounts, bookmarked: bookmarkedItems.length }), [statusCounts, bookmarkedItems.length]);
  // with 🔖 on, a question that appears in several attempts is listed once
  const listItems = useMemo(() => {
    if (!selected.includes('bookmarked')) return displayedItems;
    const seen = new Set<string>();
    return displayedItems.filter(it => !seen.has(it.q.question) && (seen.add(it.q.question), true));
  }, [displayedItems, selected]);
  // the number in the heading: the static pill number for one status, the live size otherwise
  const listTotal = selected.length === 0 ? barCounts.all : selected.length === 1 && selected[0] !== 'bookmarked' ? barCounts[selected[0]] : listItems.length;

  // The questions a practice would use: still wrong / skipped in their latest attempt inside this scope.
  const practicePool = useMemo(() => buildPracticePool(attemptItems, ['wrong', 'skipped']), [attemptItems]);
  const practiceWords = useMemo(() => practiceScopeWords(scope, folderNames, resolved.tickedCount), [scope, folderNames, resolved.tickedCount]);

  const cloudChip = account.signedIn
    ? syncState.phase === 'syncing'
      ? { icon: <Loader2 className="w-3 h-3 animate-spin" />, text: 'Syncing', cls: 'border-primary/30 bg-primary/10 text-primary' }
      : syncState.phase === 'error'
        ? { icon: <CloudOff className="w-3 h-3" />, text: 'Sync problem', cls: 'border-destructive/35 bg-destructive/10 text-destructive' }
        : { icon: <Cloud className="w-3 h-3" />, text: 'Cloud synced', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500' }
    : { icon: <CloudOff className="w-3 h-3" />, text: 'Guest · this device', cls: 'border-border bg-foreground/5 text-foreground/50' };

  const heroTiles = [
    { label: 'Quizzes',   value: String(masterFiltered.length), color: 'text-foreground',  Icon: Zap       },
    { label: 'Avg Score', value: profile.showDecimalPct ? `${stats.avgPctDecimal}%` : `${stats.avgPct}%`, color: 'text-primary', Icon: Target },
    { label: 'Best',      value: `${stats.bestPct}%`,           color: 'text-amber-500',   Icon: Trophy    },
    { label: 'Accuracy',  value: `${stats.avgAcc}%`,            color: 'text-emerald-500', Icon: BarChart2 },
    { label: 'Streak',    value: `${streak}d`,                  color: 'text-orange-500',  Icon: Flame     },
    { label: 'Time',      value: formatTime(stats.totalTime),   color: 'text-accent',      Icon: Clock     },
  ];

  return (
    <div className="w-full pb-8 animate-fade-in" data-screen="progress">
      {/* Top bar */}
      <div className="flex items-center justify-between mb-4 px-1 gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-black text-foreground/35 uppercase tracking-[0.12em] mb-0.5">Lifetime</p>
          <h2 className="text-xl font-black text-foreground">Progress</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowFilters(true)}
            aria-haspopup="dialog"
            data-testid="progress-filters-open"
            className={`relative flex items-center gap-1.5 text-[11px] font-bold px-3 py-2 rounded-xl border transition-all active:scale-95 ${
              hasActiveFilter ? 'bg-primary/15 border-primary/30 text-primary' : 'bg-card border-border text-foreground/50 hover:border-foreground/20'
            }`}
          >
            <Filter className="w-3 h-3" />
            <span>Filters</span>
            {masterFilterCount > 0 && (
              <span data-testid="progress-filter-badge" className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-primary text-primary-foreground text-[8px] font-black flex items-center justify-center">{masterFilterCount}</span>
            )}
          </button>
          <SessionSelector history={history} value={sessionMode} onChange={setSessionMode} compact />
        </div>
      </div>

      {/* What the whole screen is built from: one removable chip per active filter, plus the hand-picked quizzes */}
      {hasActiveFilter && (
        <div className="mb-3 flex items-center gap-2 animate-fade-in" data-testid="scope-strip" data-quizzes={masterFiltered.length}>
          <div className="qmp-capsules min-w-0 flex-1">
            {scope.subjects.map(sub => <ScopeChip key={`s-${sub}`} label={`📚 ${sub}`} onRemove={() => setScope(p => ({ ...p, subjects: p.subjects.filter(x => x !== sub), selected: [] }))} />)}
            {scope.folders.map(f => <ScopeChip key={`f-${f}`} label={`📁 ${f === NO_FOLDER ? 'No folder' : folderNames.get(f) ?? 'Folder'}`} onRemove={() => setScope(p => ({ ...p, folders: p.folders.filter(x => x !== f), selected: [] }))} />)}
            {scope.preset !== 'all' && <ScopeChip label={`📅 ${dateLabel(scope)}`} onRemove={() => setScope(p => ({ ...p, preset: 'all', from: '', to: '', selected: [] }))} />}
            {scope.query.trim() && <ScopeChip label={`🔎 ${scope.query.trim().slice(0, 16)}`} onRemove={() => setScope(p => ({ ...p, query: '', selected: [] }))} />}
            {scope.sort !== 'new' && <ScopeChip label={`↕ ${SCOPE_SORTS.find(x => x.v === scope.sort)?.long}`} onRemove={() => setScope(p => ({ ...p, sort: 'new' }))} />}
            {resolved.tickedCount > 0 && <ScopeChip label={`✔ ${resolved.tickedCount} picked`} strong onRemove={() => setScope(p => ({ ...p, selected: [] }))} />}
            {profileDiffFilter !== 'all' && <ScopeChip label={`${profileDiffFilter === 'easy' ? '🟢' : profileDiffFilter === 'medium' ? '🟡' : '🔴'} ${profileDiffFilter}`} onRemove={() => setProfileDiffFilter('all')} />}
            {sessionMode !== 'main' && <ScopeChip label={`🏋️ ${getSessionLabel(sessionMode)}`} onRemove={() => setSessionMode('main')} />}
          </div>
          <button type="button" onClick={clearAllFilters} data-testid="scope-clear" className="shrink-0 text-[10px] font-black uppercase tracking-wider text-destructive/70 active:scale-95" style={{ minHeight: 0, minWidth: 0 }}>Clear</button>
        </div>
      )}

      {showFilters && (
        <ProgressFilterSheet
          history={sessionFiltered} scope={scope} onScopeChange={setScope} membership={membership} folderIndex={folderIndex}
          difficulty={profileDiffFilter} onDifficultyChange={setProfileDiffFilter}
          onOpenQuiz={r => { setShowFilters(false); onViewResult(r); }}
          onClose={() => setShowFilters(false)}
        />
      )}

      {showPractice && (
        <PracticeSetupSheet
          items={attemptItems} scopeWords={practiceWords} scopeLine={practiceWords.join(' · ')} quizSettings={quizSettings}
          onStart={id => { setShowPractice(false); onStartPracticeDraft(id); }}
          onClose={() => setShowPractice(false)}
        />
      )}

      {/* ── Premium status hero ── */}
      <section className="qmp-status-hero glass-card relative overflow-hidden p-4 sm:p-6 mb-4" aria-label="Your status">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/12 via-transparent to-accent/10 pointer-events-none" />
        <div className="absolute -top-10 -right-10 w-44 h-44 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative flex items-center gap-3.5 mb-4">
          <button type="button" onClick={() => onOpenSettings()} aria-label="Open settings and profile"
            className="relative shrink-0 w-16 h-16 sm:w-20 sm:h-20 rounded-3xl overflow-hidden border-2 border-primary/40 shadow-lg shadow-primary/20 bg-gradient-to-br from-primary/60 to-accent/60 active:scale-95 transition-transform">
            {profile.avatarUrl
              ? <img src={profile.avatarUrl} alt="" className="w-full h-full object-cover" />
              : <span className="w-full h-full flex items-center justify-center text-3xl sm:text-4xl">{profile.avatarEmoji}</span>}
          </button>
          <div className="flex-1 min-w-0">
            <h3 className="text-lg sm:text-2xl font-black text-foreground truncate leading-tight">{displayName}</h3>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="bg-gradient-to-r from-primary to-accent text-[10px] uppercase tracking-widest font-bold px-3 py-1 rounded-full text-white">{rank.label}</span>
              <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${streak > 0 ? 'bg-orange-500/20 text-orange-400 border-orange-500/30' : 'bg-foreground/5 text-foreground/30 border-border'}`}>🔥 {streak} day streak</span>
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full border ${cloudChip.cls}`}>{cloudChip.icon}{cloudChip.text}</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShareAiOpen(true)}
              aria-label="Share backup and progress to AI"
              data-testid="progress-share-ai"
              className="inline-flex items-center gap-1.5 h-10 rounded-2xl border border-primary/25 bg-primary/10 hover:bg-primary/15 px-3 text-[11px] font-extrabold text-primary active:scale-95 transition-all cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Share to AI</span>
            </button>
            <button type="button" onClick={() => onOpenSettings()} aria-label="Settings" className="shrink-0 grid place-items-center w-10 h-10 rounded-2xl border border-border bg-card/60 text-foreground/55 active:scale-95 transition-transform hover:text-foreground">
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Next-rank meter */}
        <div className="relative mb-4" data-testid="rank-meter">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-foreground/45 mb-1.5">
            <span>{rank.next ? `Next: ${rank.next.label}` : 'Top rank reached'}</span>
            <span>{Math.round(rank.progress * 100)}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-foreground/10 overflow-hidden" role="progressbar" aria-valuenow={Math.round(rank.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to next rank">
            <div className="h-full rounded-full bg-gradient-to-r from-primary via-primary to-accent transition-[width] duration-500" style={{ width: `${Math.round(rank.progress * 100)}%` }} />
          </div>
          {rank.next && (
            <p className="mt-1.5 text-[11px] text-foreground/45">
              {rank.quizzesLeft > 0 ? `${rank.quizzesLeft} more quiz${rank.quizzesLeft === 1 ? '' : 'zes'}` : 'Quiz target met'}
              {' · '}
              {rank.accuracyLeft > 0 ? `${rank.accuracyLeft}% more accuracy` : `accuracy target (${rank.next.accuracy}%) met`}
            </p>
          )}
        </div>

        <div className="relative grid grid-cols-3 sm:grid-cols-6 gap-2">
          {heroTiles.map(({ label, value, color, Icon }) => {
            const onTap = label === 'Time' ? onOpenDailyLog : undefined;
            const inner = (
              <>
                <Icon className={`w-3.5 h-3.5 ${color} opacity-50`} />
                <div className={`text-base font-black ${color} leading-none`}>{value}</div>
                <div className="text-[8px] text-foreground/35 font-bold tracking-wider leading-tight uppercase">{label}</div>
              </>
            );
            if (onTap) {
              return (
                <button
                  key={label}
                  type="button"
                  onClick={onTap}
                  className="bg-foreground/[0.04] rounded-xl p-3 text-center border border-border flex flex-col items-center gap-1 hover:border-primary/35 active:scale-95 transition-all cursor-pointer"
                >
                  {inner}
                </button>
              );
            }
            return (
              <div key={label} className="bg-foreground/[0.04] rounded-xl p-3 text-center border border-border flex flex-col items-center gap-1">
                {inner}
              </div>
            );
          })}
        </div>

        {hasActiveFilter && (
          <div className="relative flex items-center gap-2 px-3 py-1.5 bg-primary/8 border border-primary/20 rounded-xl mt-3 animate-fade-in">
            <span className="text-[9px]">🔍</span>
            <p className="text-[10px] font-bold text-primary/70 flex-1 truncate">Showing: {filterLabel}</p>
            <button onClick={clearAllFilters} className="text-[9px] font-bold text-destructive/60 hover:text-destructive transition-colors flex-shrink-0">Clear</button>
          </div>
        )}

      </section>

      {/* ── Lifetime Score ── */}
      {masterFiltered.length > 0 && (
        <div className="glass-card p-5 mb-4 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-accent/5 pointer-events-none" />
          <div className="flex items-center justify-between mb-4 relative z-10">
            <div className="flex items-center gap-2">
              <h3 className="text-[10px] font-bold uppercase tracking-widest text-foreground/40">🧮 Lifetime Score</h3>
              {profileDiffFilter !== 'all' && (
                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${
                  profileDiffFilter === 'easy' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' :
                  profileDiffFilter === 'medium' ? 'bg-amber-500/15 text-amber-400 border-amber-500/25' :
                  'bg-red-500/15 text-red-400 border-red-500/25'
                }`}>
                  {profileDiffFilter === 'easy' ? '🟢' : profileDiffFilter === 'medium' ? '🟡' : '🔴'} {profileDiffFilter} only
                </span>
              )}
            </div>
            {statusCounts.all > 0 && (
              <button
                onClick={() => setShowNegPanel(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-[10px] font-black uppercase tracking-wider hover:bg-destructive/15 transition-all active:scale-95"
                title="Negative Marking Simulator"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Negative Marking</span>
                {stats.totalPenalty > 0 && (
                  <span className="text-[9px] font-black bg-red-500/20 text-red-300 px-1.5 py-0.5 rounded-md">-{stats.totalPenalty.toFixed(1)}</span>
                )}
              </button>
            )}
          </div>

          <div className="relative z-10 mb-5">
            <PremiumSpeedometer
              percentage={stats.avgPct}
              precisePct={stats.avgPctDecimal}
              netScore={parseFloat(stats.netScore.toFixed(1))}
              maxScore={stats.totalMaxScore}
              startAnimation={true}
              showDecimal={profile.showDecimalPct}
            />
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-center gap-4 text-xs font-mono bg-foreground/5 px-6 py-4 rounded-2xl border border-border max-w-sm mx-auto">
            <div className="flex flex-col items-center"><span className="text-emerald-500 font-black text-2xl">{stats.totalGain}</span><span className="text-[9px] text-foreground/40 uppercase tracking-widest mt-0.5">Gain</span></div>
            <span className="text-foreground/30 text-xl">−</span>
            <div className="flex flex-col items-center"><span className="text-destructive font-black text-2xl">{stats.totalPenalty % 1 === 0 ? stats.totalPenalty : stats.totalPenalty.toFixed(2)}</span><span className="text-[9px] text-foreground/40 uppercase tracking-widest mt-0.5">Penalty</span></div>
            <span className="text-foreground/30 text-xl">=</span>
            <div className="flex flex-col items-center"><span className="text-primary font-black text-3xl">{stats.netScore % 1 === 0 ? stats.netScore : stats.netScore.toFixed(2)}</span><span className="text-[9px] text-primary/60 uppercase tracking-widest mt-0.5">Net Score</span></div>
          </div>

          {/* Practice: the wrong + skipped questions of THIS scope, cut into equal quizzes */}
          <button type="button" onClick={() => setShowPractice(true)} disabled={practicePool.questions.length === 0}
            data-testid="progress-practice" data-wrong={statusCounts.wrong} data-skipped={statusCounts.skipped} data-pool={practicePool.questions.length}
            className="relative z-10 mt-4 flex w-full items-center gap-3 overflow-hidden rounded-2xl border border-destructive/25 bg-gradient-to-r from-destructive/12 via-amber-500/10 to-transparent px-4 py-3 text-left transition-all active:scale-[0.985] disabled:opacity-50">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-destructive/30 bg-destructive/15 text-destructive"><Crosshair className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">Practice</span>
              <span className="mt-0.5 flex items-center gap-3 text-[15px] font-black tabular-nums text-foreground">
                <span>❌ {statusCounts.wrong}</span><span>⏭️ {statusCounts.skipped}</span>
              </span>
              <span className="mt-0.5 block truncate text-[10.5px] font-semibold text-foreground/50" data-testid="practice-card-line">
                {practicePool.questions.length > 0 ? `${practicePool.questions.length} to fix · tap to split into quizzes`
                  : loadingDetails && statusCounts.wrong + statusCounts.skipped > 0 ? 'Loading the questions…'
                  : statusCounts.wrong + statusCounts.skipped > 0 ? 'Question details are not on this device'
                  : scope.subjects.length || isNarrowed ? 'Nothing to fix in this selection 🎉' : 'Nothing to fix yet 🎉'}
              </span>
            </span>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-foreground text-background"><ChevronRight className="h-4 w-4" aria-hidden /></span>
          </button>
          <button type="button" onClick={handlePracticeMistakes} data-testid="progress-mistake-book" className="relative z-10 mx-auto mt-1.5 flex items-center gap-1 text-[10.5px] font-bold text-foreground/45 active:scale-95" style={{ minHeight: 0 }}>
            <ListChecks className="h-3 w-3" aria-hidden /> Mistake book ({getActiveMistakes().length})
          </button>

          <QuestionBreakdownStrip totalQ={statusCounts.all} correct={statusCounts.correct} wrong={statusCounts.wrong} skipped={statusCounts.skipped} className="relative z-10 mt-4" />
          <DifficultyDistributionBar easy={summary.easy} medium={summary.medium} hard={summary.hard} className="relative z-10 mt-3" />

          <div className="relative z-10 flex items-center justify-center gap-3 mt-3 text-[10px] text-foreground/25 font-bold">
            <span>{masterFiltered.length} quizzes</span><span>·</span><span>{statusCounts.all} questions</span><span>·</span>
            <span>Avg {profile.showDecimalPct ? `${stats.avgPctDecimal}%` : `${stats.avgPct}%`}</span>
          </div>

          {showNegPanel && (
            <LifetimeNegMarkingPanel
              totalCorrect={statusCounts.correct}
              totalWrong={statusCounts.wrong}
              totalSkipped={statusCounts.skipped}
              totalQuestions={statusCounts.all}
              originalGain={stats.totalGain}
              originalPenalty={stats.totalPenalty}
              passMark={50}
              showDecimalPct={profile.showDecimalPct}
              onClose={() => setShowNegPanel(false)}
              filteredQuizIds={isNarrowed ? filteredQuizIds : undefined}
              allQuizIds={filteredQuizIds}
              subjectLabel={isNarrowed ? 'selected' : undefined}
              onApplyAll={(marksPerQ, negMarks) => {
                const updated = isNarrowed
                  ? applyNegativeMarkingToFiltered(filteredQuizIds, marksPerQ, negMarks)
                  : applyNegativeMarkingToAll(marksPerQ, negMarks);
                setHistory?.(updated);
              }}
              onRemoveAll={() => { setHistory?.(removeNegativeMarkingFromAll()); }}
              onRemoveFiltered={(ids) => { setHistory?.(removeNegativeMarkingFromFiltered(ids)); }}
            />
          )}
        </div>
      )}

      {history.length === 0 && !isSyncing && (
        <div className="glass-card p-6 mb-4 text-center">
          <p className="text-3xl mb-2">📈</p>
          <p className="text-sm font-black text-foreground">Your lifetime score appears here</p>
          <p className="text-[12px] text-foreground/50 mt-1">Finish your first quiz and your score, accuracy and report show up on this screen.</p>
        </div>
      )}

      {isSyncing && history.length === 0 && (
        <div className="flex items-center gap-3 px-5 py-3.5 mb-4 rounded-2xl border border-primary/20 bg-primary/5">
          <Loader2 className="w-4 h-4 text-primary animate-spin flex-shrink-0" />
          <div>
            <p className="text-sm font-bold text-foreground/70">Loading your quiz history…</p>
            <p className="text-[10px] text-foreground/35 mt-0.5">Fetching from cloud — just a moment.</p>
          </div>
        </div>
      )}

      {/* ── Report ── */}
      {masterFiltered.length > 0 && (
        <ReportDownloadPanel
          results={master}
          counts={statusCounts}
          rationaleCache={rationaleCache}
          scope="profile"
          reportOrder={profileReportOrder}
          onOrderChange={setProfileReportOrder}
          rationalePrefs={rationalePrefs}
          onRationalePrefsChange={onRationalePrefsChange}
          reportHelper={reportHelper}
          onReportHelperChange={onReportHelperChange}
          onOpenPreviewPage={onOpenReportPreview}
          getAiRationale={getAiRationale}
          controlledSubject={null}
          controlledUnit={null}
          controlledDiffFilter={profileDiffFilter}
          onDiffFilterChange={setProfileDiffFilter}
          // History holds lightweight summaries (empty quizData); the report panel fetches full details on demand.
        />
      )}

      {/* ── Every question of the scope: All | ✅ | ❌ | ⏭️ | 🔖 (same bar as the quiz reports) ── */}
      <StatusFilterBar className="mt-4 mb-3" selected={selected} onToggle={toggle} counts={barCounts} testId="progress-status-filter" ariaLabel="Question filters (select one or more)" />
      {summary.unavailableQuizzes > 0 && (
        <p className="mb-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300" data-testid="details-unavailable-note">
          {summary.unavailableQuizzes} quiz{summary.unavailableQuizzes === 1 ? '' : 'zes'} ({summary.unavailableQuestions} questions) {summary.unavailableQuizzes === 1 ? 'has' : 'have'} no question details on this device. Totals use the saved scores; the lists and reports leave {summary.unavailableQuizzes === 1 ? 'it' : 'them'} out.{missingDetails > 0 && profileDiffFilter !== 'all' ? ' The difficulty filter can not include them.' : ''}
        </p>
      )}

      <div key={selected.join('+') || 'all'} className="animate-tab-content">
        <HistoryList selected={selected} items={listItems} total={listTotal} rationaleCache={rationaleCache}
          getAiRationale={getAiRationale} reportOrder={profileReportOrder}
          rationalePrefs={rationalePrefs} reportHelper={reportHelper}
          bookmarkedSet={bookmarkedSet} onToggleBookmark={toggleBookmark} />
      </div>

      <ShareToAiSheet open={shareAiOpen} onClose={() => setShareAiOpen(false)} payload={shareAiPayload} />
    </div>
  );
}

function ScopeChip({ label, onRemove, strong }: { label: string; onRemove: () => void; strong?: boolean }) {
  return (
    <span className={`qmp-capsule !h-8 gap-1.5 !pl-3 !pr-1.5 !text-[0.72rem] ${strong ? '!border-primary/50 !bg-primary/15 !text-primary' : ''}`} data-testid="scope-chip">
      <span className="max-w-[10rem] truncate">{label}</span>
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="grid h-5 w-5 place-items-center rounded-full bg-foreground/10 text-foreground/60 active:scale-90" style={{ minHeight: 0, minWidth: 0 }}><X className="h-3 w-3" /></button>
    </span>
  );
}

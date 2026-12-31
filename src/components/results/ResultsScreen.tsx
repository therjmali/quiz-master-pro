import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import ResultNavigator from './ResultNavigator';
import { normalizeFacets, readLegacyFacets, toggleFacet, type FacetKey, type StatusFilter } from '../../utils/attemptStats';
import { usePersistedState } from '../../hooks/usePersistedState';
import { Flag, ArrowLeft, Pencil, Check, X, FolderPlus, FileDown, Loader2, ChevronRight, Dumbbell, Bot, ChevronUp } from 'lucide-react';
import ShareToAiSheet, { type ShareToAiPayload } from '../ai/ShareToAiSheet';
import { setGlobalChromeHidden, useGlobalChromeHidden } from '../../platform/scrollChrome';
import { toast } from 'sonner';
import { QuizResult, QuizSettings, ReportOrder, RationalePrefs, AIMode } from '../../types/quiz';
import { getQuizFolders } from '../../utils/quizFolders';
import { ORGANIZER_CHANGED_EVENT } from '../../utils/fileTree';
import { getSubjectColors, getUserSubjects } from '../../utils/subjects';
import { isExactPass } from '../../utils/scoring';
import FolderPickerSheet from '../shared/FolderPickerSheet';
import { buildQuestionDoc, reportFilename, styleFor } from '../../utils/reports/pdf/model';
import { loadReportPrefs } from '../../utils/reports/reportPrefs';
import { announceSaved, exportMarkdownReport, exportReportDoc, friendlyError, openSavedReportToast, shareSavedReportToast } from '../../utils/reports/exportReport';
import { applyNegativeMarking, removeNegativeMarking, getOriginalScore, getQuizKey } from '../../utils/negativeMarkingStore';
import { normalizeQuizTitle } from '../../utils/historyEdit';
import { resolveEditedTimestamp, toLocalDateISO } from '../../utils/dateFormat';
import { DmyDateInput } from '../ui/DmyDateInput';
import { useProfileStore } from '../../hooks/useProfileStore';
import ScoreHero from './ScoreHero';
import ReviewSection from './ReviewSection';
import ResultsCharts from './ResultsCharts';
import QuestionTypeAnalytics from './QuestionTypeAnalytics';
import ReportDownloadPanel from '../reports/ReportDownloadPanel';
import { ReportPreviewData } from '../reports/ReportPreviewPage';
import TimingBreakdown from './TimingBreakdown';
import WeakTopicsSummary from './WeakTopicsSummary';
import DifficultyRating from './DifficultyRating';
import EmailReportButton from './EmailReportButton';
import RevisionSheetModal from './RevisionSheetModal';
import { generateRevisionSheet } from 'zitejs/api';
import { buildRevisionSheetHtml, buildRevisionSheetText } from '../../utils/reports/revisionHtmlBuilder';
import { exportSmartReport, exportTextReport, wrapHtmlForWord } from '../../utils/reports/htmlReportBuilder';
import { getRevisionCache, setRevisionCache } from '../../utils/revisionCache';


/** Staged reveal phases */
type RevealPhase = 'loading' | 'hero' | 'charts' | 'review' | 'complete';

interface Props {
  result: QuizResult;
  settings: QuizSettings;
  rationaleCache: Record<string, string>;
  history: QuizResult[];
  rationalePrefs: RationalePrefs;
  onRationalePrefsChange: (p: RationalePrefs) => void;
  reportHelper: AIMode;
  onReportHelperChange: (m: AIMode) => void;
  onHome: () => void;
  onRetry: () => void;
  onNewQuiz: () => void;
  onPracticeMistakes: () => void;
  onRetryAll: () => void;
  getAiRationale: (q: string, ca: string, ua: string | null, s: 'correct' | 'wrong' | 'skipped') => Promise<string>;
  onBackToProfile?: () => void;
  onViewResult?: (r: QuizResult) => void;
  onMoreLikeThis?: () => void;
  moreLikeThisLoading?: boolean;
  onUpdateMeta?: (title: string, subject: string, timestamp?: number, notes?: string) => void;
  onOpenReportPreview?: (data: ReportPreviewData) => void;
  onAskAI?: (context: { question: string; options: string[]; correctAnswer: string; userAnswer: string | null; rationale?: string; difficulty?: string; questionType?: string }) => void;
  // Swipe navigation between results
  historyIndex?: number;
  historyTotal?: number;
  /** every quiz of the history, for the "Jump to a quiz" popup */
  historyList?: readonly QuizResult[];
  onNavigateResult?: (direction: 'prev' | 'next') => void;
}

let revisionApiMissing = false;

export default function ResultsScreen({
  result: rawResult, settings, rationaleCache, history,
  rationalePrefs, onRationalePrefsChange, reportHelper, onReportHelperChange,
  onHome, onRetry, onNewQuiz, onPracticeMistakes, onRetryAll, getAiRationale,
  onBackToProfile, onViewResult, onMoreLikeThis, moreLikeThisLoading, onUpdateMeta, onOpenReportPreview, onAskAI,
  historyIndex, historyTotal, historyList, onNavigateResult,
}: Props) {
  const { profile } = useProfileStore();
  // ── Negative marking local override — keeps UI in sync after apply/remove ──
  const [nmOverride, setNmOverride] = useState<Partial<QuizResult> | null>(null);
  const result = useMemo(() => nmOverride ? { ...rawResult, ...nmOverride } as QuizResult : rawResult, [rawResult, nmOverride]);
  // Reset override when navigating to a different result
  const resultKey0 = rawResult.id || String(rawResult.timestamp);
  useEffect(() => { setNmOverride(null); }, [resultKey0]);

  // ✅ ❌ ⏭️ 🔖 pills that are on (empty = All). The single filter of older versions is carried over once.
  const [reviewSel, setReviewSel] = usePersistedState<FacetKey[]>('results_review_filters_v2', readLegacyFacets('results_review_filter'));
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [orgTick, setOrgTick] = useState(0);
  useEffect(() => {
    const bump = () => setOrgTick(t => t + 1);
    window.addEventListener(ORGANIZER_CHANGED_EVENT, bump);
    return () => window.removeEventListener(ORGANIZER_CHANGED_EVENT, bump);
  }, []);
  const resultFolders = useMemo(() => { void orgTick; return getQuizFolders(result, undefined, history); }, [result, history, orgTick]);
  const [editingMeta, setEditingMeta] = useState(false);
  const [editTitle, setEditTitle] = useState(result.quizTitle || '');
  const [editSubject, setEditSubject] = useState(result.subject || '');
  const [editNotes, setEditNotes] = useState(result.notes || '');
  const [editDate, setEditDate] = useState(() => toLocalDateISO(result.timestamp));
  const [editTime, setEditTime] = useState(() => {
    const d = new Date(result.timestamp);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [pdfLoading, setPdfLoading] = useState(false);
  const [showRevisionSheet, setShowRevisionSheet] = useState(false);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [shareAiOpen, setShareAiOpen] = useState(false);
  const [scrolledPastHero, setScrolledPastHero] = useState(false);
  const chromeHidden = useGlobalChromeHidden();

  const shareAiPayload: ShareToAiPayload = useMemo(() => ({
    kind: 'custom_quiz',
    title: result.quizTitle || 'Completed Quiz',
    subject: result.subject,
    questions: result.quizData,
    userAnswers: result.userAnswers,
    scoreResult: result,
    notes: result.notes,
    defaultIncludeAnswers: true,
    sourceLabel: 'Quiz Complete Dashboard',
  }), [result]);

  useEffect(() => {
    const onScroll = () => setScrolledPastHero(window.scrollY > 320);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Swipe navigation between results — with velocity & diagonal rejection
  const swipeStartX = useRef<number | null>(null);
  const swipeStartY = useRef<number | null>(null);
  const swipeStartTime = useRef<number>(0);
  const swipeContainerRef = useRef<HTMLDivElement>(null);

  const handleResultSwipeStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      swipeStartX.current = e.touches[0].clientX;
      swipeStartY.current = e.touches[0].clientY;
      swipeStartTime.current = Date.now();
    }
  }, []);

  const handleResultSwipeEnd = useCallback((e: React.TouchEvent) => {
    if (swipeStartX.current === null || swipeStartY.current === null || !onNavigateResult) return;
    const dx = e.changedTouches[0].clientX - swipeStartX.current;
    const dy = e.changedTouches[0].clientY - swipeStartY.current;
    const elapsed = Math.max(Date.now() - swipeStartTime.current, 1);
    swipeStartX.current = null;
    swipeStartY.current = null;

    // Reject diagonal swipes
    if (Math.abs(dy) > Math.abs(dx) * 0.5) return;
    // Require minimum velocity (0.3 px/ms) AND minimum distance (80px)
    const velocity = Math.abs(dx) / elapsed;
    if (velocity < 0.3 || Math.abs(dx) < 80) return;

    if (dx < -80 && historyIndex !== undefined && historyTotal !== undefined && historyIndex < historyTotal - 1) {
      onNavigateResult('next');
    } else if (dx > 80 && historyIndex !== undefined && historyIndex > 0) {
      onNavigateResult('prev');
    }
  }, [onNavigateResult, historyIndex, historyTotal]);

  // ── Pre-generate revision sheet in background ──
  // Only when online, and never again after the server said the endpoint does not exist (static/offline builds
  // have no backend) — that used to fire a failing request on every results screen.
  useEffect(() => {
    let cancelled = false;
    if (revisionApiMissing || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    (async () => {
      const cached = await getRevisionCache(result.timestamp);
      if (cached || cancelled) return;
      const wrongQs = result.quizData
        .map((q, i) => ({ q, ua: result.userAnswers[i] }))
        .filter(({ q, ua }) => ua !== null && ua !== q.correctAnswer)
        .map(({ q, ua }) => ({
          question: q.question,
          correctAnswer: q.correctAnswer,
          userAnswer: ua || undefined,
          rationale: q.rationale,
        }));
      if (wrongQs.length === 0) return;
      try {
        const data = await generateRevisionSheet({
          wrongQuestions: wrongQs,
          subject: result.subject,
          quizTitle: result.quizTitle,
        });
        if (!cancelled) await setRevisionCache(result.timestamp, data.revisionSheet);
      } catch (e) {
        if (/404|not found|failed to fetch|network/i.test(String((e as Error)?.message || e))) revisionApiMissing = true;
      }
    })();
    return () => { cancelled = true; };
  }, [result.timestamp]); // eslint-disable-line

  // ── Staged reveal ──
  const [phase, setPhase] = useState<RevealPhase>('complete');
  const resultKey = result.id || String(result.timestamp);

  // Reset form states when result changes
  useEffect(() => {
    setReviewSel([]);
    setEditingMeta(false);
    setShowFolderPicker(false);
    setEditTitle(result.quizTitle || '');
    setEditSubject(result.subject || '');
    setEditNotes(result.notes || '');
    const d = new Date(result.timestamp);
    setEditDate(toLocalDateISO(d));
    setEditTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  }, [resultKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPhase('complete');
  }, [resultKey]);

  const availableSubjects = useMemo(() => {
    const saved = getUserSubjects();
    const fromHistory = history.map(r => r.subject).filter(Boolean) as string[];
    return Array.from(new Set([...saved, ...fromHistory]));
  }, [history]);

  const handleSaveMeta = () => {
    const cleanTitle = normalizeQuizTitle(editTitle);
    const cleanSubject = editSubject.trim();
    const cleanNotes = editNotes.trim();
    const newTs = resolveEditedTimestamp(result.timestamp, editDate, editTime);
    onUpdateMeta?.(cleanTitle, cleanSubject, newTs, cleanNotes);
    setEditingMeta(false);
  };

  const [reportOrder, setReportOrder] = useState<ReportOrder>('original');

  const flaggedItems = result.flaggedQuestions
    ? result.quizData.map((q, i) => ({ q, i, ua: result.userAnswers[i], flagged: result.flaggedQuestions![i] })).filter(x => x.flagged)
    : [];

  const handleFilterReview = (f: StatusFilter | 'bookmarked') => {
    setReviewSel(prev => toggleFacet(normalizeFacets(prev), f));
    setTimeout(() => {
      document.getElementById('review-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  // ── PDF generation: on the device (offline), same format as the report panel ──
  const handleGeneratePdf = async (filter: 'all' | 'correct' | 'wrong' | 'skipped' = 'all') => {
    setPdfLoading(true);
    const tid = toast.loading('Building PDF…');
    try {
      const doc = buildQuestionDoc([result], { kind: filter, order: reportOrder, difficulty: 'all', rationale: rationalePrefs, rationaleCache, scope: 'quiz' });
      if (!doc.items?.length) { toast.error(filter === 'wrong' ? 'No mistakes to put in a report. 🎉' : 'No questions match this filter.'); return; }
      const saved = await exportReportDoc(doc, styleFor(filter, loadReportPrefs()), 'pdf', { filename: reportFilename(filter, [result], 'pdf') });
      announceSaved(saved, openSavedReportToast, shareSavedReportToast);
    } catch (e: any) {
      toast.error(friendlyError(e));
    } finally {
      toast.dismiss(tid);
      setPdfLoading(false);
    }
  };

  // ── Open revision sheet in ReportPreviewPage or fallback to modal ──
  const handleOpenRevisionSheet = async () => {
    if (!onOpenReportPreview) {
      setShowRevisionSheet(true);
      return;
    }

    setRevisionLoading(true);
    try {
      const wrongQs = result.quizData
        .map((q, i) => ({ q, ua: result.userAnswers[i] }))
        .filter(({ q, ua }) => ua !== null && ua !== q.correctAnswer)
        .map(({ q, ua }) => ({
          question: q.question,
          correctAnswer: q.correctAnswer,
          userAnswer: ua || undefined,
          rationale: q.rationale,
        }));

      let markdownContent = '';

      if (wrongQs.length === 0) {
        markdownContent = '## 🎉 Perfect Score!\n\nYou answered every question correctly. Amazing work — no revision needed!\n\n> Keep up the momentum and challenge yourself with harder quizzes.';
      } else {
        const cached = await getRevisionCache(result.timestamp);
        if (cached) {
          markdownContent = cached;
        } else {
          const data = await generateRevisionSheet({
            wrongQuestions: wrongQs,
            subject: result.subject,
            quizTitle: result.quizTitle,
          });
          markdownContent = data.revisionSheet;
          await setRevisionCache(result.timestamp, markdownContent);
        }
      }

      const baseTitle = result.quizTitle || 'Quiz';
      const subject = result.subject || '';
      const html = buildRevisionSheetHtml(markdownContent, { quizTitle: baseTitle, subject });
      const capturedMd = markdownContent;

      const downloadHandler = (fmt: 'pdf' | 'html' | 'text' | 'doc', editedHtml?: string) => {
        try {
          const subSuffix = subject ? `_${subject.replace(/[<>:"/\\|?*]/g, '')}` : '';
          const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
          const fname = `Revision${subSuffix}_${dateStr}`;

          if (fmt === 'text') {
            exportTextReport(buildRevisionSheetText(capturedMd), `${fname}.txt`);
          } else if (fmt === 'doc') {
            const h = editedHtml || buildRevisionSheetHtml(capturedMd, { quizTitle: baseTitle, subject });
            exportSmartReport(wrapHtmlForWord(h, `Revision Sheet — ${baseTitle}`), 'doc', `${fname}.doc`);
          } else {
            void exportMarkdownReport(capturedMd, 'pdf', { title: `Revision Sheet — ${baseTitle}`, filename: `${fname}.pdf`, meta: [subject || '', baseTitle || ''].filter(Boolean) });
            return;
          }
          toast.success(`📥 ${fmt.toUpperCase()} downloaded!`);
        } catch (e: any) {
          toast.error(e?.message || 'Export failed.');
        }
      };

      onOpenReportPreview({
        html,
        title: `Revision Sheet — ${baseTitle}`,
        activeCard: 'revision',
        onDownload: downloadHandler,
      });
    } catch (e: any) {
      toast.error(e?.message || 'Failed to generate revision sheet');
      // Fallback to modal
      setShowRevisionSheet(true);
    } finally {
      setRevisionLoading(false);
    }
  };

  const speedoReady = phase !== 'loading';

  // ── Loading skeleton ──
  if (phase === 'loading') {
    return (
      <div className="w-full pb-12 flex flex-col items-center gap-6 pt-8">
        <div className="glass-card w-full p-8 flex flex-col items-center gap-6">
          {/* Emoji placeholder */}
          <div className="w-16 h-16 rounded-full bg-foreground/5 shimmer" />
          {/* Title */}
          <div className="h-8 w-48 rounded-xl bg-foreground/5 shimmer" />
          {/* Badge */}
          <div className="h-7 w-32 rounded-full bg-foreground/5 shimmer" />
          {/* Speedometer placeholder */}
          <div className="w-[280px] h-[220px] rounded-full bg-foreground/[0.03] shimmer flex items-center justify-center">
            <div className="qmp-spinner" style={{ width: 28, height: 28, borderWidth: 3 }} />
          </div>
          {/* Stat cards placeholder */}
          <div className="grid grid-cols-3 gap-3 w-full max-w-md">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-20 rounded-2xl bg-foreground/[0.03] shimmer" />
            ))}
          </div>
        </div>
        <p className="text-xs text-foreground/30 font-bold animate-pulse">Analyzing your performance...</p>
      </div>
    );
  }

  return (
    <div
      ref={swipeContainerRef}
      className="w-full pb-12 animate-fade-in"
      onTouchStart={onNavigateResult ? handleResultSwipeStart : undefined}
      onTouchEnd={onNavigateResult ? handleResultSwipeEnd : undefined}
    >
      {/* Result navigator: Prev | which quiz (tap = jump to any quiz, filter by name / subject / date) | Next */}
      {historyIndex !== undefined && historyTotal !== undefined && historyTotal > 1 && onNavigateResult && (
        <ResultNavigator index={historyIndex} total={historyTotal} current={result} list={historyList}
          onPrev={() => onNavigateResult('prev')} onNext={() => onNavigateResult('next')} onOpen={onViewResult} />
      )}

      {onBackToProfile && (
        <button
          onClick={onBackToProfile}
          className="flex items-center gap-1.5 text-xs font-bold text-foreground/40 hover:text-foreground transition-colors mb-4 px-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
      )}

      {/* ── Session Switcher ── */}
      {onViewResult && (() => {
        const isMain = (result.attemptType || 'main') === 'main';
        const parentTs = isMain ? result.timestamp : (result.parentQuizTimestamp || result.timestamp);
        const parentId = isMain ? result.id : result.parentQuizId;

        const mainQuiz = isMain ? result : history.find(r =>
          (r.attemptType || 'main') === 'main' &&
          ((parentId && r.id === parentId) || r.timestamp === parentTs)
        );
        const practices = history.filter(r =>
          r.attemptType === 'practice' &&
          ((parentId && r.parentQuizId === parentId) || r.parentQuizTimestamp === parentTs)
        ).sort((a, b) => (a.attemptNumber || 0) - (b.attemptNumber || 0));

        if (practices.length === 0) return null;

        const allSessions = [...(mainQuiz ? [mainQuiz] : []), ...practices];
        const first = allSessions[0];
        const last = allSessions[allSessions.length - 1];
        const diff = last.percentage - first.percentage;
        const sc = (p: number) => p >= 80 ? 'text-emerald-400' : p >= 60 ? 'text-amber-400' : 'text-red-400';

        return (
          <div className="bg-card/60 rounded-2xl border border-border px-4 py-3 mb-4 animate-fade-in">
            <p className="text-[9px] font-black text-foreground/25 uppercase tracking-widest mb-2">📋 Session Navigator</p>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {allSessions.map((s, i) => {
                const sMain = (s.attemptType || 'main') === 'main';
                const active = (s.id && s.id === result.id) || s.timestamp === result.timestamp;
                const prev = i > 0 ? allSessions[i - 1].percentage : null;
                const trend = prev !== null ? (s.percentage > prev ? '▲' : s.percentage < prev ? '▼' : '') : '';
                return (
                  <button key={s.id || s.timestamp} onClick={() => !active && onViewResult(s)}
                    className={`flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                      active
                        ? sMain ? 'bg-primary/15 border-primary/30 text-foreground shadow-sm' : 'bg-amber-500/15 border-amber-500/30 text-amber-300 shadow-sm'
                        : 'bg-transparent border-transparent text-foreground/30 hover:text-foreground/50 hover:bg-foreground/3'
                    }`}>
                    {!sMain && <Dumbbell className="w-2.5 h-2.5" />}
                    <span>{sMain ? 'Main' : `P${s.attemptNumber || i}`}</span>
                    <span className={sc(s.percentage)}>{s.percentage}%</span>
                    {trend && <span className={`text-[9px] ${trend === '▲' ? 'text-emerald-400' : 'text-red-400'}`}>{trend}</span>}
                  </button>
                );
              })}
            </div>
            {allSessions.length > 1 && (
              <div className="flex items-center gap-2 mt-2 pt-2 border-t border-border/50">
                <span className="text-[9px] text-foreground/25">Progress:</span>
                <span className={`text-[10px] font-bold ${sc(first.percentage)}`}>{first.percentage}%</span>
                <span className="text-foreground/15 text-[10px]">→</span>
                <span className={`text-[10px] font-bold ${sc(last.percentage)}`}>{last.percentage}%</span>
                <span className={`text-[10px] font-black ${diff >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  ({diff >= 0 ? '+' : ''}{diff}%{diff >= 0 ? ' ▲' : ' ▼'})
                </span>
                <span className="text-[9px] text-foreground/20 ml-auto">{allSessions.length} sessions</span>
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Inline Quiz Meta Editor ── */}
      {onUpdateMeta && (
        <div className="bg-card/60 rounded-2xl border border-border px-4 py-3 mb-4">
          {!editingMeta ? (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-2 flex-wrap min-w-0 flex-1">
                {result.attemptType === 'practice' && (
                  <span className="text-[9px] font-black text-amber-400 bg-amber-500/15 border border-amber-500/25 px-1.5 py-0.5 rounded-md uppercase tracking-widest flex-shrink-0">
                    🏋️ Practice #{result.attemptNumber || '?'}
                  </span>
                )}
                <span className="text-[9px] font-black text-foreground/30 uppercase tracking-widest flex-shrink-0 pt-0.5">Quiz:</span>
                <span className="text-sm font-bold text-foreground/85 min-w-0 flex-1 break-words leading-snug">
                  {result.quizTitle || <span className="text-foreground/25 italic font-normal">Untitled</span>}
                </span>
                {result.subject && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border flex-shrink-0 ${getSubjectColors(result.subject).badge}`}>
                    {result.subject}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  onClick={() => { setEditTitle(result.quizTitle || ''); setEditSubject(result.subject || ''); setEditingMeta(true); }}
                  className="flex items-center gap-1.5 text-[10px] text-foreground/40 hover:text-foreground/70 bg-foreground/5 hover:bg-foreground/10 border border-border px-3 py-1.5 rounded-lg transition-all font-bold"
                >
                  <Pencil className="w-3 h-3" /> Edit Info
                </button>
                <button
                  onClick={() => onBackToProfile?.() || onHome()}
                  className="flex items-center gap-1.5 text-[10px] text-foreground/40 hover:text-foreground/70 bg-foreground/5 hover:bg-foreground/10 border border-border px-3 py-1.5 rounded-lg transition-all font-bold"
                >
                  <X className="w-3 h-3" /> Close
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <datalist id="result-subjects">
                {availableSubjects.map(s => <option key={s} value={s} />)}
              </datalist>
              <input
                value={editTitle}
                onChange={e => setEditTitle(e.target.value.slice(0, 60))}
                placeholder="Quiz title / topic…"
                autoFocus
                className="flex-1 bg-muted/30 border border-border focus:border-primary/50 rounded-xl px-3 py-2 text-sm text-foreground placeholder-foreground/30 focus:outline-none"
              />
              <input
                value={editSubject}
                onChange={e => setEditSubject(e.target.value.slice(0, 30))}
                placeholder="Subject…"
                list="result-subjects"
                className="w-full sm:w-36 bg-muted/30 border border-border focus:border-primary/50 rounded-xl px-3 py-2 text-sm text-foreground placeholder-foreground/30 focus:outline-none"
              />
              <DmyDateInput
                value={editDate}
                onChange={e => setEditDate(e.target.value)}
                className="w-full sm:w-36 bg-muted/30 border border-border focus:border-primary/50 rounded-xl px-3 py-2 text-sm text-foreground focus:outline-none [color-scheme:dark]"
              />
              <input
                type="time"
                value={editTime}
                onChange={e => setEditTime(e.target.value)}
                className="w-24 bg-muted/30 border border-border focus:border-primary/50 rounded-xl px-3 py-2 text-sm text-foreground focus:outline-none [color-scheme:dark]"
              />
              <div className="flex gap-2 flex-shrink-0">
                <button
                  onClick={handleSaveMeta}
                  className="flex items-center gap-1 bg-primary hover:bg-primary/80 text-primary-foreground text-xs font-black px-4 py-2 rounded-xl transition-all"
                >
                  <Check className="w-3 h-3" /> Save
                </button>
                <button
                  onClick={() => setEditingMeta(false)}
                  className="text-xs text-foreground/40 hover:text-foreground/70 bg-foreground/5 border border-border px-3 py-2 rounded-xl transition-all"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add to Folder */}
      <FolderPickerSheet
        open={showFolderPicker}
        onClose={() => setShowFolderPicker(false)}
        questions={result.quizData}
        defaultName={result.quizTitle || ''}
        tags={result.subject ? [result.subject] : []}
        sourceResultId={result.id}
        sourceTimestamp={result.timestamp}
        quiz={result}
        onSaved={() => setOrgTick(t => t + 1)}
      />
      <div className="flex items-center gap-2 mb-4">
          <button
            onClick={() => setShowFolderPicker(true)}
            data-testid="result-folder-btn"
            className={`flex items-center gap-2 text-xs font-bold border px-4 py-2.5 rounded-xl transition-all active:scale-95 ${
              resultFolders[0]
                ? 'text-emerald-500 bg-emerald-500/10 border-emerald-500/25 hover:bg-emerald-500/15'
                : 'text-foreground/40 hover:text-foreground/70 bg-foreground/5 border-border'
            }`}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            {resultFolders[0]
              ? `📁 ${resultFolders[0].name}${resultFolders.length > 1 ? ` +${resultFolders.length - 1}` : ''}`
              : 'Add to Folder'}
          </button>
          <EmailReportButton result={result} rationaleCache={rationaleCache} />
          {/* Revision Sheet */}
          <button onClick={handleOpenRevisionSheet}
            disabled={revisionLoading}
            className="flex items-center gap-2 text-xs font-bold text-amber-400/70 hover:text-amber-400 bg-amber-500/5 border border-amber-500/20 px-4 py-2.5 rounded-xl transition-all active:scale-95 disabled:opacity-50">
            {revisionLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            📝 Revision Sheet
          </button>
          {/* Practice Attempts Dropdown */}
          {(() => {
            const parentTs = result.attemptType === 'practice'
              ? (result.parentQuizTimestamp || result.timestamp)
              : result.timestamp;
            const practices = history.filter(
              r => r.attemptType === 'practice' && r.parentQuizTimestamp === parentTs
            ).sort((a, b) => (a.attemptNumber || 0) - (b.attemptNumber || 0));
            if (practices.length === 0) return null;
            return (
              <div className="relative">
                <select
                  value=""
                  onChange={e => {
                    const ts = Number(e.target.value);
                    const found = history.find(r => r.timestamp === ts);
                    if (found && onViewResult) {
                      onViewResult(found);
                    }
                  }}
                  className="appearance-none bg-primary/10 border border-primary/25 text-primary text-xs font-bold pl-8 pr-7 py-2.5 rounded-xl cursor-pointer hover:border-primary/45 focus:outline-none transition-all"
                >
                  <option value="" disabled>🏋️ Practice ({practices.length})</option>
                  {practices.map(p => (
                    <option key={p.timestamp} value={p.timestamp}>
                      {p.quizTitle || `Practice #${p.attemptNumber}`} — {p.percentage}%
                    </option>
                  ))}
                </select>
                <Dumbbell className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-primary pointer-events-none" />
                <ChevronRight className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-primary/60 pointer-events-none rotate-90" />
              </div>
            );
          })()}
          {/* Quick PDF download */}
          <button
            onClick={() => handleGeneratePdf('all')}
            disabled={pdfLoading}
            className="flex items-center gap-2 text-xs font-bold text-primary/70 hover:text-primary bg-primary/5 border border-primary/20 px-4 py-2.5 rounded-xl transition-all active:scale-95 disabled:opacity-50"
          >
            {pdfLoading
              ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating…</>
              : <><FileDown className="w-3.5 h-3.5" /> Download PDF</>}
          </button>
        </div>

      {/* Adaptive Skill Level Badge */}
      {result.isAdaptive && result.adaptiveSkillLevel && (
        <div className="flex items-center gap-2 mb-4 p-3 bg-accent/10 border border-accent/25 rounded-xl">
          <span className="text-lg">🧠</span>
          <div>
            <p className="text-xs font-black text-accent">Adaptive Quiz — Calibrated Skill Level</p>
            <p className="text-sm font-black text-foreground mt-0.5">{result.adaptiveSkillLevel}</p>
          </div>
        </div>
      )}

      {/* Revision Sheet Modal */}
      {showRevisionSheet && <RevisionSheetModal result={result} onClose={() => setShowRevisionSheet(false)} />}

      {/* Hero section — always visible after loading phase */}
      <ScoreHero
        result={result}
        settings={settings}
        selected={normalizeFacets(reviewSel)}
        startAnimation={speedoReady}
        onHome={onHome}
        onRetry={onRetry}
        onNewQuiz={onNewQuiz}
        onPracticeMistakes={onPracticeMistakes}
        onRetryAll={onRetryAll}
        onFilterReview={handleFilterReview}
        onMoreLikeThis={onMoreLikeThis}
        moreLikeThisLoading={moreLikeThisLoading}
        onShareAi={() => setShareAiOpen(true)}
        quizData={result.quizData}
        userAnswers={result.userAnswers}
        showDecimalPct={profile.showDecimalPct}
        onApplyMarking={(marksPerQ, negMarks, simResult) => {
          const quizId = result.id || String(result.timestamp);
          applyNegativeMarking(quizId, marksPerQ, negMarks);
          // Update local display immediately with simulated result
          setNmOverride({
            correct: simResult.correct,
            wrong: simResult.wrong,
            skipped: simResult.skipped,
            gain: simResult.gain,
            penalty: simResult.penalty,
            netScore: simResult.netScore,
            maxScore: simResult.maxScore,
            percentage: simResult.percentage,
            accuracy: simResult.accuracy,
            score: simResult.netScore,
          });
        }}
        onRemoveMarking={() => {
          const quizId = result.id || String(result.timestamp);
          const originalScore = getOriginalScore(quizId);
          removeNegativeMarking(quizId);
          // Restore original scores to display
          if (originalScore) {
            setNmOverride({
              correct: originalScore.correct,
              wrong: originalScore.wrong,
              skipped: originalScore.skipped,
              gain: originalScore.gain,
              penalty: originalScore.penalty,
              netScore: originalScore.netScore,
              maxScore: originalScore.maxScore,
              percentage: originalScore.percentage,
              accuracy: originalScore.accuracy,
              score: originalScore.score,
              ...(originalScore.scoring !== undefined ? { scoring: originalScore.scoring } : {}),
            });
          } else {
            setNmOverride(null);
          }
        }}
      />

      {/* Visual charts — revealed after hero animation */}
      <div className={`transition-all duration-700 ${phase === 'hero' ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
        <ResultsCharts result={result} history={history} />
      </div>

      {/* Question Type & Case Breakdown */}
      <div className={`transition-all duration-700 delay-75 ${phase === 'hero' ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
        <QuestionTypeAnalytics results={[result]} />
      </div>

      {/* Timing Breakdown */}
      <div className={`transition-all duration-700 delay-100 ${phase === 'hero' ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
        {result.timeTaken > 0 && <TimingBreakdown result={result} />}
      </div>

      {/* Weak Topics */}
      <div className={`transition-all duration-700 delay-200 ${phase === 'hero' ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
        {result.wrong > 0 && <WeakTopicsSummary result={result} />}
      </div>

      {/* Flagged Questions */}
      {flaggedItems.length > 0 && (
        <div className={`glass-card px-5 py-4 mb-6 transition-all duration-700 delay-300 ${['loading', 'hero', 'charts'].includes(phase) ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
          <div className="flex items-center gap-2 text-amber-400 text-[10px] font-black uppercase tracking-widest mb-4">
            <Flag className="w-3.5 h-3.5" />
            Flagged Questions ({flaggedItems.length})
            <span className="text-foreground/30 font-normal normal-case">— questions you marked for review</span>
          </div>
          <div className="space-y-3">
            {flaggedItems.map(({ q, i, ua }) => {
              const isCorrect = ua === q.correctAnswer;
              const isSkipped = ua === null;
              const statusColor = isSkipped ? 'text-amber-400' : isCorrect ? 'text-emerald-400' : 'text-red-400';
              const statusLabel = isSkipped ? '⏭ Skipped' : isCorrect ? '✓ Correct' : '✗ Wrong';
              return (
                <div key={i} className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span className="text-[10px] font-bold text-amber-400/60">🚩 Q{i + 1}</span>
                    <span className={`text-[10px] font-bold ${statusColor}`}>{statusLabel}</span>
                  </div>
                  <p className="text-sm font-semibold text-foreground mb-2 leading-relaxed">{q.question}</p>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-lg font-bold">
                      ✓ {q.correctAnswer}
                    </span>
                    {ua && ua !== q.correctAnswer && (
                      <span className="bg-red-500/20 text-red-300 border border-red-500/30 px-2.5 py-1 rounded-lg font-bold">
                        ✗ {ua}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Difficulty Rating */}
      <div className={`transition-all duration-700 delay-200 ${phase === 'hero' ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
        <DifficultyRating result={result} />
      </div>

      {/* Report Download Panel */}
      <div className={`transition-all duration-700 delay-300 ${['loading', 'hero', 'charts'].includes(phase) ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
        <ReportDownloadPanel
          results={[result]}
          rationaleCache={rationaleCache}
          scope="quiz"
          reportOrder={reportOrder}
          onOrderChange={setReportOrder}
          rationalePrefs={rationalePrefs}
          onRationalePrefsChange={onRationalePrefsChange}
          reportHelper={reportHelper}
          onReportHelperChange={onReportHelperChange}
          onOpenPreviewPage={onOpenReportPreview}
          getAiRationale={getAiRationale}
        />
      </div>

      {/* Question Review */}
      <div id="review-section" className={`transition-all duration-700 delay-400 ${['loading', 'hero', 'charts'].includes(phase) ? 'opacity-0 translate-y-8' : 'opacity-100 translate-y-0'}`}>
        <div className="flex items-center gap-5 mb-5 px-2 text-[10px] text-foreground/40 uppercase font-bold tracking-wider">
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Correct</div>
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-red-500" /> Wrong</div>
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Skipped</div>
        </div>
        <ReviewSection
          result={result}
          settings={settings}
          rationaleCache={rationaleCache}
          getAiRationale={getAiRationale}
          selected={normalizeFacets(reviewSel)}
          onSelectedChange={setReviewSel}
          reportOrder={reportOrder}
          rationalePrefs={rationalePrefs}
          onRationalePrefsChange={onRationalePrefsChange}
          reportHelper={reportHelper}
          onReportHelperChange={onReportHelperChange}
          onAskAI={onAskAI}
        />
      </div>

      {/* Ultra-premium floating Quiz Status Pill while scrolling deep & nav/footer auto-hidden */}
      {chromeHidden && scrolledPastHero && !shareAiOpen && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] animate-fade-in"
          style={{ bottom: 'calc(var(--qmp-inset-bottom, 0px) + 14px)' }}
          data-testid="results-status-pill"
        >
          <div className="qmp-floating-status flex items-center gap-2 rounded-full pl-3.5 pr-1.5 py-1.5 text-xs">
            <button
              type="button"
              onClick={() => setGlobalChromeHidden(false)}
              className="flex items-center gap-2 min-w-0 cursor-pointer text-left"
              title="Tap to show header & bottom navigation"
            >
              <span className="max-w-[9rem] truncate font-black text-foreground">
                {result.quizTitle || result.subject || 'Quiz Complete'}
              </span>
              <span className={`font-black tabular-nums ${
                isExactPass(result.netScore, result.maxScore, result.passMark ?? settings.passMark ?? 50, result.percentage)
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}>
                {result.percentage}%
              </span>
              <span className="hidden xs:inline text-[11px] font-bold text-foreground/50 tabular-nums">
                {result.correct}✓ {result.wrong}✗
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShareAiOpen(true)}
              aria-label="Share this quiz to AI apps"
              className="h-8 inline-flex items-center gap-1 rounded-full bg-primary/14 border border-primary/25 px-2.5 text-[11px] font-extrabold text-primary hover:bg-primary/20 active:scale-95 transition-all cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>AI</span>
            </button>
            <button
              type="button"
              onClick={() => { setGlobalChromeHidden(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              aria-label="Back to top"
              className="w-8 h-8 grid place-items-center rounded-full bg-foreground/8 hover:bg-foreground/14 text-foreground/75 active:scale-95 transition-all cursor-pointer"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <ShareToAiSheet open={shareAiOpen} onClose={() => setShareAiOpen(false)} payload={shareAiPayload} />
    </div>
  );
}

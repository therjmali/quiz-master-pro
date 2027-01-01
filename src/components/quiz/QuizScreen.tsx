import { useEffect, useRef, KeyboardEvent, useMemo, useState, useCallback } from 'react';
import { totalTimerSeconds } from '../../utils/examModes';
import { canEnterQuestion, prevOpenIndex } from '../../utils/quizNav';
import { ChevronDown, ChevronUp, CheckCircle2, XCircle, BookOpen, Sparkles, Loader2, Pause, Play, Flag, Bookmark, Pencil } from 'lucide-react';
import ZoomControl from './ZoomControl';
import { toast } from 'sonner';
import { hapticTap, hapticSuccess, hapticError } from '../../utils/haptics';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@project/components/ui/alert-dialog';
import { QuizQuestion, QuizSettings } from '../../types/quiz';
import { getMergedBadge } from '../../utils/difficultyBadge';
import { getActiveSkin, getSkinById } from '../../utils/quizSkins';
import { skinDef, useQuizSkin } from '../../utils/quizSkinStore';
import { quizStreak, isStreakMilestone } from '../../utils/quizStreak';
import type { ClockPolicy } from '../../utils/quizReconfig';
import QuizSettingsSheet from './QuizSettingsSheet';
import ModeSheet from './ModeSheet';
import { SkinSheet } from './SkinPicker';
import { formatTimeColon } from '../../utils/scoring';
import PremiumQuestionNav from './PremiumQuestionNav';
import PremiumHeader from './PremiumHeader';
import { useImmersiveQuiz } from '../../hooks/useImmersiveQuiz';
import PremiumFooter from './PremiumFooter';
import CountdownCircle from './CountdownCircle';
import InlineFeedbackPanel from './InlineFeedbackPanel';
import QuestionEditModal from './QuestionEditModal';
import AiRationaleText from '../AiRationaleText';
import QuestionImage from '../QuestionImage';
import VisualOptionContent from '../visuals/VisualOptionContent';
import { pickQuestionVisualFields } from '../../question/visualParse';
import { AssetStorageService } from '../../storage/AssetStorageService';
import { collectQuestionAssetRefs } from '../../utils/quizPrep';
import { loadFileTree, saveFileTree, addBookmarkToTree, isQuestionBookmarked, getAllBookmarks, removeBookmarkNode, FileNode } from '../../utils/fileTree';
import { registerBackHandler } from '../../platform/backButton';

interface Props {
  quizData: QuizQuestion[];
  currentIndex: number;
  userAnswers: (string | null)[];
  flaggedQuestions: boolean[];
  accumulatedTime: number;
  timeLeftPerQ: number[];
  totalTimeLeft: number;
  forcedNext: boolean[];
  settings: QuizSettings;
  rationaleCache?: Record<string, string>;
  getAiRationale?: (
    question: string, correctAnswer: string,
    userAnswer: string | null, status: 'correct' | 'wrong' | 'skipped'
  ) => Promise<string>;
  /** `null` clears the answer (tap the selected option again). */
  onAnswer: (idx: number, ans: string | null) => void;
  onNext: () => void;
  onPrev: () => void;
  onJump: (idx: number) => void;
  onFinish: () => void;
  /** Submit straight from the "Submit All Answers?" dialog (no second confirmation page). */
  onSubmitNow?: () => void;
  onTimeExpired: (idx: number) => void;
  /** Called ~1 s after a question expires: move on (or finish) without any tap. */
  onAdvanceAfterExpiry?: (idx: number) => void;
  onToggleFlag: (idx: number) => void;
  onExitQuiz: () => void;
  /** Restart the active quiz cleanly from Q1 with the same questions and settings. */
  onRestartQuiz?: () => void;
  /** Apply new settings to the running quiz (re-seeds the clocks, saves the session, offers Undo). */
  onApplySettings?: (next: QuizSettings, policy: ClockPolicy) => void;
  /** Daily study streak in days (shown in the 🔥 chip while no answers are revealed). */
  studyStreak?: number;
  onEditQuestion?: (idx: number, updated: QuizQuestion) => void;
  isPaused?: boolean;
  saveSignal?: number;
  onPauseChange?: (paused: boolean) => void;
  confidenceLevels?: ('sure' | 'guessing' | null)[];
  onConfidenceChange?: (idx: number, level: 'sure' | 'guessing' | null) => void;
  adaptiveDifficulty?: string;
}

import QuestionBody, { CaseScenarioCard, needsQuestionBody } from './QuestionBody';
import DirectQuestionResponder, { MiniClinicalCalculator } from './DirectQuestionResponder';
import { correctOptionsOf, decodeSet, encodeSet, isAnswerCorrect } from '../../question/answers';

/* ────────── Question Text ────────── */
function QuestionText({ text }: { text: string }) {
  return (
    <p className="text-xl sm:text-2xl font-extrabold leading-relaxed text-foreground tracking-tight">
      {text.split('\n').map((line, i) => (
        <span key={i}>{i > 0 && <br />}{line}</span>
      ))}
    </p>
  );
}

/* ────────── Back-Nav Review (Training) ────────── */
function BackNavReview({
  q, userAnswer, rationaleCache, getAiRationale,
}: {
  q: QuizQuestion;
  userAnswer: string;
  rationaleCache: Record<string, string>;
  getAiRationale?: (
    question: string, correctAnswer: string,
    userAnswer: string | null, status: 'correct' | 'wrong' | 'skipped'
  ) => Promise<string>;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [aiRationale, setAiRationale] = useState('');
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState('');
  const autoFetchedRef = useRef(false);

  const wasCorrect = isAnswerCorrect(q, userAnswer);
  const bookRat = q.rationale?.trim();
  const cachedAi = rationaleCache[q.question];

  type RatMode = 'off' | 'book' | 'ai' | 'both';
  const rationaleMode: RatMode = (() => {
    try { return (localStorage.getItem('qmp_training_rationale') as RatMode) || 'both'; }
    catch { return 'both' as RatMode; }
  })();

  const showBook = (rationaleMode === 'book' || rationaleMode === 'both') && !!(bookRat || q.rationaleBlocks?.length);
  const showAiSection = rationaleMode === 'ai' || rationaleMode === 'both';
  const displayedAi = aiRationale || cachedAi || '';

  useEffect(() => {
    if (cachedAi && !aiRationale) setAiRationale(cachedAi);
  }, [cachedAi]); // eslint-disable-line

  // Auto-fetch AI rationale on mount if not cached
  useEffect(() => {
    if (autoFetchedRef.current || displayedAi || !showAiSection || !getAiRationale) return;
    autoFetchedRef.current = true;
    setLoadingAi(true);
    getAiRationale(q.question, q.correctAnswer, userAnswer, wasCorrect ? 'correct' : 'wrong')
      .then(r => { if (r) setAiRationale(r); })
      .catch(() => {})
      .finally(() => setLoadingAi(false));
  }, []); // eslint-disable-line

  const hasDetails = !wasCorrect || showBook || (showAiSection && (displayedAi || getAiRationale));

  const handleAiExplain = async () => {
    if (loadingAi || displayedAi || !getAiRationale) return;
    setAiError('');
    setLoadingAi(true);
    try {
      const r = await getAiRationale(q.question, q.correctAnswer, userAnswer, wasCorrect ? 'correct' : 'wrong');
      if (r) setAiRationale(r);
      else setAiError('No explanation returned.');
    } catch { setAiError('Could not load. Try again.'); }
    finally { setLoadingAi(false); }
  };

  return (
    <div className="mt-5 animate-fade-in">
      <div className="border-t-2 border-foreground/[0.08] mb-3" />
      <button
        onClick={() => hasDetails && setCollapsed(c => !c)}
        className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl border transition-all ${
          wasCorrect ? 'bg-emerald-500/8 border-emerald-500/20' : 'bg-red-500/8 border-red-500/20'
        }`}
      >
        {wasCorrect ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <XCircle className="w-4 h-4 text-red-400" />}
        <span className={`text-sm font-black ${wasCorrect ? 'text-emerald-300' : 'text-red-300'}`}>
          {wasCorrect ? '✓ Previously correct' : '✗ Previously incorrect'}
        </span>
        <span className={`ml-auto flex items-center gap-1.5 text-[10px] font-bold ${wasCorrect ? 'text-emerald-400/60' : 'text-red-400/60'}`}>
          ← → navigate
          {hasDetails && (collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />)}
        </span>
      </button>

      {!collapsed && (
        <>
          {!wasCorrect && (
            <div className="mt-3 bg-sky-500/10 border border-sky-500/25 rounded-2xl px-4 py-3">
              <div className="flex items-center gap-1.5 mb-1.5">
                <CheckCircle2 className="w-3 h-3 text-sky-400" />
                <p className="text-[9px] font-black text-sky-400/70 uppercase tracking-widest">Correct Answer</p>
              </div>
              {(() => {
                const caIdx = q.options.indexOf(q.correctAnswer);
                return (
                  <VisualOptionContent
                    text={q.correctAnswer}
                    blocks={caIdx >= 0 ? q.optionBlocks?.[caIdx] : undefined}
                    compact
                    textClassName="text-sm font-bold text-sky-200 leading-relaxed"
                  />
                );
              })()}
            </div>
          )}
          {showBook && (
            <div className="mt-3 bg-amber-500/8 border border-amber-500/18 rounded-2xl px-4 py-3">
              <div className="flex items-center gap-1.5 mb-1.5">
                <BookOpen className="w-3 h-3 text-amber-400" />
                <p className="text-[9px] font-black text-amber-400/70 uppercase tracking-widest">Rationale</p>
              </div>
              <AiRationaleText text={bookRat!} blocks={q.rationaleBlocks} className="text-[13px] text-amber-200/80" />
            </div>
          )}
          {showAiSection && (
            displayedAi ? (
              <div className="mt-3 bg-primary/8 border border-primary/20 rounded-2xl px-4 py-3">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Sparkles className="w-3 h-3 text-primary" />
                  <p className="text-[9px] font-black text-primary/80 uppercase tracking-widest">AI Explanation</p>
                </div>
                <AiRationaleText text={displayedAi} className="text-[13px] text-foreground/85" />
              </div>
            ) : aiError ? (
              <p className="mt-3 text-[11px] text-red-400/70 text-center">{aiError}</p>
            ) : getAiRationale ? (
              <button
                onClick={handleAiExplain}
                disabled={loadingAi}
                className="mt-3 flex items-center gap-2 w-full justify-center text-xs font-bold px-4 py-2.5 rounded-2xl bg-primary/10 border border-primary/25 hover:bg-primary/18 text-primary transition-all active:scale-95 disabled:opacity-60"
              >
                {loadingAi ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</> : <><Sparkles className="w-3.5 h-3.5" /> Get AI Explanation</>}
              </button>
            ) : null
          )}
        </>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════
   MAIN QUIZ SCREEN — Premium Redesign
   ════════════════════════════════════════════════════════ */
export default function QuizScreen({
  quizData, currentIndex, userAnswers, flaggedQuestions, accumulatedTime,
  timeLeftPerQ, totalTimeLeft, forcedNext, settings,
  rationaleCache = {}, getAiRationale,
  onAnswer, onNext, onPrev, onJump,
  onFinish, onSubmitNow, onTimeExpired, onAdvanceAfterExpiry, onToggleFlag, onExitQuiz, onRestartQuiz, onApplySettings, studyStreak: _studyStreak = 0,
  onEditQuestion,
  isPaused: externalPaused, onPauseChange,
  saveSignal,
  confidenceLevels, onConfidenceChange,
  adaptiveDifficulty,
}: Props) {
  useImmersiveQuiz(); // hide the system status bar while the quiz is on screen, restore it on leaving
  const [showExitDialog, setShowExitDialog] = useState(false);
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  const [showRestartDialog, setShowRestartDialog] = useState(false);
  const pausedBeforeRestartRef = useRef(false);
  const [navOpen, setNavOpen] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [feedbackState, setFeedbackState] = useState<{ idx: number; answer: string } | null>(null);
  const [editingQuestionIdx, setEditingQuestionIdx] = useState<number | null>(null);
  const [rippleTarget, setRippleTarget] = useState<{ qIdx: number; optIdx: number } | null>(null);
  const [fileTree, setFileTree] = useState<FileNode>(() => loadFileTree());
  const [bookmarkNotice, setBookmarkNotice] = useState<{ action: 'added' | 'removed'; nonce: number } | null>(null);
  const bookmarkTimerRef = useRef<number | null>(null);
  const paused = externalPaused ?? isPaused;

  const canUsePaperMode = settings.timerMode !== 'per-question' && !settings.mockExamMode;
  const [viewMode, setViewMode] = useState<'card' | 'paper'>(() => {
    try { return localStorage.getItem('qmp_quiz_view_mode') === 'paper' ? 'paper' : 'card'; } catch { return 'card'; }
  });
  const effectiveViewMode: 'card' | 'paper' = canUsePaperMode ? viewMode : 'card';
  const isPaperMode = effectiveViewMode === 'paper';

  const feedbackAnswer = feedbackState && feedbackState.idx === currentIndex ? feedbackState.answer : null;

  const togglePause = useCallback(() => {
    const next = !paused;
    setIsPaused(next);
    onPauseChange?.(next);
  }, [paused, onPauseChange]);

  const doPause = useCallback(() => { setIsPaused(true); onPauseChange?.(true); }, [onPauseChange]);
  const doResume = useCallback(() => { setIsPaused(false); onPauseChange?.(false); }, [onPauseChange]);

  // Sheets opened from the ⋯ menu pause the quiz while open and put the pause back the way it was.
  const [sheet, setSheet] = useState<null | 'settings' | 'mode' | 'skin'>(null);
  const pausedBeforeSheetRef = useRef(false);
  const pausedBeforeExitRef = useRef(false);
  const openSheet = useCallback((which: 'settings' | 'mode' | 'skin') => {
    pausedBeforeSheetRef.current = paused;
    if (!paused) { setIsPaused(true); onPauseChange?.(true); }
    setSheet(which);
  }, [paused, onPauseChange]);
  const closeSheet = useCallback(() => {
    setSheet(null);
    if (!pausedBeforeSheetRef.current) doResume();
  }, [doResume]);

  /** Unified Exit workflow shared by the header Exit button and a single mobile hardware Back press. */
  const requestExit = useCallback(() => {
    if (showExitDialog) return;
    pausedBeforeExitRef.current = paused;
    if (!paused) doPause();
    setShowExitDialog(true);
  }, [showExitDialog, paused, doPause]);

  const cancelExit = useCallback(() => {
    setShowExitDialog(false);
    if (!pausedBeforeExitRef.current) doResume();
  }, [doResume]);
  const skin = useQuizSkin();
  const skinInfo = skinDef(skin);

  const q = quizData[currentIndex];

  const currentBookmarked = useMemo(() => {
    if (!q) return false;
    return isQuestionBookmarked(fileTree, q.question);
  }, [fileTree, q]);

  const showTopBookmarkFeedback = useCallback((action: 'added' | 'removed') => {
    setBookmarkNotice({ action, nonce: Date.now() });
    if (bookmarkTimerRef.current) window.clearTimeout(bookmarkTimerRef.current);
    bookmarkTimerRef.current = window.setTimeout(() => setBookmarkNotice(null), 1600);
  }, []);

  useEffect(() => () => {
    if (bookmarkTimerRef.current) window.clearTimeout(bookmarkTimerRef.current);
  }, []);

  const handleToggleBookmarkFor = useCallback((targetIdx: number) => {
    const targetQ = quizData[targetIdx];
    if (!targetQ) return;
    // addBookmarkToTree / removeBookmarkNode return a NEW tree and save it themselves, so the icon updates at once
    if (isQuestionBookmarked(fileTree, targetQ.question)) {
      const target = getAllBookmarks(fileTree).find(b => b.bookmarkData?.question === targetQ.question);
      if (!target) return;
      setFileTree(removeBookmarkNode(fileTree, target.id));
      showTopBookmarkFeedback('removed');
      return;
    }
    setFileTree(addBookmarkToTree(fileTree, {
      question: targetQ.question,
      options: targetQ.options,
      correctAnswer: targetQ.correctAnswer,
      userAnswer: userAnswers[targetIdx],
      rationale: targetQ.rationale,
      difficulty: targetQ.difficulty,
      questionType: targetQ.questionType,
      ...pickQuestionVisualFields(targetQ),
      quizTitle: settings.quizTitle || 'Quiz',
      subject: settings.subject || 'General',
      bookmarkedAt: Date.now(),
    }));
    showTopBookmarkFeedback('added');
  }, [quizData, userAnswers, settings, fileTree, showTopBookmarkFeedback]);

  const handleToggleBookmark = useCallback(() => {
    handleToggleBookmarkFor(currentIndex);
  }, [handleToggleBookmarkFor, currentIndex]);

  const opts = q?.shuffledOpts || q?.options || [];
  const answered = userAnswers[currentIndex] !== null;
  const isForced = forcedNext[currentIndex];
  const isLast = currentIndex === quizData.length - 1;
  const isFlagged = flaggedQuestions[currentIndex];
  const isLiveMode = settings.mode === 'live';

  // 🔥 Instant feedback: correct answers in a row (milestone toast in live mode).
  const streak = useMemo(() => quizStreak(quizData, userAnswers), [quizData, userAnswers]);
  const prevRunRef = useRef({ live: isLiveMode, run: streak.current });
  useEffect(() => {
    const prev = prevRunRef.current;
    prevRunRef.current = { live: isLiveMode, run: streak.current };
    if (!isLiveMode || prev.live !== isLiveMode) return;
    if (streak.current > prev.run && isStreakMilestone(prev.run, streak.current)) {
      hapticSuccess();
      toast(`🔥 ${streak.current} in a row!`, { duration: 1800 });
    }
  }, [streak.current, isLiveMode]);

  const perQTotal = settings.timerMode === 'per-question'
    ? settings.timerValue * (settings.timerUnit === 'min' ? 60 : 1) : 0;
  const timeLeft = timeLeftPerQ[currentIndex] ?? perQTotal;
  const totalTimerInitial = totalTimerSeconds(settings, quizData.length);
  const totalTimerPct = totalTimerInitial > 0 ? totalTimeLeft / totalTimerInitial : 1;
  const totalTimerColor = totalTimerPct < 0.25 ? 'text-red-400' : totalTimerPct < 0.5 ? 'text-amber-400' : 'text-emerald-400';
  const totalTimerBg = totalTimerPct < 0.25 ? 'bg-red-500/10 border-red-500/25' : totalTimerPct < 0.5 ? 'bg-amber-500/10 border-amber-500/25' : 'bg-emerald-500/10 border-emerald-500/20';

  const answeredCount = useMemo(() => userAnswers.filter(a => a !== null).length, [userAnswers]);
  const answeredFlags = useMemo(() => quizData.map((_, i) => userAnswers[i] !== null && userAnswers[i] !== undefined), [quizData, userAnswers]);

  // Questions the student has opened — drives the navigator's "skipped" state.
  const [visited, setVisited] = useState<Set<number>>(() => new Set([currentIndex]));
  useEffect(() => {
    setVisited(prev => (prev.has(currentIndex) ? prev : new Set(prev).add(currentIndex)));
  }, [currentIndex]);

  const bookmarkedMap = useMemo(() => {
    const set = new Set(getAllBookmarks(fileTree).map(b => b.bookmarkData?.question));
    return quizData.map(qq => set.has(qq.question));
  }, [fileTree, quizData]);

  // Same rules as Previous/Next: no going back in Mock Exam mode, and an expired question is locked for good.
  const canJump = useCallback(
    (idx: number) => canEnterQuestion(idx, currentIndex, forcedNext, !!settings.mockExamMode),
    [settings.mockExamMode, currentIndex, forcedNext],
  );
  const canGoPrev = prevOpenIndex(currentIndex, forcedNext, !settings.mockExamMode) >= 0;

  const correctnessMap = useMemo(() => {
    if (!isLiveMode) return null;
    return userAnswers.map((ua, i) => {
      if (ua === null) return null;
      const q = quizData[i];
      return q ? isAnswerCorrect(q, ua) : false;
    });
  }, [isLiveMode, userAnswers, quizData]);

  // Timer effects
  useEffect(() => {
    if (settings.timerMode !== 'per-question' || timeLeft > 0 || isForced || paused) return;
    onTimeExpired(currentIndex);
  }, [timeLeft, currentIndex, isForced, paused, settings.timerMode]); // eslint-disable-line

  // Move on by itself once a question has expired. Declarative (not a fire-and-forget timeout) so it also
  // works when an expired question is on screen after a resume, and never moves a question the student left.
  const advanceRef = useRef(onAdvanceAfterExpiry);
  advanceRef.current = onAdvanceAfterExpiry;
  useEffect(() => {
    if (settings.timerMode !== 'per-question' || !isForced || paused) return;
    const id = setTimeout(() => advanceRef.current?.(currentIndex), 1200);
    return () => clearTimeout(id);
  }, [settings.timerMode, isForced, paused, currentIndex]);

  useEffect(() => {
    if (settings.timerMode === 'per-question' && timeLeft === 5 && !isForced && !paused) hapticTap();
  }, [timeLeft, settings.timerMode, isForced, paused]);

  useEffect(() => {
    if (settings.timerMode === 'total' && totalTimeLeft === 60 && !paused) {
      hapticTap(); toast.warning('⏰ 1 minute remaining!', { duration: 2000 });
    }
    if (settings.timerMode === 'total' && totalTimeLeft === 30 && !paused) {
      hapticError(); toast.error('⏰ 30 seconds left!', { duration: 2000 });
    }
  }, [totalTimeLeft, settings.timerMode, paused]);

  useEffect(() => {
    if (!isPaperMode) {
      setFeedbackState(null);
    }
  }, [currentIndex, isPaperMode]); // eslint-disable-line

  useEffect(() => {
    const assetIds = collectQuestionAssetRefs(quizData);
    if (assetIds.length > 0) void AssetStorageService.prefetchAssets(assetIds).catch(() => undefined);
  }, [quizData]);

  // Multiple-answer & direct-answer questions: per-question pending map so both Card & Exam Paper Scroll stay isolated.
  const [pendingMap, setPendingMap] = useState<Record<number, string[]>>({});
  const [directPendingMap, setDirectPendingMap] = useState<Record<number, string | null>>({});
  useEffect(() => { setPendingMap({}); setDirectPendingMap({}); setFeedbackState(null); }, [quizData]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const programmaticScrollLockRef = useRef(0);
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const onJumpRef = useRef(onJump);
  onJumpRef.current = onJump;

  const scrollToPaperQuestion = useCallback((idx: number) => {
    programmaticScrollLockRef.current = Date.now() + 500;
    requestAnimationFrame(() => {
      document.getElementById(`paper-q-${idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const handleViewModeChange = useCallback((nextMode: 'card' | 'paper') => {
    if (nextMode === 'paper' && !canUsePaperMode) {
      toast.info('Paper scroll is unavailable in mock exam lock or per-question timer mode');
      return;
    }
    setViewMode(nextMode);
    try { localStorage.setItem('qmp_quiz_view_mode', nextMode); } catch { /* noop */ }
    if (nextMode === 'paper') {
      scrollToPaperQuestion(currentIndexRef.current);
    }
  }, [canUsePaperMode, scrollToPaperQuestion]);

  const handleHeaderPrev = useCallback(() => {
    if (isLiveMode && feedbackState) setFeedbackState(null);
    if (isPaperMode) {
      const prevIdx = prevOpenIndex(currentIndex, forcedNext, !settings.mockExamMode);
      if (prevIdx >= 0) {
        onJump(prevIdx);
        scrollToPaperQuestion(prevIdx);
      }
      return;
    }
    onPrev();
  }, [isLiveMode, feedbackState, isPaperMode, currentIndex, forcedNext, settings.mockExamMode, onJump, scrollToPaperQuestion, onPrev]);

  const handleHeaderNext = useCallback(() => {
    if (isLiveMode && feedbackState) setFeedbackState(null);
    if (isPaperMode) {
      if (currentIndex + 1 < quizData.length) {
        const nextIdx = currentIndex + 1;
        onJump(nextIdx);
        scrollToPaperQuestion(nextIdx);
      }
      return;
    }
    onNext();
  }, [isLiveMode, feedbackState, isPaperMode, currentIndex, quizData.length, onJump, scrollToPaperQuestion, onNext]);

  // Passive scrollspy in Paper Scroll mode so header Q# & segmented bar track visible question smoothly.
  useEffect(() => {
    if (!isPaperMode || paused) return;
    const root = scrollRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('.prem-paper-item[data-qidx]'));
    if (!items.length) return;
    const observer = new IntersectionObserver(
      entries => {
        if (Date.now() < programmaticScrollLockRef.current) return;
        let bestIdx: number | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = Number((entry.target as HTMLElement).dataset.qidx);
          if (!Number.isNaN(idx) && entry.intersectionRatio >= bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = idx;
          }
        }
        if (bestIdx !== null && bestIdx !== currentIndexRef.current) {
          onJumpRef.current(bestIdx);
        }
      },
      { root, threshold: [0.35, 0.6, 0.85], rootMargin: '-10% 0px -35% 0px' },
    );
    items.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [isPaperMode, paused, quizData.length]);

  const checkMultiFor = useCallback((targetIdx: number) => {
    const targetQ = quizData[targetIdx];
    const targetPending = pendingMap[targetIdx] ?? [];
    const targetForced = forcedNext[targetIdx];
    const targetAnswered = userAnswers[targetIdx] !== null;
    if (!targetQ || !targetPending.length || targetForced || targetAnswered) return;
    const enc = encodeSet(targetQ.options, targetPending);
    hapticTap();
    onAnswer(targetIdx, enc);
    setPendingMap(prev => {
      const next = { ...prev };
      delete next[targetIdx];
      return next;
    });
    setFeedbackState({ idx: targetIdx, answer: enc });
    if (isAnswerCorrect(targetQ, enc)) hapticSuccess(); else hapticError();
  }, [quizData, pendingMap, forcedNext, userAnswers, onAnswer]);

  const handleOptionClickFor = useCallback((targetIdx: number, opt: string, optIdx: number) => {
    const targetQ = quizData[targetIdx];
    if (!targetQ || forcedNext[targetIdx]) return;
    if (isPaperMode && targetIdx !== currentIndexRef.current) {
      onJump(targetIdx);
    }
    const targetMulti = targetQ.kind === 'multiple';
    const targetAnswered = userAnswers[targetIdx] !== null;
    const activeFeedbackHere = feedbackState?.idx === targetIdx;

    if (targetMulti) {
      if (isLiveMode && (activeFeedbackHere || targetAnswered)) return;
      hapticTap();
      const base = isLiveMode ? (pendingMap[targetIdx] ?? []) : decodeSet(userAnswers[targetIdx]);
      const next = base.includes(opt) ? base.filter(o => o !== opt) : [...base, opt];
      if (isLiveMode) {
        setPendingMap(prev => ({ ...prev, [targetIdx]: next }));
        return;
      }
      onAnswer(targetIdx, next.length ? encodeSet(targetQ.options, next) : null);
      if (!next.length) onConfidenceChange?.(targetIdx, null);
      return;
    }

    if (isLiveMode && (activeFeedbackHere || targetAnswered)) return;
    // Tap the selected option again to clear it (exam mode; instant-feedback answers are final).
    if (!isLiveMode && userAnswers[targetIdx] === opt) {
      hapticTap();
      onAnswer(targetIdx, null);
      onConfidenceChange?.(targetIdx, null);
      return;
    }
    hapticTap();
    setRippleTarget({ qIdx: targetIdx, optIdx });
    setTimeout(() => setRippleTarget(null), 400);
    onAnswer(targetIdx, opt);
    if (isLiveMode) {
      setFeedbackState({ idx: targetIdx, answer: opt });
      if (isAnswerCorrect(targetQ, opt)) hapticSuccess(); else hapticError();
    }
  }, [quizData, forcedNext, isPaperMode, onJump, userAnswers, feedbackState, isLiveMode, pendingMap, onAnswer, onConfidenceChange]);

  const handleFeedbackNext = useCallback(() => {
    const srcIdx = feedbackState?.idx ?? currentIndexRef.current;
    setFeedbackState(null);
    if (isPaperMode) {
      if (srcIdx + 1 < quizData.length) {
        onJump(srcIdx + 1);
        scrollToPaperQuestion(srcIdx + 1);
      }
      return;
    }
    onNext();
  }, [feedbackState, isPaperMode, quizData.length, onJump, scrollToPaperQuestion, onNext]);

  const getOptClassFor = useCallback((targetIdx: number, opt: string, shownMultiSet: string[]): string => {
    const targetQ = quizData[targetIdx];
    if (!targetQ) return '';
    const targetMulti = targetQ.kind === 'multiple';
    const targetAnswered = userAnswers[targetIdx] !== null;
    const targetForced = forcedNext[targetIdx];
    const isSelected = targetMulti ? shownMultiSet.includes(opt) : userAnswers[targetIdx] === opt;
    const isCorrectOpt = targetMulti
      ? correctOptionsOf(targetQ).includes(opt)
      : (opt === targetQ.correctAnswer || targetQ.correctAnswers?.includes(opt) || false);
    if (isLiveMode && targetAnswered) {
      if (isCorrectOpt) return 'prem-opt-correct';
      if (isSelected && !isCorrectOpt) return 'prem-opt-incorrect';
      return 'prem-opt-dimmed';
    }
    if (targetForced) {
      if (isCorrectOpt) return 'prem-opt-correct';
      return 'prem-opt-dimmed';
    }
    if (isSelected) return 'prem-opt-selected';
    return '';
  }, [quizData, userAnswers, forcedNext, isLiveMode]);

  const handleKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    // Allow arrow navigation even when feedback is active (clears feedback + advances)
    if (feedbackAnswer !== null) {
      if (e.key === 'ArrowRight') { handleFeedbackNext(); }
      return;
    }
    if (e.key === 'ArrowRight') handleHeaderNext();
    if (e.key === 'ArrowLeft') handleHeaderPrev();
    if (['1', '2', '3', '4'].includes(e.key)) {
      const opt = opts[+e.key - 1];
      if (opt) handleOptionClickFor(currentIndex, opt, +e.key - 1);
    }
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); onToggleFlag(currentIndex); }
    if (e.key === 'p' || e.key === 'P') { e.preventDefault(); togglePause(); }
  };

  // Swipe
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const touchStartTime = useRef<number>(0);
  const touchStartTarget = useRef<EventTarget | null>(null);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    touchStartTime.current = Date.now();
    touchStartTarget.current = e.target;
  }, []);

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    if (isPaperMode) { touchStartX.current = null; touchStartY.current = null; return; }
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    const elapsed = Math.max(Date.now() - touchStartTime.current, 1);
    touchStartX.current = null;
    touchStartY.current = null;
    if (touchStartTarget.current instanceof HTMLElement) {
      const el = touchStartTarget.current;
      if (el.closest('.pqn-btn') || el.closest('.q-balls-scroll-wrapper') || el.closest('.prem-footer-prev') || el.closest('.prem-footer-next') || el.closest('.prem-footer-submit') || el.closest('.prem-footer-finish') || el.closest('.prem-icon-btn') || el.closest('.prem-pause-btn')) { touchStartTarget.current = null; return; }
    }
    touchStartTarget.current = null;
    if (Math.abs(dy) > Math.abs(dx) * 0.5) return;
    const velocity = Math.abs(dx) / elapsed;
    if (velocity < 0.3 || Math.abs(dx) < 50) return;
    if (paused) return;
    // In live mode with feedback showing, swipe-left = next (clears feedback + advances)
    if (isLiveMode && feedbackAnswer !== null) {
      if (dx < -50) { handleFeedbackNext(); }
      return;
    }
    if (dx < -50 && !isLast) onNext();
    else if (dx > 50 && currentIndex > 0) onPrev();
  }, [isPaperMode, paused, isLiveMode, feedbackAnswer, isLast, currentIndex, onNext, onPrev, handleFeedbackNext]);

  if (!q) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center animate-fade-in">
      <div className="text-4xl mb-4">🔄</div>
      <h3 className="text-lg font-black text-foreground mb-2">Loading question…</h3>
    </div>
  );

  const activeSkin = getSkinById(getActiveSkin());

  /** Shared renderer for both Single-Card view and Vertical Exam-Paper view (no duplicated JSX). */
  const renderQuestionItem = (q: QuizQuestion, targetIdx: number, inPaper: boolean) => {
    const qOpts = q.shuffledOpts || q.options || [];
    const isMulti = q.kind === 'multiple';
    const qAnswered = userAnswers[targetIdx] !== null;
    const qForced = forcedNext[targetIdx];
    const qFlagged = flaggedQuestions[targetIdx];
    const qBookmarked = bookmarkedMap[targetIdx];
    const qPending = pendingMap[targetIdx] ?? [];
    const qStoredSet = decodeSet(userAnswers[targetIdx]);
    const qShownSet = isMulti ? (isLiveMode && !qAnswered ? qPending : qStoredSet) : [];
    const qFeedbackHere = feedbackState && feedbackState.idx === targetIdx ? feedbackState.answer : null;
    const qBackNavReview = isLiveMode && qAnswered && qFeedbackHere === null && !settings.mockExamMode;
    const qBadge = getMergedBadge(q.difficulty, q.questionType);
    const qIsLast = targetIdx === quizData.length - 1;
    const isDirectMode = Boolean(q.directAnswerMode || (q.kind === 'matrix' && q.matrixSpec && qOpts.length === 0));
    const hasCaseGroup = Boolean(q.passage || q.caseTitle || q.passageBlocks?.length);
    const caseProgress = (() => {
      if (!q.caseId) return undefined;
      const groupIndices = quizData.reduce<number[]>((acc, item, idx) => {
        if (item.caseId === q.caseId) acc.push(idx);
        return acc;
      }, []);
      return groupIndices.length > 1
        ? { pos: groupIndices.indexOf(targetIdx) + 1, total: groupIndices.length }
        : undefined;
    })();
    const splitCaseView = !inPaper && hasCaseGroup;
    const directVal = isLiveMode && !qAnswered ? (directPendingMap[targetIdx] ?? null) : userAnswers[targetIdx];

    return (
      <div
        key={inPaper ? `paper-${targetIdx}` : 'active-card'}
        id={inPaper ? `paper-q-${targetIdx}` : undefined}
        data-qidx={inPaper ? targetIdx : undefined}
        className={inPaper ? `prem-paper-item ${targetIdx === currentIndex ? 'is-active-paper' : ''}` : undefined}
      >
        {inPaper && (
          <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-border/50">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg text-xs font-black bg-primary/12 text-primary">
                Q{targetIdx + 1}/{quizData.length}
              </span>
              {qBadge && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-muted text-foreground/65 truncate">
                  {qBadge.emoji} {qBadge.label}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                type="button"
                onClick={() => handleToggleBookmarkFor(targetIdx)}
                aria-label={qBookmarked ? `Remove bookmark for Q${targetIdx + 1}` : `Bookmark Q${targetIdx + 1}`}
                className={`p-1.5 rounded-lg transition-colors ${qBookmarked ? 'text-primary bg-primary/12' : 'text-foreground/45 hover:bg-muted'}`}
              >
                {qBookmarked ? <span className="text-xs leading-none">🔖</span> : <Bookmark className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onToggleFlag(targetIdx)}
                aria-label={qFlagged ? `Unflag Q${targetIdx + 1}` : `Flag Q${targetIdx + 1}`}
                className={`p-1.5 rounded-lg transition-colors ${qFlagged ? 'text-amber-500 bg-amber-500/12' : 'text-foreground/45 hover:bg-muted'}`}
              >
                <Flag className="w-3.5 h-3.5" fill={qFlagged ? 'currentColor' : 'none'} />
              </button>
              {onEditQuestion && q.kind !== 'multiple' && !isDirectMode && (
                <button
                  type="button"
                  onClick={() => { doPause(); setEditingQuestionIdx(targetIdx); }}
                  aria-label={`Edit Q${targetIdx + 1}`}
                  className="p-1.5 rounded-lg text-foreground/45 hover:bg-muted transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className={splitCaseView ? 'md:grid md:grid-cols-[minmax(240px,0.9fr)_1.25fr] md:gap-5 md:items-start space-y-3 md:space-y-0' : undefined}>
          {splitCaseView && (
            <div className="md:sticky md:top-3">
              <CaseScenarioCard q={q} size="quiz" caseProgress={caseProgress} collapsible />
            </div>
          )}

          <div className="min-w-0">
            {/* ─── QUESTION CARD ─── */}
            <div className={inPaper ? 'prem-question-card' : 'prem-question-card animate-slide-in'}>
              {/* Question text */}
              {needsQuestionBody(q) ? <QuestionBody
                  q={q}
                  size="quiz"
                  selectedAnswer={userAnswers[targetIdx]}
                  caseProgress={caseProgress}
                  hideCasePassage={splitCaseView}
                /> : <QuestionText text={q.question} />}

              {/* Image */}
              {q.imageUrl && (
                <QuestionImage url={q.imageUrl} maxHeight="300px" className="mt-4 mb-2" />
              )}

              {/* Scratchpad calculator when option-based numerical question */}
              {q.kind === 'numerical' && !isDirectMode && <MiniClinicalCalculator />}
            </div>

            {/* ─── ANSWER OPTIONS / DIRECT INTERACTIVE RESPONDER ─── */}
            {isDirectMode ? (
              <DirectQuestionResponder
                q={q}
                userAnswer={directVal}
                disabled={paused || qForced || (isLiveMode && (qFeedbackHere !== null || qAnswered))}
                isLiveMode={isLiveMode}
                onChange={(val, commitNow) => {
                  if (paused || qForced) return;
                  if (isLiveMode) {
                    if (qFeedbackHere !== null || qAnswered) return;
                    if (!commitNow) {
                      setDirectPendingMap(prev => ({ ...prev, [targetIdx]: val }));
                      return;
                    }
                    if (val !== null) {
                      hapticTap();
                      onAnswer(targetIdx, val);
                      setDirectPendingMap(prev => {
                        const next = { ...prev };
                        delete next[targetIdx];
                        return next;
                      });
                      setFeedbackState({ idx: targetIdx, answer: val });
                      if (isAnswerCorrect(q, val)) hapticSuccess(); else hapticError();
                    }
                    return;
                  }
                  onAnswer(targetIdx, val);
                }}
              />
            ) : (() => {
              const hasVisualOpts = Boolean(q.optionBlocks?.some(obs => obs.some(b => b.type !== 'text')));
              const tfLayout = q.kind === 'true_false' && qOpts.length === 2;
              const containerCls = tfLayout
                ? 'grid grid-cols-2 gap-3 mt-5 pb-2'
                : hasVisualOpts
                  ? 'grid grid-cols-1 md:grid-cols-2 gap-3 mt-5 pb-2'
                  : 'space-y-3 mt-5 pb-2';
              return (
                <div
                  className={containerCls}
                  role={isMulti ? 'group' : 'radiogroup'} aria-label={`Options for Q${targetIdx + 1}`} data-testid={inPaper ? `options-${targetIdx}` : 'options'} data-kind={q.kind ?? 'single'}
                >
                  {qOpts.map((opt, i) => {
                    const isSelected = isMulti ? qShownSet.includes(opt) : userAnswers[targetIdx] === opt;
                    const optClass = getOptClassFor(targetIdx, opt, qShownSet);
                    const tf = tfLayout;
                    const tfMark = tf ? (opt.trim().toLowerCase() === 'true' ? '✅ ' : opt.trim().toLowerCase() === 'false' ? '❌ ' : '') : '';
                    const isRippling = rippleTarget?.qIdx === targetIdx && rippleTarget?.optIdx === i;
                    const optDisabled = paused || qForced || (isLiveMode && (qFeedbackHere !== null || qAnswered));
                    const origIdx = q.options.indexOf(opt);
                    const optBlocks = origIdx >= 0 ? q.optionBlocks?.[origIdx] : undefined;

                    if (hasVisualOpts) {
                      return (
                        <div
                          key={`${targetIdx}-${i}`}
                          role={isMulti ? 'checkbox' : 'radio'}
                          tabIndex={optDisabled ? -1 : 0}
                          aria-checked={isSelected}
                          aria-disabled={optDisabled || undefined}
                          aria-label={`Option ${String.fromCharCode(97 + i)}: ${opt}`}
                          data-testid={inPaper ? `option-${targetIdx}-${i}` : 'option'}
                          onClick={() => { if (!optDisabled) handleOptionClickFor(targetIdx, opt, i); }}
                          onKeyDown={(e) => {
                            if (!optDisabled && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              handleOptionClickFor(targetIdx, opt, i);
                            }
                          }}
                          className={`prem-option-btn items-start ${optClass} ${isRippling ? 'prem-ripple' : ''} ${optDisabled ? 'opacity-65 cursor-default' : 'cursor-pointer'}`}
                        >
                          {isMulti
                            ? <span className={`prem-check ${isSelected || optClass === 'prem-opt-correct' ? 'prem-check-on' : ''}`} aria-hidden>✓</span>
                            : null}
                          <span className={`prem-option-letter ${
                            optClass === 'prem-opt-selected' ? 'prem-letter-selected' :
                            optClass === 'prem-opt-correct' ? 'prem-letter-correct' :
                            optClass === 'prem-opt-incorrect' ? 'prem-letter-incorrect' : ''
                          }`}>
                            {String.fromCharCode(97 + i)}
                          </span>
                          <VisualOptionContent
                            text={`${tfMark}${opt}`}
                            blocks={optBlocks}
                            textClassName="leading-relaxed text-left text-[15px] sm:text-base break-words min-w-0 font-semibold"
                          />
                        </div>
                      );
                    }

                    return (
                      <button
                        key={`${targetIdx}-${i}`}
                        onClick={() => handleOptionClickFor(targetIdx, opt, i)}
                        disabled={optDisabled}
                        role={isMulti ? 'checkbox' : 'radio'}
                        aria-checked={isSelected}
                        aria-label={`Option ${String.fromCharCode(97 + i)}: ${opt}`}
                        data-testid={inPaper ? `option-${targetIdx}-${i}` : 'option'}
                        className={`prem-option-btn ${optClass} ${tf ? 'prem-opt-tf' : ''} ${isRippling ? 'prem-ripple' : ''}`}
                      >
                        {isMulti
                          ? <span className={`prem-check ${isSelected || optClass === 'prem-opt-correct' ? 'prem-check-on' : ''}`} aria-hidden>✓</span>
                          : null}
                        <span className={`prem-option-letter ${
                          optClass === 'prem-opt-selected' ? 'prem-letter-selected' :
                          optClass === 'prem-opt-correct' ? 'prem-letter-correct' :
                          optClass === 'prem-opt-incorrect' ? 'prem-letter-incorrect' : ''
                        }`}>
                          {String.fromCharCode(97 + i)}
                        </span>
                        <span className="leading-relaxed text-left text-[15px] sm:text-base break-words min-w-0 font-semibold">
                          {tfMark}{opt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>

        {/* Multiple answers, instant feedback: the answer is locked only when the student presses Check */}
        {isMulti && isLiveMode && !qAnswered && qFeedbackHere === null && (
          <button
            type="button"
            data-testid={inPaper ? `check-multi-${targetIdx}` : 'check-multi'}
            onClick={() => checkMultiFor(targetIdx)}
            disabled={!qPending.length || paused || qForced}
            className="mt-3 w-full rounded-2xl bg-primary px-5 py-3.5 text-sm font-black text-primary-foreground shadow-lg shadow-primary/25 transition-all active:scale-[0.98] disabled:opacity-40 disabled:shadow-none"
          >
            {qPending.length ? `Check answer (${qPending.length} selected)` : 'Select all that apply'}
          </button>
        )}

        {/* Inline Feedback (Live mode) */}
        {isLiveMode && qFeedbackHere !== null && (
          <InlineFeedbackPanel
            q={q}
            userAnswer={qFeedbackHere}
            delay={inPaper ? 0 : (settings.instantFeedbackDelay ?? 3)}
            onNext={handleFeedbackNext}
            isLast={qIsLast}
            questionNumber={targetIdx + 1}
            total={quizData.length}
            rationaleCache={rationaleCache}
            getAiRationale={getAiRationale}
            aiEnabled={!!getAiRationale}
          />
        )}

        {/* Back-nav review */}
        {qBackNavReview && (
          <BackNavReview
            q={q}
            userAnswer={userAnswers[targetIdx] as string}
            rationaleCache={rationaleCache}
            getAiRationale={getAiRationale}
          />
        )}
      </div>
    );
  };

  const openRestartDialog = useCallback(() => {
    pausedBeforeRestartRef.current = paused;
    if (!paused) doPause();
    setShowRestartDialog(true);
  }, [paused, doPause]);

  const cancelRestartDialog = useCallback(() => {
    setShowRestartDialog(false);
    if (!pausedBeforeRestartRef.current) doResume();
  }, [doResume]);

  const confirmRestartQuiz = useCallback(() => {
    setShowRestartDialog(false);
    setNavOpen(false);
    setFeedbackState(null);
    setPendingMap({});
    setDirectPendingMap({});
    setVisited(new Set([0]));
    onRestartQuiz?.();
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    });
  }, [onRestartQuiz]);

  const backCtxRef = useRef({
    showExitDialog,
    showSubmitDialog,
    showRestartDialog,
    editingQuestionIdx,
    sheet,
    navOpen,
    cancelExit,
    cancelRestartDialog,
    closeSheet,
    doResume,
    requestExit,
  });
  backCtxRef.current = {
    showExitDialog,
    showSubmitDialog,
    showRestartDialog,
    editingQuestionIdx,
    sheet,
    navOpen,
    cancelExit,
    cancelRestartDialog,
    closeSheet,
    doResume,
    requestExit,
  };

  // Single mobile Back press (Capacitor hardware back or swipe/popstate fallback) mirrors Exit button exactly:
  // closes open dialogs/sheets/navigator first, otherwise pauses and prompts "Leave this quiz?" -> Save & exit to Drafts.
  useEffect(() => {
    const handleQuizBack = (): boolean => {
      const ctx = backCtxRef.current;
      if (ctx.showExitDialog) { ctx.cancelExit(); return true; }
      if (ctx.showSubmitDialog) { setShowSubmitDialog(false); return true; }
      if (ctx.showRestartDialog) { ctx.cancelRestartDialog(); return true; }
      if (ctx.editingQuestionIdx !== null) { setEditingQuestionIdx(null); ctx.doResume(); return true; }
      if (ctx.sheet !== null) { ctx.closeSheet(); return true; }
      if (ctx.navOpen) { setNavOpen(false); return true; }
      ctx.requestExit();
      return true;
    };
    const unregister = registerBackHandler(handleQuizBack);
    const onExitEvent = () => { handleQuizBack(); };
    window.addEventListener('qmp:quiz-exit-request', onExitEvent);
    return () => {
      unregister();
      window.removeEventListener('qmp:quiz-exit-request', onExitEvent);
    };
  }, []);

  const handleSubmitAll = () => {
    if (answeredCount === 0) {
      toast.error('Answer at least one question before submitting');
      return;
    }
    setShowSubmitDialog(true);
  };

  return (
    <>
      {/* Restart Quiz Confirmation Dialog */}
      <AlertDialog
        open={showRestartDialog}
        onOpenChange={(open) => {
          if (!open) cancelRestartDialog();
          else setShowRestartDialog(true);
        }}
      >
        <AlertDialogContent className="qmp-dialog-track bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground font-bold text-lg">Restart this quiz?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Start fresh from <strong className="text-primary font-bold">Q1</strong> with the same {quizData.length} questions, timer, and quiz settings.
              {answeredCount > 0
                ? ` Your ${answeredCount} answered progress, flags, and elapsed time on this attempt will be reset.`
                : ' All flags and timers will be reset to zero.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel onClick={cancelRestartDialog} className="bg-muted border-border text-foreground hover:bg-muted/80 w-full sm:w-auto">Keep Going</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRestartQuiz} data-testid="confirm-restart-quiz" className="bg-amber-600 hover:bg-amber-500 text-white border-none w-full sm:w-auto font-black">Restart Fresh</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Exit Dialog */}
      <AlertDialog
        open={showExitDialog}
        onOpenChange={(open) => {
          if (open) setShowExitDialog(true);
          else cancelExit();
        }}
      >
        <AlertDialogContent className="qmp-dialog-track bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground font-bold text-lg">Leave this quiz?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Your progress is saved to <strong className="font-bold text-primary">Drafts</strong> (up to 50 saved drafts). Resume it any time from the home screen, on any device you are signed in to. It is not added to your history until you submit.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel onClick={cancelExit} className="bg-muted border-border text-foreground hover:bg-muted/80 w-full sm:w-auto">Continue</AlertDialogCancel>
            <AlertDialogAction onClick={onExitQuiz} data-testid="confirm-exit-quiz" className="bg-primary hover:bg-primary/90 text-primary-foreground border-none w-full sm:w-auto">Save &amp; exit</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Submit Confirmation Dialog */}
      <AlertDialog open={showSubmitDialog} onOpenChange={setShowSubmitDialog}>
        <AlertDialogContent className="qmp-dialog-track bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground font-bold text-lg">Submit All Answers?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              You've answered <strong className="text-primary font-bold">{answeredCount}</strong> of <strong>{quizData.length}</strong> questions.
              {answeredCount < quizData.length && (
                <span className="block mt-1 text-amber-400 font-semibold">
                  ⚠️ {quizData.length - answeredCount} question{quizData.length - answeredCount > 1 ? 's' : ''} unanswered
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel className="bg-muted border-border text-foreground hover:bg-muted/80 w-full sm:w-auto">Go Back</AlertDialogCancel>
            <AlertDialogAction onClick={onSubmitNow ?? onFinish} className="bg-primary hover:brightness-110 text-primary-foreground border-none w-full sm:w-auto font-black">Submit Quiz</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── QUIZ CARD ── */}
      <div
        className={`relative glass-card quiz-screen-card glass-liquid animate-fade-in ${activeSkin.bgClass}`}
        data-ag-quiz-card="1"
        data-testid="quiz-card"
        tabIndex={0}
        onKeyDown={handleKey}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        style={{ outline: 'none' }}
      >
        {/* ═══ PREMIUM HEADER ═══ */}
        <PremiumHeader
          currentIndex={currentIndex}
          totalQuestions={quizData.length}
          answeredCount={answeredCount}
          answered={answeredFlags}
          settings={settings}
          isLiveMode={isLiveMode}
          timeLeft={timeLeft}
          perQTotal={perQTotal}
          accumulatedTime={accumulatedTime}
          totalTimeLeft={totalTimeLeft}
          totalTimerColor={totalTimerColor}
          totalTimerBg={totalTimerBg}
          totalTimerPct={totalTimerPct}
          isFlagged={isFlagged}
          onToggleFlag={() => onToggleFlag(currentIndex)}
          isBookmarked={currentBookmarked}
          onToggleBookmark={handleToggleBookmark}
          bookmarked={bookmarkedMap}
          correctnessMap={correctnessMap}
          bookmarkNotice={bookmarkNotice}
          viewMode={effectiveViewMode}
          onViewModeChange={handleViewModeChange}
          allowPaperMode={canUsePaperMode}
          isPaused={paused}
          onTogglePause={togglePause}
          onPause={doPause}
          onExit={requestExit}
          onEditSettings={onApplySettings ? () => openSheet('settings') : undefined}
          onOpenMode={onApplySettings ? () => openSheet('mode') : undefined}
          onOpenSkin={() => openSheet('skin')}
          modeLabel={isLiveMode ? 'Instant' : settings.mockExamMode ? 'Mock exam' : 'Exam'}
          skinLabel={`${skinInfo.emoji} ${skinInfo.name}`}
          onEditQuestion={onEditQuestion && q?.kind !== 'multiple' ? () => { doPause(); setEditingQuestionIdx(currentIndex); } : undefined}
          onRestartQuiz={onRestartQuiz ? openRestartDialog : undefined}
          currentDifficulty={q?.difficulty}
          navOpen={navOpen}
          onToggleNav={() => setNavOpen(o => !o)}
          saveSignal={saveSignal}
          userAnswers={userAnswers}
          flaggedQuestions={flaggedQuestions}
          visited={visited}
          expired={forcedNext}
          canJump={canJump}
          onJump={idx => {
            if (isLiveMode && feedbackState) setFeedbackState(null);
            onJump(idx);
            if (isPaperMode) scrollToPaperQuestion(idx);
          }}
        />

        {/* ═══ CONTENT SCROLL ═══ */}
        <div
          ref={scrollRef}
          className="quiz-content-scroll px-4 sm:px-6 md:px-10 pt-4"
        >
          {/* Pause Overlay */}
          {paused && (
            <div className="flex flex-col items-center justify-center py-16 animate-fade-in">
              <div className="w-20 h-20 rounded-full bg-primary/10 border-2 border-primary/30 flex items-center justify-center mb-5">
                <Pause className="w-8 h-8 text-primary" />
              </div>
              <h3 className="text-2xl font-black text-foreground mb-2">Quiz Paused</h3>
              <p className="text-sm text-foreground/40 mb-6 text-center max-w-xs">Take a breather! Timer stopped.</p>
              <button onClick={doResume} className="flex items-center gap-2.5 bg-primary hover:brightness-110 text-primary-foreground font-black text-sm px-8 py-3.5 rounded-2xl shadow-lg shadow-primary/25 transition-all active:scale-[0.97]">
                <Play className="w-5 h-5" /> Resume Quiz
              </button>
              <p className="text-xs font-semibold text-foreground/50 mt-4 tabular-nums">Q {currentIndex + 1}/{quizData.length} · {answeredCount} answered</p>
            </div>
          )}

          {!paused && (
            <>
              {/* Premium Question Navigator */}
              <PremiumQuestionNav
                total={quizData.length}
                currentIndex={currentIndex}
                userAnswers={userAnswers}
                flaggedQuestions={flaggedQuestions}
                visited={visited}
                bookmarked={bookmarkedMap}
                canJump={canJump}
                open={navOpen}
                onOpenChange={setNavOpen}
                expired={forcedNext}
                onJump={idx => {
                  if (isLiveMode && feedbackState) setFeedbackState(null);
                  onJump(idx);
                  if (isPaperMode) scrollToPaperQuestion(idx);
                }}
                mode={settings.mode}
                correctnessMap={correctnessMap}
              />

              {isPaperMode ? (
                <div className="prem-paper-list" data-testid="paper-list">
                  {quizData.map((pq, pIdx) => renderQuestionItem(pq, pIdx, true))}
                </div>
              ) : (
                renderQuestionItem(q, currentIndex, false)
              )}
            </>
          )}

          <div className="h-4" />
        </div>

        {/* ═══ PREMIUM FOOTER ═══ */}
        <PremiumFooter
          currentIndex={currentIndex}
          totalQuestions={quizData.length}
          isLast={isLast}
          isLiveMode={isLiveMode}
          isPaused={paused}
          feedbackActive={feedbackAnswer !== null}
          showMockExamMode={!!settings.mockExamMode}
          answeredCount={answeredCount}
          canGoPrev={canGoPrev}
          onPrev={handleHeaderPrev}
          onNext={handleHeaderNext}
          onFinish={handleSubmitAll}
        />
      </div>

      {/* Question Edit Modal */}
      {editingQuestionIdx !== null && onEditQuestion && (
        <QuestionEditModal
          question={quizData[editingQuestionIdx]}
          questionIndex={editingQuestionIdx}
          onSave={(idx, updated) => {
            onEditQuestion(idx, updated);
            setEditingQuestionIdx(null);
            doResume();
            toast.success('✏️ Question updated');
          }}
          onClose={() => { setEditingQuestionIdx(null); doResume(); }}
        />
      )}

      {/* Sheets opened from the ⋯ menu */}
      {sheet === 'settings' && onApplySettings && (
        <QuizSettingsSheet
          settings={settings} answeredCount={answeredCount} onClose={closeSheet}
          run={{ questionCount: quizData.length, timeLeftPerQ, forcedNext, totalTimeLeft, accumulatedTime }}
          onApply={(next, policy) => { onApplySettings(next, policy); closeSheet(); }}
        />
      )}
      {sheet === 'mode' && onApplySettings && (
        <ModeSheet
          settings={settings} answeredCount={answeredCount} onClose={closeSheet}
          run={{ questionCount: quizData.length, timeLeftPerQ, forcedNext, totalTimeLeft, accumulatedTime }}
          onApply={(next, policy) => { onApplySettings(next, policy); closeSheet(); }}
        />
      )}
      <SkinSheet open={sheet === 'skin'} onClose={closeSheet} />

      {/* Floating Zoom Control — fixed outside quiz card, above bottom nav */}
      <ZoomControl />
    </>
  );
}

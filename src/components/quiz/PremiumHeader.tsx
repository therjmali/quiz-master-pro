import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Clock, Flag, Settings2, LogOut, Pause, Play, Bookmark, Pencil, ZoomIn,
  MoreHorizontal, Zap, Palette, Layers, ScrollText, RotateCcw,
} from 'lucide-react';
import { formatNegMarks, formatTimeColon } from '../../utils/scoring';
import { getSubjectColors } from '../../utils/subjects';
import { QuizSettings } from '../../types/quiz';
import CountdownCircle from './CountdownCircle';
import HeaderQuestionDock from './HeaderQuestionDock';
import SegmentedProgress from './SegmentedProgress';
import { useZoom, ZOOM_DEFAULT } from '../../platform/zoom';

interface Props {
  currentIndex: number;
  totalQuestions: number;
  answeredCount: number;
  /** answered[i] = question i has an answer (drives the segmented progress bar) */
  answered: readonly boolean[];
  settings: QuizSettings;
  isLiveMode: boolean;
  // Timer
  timeLeft: number;
  perQTotal: number;
  accumulatedTime: number;
  totalTimeLeft: number;
  totalTimerColor: string;
  totalTimerBg: string;
  totalTimerPct: number;
  // Flags
  isFlagged: boolean;
  onToggleFlag: () => void;
  // Bookmark & layout mode
  isBookmarked: boolean;
  onToggleBookmark: () => void;
  bookmarked?: readonly boolean[];
  correctnessMap?: (boolean | null)[] | null;
  bookmarkNotice?: { action: 'added' | 'removed'; nonce: number } | null;
  viewMode?: 'card' | 'paper';
  onViewModeChange?: (mode: 'card' | 'paper') => void;
  allowPaperMode?: boolean;
  // Controls
  isPaused: boolean;
  onTogglePause: () => void;
  onPause: () => void;
  onExit: () => void;
  onEditSettings?: () => void;
  onEditQuestion?: () => void;
  currentDifficulty?: string;
  /** Question navigator (palette) open state — the title block toggles it. */
  navOpen?: boolean;
  onToggleNav?: () => void;
  /** Incremented each time auto-save fires */
  saveSignal?: number;
  /** Short name of the current mode, shown in the ⋯ menu. */
  modeLabel?: string;
  onOpenMode?: () => void;
  onOpenSkin?: () => void;
  skinLabel?: string;
  /** Restart the active quiz cleanly from Q1 (confirmation handled by caller). */
  onRestartQuiz?: () => void;
  // Compact header question navigator dock (shifted out of footer)
  userAnswers?: (string | null)[];
  flaggedQuestions?: boolean[];
  visited?: Set<number>;
  expired?: readonly boolean[];
  canJump?: (idx: number) => boolean;
  onJump?: (idx: number) => void;
}

const diffDot = (d?: string) =>
  d === 'easy' ? '🟢' : d === 'hard' ? '🔴' : '🟡';

/** Progress ring used when there is no per-question countdown — crisp % badge centered inside. */
function ProgressRing({ pct }: { pct: number }) {
  const r = 19; const c = 2 * Math.PI * r;
  const rounded = Math.round(pct);
  return (
    <div className="qh-ring" role="img" aria-label={`${rounded} percent answered`}>
      <svg viewBox="0 0 48 48" className="w-full h-full -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="4" stroke="currentColor" className="text-foreground/10" />
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="4" strokeLinecap="round" stroke="hsl(var(--primary))"
          strokeDasharray={c} strokeDashoffset={c - (c * Math.min(100, Math.max(0, pct))) / 100}
          style={{ transition: 'stroke-dashoffset 0.5s ease' }} />
      </svg>
      <span className="qh-ring-label" aria-hidden="true">{rounded}%</span>
    </div>
  );
}

export default function PremiumHeader({
  currentIndex, totalQuestions, answeredCount, answered, settings, isLiveMode: _isLiveMode,
  timeLeft, perQTotal, accumulatedTime,
  totalTimeLeft, totalTimerColor, totalTimerBg, totalTimerPct,
  isFlagged, onToggleFlag,
  isBookmarked, onToggleBookmark,
  bookmarked, correctnessMap, bookmarkNotice,
  viewMode = 'card', onViewModeChange, allowPaperMode = true,
  isPaused, onTogglePause,
  onPause, onExit, onEditSettings, onEditQuestion,
  currentDifficulty, navOpen = false, onToggleNav,
  saveSignal = 0,
  modeLabel, onOpenMode, onOpenSkin, skinLabel,
  onRestartQuiz,
  userAnswers, flaggedQuestions, visited, expired, canJump, onJump,
}: Props) {
  const [showSaved, setShowSaved] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [centerNonce, setCenterNonce] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const zoom = useZoom();
  const isDefault = zoom === ZOOM_DEFAULT;

  useEffect(() => {
    if (saveSignal <= 0) return;
    setShowSaved(true);
    const id = setTimeout(() => setShowSaved(false), 1800);
    return () => clearTimeout(id);
  }, [saveSignal]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false); };
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  const perQ = settings.timerMode === 'per-question';
  const answeredPct = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
  const left = Math.max(0, totalQuestions - answeredCount);
  const showCorrectness = _isLiveMode && !!correctnessMap;

  const counts = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let flagged = 0;
    let marked = 0;
    for (let i = 0; i < totalQuestions; i++) {
      const ua = userAnswers?.[i];
      if (showCorrectness && ua !== null && ua !== undefined) {
        if (correctnessMap?.[i] === true) correct++;
        else if (correctnessMap?.[i] === false) wrong++;
      }
      if ((ua === null || ua === undefined) && visited?.has(i) && i !== currentIndex) skipped++;
      if (flaggedQuestions?.[i]) flagged++;
      if (bookmarked?.[i]) marked++;
    }
    return { correct, wrong, skipped, flagged, marked };
  }, [totalQuestions, showCorrectness, userAnswers, correctnessMap, visited, currentIndex, flaggedQuestions, bookmarked]);

  const closeAnd = (fn?: () => void) => () => { setMenuOpen(false); fn?.(); };
  const hasDock = totalQuestions > 0 && !!onJump && !!userAnswers;

  return (
    <div className="qh premium-quiz-header flex-shrink-0 sticky top-0 z-30">
      <div className="qh-row">
        {/* ── Unified Lead Status + Horizontal Question Dock Hub ── */}
        <div className="qh-nav-hub" data-testid="header-nav-hub">
          <button
            type="button"
            onClick={() => (hasDock ? setCenterNonce(n => n + 1) : onToggleNav?.())}
            aria-label={`Question ${currentIndex + 1} of ${totalQuestions}. ${answeredCount} attempted, ${left} left.${hasDock ? ' Tap to center active question.' : ''}`}
            className="qh-lead"
          >
            {perQ ? <CountdownCircle timeLeft={timeLeft} totalTime={perQTotal} /> : <ProgressRing pct={answeredPct} />}
            <span className="qh-text">
              <span className="qh-title">
                Q{currentIndex + 1}<span className="qh-of">/{totalQuestions}</span>
                <span className="qh-dot" title={currentDifficulty || 'medium'} aria-hidden="true">{diffDot(currentDifficulty)}</span>
                {showSaved && <span className="qh-saved" aria-hidden="true">💾</span>}
                {bookmarkNotice && (
                  <span
                    key={bookmarkNotice.nonce}
                    data-testid="top-bookmark-status"
                    className={`qh-bm-status ${bookmarkNotice.action === 'added' ? 'is-added' : 'is-removed'}`}
                  >
                    {bookmarkNotice.action === 'added' ? '🔖 Bookmarked' : 'Bookmark removed'}
                  </span>
                )}
              </span>
              <span className="qh-sub">
                {showCorrectness ? (
                  <>
                    <span className="text-emerald-500 font-extrabold">✓{counts.correct}</span>
                    <span className="mx-1 opacity-40">·</span>
                    <span className="text-rose-500 font-extrabold">✕{counts.wrong}</span>
                    <span className="mx-1 opacity-40">·</span>
                    <span>○{left}</span>
                  </>
                ) : (
                  <>
                    <span className="text-primary font-extrabold">●{answeredCount}</span>
                    <span className="mx-1 opacity-40">·</span>
                    <span>○{left}</span>
                  </>
                )}
                {counts.marked > 0 && <span className="ml-1.5 text-blue-500 font-bold">🔖{counts.marked}</span>}
                {counts.flagged > 0 && <span className="ml-1.5 text-amber-500 font-bold">🚩{counts.flagged}</span>}
              </span>
            </span>
          </button>

          {hasDock && (
            <>
              <span className="qh-hub-div" aria-hidden="true" />
              <HeaderQuestionDock
                currentIndex={currentIndex}
                totalQuestions={totalQuestions}
                isLiveMode={_isLiveMode}
                userAnswers={userAnswers}
                flaggedQuestions={flaggedQuestions}
                visited={visited}
                bookmarked={bookmarked}
                correctnessMap={correctnessMap}
                expired={expired}
                canJump={canJump}
                onJump={onJump}
                navOpen={navOpen}
                onToggleNav={onToggleNav}
                centerNonce={centerNonce}
              />
            </>
          )}
        </div>

        {/* ── Timer pill ── */}
        {settings.timerMode === 'total' ? (
          <div className={`qh-pill ${totalTimerBg} ${totalTimerPct < 0.25 ? 'animate-pulse' : ''}`} role="timer" aria-label="Total time left">
            <Clock className={`w-3.5 h-3.5 flex-shrink-0 ${totalTimerColor}`} aria-hidden="true" />
            <span className={`font-mono font-black ${totalTimerColor} tabular-nums`}>{formatTimeColon(totalTimeLeft)}</span>
          </div>
        ) : (
          <div className="qh-pill qh-pill-elapsed" aria-label="Time elapsed">
            <Clock className="w-3.5 h-3.5 text-emerald-500/80 flex-shrink-0" aria-hidden="true" />
            <span className="font-mono font-bold text-emerald-500 tabular-nums">{formatTimeColon(accumulatedTime)}</span>
          </div>
        )}

        {/* ── Actions: flip view · bookmark (save) · pause · menu · exit ── */}
        <div className="qh-actions">
          {allowPaperMode && onViewModeChange && (
            <button
              type="button"
              onClick={() => onViewModeChange(viewMode === 'paper' ? 'card' : 'paper')}
              aria-label={viewMode === 'paper' ? 'Flip to single-card view' : 'Flip to paper scroll view'}
              aria-pressed={viewMode === 'paper'}
              data-testid="quiz-view-toggle"
              title={viewMode === 'paper' ? 'Scroll Paper view (tap to flip to Card)' : 'Card view (tap to flip to Scroll Paper)'}
              className={`qh-btn qh-flip-btn ${viewMode === 'paper' ? 'is-paper' : 'is-card'}`}
            >
              <span key={viewMode} className="qh-flip-face" aria-hidden="true">
                {viewMode === 'paper' ? <ScrollText className="w-4 h-4" /> : <Layers className="w-4 h-4" />}
              </span>
              <span className="qh-flip-label">{viewMode === 'paper' ? 'Scroll' : 'Card'}</span>
            </button>
          )}
          <button onClick={onToggleBookmark} aria-label={isBookmarked ? 'Remove Bookmark' : 'Bookmark'} aria-pressed={isBookmarked}
            data-bookmarked={isBookmarked} className={`qh-btn ${isBookmarked ? 'is-mark' : ''}`}>
            {isBookmarked ? <span className="text-[1.05rem] leading-none" aria-hidden="true">🔖</span> : <Bookmark className="w-4 h-4" />}
          </button>
          <button onClick={onTogglePause} aria-label={isPaused ? 'Resume quiz' : 'Pause quiz'} aria-pressed={isPaused}
            className={`qh-btn ${isPaused ? 'is-resume' : 'is-pause'}`}>{isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}</button>

          <div className="relative" ref={menuRef}>
            <button onClick={() => setMenuOpen(o => !o)} aria-label="More options" aria-haspopup="menu" aria-expanded={menuOpen}
              className={`qh-btn ${menuOpen ? 'is-open' : ''} ${isFlagged && !menuOpen ? 'has-flag' : ''}`}>
              <MoreHorizontal className="w-4 h-4" />
              {isFlagged && <span className="qh-flagdot" aria-hidden="true" />}
            </button>
            {menuOpen && (
              <div role="menu" className="qh-menu">
                {/* Section 6: Rich compact live Quiz Status Card inside ⋯ menu */}
                <div data-testid="menu-quiz-status" className="mb-1.5 rounded-xl border border-border/80 bg-foreground/[0.035] p-2.5 text-left">
                  <div className="flex items-start gap-2.5">
                    <div className="shrink-0 scale-90 origin-top-left">
                      <ProgressRing pct={answeredPct} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-black text-foreground leading-snug break-words">
                        {settings.quizTitle?.trim() || 'Active Quiz'}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {settings.subject?.trim() && (
                          <span className={`px-1.5 py-px rounded border text-[9px] font-bold ${getSubjectColors(settings.subject).badge}`}>
                            {settings.subject}
                          </span>
                        )}
                        <span className="text-[10px] font-black text-foreground/75 tabular-nums">
                          Q {currentIndex + 1}/{totalQuestions}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-bold text-foreground/70">
                    <span>●{answeredCount} answered</span>
                    <span>○{left} left</span>
                    <span>⏭{counts.skipped} skipped</span>
                    {counts.marked > 0 && <span className="text-blue-500">🔖{counts.marked}</span>}
                    {counts.flagged > 0 && <span className="text-amber-500">🚩{counts.flagged}</span>}
                  </div>
                  {showCorrectness && (
                    <div className="mt-1 flex items-center gap-2 text-[10px] font-extrabold">
                      <span className="text-emerald-500">✓{counts.correct} right</span>
                      <span className="text-rose-500">✕{counts.wrong} wrong</span>
                    </div>
                  )}

                  <div className="mt-2 pt-1.5 border-t border-border/60 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] font-semibold text-foreground/55">
                    <span className="font-mono font-bold text-foreground/75">
                      ⏱ {formatTimeColon(settings.timerMode === 'total' ? totalTimeLeft : accumulatedTime)}
                    </span>
                    <span>·</span>
                    <span>{modeLabel || (_isLiveMode ? 'Instant' : settings.mockExamMode ? 'Mock exam' : 'Exam')}</span>
                    <span>·</span>
                    <span>+{settings.marksPerQuestion} / {settings.negativeMarking ? `−${formatNegMarks(settings.negativeMarks)}` : 'No neg'}</span>
                    <span>·</span>
                    <span>Pass {settings.passMark}%</span>
                  </div>
                </div>

                <button role="menuitem" className={`qh-menu-item ${isFlagged ? 'is-on' : ''}`} onClick={closeAnd(onToggleFlag)}>
                  <Flag className="w-4 h-4" fill={isFlagged ? 'currentColor' : 'none'} />{isFlagged ? 'Remove flag' : 'Flag for review'}
                </button>
                {onEditQuestion && (
                  <button role="menuitem" className="qh-menu-item" onClick={closeAnd(onEditQuestion)}><Pencil className="w-4 h-4" />Edit question</button>
                )}
                <div className="qh-menu-sep" aria-hidden="true" />
                {onEditSettings && (
                  <button role="menuitem" data-testid="menu-settings" className="qh-menu-item" onClick={closeAnd(onEditSettings)}><Settings2 className="w-4 h-4" />Quiz settings</button>
                )}
                {onOpenMode && (
                  <button role="menuitem" data-testid="menu-mode" className="qh-menu-item" onClick={closeAnd(onOpenMode)}><Zap className="w-4 h-4" />Switch mode{modeLabel && <span className="qh-menu-tag">{modeLabel}</span>}</button>
                )}
                {onOpenSkin && (
                  <button role="menuitem" data-testid="menu-skin" className="qh-menu-item" onClick={closeAnd(onOpenSkin)}><Palette className="w-4 h-4" />App &amp; Quiz skin{skinLabel && <span className="qh-menu-tag">{skinLabel}</span>}</button>
                )}
                <div className="qh-menu-sep" aria-hidden="true" />
                {onRestartQuiz && (
                  <button
                    role="menuitem"
                    data-testid="menu-restart"
                    className="qh-menu-item text-amber-600 dark:text-amber-400"
                    onClick={closeAnd(onRestartQuiz)}
                  >
                    <RotateCcw className="w-4 h-4" />Restart quiz
                  </button>
                )}
                <button role="menuitem" className="qh-menu-item" onClick={closeAnd(() => window.dispatchEvent(new Event('qmp:zoom-panel')))}>
                  <ZoomIn className="w-4 h-4" />Interface zoom <span className={`ml-auto text-xs font-black ${isDefault ? 'text-foreground/40' : 'text-amber-500'}`}>{zoom}%</span>
                </button>
              </div>
            )}
          </div>

          <button onClick={() => { onPause(); onExit(); }} aria-label="Exit quiz" className="qh-btn is-exit"><LogOut className="w-4 h-4" /></button>
        </div>
      </div>

      {/* ── Segmented progress: top horizontal bar with mode-aware fills + bookmark pips ── */}
      <SegmentedProgress
        answered={answered}
        currentIndex={currentIndex}
        mode={settings.mode}
        correctnessMap={correctnessMap}
        bookmarked={bookmarked}
      />
    </div>
  );
}

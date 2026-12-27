import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Send, X } from 'lucide-react';
import { getVisiblePillWindow, resolveQuestionNavStatus } from '../../utils/quizNav';

interface Props {
  currentIndex: number;
  totalQuestions: number;
  isLast: boolean;
  isLiveMode: boolean;
  isPaused: boolean;
  feedbackActive: boolean;
  showMockExamMode: boolean;
  answeredCount: number;
  /** False when every earlier question is expired/locked. */
  canGoPrev?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onFinish: () => void;
  /** Always-visible horizontal scrolling question status navigator in footer */
  userAnswers?: (string | null)[];
  flaggedQuestions?: boolean[];
  visited?: Set<number>;
  bookmarked?: boolean[];
  correctnessMap?: (boolean | null)[] | null;
  expired?: boolean[];
  canJump?: (idx: number) => boolean;
  onJump?: (idx: number) => void;
}

const PILL_WIDTH = 36;
const PILL_GAP = 6;
const PILL_STRIDE = PILL_WIDTH + PILL_GAP;

export default function PremiumFooter({
  currentIndex, totalQuestions, isLast, isLiveMode, isPaused,
  feedbackActive, showMockExamMode, answeredCount, canGoPrev = true, onPrev, onNext, onFinish,
  userAnswers, flaggedQuestions, visited, bookmarked, correctnessMap, expired, canJump, onJump,
}: Props) {
  const showFooterNav = !isLiveMode || !feedbackActive;
  const disabled = isPaused || (isLiveMode && feedbackActive);
  const mode: 'live' | 'submit' = isLiveMode ? 'live' : 'submit';
  const showCorrectness = isLiveMode && !!correctnessMap;

  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState({ left: 0, width: 320 });

  // Measure horizontal scroller width once and on resize so 10k-Q window stays O(1)
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const sync = () => setScrollState(prev => (
      prev.width === el.clientWidth ? prev : { left: el.scrollLeft, width: el.clientWidth || 320 }
    ));
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  // Auto-scroll smoothly horizontally to keep current question centered in the footer strip
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || totalQuestions <= 0) return;
    const vw = el.clientWidth || 320;
    const targetLeft = Math.max(0, currentIndex * PILL_STRIDE - (vw - PILL_WIDTH) / 2);
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ left: targetLeft, behavior: 'smooth' });
    } else {
      el.scrollLeft = targetLeft;
    }
    setScrollState({ left: targetLeft, width: vw });
  }, [currentIndex, totalQuestions]);

  const counts = useMemo(() => {
    let correct = 0, wrong = 0, flagged = 0, marked = 0;
    if (totalQuestions > 0) {
      for (let i = 0; i < totalQuestions; i++) {
        if (showCorrectness && userAnswers?.[i] !== null && userAnswers?.[i] !== undefined) {
          if (correctnessMap?.[i] === true) correct++;
          else if (correctnessMap?.[i] === false) wrong++;
        }
        if (flaggedQuestions?.[i]) flagged++;
        if (bookmarked?.[i]) marked++;
      }
    }
    return { correct, wrong, left: Math.max(0, totalQuestions - answeredCount), flagged, marked };
  }, [totalQuestions, showCorrectness, userAnswers, correctnessMap, flaggedQuestions, bookmarked, answeredCount]);

  const win = useMemo(
    () => getVisiblePillWindow(totalQuestions, scrollState.left, scrollState.width, currentIndex, PILL_STRIDE, 24),
    [totalQuestions, scrollState.left, scrollState.width, currentIndex],
  );

  const progressPct = totalQuestions > 0 ? Math.min(100, Math.round((answeredCount / totalQuestions) * 100)) : 0;
  const correctPct = showCorrectness && totalQuestions > 0 ? Math.round((counts.correct / totalQuestions) * 100) : 0;
  const wrongPct = showCorrectness && totalQuestions > 0 ? Math.round((counts.wrong / totalQuestions) * 100) : 0;

  return (
    <div className="premium-quiz-footer flex-shrink-0">
      {/* ── Always-Visible Uncollapsed Horizontal Question Status Dock ── */}
      {totalQuestions > 0 && onJump && userAnswers && (
        <div
          className="px-3 sm:px-5 pt-2 pb-1 border-b border-foreground/[0.06] space-y-1.5"
          data-testid="footer-question-strip"
        >
          {/* Slim status summary + progress track */}
          <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold tabular-nums">
            <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar whitespace-nowrap">
              {showCorrectness ? (
                <>
                  <span className="inline-flex items-center gap-1 text-emerald-500">✅ {counts.correct}</span>
                  <span className="inline-flex items-center gap-1 text-rose-500">❌ {counts.wrong}</span>
                  <span className="text-foreground/45">○ {counts.left} left</span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 text-primary">● {answeredCount} attempted</span>
                  <span className="text-foreground/45">○ {counts.left} not attempted</span>
                </>
              )}
              {counts.marked > 0 && <span className="text-blue-500">🔖 {counts.marked}</span>}
              {counts.flagged > 0 && <span className="text-amber-500">🚩 {counts.flagged}</span>}
            </div>
            <span className="shrink-0 text-foreground/45">
              Q{currentIndex + 1}/{totalQuestions}
            </span>
          </div>

          <div className="h-1 w-full rounded-full bg-foreground/[0.08] overflow-hidden flex" aria-hidden="true">
            {showCorrectness ? (
              <>
                {correctPct > 0 && <div className="h-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${correctPct}%` }} />}
                {wrongPct > 0 && <div className="h-full bg-rose-500 transition-[width] duration-300" style={{ width: `${wrongPct}%` }} />}
              </>
            ) : (
              <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${progressPct}%` }} />
            )}
          </div>

          {/* Horizontal Auto-Scrolling Numbered Pills */}
          <div
            ref={scrollerRef}
            onScroll={e => {
              const el = e.currentTarget;
              setScrollState({ left: el.scrollLeft, width: el.clientWidth || 320 });
            }}
            className="flex items-center overflow-x-auto no-scrollbar scroll-smooth py-1"
            role="navigation"
            aria-label="Question status strip"
          >
            {win.leftPadPx > 0 && <div className="shrink-0" style={{ width: win.leftPadPx }} aria-hidden="true" />}
            {Array.from({ length: Math.max(0, win.end - win.start + 1) }, (_, offset) => {
              const i = win.start + offset;
              const isAnswered = userAnswers[i] !== null && userAnswers[i] !== undefined;
              const corr = correctnessMap?.[i] ?? null;
              const status = resolveQuestionNavStatus(i, currentIndex, isAnswered, mode, corr, visited?.has(i));
              const isCurrent = i === currentIndex;
              const isFlagged = !!flaggedQuestions?.[i];
              const isMarked = !!bookmarked?.[i];
              const allowed = !canJump || canJump(i);

              let pillClass = 'bg-foreground/[0.04] border-foreground/15 text-foreground/60';
              if (status === 'correct') pillClass = 'bg-emerald-500/90 border-emerald-500 text-white shadow-sm';
              else if (status === 'wrong') pillClass = 'bg-rose-500/90 border-rose-500 text-white shadow-sm';
              else if (status === 'attempted') pillClass = 'bg-primary border-primary text-primary-foreground shadow-sm';
              else if (status === 'skipped') pillClass = 'bg-transparent border-dashed border-foreground/35 text-foreground/70';

              if (isCurrent) {
                const liveSelfTone = showCorrectness && isAnswered
                  ? corr === true
                    ? 'bg-emerald-500 text-white border-emerald-400 ring-2 ring-emerald-500/35'
                    : corr === false
                      ? 'bg-rose-500 text-white border-rose-400 ring-2 ring-rose-500/35'
                      : 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/35'
                  : 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/35';
                pillClass = `${liveSelfTone} shadow-md scale-[1.06] z-10`;
              }

              return (
                <button
                  key={i}
                  type="button"
                  disabled={!allowed}
                  onClick={() => allowed && onJump(i)}
                  data-qpill={i}
                  data-status={status}
                  aria-current={isCurrent ? 'step' : undefined}
                  aria-label={`Question ${i + 1}${isMarked ? ', bookmarked' : ''}${isFlagged ? ', flagged' : ''}`}
                  style={{
                    width: PILL_WIDTH,
                    height: 34,
                    marginRight: i < totalQuestions - 1 ? PILL_GAP : 0,
                    minWidth: PILL_WIDTH,
                    minHeight: 34,
                  }}
                  className={`relative shrink-0 rounded-xl border text-[11px] font-black tabular-nums flex items-center justify-center transition-transform duration-150 active:scale-95 ${pillClass} ${
                    allowed ? 'cursor-pointer' : 'opacity-35 cursor-not-allowed'
                  }`}
                >
                  <span>{i + 1}</span>
                  {showCorrectness && isAnswered && (
                    <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-background border border-current flex items-center justify-center" aria-hidden="true">
                      {corr === true
                        ? <Check className="w-2.5 h-2.5 text-emerald-500" strokeWidth={4} />
                        : <X className="w-2.5 h-2.5 text-rose-500" strokeWidth={4} />}
                    </span>
                  )}
                  {!showCorrectness && isAnswered && !isCurrent && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-primary-foreground ring-1 ring-primary" aria-hidden="true" />
                  )}
                  {isFlagged && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 ring-1 ring-background" aria-hidden="true" />
                  )}
                  {isMarked && (
                    <span className="absolute top-0 left-0 w-0 h-0 border-t-[8px] border-r-[8px] border-t-blue-500 border-r-transparent rounded-tl-xl" aria-hidden="true" />
                  )}
                  {expired?.[i] && !isCurrent && (
                    <span className="sr-only">Locked</span>
                  )}
                </button>
              );
            })}
            {win.rightPadPx > 0 && <div className="shrink-0" style={{ width: win.rightPadPx }} aria-hidden="true" />}
          </div>
        </div>
      )}

      {/* ── Primary Previous / Submit All / Next Controls ── */}
      <div className="flex items-center gap-2 px-3 sm:px-5 py-2">
        {/* Previous */}
        {!showMockExamMode && showFooterNav && (
          <button
            onClick={onPrev}
            disabled={disabled || currentIndex === 0 || !canGoPrev}
            aria-label="Previous"
            className="prem-footer-prev"
          >
            <ChevronLeft className="w-5 h-5" />
            <span className="text-sm font-bold">Previous</span>
          </button>
        )}

        {/* Submit All — center dominant */}
        <button
          onClick={onFinish}
          disabled={disabled}
          className="prem-footer-submit"
        >
          <span className="font-black text-sm">Submit All</span>
          <Send className="w-4 h-4" />
        </button>

        {/* Next / Finish */}
        {showFooterNav && (
          <button
            onClick={isLast ? onFinish : onNext}
            disabled={disabled}
            aria-label={isLast ? 'Finish' : 'Next'}
            className={`prem-footer-next ${isLast ? 'prem-footer-finish' : ''}`}
          >
            <span className="text-sm font-bold">{isLast ? 'Finish' : 'Next'}</span>
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {!showFooterNav && (
          <div className="flex-1 flex items-center justify-center text-foreground/20 text-xs font-bold h-12 rounded-2xl border border-foreground/[0.06]">
            ↓ See result below
          </div>
        )}
      </div>
    </div>
  );
}

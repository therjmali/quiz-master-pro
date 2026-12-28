import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { getVisiblePillWindow, resolveQuestionNavStatus } from '../../utils/quizNav';

interface Props {
  currentIndex: number;
  totalQuestions: number;
  answeredCount: number;
  isLiveMode: boolean;
  userAnswers: (string | null)[];
  flaggedQuestions?: boolean[];
  visited?: Set<number>;
  bookmarked?: readonly boolean[];
  correctnessMap?: (boolean | null)[] | null;
  expired?: readonly boolean[];
  canJump?: (idx: number) => boolean;
  onJump: (idx: number) => void;
}

const PILL_WIDTH = 30;
const PILL_GAP = 4;
const PILL_STRIDE = PILL_WIDTH + PILL_GAP;

export default function HeaderQuestionDock({
  currentIndex,
  totalQuestions,
  answeredCount,
  isLiveMode,
  userAnswers,
  flaggedQuestions,
  visited,
  bookmarked,
  correctnessMap,
  expired,
  canJump,
  onJump,
}: Props) {
  const mode: 'live' | 'submit' = isLiveMode ? 'live' : 'submit';
  const showCorrectness = isLiveMode && !!correctnessMap;

  const dockRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const hasCenteredRef = useRef(false);
  const [dockWidth, setDockWidth] = useState(0);
  const [scrollState, setScrollState] = useState({ left: 0, width: 280 });

  useEffect(() => {
    hasCenteredRef.current = false;
  }, [totalQuestions]);

  // Measure dock + horizontal scroller viewport cleanly via ResizeObserver (with window fallback)
  useEffect(() => {
    const scroller = scrollerRef.current;
    const dock = dockRef.current;
    if (!scroller) return;

    const sync = () => {
      const vw = scroller.clientWidth || 280;
      const dw = dock?.clientWidth || vw;
      setDockWidth(prev => (prev === dw ? prev : dw));
      setScrollState(prev => (prev.width === vw && prev.left === scroller.scrollLeft
        ? prev
        : { left: scroller.scrollLeft, width: vw }));
    };

    sync();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync);
      ro.observe(scroller);
      if (dock && dock !== scroller) ro.observe(dock);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  // Auto-scroll smoothly horizontally to keep the current question pill centered
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || totalQuestions <= 0) return;
    const vw = el.clientWidth || 280;
    const totalContentW = Math.max(0, totalQuestions * PILL_STRIDE - PILL_GAP);
    const maxScroll = Math.max(0, totalContentW - vw);
    const targetLeft = Math.max(0, Math.min(maxScroll, currentIndex * PILL_STRIDE - (vw - PILL_WIDTH) / 2));

    const behavior: ScrollBehavior = hasCenteredRef.current ? 'smooth' : 'auto';
    hasCenteredRef.current = true;
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ left: targetLeft, behavior });
    } else {
      el.scrollLeft = targetLeft;
    }
    setScrollState({ left: targetLeft, width: vw });
  }, [currentIndex, totalQuestions, scrollState.width]);

  const counts = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    let flagged = 0;
    let marked = 0;
    for (let i = 0; i < totalQuestions; i++) {
      if (showCorrectness && userAnswers[i] !== null && userAnswers[i] !== undefined) {
        if (correctnessMap?.[i] === true) correct++;
        else if (correctnessMap?.[i] === false) wrong++;
      }
      if (flaggedQuestions?.[i]) flagged++;
      if (bookmarked?.[i]) marked++;
    }
    return {
      correct,
      wrong,
      left: Math.max(0, totalQuestions - answeredCount),
      flagged,
      marked,
    };
  }, [totalQuestions, showCorrectness, userAnswers, correctnessMap, flaggedQuestions, bookmarked, answeredCount]);

  const win = useMemo(
    () => getVisiblePillWindow(totalQuestions, scrollState.left, scrollState.width, currentIndex, PILL_STRIDE, 24),
    [totalQuestions, scrollState.left, scrollState.width, currentIndex],
  );

  if (totalQuestions <= 0) return null;

  const totalContentW = Math.max(0, totalQuestions * PILL_STRIDE - PILL_GAP);
  const maxScroll = Math.max(0, totalContentW - scrollState.width);
  const canScrollL = maxScroll > 2 && scrollState.left > 4;
  const canScrollR = maxScroll > 2 && scrollState.left < maxScroll - 4;
  const maskClass = canScrollL && canScrollR
    ? 'is-mask-both'
    : canScrollL
      ? 'is-mask-l'
      : canScrollR
        ? 'is-mask-r'
        : '';

  // Keep status telemetry crisp when there is comfortable dock space; prioritize pills if tight
  const showMeta = dockWidth === 0 || dockWidth >= 250;

  return (
    <div ref={dockRef} className="qh-dock" data-testid="header-question-dock">
      {showMeta && (
        <div className="qh-dock-meta" aria-hidden="true">
          {showCorrectness ? (
            <>
              <span className="inline-flex items-center gap-0.5 text-emerald-500">✓{counts.correct}</span>
              <span className="inline-flex items-center gap-0.5 text-rose-500">✕{counts.wrong}</span>
              <span className="text-foreground/45">○{counts.left}</span>
            </>
          ) : (
            <>
              <span className="text-primary">●{answeredCount}</span>
              <span className="text-foreground/45">○{counts.left}</span>
            </>
          )}
          {counts.marked > 0 && <span className="text-blue-500">🔖{counts.marked}</span>}
          {counts.flagged > 0 && <span className="text-amber-500">🚩{counts.flagged}</span>}
        </div>
      )}

      <div
        ref={scrollerRef}
        onScroll={e => {
          const el = e.currentTarget;
          setScrollState({ left: el.scrollLeft, width: el.clientWidth || 280 });
        }}
        onWheel={e => {
          const el = e.currentTarget;
          if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollLeft += e.deltaY;
          }
        }}
        className={`qh-dock-scroller no-scrollbar ${maskClass}`}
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

          let pillClass = 'bg-background/70 border-foreground/15 text-foreground/65 hover:border-primary/40 hover:text-foreground';
          if (status === 'correct') pillClass = 'bg-emerald-500/95 border-emerald-500 text-white shadow-sm';
          else if (status === 'wrong') pillClass = 'bg-rose-500/95 border-rose-500 text-white shadow-sm';
          else if (status === 'attempted') pillClass = 'bg-primary/90 border-primary text-primary-foreground shadow-sm';
          else if (status === 'skipped') pillClass = 'bg-amber-500/[0.08] border-dashed border-amber-500/55 text-foreground/80';

          if (isCurrent) {
            const liveSelfTone = showCorrectness && isAnswered
              ? corr === true
                ? 'bg-emerald-500 text-white border-emerald-400 ring-2 ring-emerald-500/35'
                : corr === false
                  ? 'bg-rose-500 text-white border-rose-400 ring-2 ring-rose-500/35'
                  : 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/35'
              : 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/35';
            pillClass = `${liveSelfTone} shadow-sm z-10`;
          }

          const digitClass = i + 1 >= 1000
            ? 'text-[9px] tracking-tighter'
            : i + 1 >= 100
              ? 'text-[10px] tracking-tight'
              : 'text-[11px]';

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
                height: PILL_WIDTH,
                marginRight: i < totalQuestions - 1 ? PILL_GAP : 0,
                minWidth: PILL_WIDTH,
                minHeight: PILL_WIDTH,
              }}
              className={`qh-pill-q relative shrink-0 rounded-[10px] border font-black tabular-nums flex items-center justify-center transition-[transform,background-color,border-color] duration-150 active:scale-95 ${digitClass} ${pillClass} ${
                allowed ? 'cursor-pointer' : 'opacity-35 cursor-not-allowed'
              }`}
            >
              <span>{i + 1}</span>
              {showCorrectness && isAnswered && (
                <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-background border border-current flex items-center justify-center" aria-hidden="true">
                  {corr === true
                    ? <Check className="w-2 h-2 text-emerald-500" strokeWidth={4} />
                    : <X className="w-2 h-2 text-rose-500" strokeWidth={4} />}
                </span>
              )}
              {!showCorrectness && isAnswered && !isCurrent && (
                <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-primary-foreground ring-1 ring-primary" aria-hidden="true" />
              )}
              {isFlagged && (
                <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-amber-400 ring-1 ring-background" aria-hidden="true" />
              )}
              {isMarked && (
                <span className="absolute top-0 left-0 w-0 h-0 border-t-[7px] border-r-[7px] border-t-blue-500 border-r-transparent rounded-tl-[10px]" aria-hidden="true" />
              )}
              {expired?.[i] && !isCurrent && <span className="sr-only">Locked</span>}
            </button>
          );
        })}
        {win.rightPadPx > 0 && <div className="shrink-0" style={{ width: win.rightPadPx }} aria-hidden="true" />}
      </div>
    </div>
  );
}

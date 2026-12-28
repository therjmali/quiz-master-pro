import { ChevronLeft, ChevronRight, Send } from 'lucide-react';

interface Props {
  totalQuestions: number;
  currentIndex: number;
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
}

export default function PremiumFooter({
  currentIndex,
  totalQuestions,
  isLast,
  isLiveMode,
  isPaused,
  feedbackActive,
  showMockExamMode,
  answeredCount,
  canGoPrev = true,
  onPrev,
  onNext,
  onFinish,
}: Props) {
  const showFooterNav = !isLiveMode || !feedbackActive;
  const disabled = isPaused || (isLiveMode && feedbackActive);

  return (
    <div className="premium-quiz-footer flex-shrink-0" data-testid="quiz-footer">
      {/* ── Single-Row Compact Previous / Submit All / Next Controls ── */}
      <div className="flex items-center gap-2 px-3 sm:px-5 py-2">
        {!showMockExamMode && showFooterNav && (
          <button
            type="button"
            onClick={onPrev}
            disabled={disabled || currentIndex === 0 || !canGoPrev}
            aria-label="Previous"
            className="prem-footer-prev"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-sm font-bold">Previous</span>
          </button>
        )}

        <button
          type="button"
          onClick={onFinish}
          disabled={disabled}
          className="prem-footer-submit"
        >
          <span className="font-black text-sm">Submit All</span>
          {totalQuestions > 0 && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-black/15 text-[10px] font-extrabold tabular-nums">
              {answeredCount}/{totalQuestions}
            </span>
          )}
          <Send className="w-4 h-4" />
        </button>

        {showFooterNav && (
          <button
            type="button"
            onClick={isLast ? onFinish : onNext}
            disabled={disabled}
            aria-label={isLast ? 'Finish' : 'Next'}
            className={`prem-footer-next ${isLast ? 'prem-footer-finish' : ''}`}
          >
            <span className="text-sm font-bold">{isLast ? 'Finish' : 'Next'}</span>
            <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        )}

        {!showFooterNav && (
          <div className="flex-1 flex items-center justify-center text-foreground/25 text-xs font-bold h-11 rounded-2xl border border-foreground/[0.06]">
            ↓ See result below
          </div>
        )}
      </div>
    </div>
  );
}

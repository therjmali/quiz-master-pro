/**
 * Pure navigation + timer helpers for the running quiz (unit-tested, no React).
 *
 * Rules (per-question timer):
 *  - when a question's time runs out it is "expired": it moves on by itself, shows its correct
 *    answer, and can never be re-entered (no Previous, no jumping back, no skipping into it);
 *  - Next / Previous / palette jumps always land on the nearest question that is still open.
 */

/** First open (non-expired) question after `current`, or -1 when none is left. */
export function nextOpenIndex(current: number, expired: readonly boolean[], total: number): number {
  for (let i = current + 1; i < total; i++) if (!expired[i]) return i;
  return -1;
}

/** Nearest open (non-expired) question before `current`, or -1 when none is left / going back is off. */
export function prevOpenIndex(current: number, expired: readonly boolean[], backAllowed = true): number {
  if (!backAllowed) return -1;
  for (let i = current - 1; i >= 0; i--) if (!expired[i]) return i;
  return -1;
}

/** May the student open question `idx` from `current`? Never an expired one; never backwards in mock-exam mode. */
export function canEnterQuestion(idx: number, current: number, expired: readonly boolean[], mockExam: boolean): boolean {
  if (idx === current) return true;
  if (expired[idx]) return false;
  if (mockExam && idx < current) return false;
  return true;
}

/**
 * Whole seconds to charge for one timer tick. The OS may throttle or freeze timers (screen off,
 * app in background), so time is measured against the clock instead of counting ticks.
 * `maxSeconds` caps one catch-up so a clock change can never wipe out a whole quiz.
 */
export function tickSeconds(now: number, last: number, maxSeconds = 3600): number {
  const d = Math.floor((now - last) / 1000);
  if (!Number.isFinite(d) || d < 0) return 0;
  return Math.min(d, maxSeconds);
}

export type QuestionNavStatus = 'current' | 'correct' | 'wrong' | 'attempted' | 'skipped' | 'unanswered';

/**
 * Resolve visual/semantic status of a question pill from quiz mode:
 *  - `live` (Instant feedback): reveals ✅ correct vs ❌ wrong immediately once answered.
 *  - `submit` (End submit / Exam): NEVER leaks correctness; only distinguishes attempted vs not attempted.
 */
export function resolveQuestionNavStatus(
  index: number,
  currentIndex: number,
  isAnswered: boolean,
  mode: 'live' | 'submit',
  correctness?: boolean | null,
  wasVisited?: boolean,
): QuestionNavStatus {
  if (index === currentIndex) return 'current';
  if (isAnswered) {
    if (mode === 'live') {
      if (correctness === true) return 'correct';
      if (correctness === false) return 'wrong';
    }
    return 'attempted';
  }
  return wasVisited ? 'skipped' : 'unanswered';
}

export interface HorizontalPillWindow {
  start: number;
  end: number;
  leftPadPx: number;
  rightPadPx: number;
}

/**
 * Compute an O(1)-DOM window of visible question pills for horizontal scroll strips so
 * quizzes with 10,000+ questions stay completely lag-free.
 */
export function getVisiblePillWindow(
  total: number,
  scrollLeft: number,
  viewportWidth: number,
  currentIndex: number,
  itemStride = 42,
  overscan = 24,
): HorizontalPillWindow {
  if (total <= 0) return { start: 0, end: -1, leftPadPx: 0, rightPadPx: 0 };
  if (total <= 120) return { start: 0, end: total - 1, leftPadPx: 0, rightPadPx: 0 };

  let start: number;
  let end: number;
  if (viewportWidth <= 0) {
    start = Math.max(0, currentIndex - overscan);
    end = Math.min(total - 1, currentIndex + overscan + 20);
  } else {
    const firstVisible = Math.floor(Math.max(0, scrollLeft) / itemStride);
    const visibleCount = Math.max(8, Math.ceil(viewportWidth / itemStride));
    start = Math.max(0, firstVisible - overscan);
    end = Math.min(total - 1, firstVisible + visibleCount + overscan);
  }

  return {
    start,
    end,
    leftPadPx: start * itemStride,
    rightPadPx: Math.max(0, (total - 1 - end) * itemStride),
  };
}

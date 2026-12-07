/**
 * Streak numbers for the running quiz (pure, unit-tested).
 *
 * The 🔥 chip in the quiz header has two meanings, chosen so it can NEVER leak an answer:
 *  - Instant-feedback quizzes (the answer is shown after every question anyway): the run of correct answers.
 *  - Classic exam quizzes (nothing is revealed until you submit): the daily study streak, which says nothing
 *    about the questions.
 *
 * "Run of correct answers" is derived only from the answer sheet (no hidden counters), so it is right after a
 * resume, a draft restore, a cleared answer or an edited question. Walk the questions in order up to the last
 * answered one: a correct answer extends the run, a wrong answer or a skipped question ends it.
 */
import type { QuizQuestion } from '../types/quiz';
import { isAnswerCorrect } from '../question/answers';

export interface StreakInfo {
  /** Correct answers in a row, ending at the last answered question. */
  current: number;
  /** Longest run so far in this quiz. */
  best: number;
  /** Questions answered so far. */
  answered: number;
}

export function quizStreak(quiz: readonly QuizQuestion[], answers: readonly (string | null | undefined)[]): StreakInfo {
  let last = -1;
  let answered = 0;
  for (let i = 0; i < quiz.length; i++) {
    const a = answers[i];
    if (a !== null && a !== undefined && a !== '') { last = i; answered++; }
  }
  let run = 0;
  let best = 0;
  for (let i = 0; i <= last; i++) {
    const a = answers[i];
    const has = a !== null && a !== undefined && a !== '';
    if (has && quiz[i] && isAnswerCorrect(quiz[i], a as string)) { run++; if (run > best) best = run; } else run = 0;
  }
  return { current: run, best, answered };
}

/** Streak sizes that get a small celebration (a pulse, a tap of haptics, one toast). */
export const STREAK_MILESTONE_EVERY = 5;

/** True when the streak just grew to a celebrated size (5, 10, 15 …). Going down or staying put never celebrates. */
export function isStreakMilestone(prev: number, next: number): boolean {
  return next > prev && next > 0 && next % STREAK_MILESTONE_EVERY === 0;
}

/** Label under the chip for screen readers and the popover. */
export function streakLabel(kind: 'run' | 'days', n: number): string {
  if (kind === 'days') return n === 1 ? '1 day study streak' : `${n} day study streak`;
  return n === 1 ? '1 correct answer in a row' : `${n} correct answers in a row`;
}

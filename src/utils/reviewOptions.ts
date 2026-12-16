/**
 * Review option states: the single source of truth for how an MCQ option looks in the
 * review / report view. Status only ever shows as colour + icon, never as sentences.
 *
 *  correct  -> the option you picked: green + ✅
 *  wrong    -> the option you picked: red + ❌, the right option: green + ✅
 *  skipped  -> the right option: green + ✅ (no red anywhere)
 *
 * Everything else stays neutral.
 */
import type { QuizQuestion } from '../types/quiz';
import { correctOptionsOf, decodeSet, isAnswerCorrect, isAnswered } from '../question/answers';

type KeyOf = Pick<QuizQuestion, 'correctAnswer' | 'correctAnswers'> &
  Partial<Pick<QuizQuestion, 'kind' | 'correctSet' | 'matrixSpec' | 'numericSpec' | 'directAnswerMode'>>;

export type ReviewStatus = 'correct' | 'wrong' | 'skipped';
export type OptionVisual = 'correct' | 'wrong' | 'neutral';

const same = (a: string, b: string) => a.trim() === b.trim();

/** An option is correct when it equals the answer (or any of the answers of a multi-answer question). */
export function isCorrectOption(q: KeyOf, opt: string): boolean {
  if (q.kind === 'multiple') return correctOptionsOf(q as QuizQuestion).some(c => same(opt, c));
  if (same(opt, q.correctAnswer)) return true;
  return (q.correctAnswers ?? []).some(c => same(opt, c));
}

/** null / undefined means the question was not answered. */
export function reviewStatus(q: KeyOf, userAnswer: string | null | undefined): ReviewStatus {
  if (userAnswer === null || userAnswer === undefined || userAnswer === '') return 'skipped';
  if (q.matrixSpec || q.numericSpec || q.directAnswerMode) {
    return isAnswerCorrect(q as QuizQuestion, userAnswer) ? 'correct' : 'wrong';
  }
  if (q.kind === 'multiple') {
    if (!isAnswered(userAnswer)) return 'skipped';
    const key = new Set(correctOptionsOf(q as QuizQuestion).map(c => c.trim()));
    const picked = decodeSet(userAnswer);
    return picked.length === key.size && picked.every(p => key.has(p)) ? 'correct' : 'wrong';
  }
  return isCorrectOption(q, userAnswer) ? 'correct' : 'wrong';
}

/**
 * One visual state per option, in display order.
 * With duplicate option texts only the first copy is marked as the wrong pick, so one wrong
 * answer never shows two red rows.
 */
export function optionVisuals(q: KeyOf, opts: string[], userAnswer: string | null | undefined): OptionVisual[] {
  if (q.kind === 'multiple') {
    // every right option is green; every picked option that is not right is red
    const picked = new Set(decodeSet(userAnswer));
    return opts.map(o => (isCorrectOption(q, o) ? 'correct' : picked.has(o.trim()) ? 'wrong' : 'neutral'));
  }
  const status = reviewStatus(q, userAnswer);
  let wrongMarked = false;
  return opts.map(o => {
    if (isCorrectOption(q, o)) return 'correct';
    if (status === 'wrong' && !wrongMarked && userAnswer != null && same(o, userAnswer)) { wrongMarked = true; return 'wrong'; }
    return 'neutral';
  });
}

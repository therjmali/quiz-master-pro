import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quizStreak, isStreakMilestone, streakLabel } from '../src/utils/quizStreak';
import type { QuizQuestion } from '../src/types/quiz';

const q = (correct: string, extra: Partial<QuizQuestion> = {}): QuizQuestion => ({
  question: `Q ${correct}`, options: ['A', 'B', 'C', 'D'], correctAnswer: correct, difficulty: 'medium', ...extra,
});
const quiz = [q('A'), q('B'), q('C'), q('D'), q('A'), q('B')];

test('streak: nothing answered is 0 / 0', () => {
  assert.deepEqual(quizStreak(quiz, [null, null, null, null, null, null]), { current: 0, best: 0, answered: 0 });
  assert.deepEqual(quizStreak([], []), { current: 0, best: 0, answered: 0 });
});

test('streak: counts correct answers in a row, a wrong answer resets, best is remembered', () => {
  // A B C correct, D wrong, A B correct
  const s = quizStreak(quiz, ['A', 'B', 'C', 'A', 'A', 'B']);
  assert.equal(s.current, 2);
  assert.equal(s.best, 3);
  assert.equal(s.answered, 6);
});

test('streak: questions after the last answered one do not break the run', () => {
  const s = quizStreak(quiz, ['A', 'B', 'C', null, null, null]);
  assert.equal(s.current, 3);
  assert.equal(s.best, 3);
});

test('streak: a skipped question before the last answered one ends the run', () => {
  const s = quizStreak(quiz, ['A', null, 'C', 'D', null, null]);
  assert.equal(s.current, 2);
  assert.equal(s.best, 2);
});

test('streak: clearing an answer takes it out again (derived from the sheet only)', () => {
  assert.equal(quizStreak(quiz, ['A', 'B', 'C', 'D', null, null]).current, 4);
  assert.equal(quizStreak(quiz, ['A', 'B', null, 'D', null, null]).current, 1);
});

test('streak: multiple-answer and alternative-key questions use the same correctness rule as scoring', () => {
  const multi: QuizQuestion = { ...q('A ‖ C'), kind: 'multiple', correctSet: ['A', 'C'] };
  const alt: QuizQuestion = { ...q('A'), correctAnswers: ['A', 'B'] };
  assert.equal(quizStreak([multi, alt], ['A ‖ C', 'B']).current, 2);
  assert.equal(quizStreak([multi, alt], ['A', 'B']).current, 1);
});

test('streak: milestones every 5, only when the run grows', () => {
  assert.equal(isStreakMilestone(4, 5), true);
  assert.equal(isStreakMilestone(9, 10), true);
  assert.equal(isStreakMilestone(5, 5), false);
  assert.equal(isStreakMilestone(6, 3), false);
  assert.equal(isStreakMilestone(0, 0), false);
  assert.equal(isStreakMilestone(2, 3), false);
});

test('streak: labels read naturally', () => {
  assert.equal(streakLabel('run', 1), '1 correct answer in a row');
  assert.equal(streakLabel('run', 7), '7 correct answers in a row');
  assert.equal(streakLabel('days', 1), '1 day study streak');
  assert.equal(streakLabel('days', 12), '12 day study streak');
});

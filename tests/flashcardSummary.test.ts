import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshLocalStorage } from './setup';
import { FLASHCARD_PROGRESS_KEY, FLASHCARD_SR_KEY, getHeroFlashcardSummary, hashFlashcardQuestion } from '../src/utils/flashcardSummary';
import type { QuizResult } from '../src/types/quiz';

function makeResult(questions: { q: string; ans: string | null; correct: string }[]): QuizResult {
  return {
    id: `r-${Math.random().toString(36).slice(2)}`,
    timestamp: Date.now(),
    quizTitle: 'Test Quiz',
    score: 0,
    totalQuestions: questions.length,
    correct: 0,
    wrong: questions.filter(x => x.ans !== null && x.ans !== x.correct).length,
    skipped: 0,
    accuracy: 0,
    timeTaken: 10,
    userAnswers: questions.map(x => x.ans),
    quizData: questions.map(x => ({
      question: x.q,
      options: [x.correct, 'Wrong'],
      correctAnswer: x.correct,
      difficulty: 'medium',
    })),
  };
}

test('getHeroFlashcardSummary computes wrong-deck total, known count, dueNow, and fallback SR counts cleanly', () => {
  freshLocalStorage();
  const now = 1_700_000_000_000;
  const h = [
    makeResult([
      { q: 'Q1 missed', ans: 'Wrong', correct: 'A1' },
      { q: 'Q2 missed', ans: 'Wrong', correct: 'A2' },
      { q: 'Q3 right', ans: 'A3', correct: 'A3' },
    ]),
  ];

  localStorage.setItem(FLASHCARD_PROGRESS_KEY, JSON.stringify({
    [hashFlashcardQuestion('Q1 missed')]: 'known',
    [hashFlashcardQuestion('Q2 missed')]: 'review',
  }));
  localStorage.setItem(FLASHCARD_SR_KEY, JSON.stringify({
    [hashFlashcardQuestion('Q1 missed')]: { interval: 3, nextReview: now + 86_400_000 },
    [hashFlashcardQuestion('Q2 missed')]: { interval: 1, nextReview: now - 10_000 },
  }));

  const s = getHeroFlashcardSummary(h, now);
  assert.equal(s.total, 2, 'focuses on wrong-answer flashcard deck when misses exist');
  assert.equal(s.wrongTotal, 2);
  assert.equal(s.known, 1);
  assert.equal(s.review, 1);
  assert.equal(s.dueNow, 1);
  assert.equal(s.masteryPct, 50);

  // When zero mistakes exist, falls back gracefully to all unique studied questions
  const allRight = getHeroFlashcardSummary([makeResult([{ q: 'Q4 clean', ans: 'A4', correct: 'A4' }])], now);
  assert.equal(allRight.total, 1);
  assert.equal(allRight.wrongTotal, 0);
});

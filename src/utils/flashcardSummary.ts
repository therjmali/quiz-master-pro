import type { QuizResult } from '../types/quiz';
import { getDueCount } from './spacedRepetition';

export const FLASHCARD_PROGRESS_KEY = 'qmp_flashcard_progress';
export const FLASHCARD_SR_KEY = 'qmp_flashcard_sr';

interface FlashcardSRSnap {
  interval?: number;
  nextReview?: number;
  lastReviewed?: number;
}

export interface HeroFlashcardSummary {
  total: number;
  wrongTotal: number;
  known: number;
  review: number;
  dueNow: number;
  masteryPct: number;
}

export function hashFlashcardQuestion(q: string): string {
  let h = 0;
  for (let i = 0; i < q.length; i++) {
    h = ((h << 5) - h + q.charCodeAt(i)) | 0;
  }
  return 'q' + Math.abs(h).toString(36);
}

function readJsonObj<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

/**
 * Computes dashboard Flashcards counts cleanly from in-memory quiz history plus local Flashcard/SRS stores
 * so HeroClock's Flashcards tile stays accurate without async IDB overhead.
 */
export function getHeroFlashcardSummary(history: readonly QuizResult[], now = Date.now()): HeroFlashcardSummary {
  const progress = readJsonObj<'known' | 'review'>(FLASHCARD_PROGRESS_KEY);
  const srMap = readJsonObj<FlashcardSRSnap>(FLASHCARD_SR_KEY);

  const wrongSeen = new Set<string>();
  const allSeen = new Set<string>();
  const wrongDueSeen = new Set<string>();
  const allDueSeen = new Set<string>();
  const wrongKnownSeen = new Set<string>();
  const allKnownSeen = new Set<string>();
  const wrongReviewSeen = new Set<string>();
  const allReviewSeen = new Set<string>();

  for (const r of history) {
    if (!Array.isArray(r.quizData) || r.quizData.length === 0) continue;
    for (let i = 0; i < r.quizData.length; i++) {
      const q = r.quizData[i];
      if (!q?.question) continue;
      const key = hashFlashcardQuestion(q.question);
      const ans = Array.isArray(r.userAnswers) ? r.userAnswers[i] : null;
      const wasWrong = ans !== null && ans !== q.correctAnswer;
      const status = progress[key];
      const sr = srMap[key];
      const isDue = typeof sr?.nextReview === 'number' && sr.nextReview <= now;

      allSeen.add(key);
      if (status === 'known') allKnownSeen.add(key);
      else if (status === 'review') allReviewSeen.add(key);
      if (isDue) allDueSeen.add(key);

      if (wasWrong) {
        wrongSeen.add(key);
        if (status === 'known') wrongKnownSeen.add(key);
        else if (status === 'review') wrongReviewSeen.add(key);
        if (isDue) wrongDueSeen.add(key);
      }
    }
  }

  const hasWrongDeck = wrongSeen.size > 0;
  const total = hasWrongDeck ? wrongSeen.size : allSeen.size;
  const known = hasWrongDeck ? wrongKnownSeen.size : allKnownSeen.size;
  const review = hasWrongDeck ? wrongReviewSeen.size : allReviewSeen.size;
  const cardDue = hasWrongDeck ? wrongDueSeen.size : allDueSeen.size;
  const srDue = getDueCount();
  const dueNow = cardDue > 0 ? cardDue : srDue;
  const masteryPct = total > 0 ? Math.round((known / total) * 100) : 0;

  return {
    total,
    wrongTotal: wrongSeen.size,
    known,
    review,
    dueNow,
    masteryPct,
  };
}

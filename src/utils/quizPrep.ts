/**
 * Turns a list of questions into the exact state a fresh quiz starts from. `startQuiz` (live quiz) and the practice
 * series (drafts made ahead of time) both use it, so a quiz opened from a draft behaves exactly like one started now.
 */
import type { QuizQuestion, QuizSettings } from '../types/quiz';
import { canShuffleOptions, normalizeQuestion } from '../question/answers';
import { totalTimerSeconds } from './examModes';
import type { SessionBlob } from './drafts';
import { AssetStorageService } from '../storage/AssetStorageService';

export interface PreparedQuiz {
  /** questions in play order, each with `originalIndex` and `shuffledOpts` */
  ordered: QuizQuestion[];
  /** seconds per question for the per-question timer (0 when it is off) */
  secondsPerQuestion: number;
  /** length of the whole-quiz clock in seconds (0 when it is off) */
  totalSeconds: number;
}

export function prepareQuiz(questions: readonly QuizQuestion[], s: QuizSettings): PreparedQuiz {
  const secondsPerQuestion = s.timerMode === 'per-question' ? s.timerValue * (s.timerUnit === 'min' ? 60 : 1) : 0;
  const totalSeconds = totalTimerSeconds(s, questions.length);
  const processed = questions.map((raw, originalIdx) => {
    const q = normalizeQuestion(raw);
    // Options that point at numbered statements / pairs / items, or that read as a fixed scale, keep their order.
    const shuffle = s.shuffleOptions && canShuffleOptions(q);
    return { ...q, originalIndex: originalIdx, shuffledOpts: shuffle ? [...q.options].sort(() => Math.random() - 0.5) : [...q.options] };
  });
  const ordered = s.shuffleQuestions ? [...processed].sort(() => Math.random() - 0.5) : processed;
  const assetIds = ordered.flatMap(q => q.assets ?? []);
  if (assetIds.length > 0) void AssetStorageService.prefetchAssets(assetIds).catch(() => undefined);
  return { ordered, secondsPerQuestion, totalSeconds };
}

/** A brand-new, untouched session for these questions (what a draft stores). */
export function freshSession(questions: readonly QuizQuestion[], s: QuizSettings, now: number = Date.now()): SessionBlob {
  const { ordered, secondsPerQuestion, totalSeconds } = prepareQuiz(questions, s);
  return {
    quizData: ordered,
    settings: s,
    currentIndex: 0,
    userAnswers: new Array(ordered.length).fill(null),
    flaggedQuestions: new Array(ordered.length).fill(false),
    accumulatedTime: 0,
    timeLeftPerQ: new Array(ordered.length).fill(secondsPerQuestion),
    forcedNext: new Array(ordered.length).fill(false),
    totalTimeLeft: totalSeconds,
    savedAt: now,
    targetFolderId: null,
  };
}

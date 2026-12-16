/**
 * Turns a list of questions into the exact state a fresh quiz starts from. `startQuiz` (live quiz) and the practice
 * series (drafts made ahead of time) both use it, so a quiz opened from a draft behaves exactly like one started now.
 */
import type { QuizQuestion, QuizSettings } from '../types/quiz';
import { canShuffleOptions, normalizeQuestion } from '../question/answers';
import { totalTimerSeconds } from './examModes';
import type { SessionBlob } from './drafts';
import { AssetStorageService } from '../storage/AssetStorageService';

/** Extract every `local://asset_*` reference across question stem, passage, options, rationale & asset list. */
export function collectQuestionAssetRefs(questions: readonly QuizQuestion[]): string[] {
  const refs: string[] = [];
  const pushSrc = (s?: string) => {
    if (typeof s === 'string' && /^local:\/\/asset_/i.test(s.trim())) refs.push(s.trim());
  };
  const scanBlocks = (blocks?: readonly { type: string; src?: string; html?: string }[]) => {
    if (!blocks) return;
    for (const b of blocks) {
      if (b.type === 'image') pushSrc(b.src);
      if (b.type === 'html' && b.html) {
        const matches = b.html.match(/local:\/\/asset_[A-Za-z0-9_-]{2,64}/g);
        if (matches) refs.push(...matches);
      }
    }
  };
  for (const q of questions) {
    if (q.assets?.length) refs.push(...q.assets);
    pushSrc(q.imageUrl);
    scanBlocks(q.promptBlocks);
    scanBlocks(q.passageBlocks);
    scanBlocks(q.rationaleBlocks);
    if (q.optionBlocks) q.optionBlocks.forEach(ob => scanBlocks(ob));
  }
  return [...new Set(refs)];
}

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
  const assetIds = collectQuestionAssetRefs(ordered);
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

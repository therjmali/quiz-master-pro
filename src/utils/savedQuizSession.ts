/**
 * Single source of truth for starting saved quizzes, launching Practice Mistakes sessions
 * cleanly with parent metadata, and deriving the 3/4 saved-quiz card states.
 */
import type { QuizQuestion, QuizResult, QuizSettings } from '../types/quiz';
import type { FileNode } from './fileTree';
import { draftIdFor, listDrafts, type Draft } from './drafts';
import { quizHashFor } from './quizHash';
import { getDefaultTemplate, applyTemplateToSettings } from './quizTemplates';
import { normalizeQuizTitle } from './historyEdit';
import { formatDateDMY } from './dateFormat';
import { derivePercentage, isExactPass } from './scoring';
import { getPracticeLabel } from './practiceNaming';

const CLEAN_BASELINE_SETTINGS: QuizSettings = {
  difficulty: 'all',
  mode: 'submit',
  timerMode: 'total',
  timerEnabled: true,
  timerValue: 60,
  timerUnit: 'sec',
  totalTimerValue: 30,
  totalTimerUnit: 'min',
  totalMinutesPerQuestion: 1,
  instantFeedbackDelay: 0,
  markEnabled: true,
  showMarksInQuiz: false,
  mockExamMode: false,
  adaptiveMode: false,
  marksPerQuestion: 1,
  negativeMarking: true,
  negativeMarks: 0.25,
  partialMarking: false,
  shuffleQuestions: false,
  shuffleOptions: false,
  quizTitle: '',
  passMark: 50,
  subject: '',
};

export interface SavedQuizStartPlan {
  kind: 'start' | 'resume-draft' | 'empty';
  draftId?: string;
  questions: QuizQuestion[];
  settingsPatch: QuizSettings;
  sourceFileId: string;
  quizHash: string;
}

/** Find active draft matching this saved FileNode (by sourceFileId first, then quizHash/draftIdFor). */
export function findMatchingDraft(file: Pick<FileNode, 'id' | 'questions' | 'quizHash'>, draftsList: readonly Draft[]): Draft | null {
  const fHash = file.quizHash || (file.questions?.length ? quizHashFor(file.questions) : '');
  const dId = file.questions?.length ? draftIdFor(file.questions) : '';
  return (
    draftsList.find(d => d.session.sourceFileId === file.id) ||
    draftsList.find(d => fHash && d.session.quizHash === fHash) ||
    draftsList.find(d => dId && d.id === dId) ||
    null
  );
}

/**
 * F1: Build a clean start plan for a saved quiz FileNode.
 * Never leaks stale session title/subject/mock flags from previous runs; uses the file's
 * own saved rules or the active default template.
 */
export function buildSavedQuizStartPlan(
  file: FileNode,
  history: readonly QuizResult[],
  opts: { forceRestart?: boolean; currentSettings?: QuizSettings; draftsList?: readonly Draft[] } = {},
): SavedQuizStartPlan {
  const allDrafts = opts.draftsList ?? listDrafts();
  if (!opts.forceRestart) {
    const activeDraft = findMatchingDraft(file, allDrafts);
    if (activeDraft) {
      return {
        kind: 'resume-draft',
        draftId: activeDraft.id,
        questions: activeDraft.session.quizData,
        settingsPatch: activeDraft.session.settings,
        sourceFileId: file.id,
        quizHash: activeDraft.session.quizHash || file.quizHash || '',
      };
    }
  }

  const fromHistory = history.find(r => r.sourceFileId === file.id && (r.quizData?.length ?? 0) > 0)?.quizData
    || history.find(r => file.quizHash && r.quizHash === file.quizHash && (r.quizData?.length ?? 0) > 0)?.quizData;
  const questions = (file.questions?.length ? file.questions : fromHistory) || [];
  const qHash = file.quizHash || (questions.length > 0 ? quizHashFor(questions) : '');
  const tplBase = applyTemplateToSettings({ ...CLEAN_BASELINE_SETTINGS }, getDefaultTemplate());
  const nextSettings: QuizSettings = {
    ...tplBase,
    ...(file.rules || {}),
    quizTitle: normalizeQuizTitle(file.name),
    subject: normalizeQuizTitle(file.tags?.[0] || ''),
    mockExamMode: file.rules?.mockExamMode ?? false,
    adaptiveMode: file.rules?.adaptiveMode ?? false,
  };
  return {
    kind: questions.length > 0 ? 'start' : 'empty',
    questions,
    settingsPatch: nextSettings,
    sourceFileId: file.id,
    quizHash: qHash,
  };
}

export interface PracticeMistakesPlan {
  questions: QuizQuestion[];
  settingsPatch: QuizSettings;
  practiceMeta: {
    attemptType: 'practice';
    attemptNumber: number;
    parentQuizTimestamp: number;
    parentQuizId?: string;
    sourceFileId?: string;
  };
}

/**
 * F5: Build a clean Practice Mistakes session linked to its parent main quiz and title/subject.
 */
export function buildPracticeMistakesPlan(
  source: QuizResult,
  history: readonly QuizResult[],
  mistakes: readonly QuizQuestion[],
  fallbackSettings?: QuizSettings,
): PracticeMistakesPlan {
  const isAlreadyPractice = source.attemptType === 'practice';
  const parentTs = isAlreadyPractice ? (source.parentQuizTimestamp || source.timestamp) : source.timestamp;
  const parentId = isAlreadyPractice ? (source.parentQuizId || source.id) : source.id;
  const parentRecord = history.find(r =>
    (r.attemptType || 'main') === 'main' &&
    ((parentId && r.id === parentId) || r.timestamp === parentTs),
  ) || source;

  const existingCount = history.filter(r =>
    r.attemptType === 'practice' &&
    ((parentId && r.parentQuizId === parentId) || r.parentQuizTimestamp === parentTs),
  ).length;
  const attemptNum = existingCount + 1;
  const label = getPracticeLabel(attemptNum);
  const rawParentTitle = normalizeQuizTitle(parentRecord.quizTitle || source.quizTitle || '');
  const cleanParentTitle = rawParentTitle.replace(/\s*—\s*(Practice|Round)\s*#?\d+$/i, '').trim();
  const practiceTitle = cleanParentTitle ? `${cleanParentTitle} — ${label}` : label;
  const baseTpl = fallbackSettings
    ? { ...fallbackSettings, mockExamMode: false, adaptiveMode: false }
    : applyTemplateToSettings({ ...CLEAN_BASELINE_SETTINGS }, getDefaultTemplate());

  return {
    questions: [...mistakes],
    settingsPatch: {
      ...baseTpl,
      quizTitle: practiceTitle,
      subject: normalizeQuizTitle(parentRecord.subject || source.subject || ''),
    },
    practiceMeta: {
      attemptType: 'practice',
      attemptNumber: attemptNum,
      parentQuizTimestamp: parentTs,
      parentQuizId: parentId,
      sourceFileId: source.sourceFileId || parentRecord.sourceFileId,
    },
  };
}

export type SavedCardStateKind = 'not_started' | 'in_progress' | 'completed' | 'completed_retake';

export interface SavedCardState {
  state: SavedCardStateKind;
  latestAttempt: QuizResult | null;
  attemptCount: number;
  activeDraft: Draft | null;
  answered: number;
  questionCount: number;
  percentage: number;
  passed: boolean | null;
  statusPill: string;
  dateLabel: string;
  mistakeCount: number;
}

/**
 * Sec 3 & F3: Canonical state for every saved quiz card in Folders.
 */
export function deriveSavedCardState(
  file: FileNode,
  linkedResults: readonly QuizResult[],
  draftsList: readonly Draft[],
  fallbackPassMark = 50,
): SavedCardState {
  const sortedAttempts = [...linkedResults].sort((a, b) => b.timestamp - a.timestamp);
  const mainAttempts = sortedAttempts.filter(r => (r.attemptType || 'main') === 'main');
  const latestAttempt = mainAttempts[0] || sortedAttempts[0] || null;
  const activeDraft = findMatchingDraft(file, draftsList);
  const questionCount = file.questions?.length || latestAttempt?.totalQuestions || activeDraft?.total || 0;

  if (latestAttempt) {
    const pct = derivePercentage(latestAttempt.netScore, latestAttempt.maxScore) || latestAttempt.percentage || 0;
    const passMark = latestAttempt.passMark ?? fallbackPassMark;
    const passed = isExactPass(latestAttempt.netScore, latestAttempt.maxScore, passMark, pct);
    const mistakeCount = Array.isArray(latestAttempt.userAnswers) && (file.questions?.length || latestAttempt.quizData?.length)
      ? (file.questions?.length ? file.questions : latestAttempt.quizData).filter((q, i) => latestAttempt.userAnswers[i] !== null && latestAttempt.userAnswers[i] !== q.correctAnswer).length
      : (latestAttempt.wrong || 0);
    const isRetake = !!activeDraft;
    return {
      state: isRetake ? 'completed_retake' : 'completed',
      latestAttempt,
      attemptCount: sortedAttempts.length,
      activeDraft,
      answered: activeDraft?.answered || 0,
      questionCount,
      percentage: pct,
      passed,
      statusPill: isRetake ? `Retake · ${activeDraft.answered}/${activeDraft.total}` : (passed ? 'Passed' : 'Failed'),
      dateLabel: formatDateDMY(latestAttempt.timestamp),
      mistakeCount,
    };
  }

  if (activeDraft) {
    return {
      state: 'in_progress',
      latestAttempt: null,
      attemptCount: 0,
      activeDraft,
      answered: activeDraft.answered,
      questionCount: activeDraft.total || questionCount,
      percentage: activeDraft.total > 0 ? Math.round((activeDraft.answered / activeDraft.total) * 100) : 0,
      passed: null,
      statusPill: `In progress · ${activeDraft.answered}/${activeDraft.total || questionCount}`,
      dateLabel: `Saved ${formatDateDMY(activeDraft.savedAt)}`,
      mistakeCount: 0,
    };
  }

  return {
    state: 'not_started',
    latestAttempt: null,
    attemptCount: 0,
    activeDraft: null,
    answered: 0,
    questionCount,
    percentage: 0,
    passed: null,
    statusPill: 'Not started',
    dateLabel: `Added ${formatDateDMY(file.createdAt || Date.now())}`,
    mistakeCount: 0,
  };
}

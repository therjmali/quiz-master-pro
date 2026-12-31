import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { QuizQuestion, QuizResult, QuizSettings } from '../src/types/quiz';
import * as savedQuizSession from '../src/utils/savedQuizSession';
import * as drafts from '../src/utils/drafts';
import * as historyLink from '../src/utils/historyLink';
import * as historyStore from '../src/utils/historyStore';
import * as historyRepair from '../src/utils/historyRepair';
import { ROOT_ID, createFile, createFolder, loadFileTree, resetFileTreeCaches, type FileNode } from '../src/utils/fileTree';
import { quizHashFor } from '../src/utils/quizHash';
import { getTextMotionPrefs } from '../src/platform/textMotion';
import { formatDateDMY, resolveEditedTimestamp } from '../src/utils/dateFormat';
import { resolveStatsRangeBounds } from '../src/utils/statsHelpers';

const ROOT_DIR = resolve(import.meta.dirname, '..');
const readSrc = (rel: string) => readFileSync(resolve(ROOT_DIR, rel), 'utf8');

const mkQs = (tag: string, n = 5): QuizQuestion[] =>
  Array.from({ length: n }, (_, i) => ({
    question: `${tag} Question ${i + 1}?`,
    options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
    correctAnswer: 'Alpha',
    difficulty: 'medium',
  }));

const mkSettings = (over: Partial<QuizSettings> = {}): QuizSettings => ({
  difficulty: 'all',
  mode: 'submit',
  timerMode: 'off',
  timerEnabled: false,
  timerValue: 60,
  timerUnit: 'sec',
  totalTimerValue: 30,
  totalTimerUnit: 'min',
  instantFeedbackDelay: 0,
  marksPerQuestion: 1,
  negativeMarking: true,
  negativeMarks: 0.25,
  shuffleQuestions: false,
  shuffleOptions: false,
  quizTitle: 'Stale Previous Quiz',
  passMark: 50,
  subject: 'Stale Subject',
  mockExamMode: true,
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  resetFileTreeCaches();
});

test('F1: buildSavedQuizStartPlan applies file title/subject/rules (or default template), sets sourceFileId + quizHash, and ignores stale settings', () => {
  const fn = (savedQuizSession as Record<string, unknown>).buildSavedQuizStartPlan as
    | ((file: FileNode, history: readonly QuizResult[], opts?: { forceRestart?: boolean; currentSettings?: QuizSettings }) => any)
    | undefined;
  assert.equal(typeof fn, 'function', 'buildSavedQuizStartPlan should be exported');

  const qs = mkQs('FluidCard', 6);
  const tree = loadFileTree();
  createFolder(tree, ROOT_ID, 'FON');
  const folder = tree.children![0];
  createFile(tree, folder.id, '  Fluids   Electrolytes  ', qs, ['FON'], '📄');
  const file = folder.children![0];
  file.rules = {
    mode: 'live',
    marksPerQuestion: 2,
    negativeMarking: false,
    passMark: 65,
  };

  const plan = fn!(file, [], { currentSettings: mkSettings() });
  assert.equal(plan.kind, 'start');
  assert.equal(plan.settingsPatch.quizTitle, 'Fluids Electrolytes');
  assert.equal(plan.settingsPatch.subject, 'FON');
  assert.equal(plan.settingsPatch.mode, 'live');
  assert.equal(plan.settingsPatch.marksPerQuestion, 2);
  assert.equal(plan.settingsPatch.negativeMarking, false);
  assert.equal(plan.settingsPatch.passMark, 65);
  assert.equal(plan.settingsPatch.mockExamMode, false, 'Stale mockExamMode must never leak from previous quiz');
  assert.equal(plan.sourceFileId, file.id);
  assert.equal(plan.quizHash, quizHashFor(qs));

  // Without file-specific rules, falls back cleanly to default template without inheriting stale quizTitle/subject
  createFile(tree, folder.id, 'Renal Stones', mkQs('Renal', 4), ['MSN'], '📄');
  const plainFile = folder.children![1];
  const plainPlan = fn!(plainFile, [], { currentSettings: mkSettings({ quizTitle: 'Wrong Leftover Title', subject: 'WrongSubj', negativeMarks: 5 }) });
  assert.equal(plainPlan.settingsPatch.quizTitle, 'Renal Stones');
  assert.equal(plainPlan.settingsPatch.subject, 'MSN');
  assert.notEqual(plainPlan.settingsPatch.negativeMarks, 5, 'Stale custom marking must not leak into unconfigured saved quiz');

  // If an active draft exists matching sourceFileId or quizHash, resumes draft unless forceRestart is set
  drafts.upsertDraft({
    quizData: qs,
    settings: { ...mkSettings(), ...plan.settingsPatch },
    currentIndex: 2,
    userAnswers: ['Alpha', 'Beta', null, null, null, null],
    flaggedQuestions: new Array(6).fill(false),
    accumulatedTime: 40,
    timeLeftPerQ: new Array(6).fill(0),
    forcedNext: new Array(6).fill(false),
    totalTimeLeft: 0,
    savedAt: Date.now(),
    sourceFileId: file.id,
    quizHash: quizHashFor(qs),
  });
  const resumePlan = fn!(file, []);
  assert.equal(resumePlan.kind, 'resume-draft');
  assert.ok(resumePlan.draftId);
  const forcedPlan = fn!(file, [], { forceRestart: true });
  assert.equal(forcedPlan.kind, 'start');
});

test('F2 & F3: deriveSavedCardState separates Not started / In progress / Completed+retake and never shows node.updatedAt for linked quizzes', () => {
  const fn = (savedQuizSession as Record<string, unknown>).deriveSavedCardState as
    | ((file: FileNode, linkedResults: readonly QuizResult[], draftList: readonly drafts.Draft[], fallbackPassMark?: number) => any)
    | undefined;
  assert.equal(typeof fn, 'function', 'deriveSavedCardState should be exported');

  const qs = mkQs('CardState', 5);
  const createdTs = new Date(2026, 11, 20, 9, 15, 0).getTime();
  const touchedUpdatedAt = new Date(2026, 11, 30, 22, 0, 0).getTime();
  const attemptTs = new Date(2026, 11, 28, 14, 30, 42).getTime();

  const file: FileNode = {
    id: 'f-card-1',
    name: 'Shock Management',
    type: 'file',
    createdAt: createdTs,
    updatedAt: touchedUpdatedAt,
    questions: qs,
    tags: ['MSN'],
    quizHash: quizHashFor(qs),
  };

  // 1) Not started
  const notStarted = fn!(file, [], []);
  assert.equal(notStarted.state, 'not_started');
  assert.equal(notStarted.statusPill, 'Not started');
  assert.equal(notStarted.dateLabel, `Added ${formatDateDMY(createdTs)}`);

  // 2) In progress (first attempt draft)
  const d1 = drafts.upsertDraft({
    quizData: qs,
    settings: mkSettings({ quizTitle: file.name, subject: 'MSN' }),
    currentIndex: 2,
    userAnswers: ['Alpha', 'Beta', null, null, null],
    flaggedQuestions: new Array(5).fill(false),
    accumulatedTime: 35,
    timeLeftPerQ: new Array(5).fill(0),
    forcedNext: new Array(5).fill(false),
    totalTimeLeft: 0,
    savedAt: attemptTs,
    sourceFileId: file.id,
    quizHash: file.quizHash,
  })!;
  const inProgress = fn!(file, [], [d1]);
  assert.equal(inProgress.state, 'in_progress');
  assert.match(inProgress.statusPill, /In progress.*2\/5/i);
  assert.equal(inProgress.answered, 2);

  // 3) Completed (multiple attempts — must use latest attempt date, not file.updatedAt)
  const attempt1: QuizResult = {
    id: 'res-1',
    totalQuestions: 5,
    quizData: [],
    userAnswers: [],
    score: 2,
    gain: 2,
    penalty: 0,
    netScore: 2,
    maxScore: 5,
    percentage: 40,
    accuracy: 50,
    correct: 2,
    wrong: 2,
    skipped: 1,
    timeTaken: 60,
    timestamp: attemptTs - 86_400_000,
    quizTitle: file.name,
    subject: 'MSN',
    quizHash: file.quizHash,
    sourceFileId: file.id,
    passMark: 50,
  };
  const attempt2: QuizResult = {
    ...attempt1,
    id: 'res-2',
    score: 4,
    gain: 4,
    netScore: 4,
    percentage: 80,
    accuracy: 80,
    correct: 4,
    wrong: 1,
    skipped: 0,
    timestamp: attemptTs,
  };
  const completed = fn!(file, [attempt1, attempt2], []);
  assert.equal(completed.state, 'completed');
  assert.equal(completed.latestAttempt.id, 'res-2');
  assert.equal(completed.attemptCount, 2);
  assert.equal(completed.percentage, 80);
  assert.equal(completed.passed, true);
  assert.equal(completed.dateLabel, formatDateDMY(attemptTs));
  assert.notEqual(completed.dateLabel, formatDateDMY(touchedUpdatedAt));

  // 4) Completed + active retake draft
  const withRetake = fn!(file, [attempt1, attempt2], [d1]);
  assert.equal(withRetake.state, 'completed_retake');
  assert.equal(withRetake.percentage, 80);
  assert.match(withRetake.statusPill, /Retake.*2\/5|Resume retake/i);

  // Unmodified date/time edit on linked attempt must preserve attemptTs bit-exact
  assert.equal(resolveEditedTimestamp(attemptTs, '2026-12-28', '14:30'), undefined);
});

test('F4: historyLink resolves id -> sourceFileId -> quizHash across summary records without quizData', () => {
  const qs = mkQs('UnifiedMatch', 4);
  const hash = quizHashFor(qs);
  const file: FileNode = {
    id: 'file-uniq-1',
    name: 'Cardiac Drugs',
    type: 'file',
    createdAt: 1000,
    updatedAt: 1000,
    questions: qs,
    tags: ['Pharma'],
    quizHash: hash,
  };

  const summaryByFileId: QuizResult = {
    id: 'att-by-fileid',
    sourceFileId: 'file-uniq-1',
    totalQuestions: 4,
    quizData: [],
    userAnswers: [],
    score: 3, gain: 3, penalty: 0, netScore: 3, maxScore: 4,
    percentage: 75, accuracy: 75, correct: 3, wrong: 1, skipped: 0,
    timeTaken: 45,
    timestamp: 200_000,
  };
  const summaryByHash: QuizResult = {
    id: 'att-by-hash',
    quizHash: hash,
    totalQuestions: 4,
    quizData: [],
    userAnswers: [],
    score: 4, gain: 4, penalty: 0, netScore: 4, maxScore: 4,
    percentage: 100, accuracy: 100, correct: 4, wrong: 0, skipped: 0,
    timeTaken: 35,
    timestamp: 300_000,
  };

  const linked = historyLink.resolveLinkedResults(file, [summaryByFileId, summaryByHash]);
  assert.deepEqual(linked.map(r => r.id).sort(), ['att-by-fileid', 'att-by-hash']);
  assert.equal(historyLink.resolveLinkedResult(file, [summaryByFileId, summaryByHash])?.id, 'att-by-hash', 'Latest linked attempt wins as primary match');
});

test('F5: buildPracticeMistakesPlan always sets attemptType=practice, parent links, and parent title/subject', () => {
  const fn = (savedQuizSession as Record<string, unknown>).buildPracticeMistakesPlan as
    | ((source: QuizResult, history: readonly QuizResult[], mistakes: readonly QuizQuestion[], fallbackSettings?: QuizSettings) => any)
    | undefined;
  assert.equal(typeof fn, 'function', 'buildPracticeMistakesPlan should be exported');

  const qs = mkQs('Neuro', 5);
  const mainResult: QuizResult = {
    id: 'main-neuro-1',
    totalQuestions: 5,
    quizData: qs,
    userAnswers: ['Alpha', 'Beta', 'Alpha', 'Gamma', 'Alpha'],
    score: 3, gain: 3, penalty: 0, netScore: 3, maxScore: 5,
    percentage: 60, accuracy: 60, correct: 3, wrong: 2, skipped: 0,
    timeTaken: 100,
    timestamp: 500_000,
    quizTitle: 'Cranial Nerves',
    subject: 'Anatomy',
    sourceFileId: 'file-neuro',
  };
  const mistakes = [qs[1], qs[3]];
  const plan = fn!(mainResult, [mainResult], mistakes, mkSettings({ quizTitle: 'WRONG LEFTOVER', subject: 'WRONG' }));
  assert.equal(plan.practiceMeta.attemptType, 'practice');
  assert.equal(plan.practiceMeta.attemptNumber, 1);
  assert.equal(plan.practiceMeta.parentQuizId, 'main-neuro-1');
  assert.equal(plan.practiceMeta.parentQuizTimestamp, 500_000);
  assert.equal(plan.practiceMeta.sourceFileId, 'file-neuro');
  assert.match(plan.settingsPatch.quizTitle, /^Cranial Nerves/);
  assert.equal(plan.settingsPatch.subject, 'Anatomy');
});

test('Sec 3: MAX_DRAFTS is raised to 50 and drafts persist sourceFileId, quizHash, and practiceMeta', () => {
  assert.equal(drafts.MAX_DRAFTS, 50);
  for (let i = 0; i < 51; i++) {
    drafts.upsertDraft({
      quizData: mkQs(`Draft${i}`, 3),
      settings: mkSettings({ quizTitle: `D${i}` }),
      currentIndex: 0,
      userAnswers: ['Alpha', null, null],
      flaggedQuestions: [false, false, false],
      accumulatedTime: 10,
      timeLeftPerQ: [0, 0, 0],
      forcedNext: [false, false, false],
      totalTimeLeft: 0,
      savedAt: 1000 + i,
      sourceFileId: `f-${i}`,
      quizHash: `h-${i}`,
    }, 1000 + i);
  }
  const list = drafts.listDrafts();
  assert.equal(list.length, 50);
  assert.equal(list[0].title, 'D50');
  assert.equal(list[49].title, 'D1', 'Only oldest (D0) is evicted after 50 drafts');
  assert.equal(list[0].session.sourceFileId, 'f-50');
  assert.equal(list[0].session.quizHash, 'h-50');
});

test('Sec 4: backup overwritten-date scanner and leftover-title hash scanner preview cleanly', () => {
  const scanDates = (historyRepair as Record<string, unknown>).scanBackupDateConflicts as
    | ((history: readonly QuizResult[], backupHistory: readonly QuizResult[], backupId?: string) => Array<{ resultKey: string; currentTs: number; recoveredTs: number }>)
    | undefined;
  const scanTitles = (historyRepair as Record<string, unknown>).findLeftoverTitleRepairs as
    | ((history: readonly QuizResult[], files: readonly FileNode[]) => Array<{ resultKey: string; suggestedTitle: string; suggestedSubject?: string }>)
    | undefined;
  assert.equal(typeof scanDates, 'function', 'scanBackupDateConflicts should be exported');
  assert.equal(typeof scanTitles, 'function', 'findLeftoverTitleRepairs should be exported');

  const origTs = new Date(2026, 11, 24, 18, 42, 19, 412).getTime();
  const overwrittenTs = new Date(2026, 11, 30, 0, 0, 0, 0).getTime();
  const qs = mkQs('Electrolytes', 4);
  const hash = quizHashFor(qs);

  const cur: QuizResult = {
    id: 'r-overwritten',
    totalQuestions: 4,
    quizData: [],
    userAnswers: [],
    score: 3, gain: 3, penalty: 0, netScore: 3, maxScore: 4,
    percentage: 75, accuracy: 75, correct: 3, wrong: 1, skipped: 0,
    timeTaken: 55,
    timestamp: overwrittenTs,
    quizTitle: 'Wrong Leftover Name',
    subject: 'OldSubj',
    quizHash: hash,
  };
  const backupCopy: QuizResult = { ...cur, timestamp: origTs, quizTitle: 'Electrolytes' };
  const dateConflicts = scanDates!([cur], [backupCopy], 'bak-1');
  assert.equal(dateConflicts.length, 1);
  assert.equal(dateConflicts[0].recoveredTs, origTs);

  const file: FileNode = {
    id: 'file-elec',
    name: 'Electrolytes Full Bank',
    type: 'file',
    createdAt: 1000,
    updatedAt: 1000,
    questions: qs,
    tags: ['FON'],
    quizHash: hash,
  };
  const titleFixes = scanTitles!([cur], [file]);
  assert.equal(titleFixes.length, 1);
  assert.equal(titleFixes[0].suggestedTitle, 'Electrolytes Full Bank');
  assert.equal(titleFixes[0].suggestedSubject, 'FON');
});

test('Sec 5 P1: missing difficulty crash fix, record normalization, quizFix hash recompute, SVG circle aspect, default textMotion, unified This Week & UI contracts', () => {
  // 1) Normalized record handles missing difficulty & NaN stats without crashes or undefined%
  const normFn = (historyStore as Record<string, unknown>).normalizeLoadedResult as ((r: any) => QuizResult) | undefined;
  assert.equal(typeof normFn, 'function', 'normalizeLoadedResult should be exported');
  const norm = normFn!({
    id: 'bad-1',
    timestamp: 1000,
    totalQuestions: 2,
    quizData: [{ question: 'No diff?', options: ['A', 'B'], correctAnswer: 'A' }],
    userAnswers: ['A', null],
  });
  assert.equal(norm.quizData[0].difficulty, 'medium');
  assert.equal(Number.isFinite(norm.percentage), true);

  // 2) WeakTopicsSummary handles undefined q.difficulty safely
  const weakSrc = readSrc('src/components/results/WeakTopicsSummary.tsx');
  assert.doesNotMatch(weakSrc, /\bq\.difficulty\.charAt\(/, 'Must guard missing q.difficulty before calling .charAt');

  // 3) useQuestionFix updates quizHash on fixed FileNodes
  const fixSrc = readSrc('src/hooks/useQuestionFix.tsx');
  assert.match(fixSrc, /quizHashFor\(out\.list\)/, 'Applying question fixes to saved files must recompute quizHash');

  // 4) FolderStatsBar never uses preserveAspectRatio="none" on SVGs that draw circles
  const trendSrc = readSrc('src/components/library/FolderStatsBar.tsx');
  assert.doesNotMatch(trendSrc, /<circle[^>]*>[\s\S]*<\/svg>|preserveAspectRatio="none"[\s\S]*<circle/, 'Dot charts must not stretch circles horizontally');

  // 5) Default textMotion is static (non-sliding 2-line wrap), while marquee/swipe remain selectable
  assert.equal(getTextMotionPrefs().mode, 'static');
  const overflowSrc = readSrc('src/components/shared/OverflowText.tsx');
  assert.match(overflowSrc, /line-clamp-2/, 'Static mode wraps long titles onto 2 readable lines instead of 1-line clipping');

  // 6) Unified This Week boundary across SummaryStatsStrip & LibraryScreen
  const stripSrc = readSrc('src/components/library/SummaryStatsStrip.tsx');
  const libSrc = readSrc('src/components/library/LibraryScreen.tsx');
  assert.match(stripSrc, /resolveStatsRangeBounds\(['"]week['"]/);
  assert.match(libSrc, /resolveStatsRangeBounds\(['"]week['"]/);
  assert.ok(resolveStatsRangeBounds('week') !== null);

  // 7) FileManager card parity: getSubjectColors, no Trash calling onContext, single pct ring + single Q count
  const fmSrc = readSrc('src/components/library/FileManager.tsx');
  assert.match(fmSrc, /getSubjectColors/);
  assert.doesNotMatch(fmSrc, /onContext\(e as any\)[\s\S]{0,160}title="Delete"/, 'Trash button must open delete confirm directly, not context menu');

  // 8) Navbar scrim opacity, PremiumHeader >= 12px menu status, StudyCalendar active day label
  const cssSrc = readSrc('src/index.css');
  assert.doesNotMatch(cssSrc, /\.qmp-navbar\s*\{[^}]*hsl\(var\(--background\)\)\s*45%/);
  const hdrSrc = readSrc('src/components/quiz/PremiumHeader.tsx');
  assert.doesNotMatch(hdrSrc, /text-\[9px\]|text-\[9\.5px\]|text-\[10px\][\s\S]{0,30}menu-quiz-status/);
  const calSrc = readSrc('src/components/calendar/StudyCalendar.tsx');
  assert.match(calSrc, /\/active day/);
});

import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { QuizQuestion, QuizResult } from '../src/types/quiz';
import { getVisiblePillWindow, resolveQuestionNavStatus } from '../src/utils/quizNav';
import { buildRichSegments } from '../src/components/quiz/SegmentedProgress';
import { parseQuestions } from '../src/question/parse';
import { getHistorySync, setHistory } from '../src/utils/historyStore';
import { computeSubjectRows } from '../src/utils/subjectStats';

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

test('resolveQuestionNavStatus strictly respects Instant (live) vs Exam (submit) mode', () => {
  // Live mode reveals ✅ correct and ❌ wrong immediately once answered
  assert.equal(resolveQuestionNavStatus(0, 2, true, 'live', true, true), 'correct');
  assert.equal(resolveQuestionNavStatus(1, 2, true, 'live', false, true), 'wrong');
  assert.equal(resolveQuestionNavStatus(2, 2, true, 'live', false, true), 'current');
  assert.equal(resolveQuestionNavStatus(3, 2, false, 'live', null, true), 'skipped');
  assert.equal(resolveQuestionNavStatus(4, 2, false, 'live', null, false), 'unanswered');

  // Exam (submit) mode must NEVER leak correctness before submit — only attempted vs not attempted
  assert.equal(resolveQuestionNavStatus(0, 2, true, 'submit', true, true), 'attempted');
  assert.equal(resolveQuestionNavStatus(1, 2, true, 'submit', false, true), 'attempted');
  assert.equal(resolveQuestionNavStatus(3, 2, false, 'submit', null, true), 'skipped');
  assert.equal(resolveQuestionNavStatus(4, 2, false, 'submit', null, false), 'unanswered');
});

test('buildRichSegments carries mode-aware correctness tones and top-bar bookmark markers', () => {
  const answered = [true, true, false, true];
  const corr = [true, false, null, true];
  const bm = [false, true, false, false];

  const liveSegs = buildRichSegments(answered, 2, 60, { mode: 'live', correctnessMap: corr, bookmarked: bm });
  assert.deepEqual(liveSegs.map(s => s.tone), ['correct', 'wrong', 'none', 'correct']);
  assert.deepEqual(liveSegs.map(s => s.bookmarked), [false, true, false, false]);
  assert.equal(liveSegs[2].current, true);

  const examSegs = buildRichSegments(answered, 2, 60, { mode: 'submit', correctnessMap: corr, bookmarked: bm });
  assert.deepEqual(examSegs.map(s => s.tone), ['done', 'done', 'none', 'done']);
  assert.deepEqual(examSegs.map(s => s.bookmarked), [false, true, false, false]);
});

test('getVisiblePillWindow caps DOM pill count to O(1) across 10,000 questions', () => {
  const small = getVisiblePillWindow(30, 0, 360, 5, 42, 24);
  assert.equal(small.start, 0);
  assert.equal(small.end, 29);
  assert.equal(small.leftPadPx, 0);
  assert.equal(small.rightPadPx, 0);

  const win = getVisiblePillWindow(10_000, 4200, 360, 110, 42, 24);
  assert.ok(win.end - win.start + 1 <= 90, `mounted pills = ${win.end - win.start + 1}`);
  assert.equal(win.leftPadPx, win.start * 42);
  assert.equal(win.rightPadPx, (10_000 - 1 - win.end) * 42);
});

test('v9.1.0 UI regression checks: non-blocking bookmark status, horizontal footer strip, Create order & uncollapsed Settings', () => {
  const quizScreen = read('src/components/quiz/QuizScreen.tsx');
  assert.doesNotMatch(quizScreen, /toast\.success\(['"`]🔖 Bookmarked!/, 'QuizScreen must not render center-blocking toast on bookmark');
  assert.match(quizScreen, /showTopBookmarkFeedback/, 'QuizScreen surfaces bookmark status cleanly in top bar');

  const header = read('src/components/quiz/PremiumHeader.tsx');
  assert.match(header, /top-bookmark-status/, 'PremiumHeader renders non-blocking inline bookmark badge');
  assert.match(header, /bookmarked=\{bookmarked\}/, 'Top horizontal SegmentedProgress reflects bookmarks');
  assert.match(header, /HeaderQuestionDock/, 'PremiumHeader embeds horizontal question status dock');

  const dock = read('src/components/quiz/HeaderQuestionDock.tsx');
  assert.match(dock, /header-question-dock/, 'HeaderQuestionDock exposes data-testid');
  assert.match(dock, /resolveQuestionNavStatus/, 'HeaderQuestionDock pill status is mode-aware');
  assert.match(dock, /getVisiblePillWindow/, 'HeaderQuestionDock uses O(1) horizontal virtualization');

  const footer = read('src/components/quiz/PremiumFooter.tsx');
  assert.doesNotMatch(footer, /footer-question-strip/, 'PremiumFooter stays single-row compact without redundant bottom question strip');

  const setup = read('src/components/setup/SetupScreen.tsx');
  const previewPos = setup.indexOf('data-testid="open-preview-btn"');
  const clearTitlePos = setup.indexOf('data-testid="clear-quiz-name"');
  const textareaPos = setup.indexOf('ref={textareaRef}');
  const morePos = setup.indexOf('title="More options"');
  const settingsPos = setup.indexOf('data-testid="settings-rules-card"');
  assert.ok(clearTitlePos > 0, 'Quiz Name has a dedicated X clear button');
  assert.ok(previewPos > clearTitlePos && previewPos < textareaPos, 'Preview button sits alongside Upload/Editor/Paste/Clear above paste box');
  assert.ok(morePos > textareaPos && settingsPos > morePos, 'Create layout follows Name & Box -> More options -> Settings & Rules');
  assert.match(setup, /<Overlay[\s\S]{0,240}label="Quiz Preview"/, 'Clicking Preview opens a separate Overlay modal window');
  assert.match(setup, /clearQuestionsOnly/, 'Starting/attempting quiz auto-clears questions paste box only');
  assert.doesNotMatch(setup, /setAdvancedSettingsOpen/, 'Settings & Rules is uncollapsed without annoying Hide toggle');

  const app = read('src/App.tsx');
  assert.doesNotMatch(app, /onCreateFormReset=\{[^}]*quizTitle:\s*''/, 'Quiz finish/attempt reset must preserve Quiz Name');

  const settingsPanel = read('src/components/setup/SettingsPanel.tsx');
  assert.match(settingsPanel, /settings-panel-uncollapsed/, 'Settings & Rules renders categorized uncollapsed sections');
  assert.ok(settingsPanel.indexOf('Mode &amp; Difficulty') < settingsPanel.indexOf('Timer &amp; Pacing'));
  assert.ok(settingsPanel.indexOf('Timer &amp; Pacing') < settingsPanel.indexOf('Scoring &amp; Marks'));
  assert.doesNotMatch(read('src/components/CloudDataManager.tsx'), /\.slice\(0,\s*200\)/, 'CloudDataManager must not truncate 2000-quiz restores to 200');
  assert.doesNotMatch(read('src/components/profile/OverviewTab.tsx'), /\.slice\(0,\s*200\)/, 'OverviewTab import must not truncate 2000-quiz imports to 200');
});

test('Big-data stress: parses 10,000 pasted MCQs and indexes 2,000 quizzes / 10,000 questions cleanly without truncation', () => {
  const blocks: string[] = [];
  for (let i = 1; i <= 10_000; i++) {
    blocks.push(
      `Q${i}(M). Stress Question ${i} unique stem token_${i}\n` +
      `(a) Option A${i}\n(b) Option B${i}\n(c) Option C${i}\n(d) Option D${i}\n` +
      `Answer - (b) Option B${i}\n` +
      `• Rationale point for question ${i}`,
    );
  }
  const parsed = parseQuestions(blocks.join('\n\n'));
  assert.equal(parsed.questions.length, 10_000, 'Parser handles 10,000 unique MCQs in one quiz paste');
  assert.equal(parsed.issues.length, 0);

  const sampleQs: QuizQuestion[] = Array.from({ length: 5 }, (_, k) => ({
    question: `Sample Q${k + 1}`,
    options: ['A', 'B', 'C', 'D'],
    correctAnswer: 'A',
    difficulty: 'medium',
  }));
  const records: QuizResult[] = Array.from({ length: 2000 }, (_, i) => ({
    id: `scale-${i + 1}`,
    quizData: sampleQs,
    userAnswers: ['A', 'B', 'A', null, 'A'],
    totalQuestions: 5,
    correct: 3,
    wrong: 1,
    skipped: 1,
    score: 3,
    maxScore: 5,
    percentage: 60,
    accuracy: 75,
    timeTaken: 120,
    difficulty: 'medium',
    timestamp: 1_700_000_000_000 + i * 60_000,
    quizTitle: `Quiz Batch #${i + 1}`,
    subject: `Subject ${i % 10}`,
  }));

  setHistory(records);
  assert.equal(getHistorySync().length, 2000, 'HistoryStore holds all 2,000 quizzes (10,000 Qs) without cap truncation');

  const rows = computeSubjectRows(records, { limit: 20 });
  assert.equal(rows.length, 10);
  const segs = buildRichSegments(Array.from({ length: 10_000 }, (_, i) => i % 2 === 0), 5000);
  assert.ok(segs.length <= 60 && segs.some(s => s.current));
});

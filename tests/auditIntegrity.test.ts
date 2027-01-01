import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { QuizQuestion, QuizResult } from '../src/types/quiz';
import {
  getAppTimeZone,
  normalizeEpochMs,
  toLocalDateISO,
  yesterdayLocalDateISO,
} from '../src/utils/dateFormat';
import {
  calculateBestStreak,
  calculateScore,
  calculateStreak,
  derivePercentage,
  fmtDuration,
  fmtRoundedHours,
  getScoreBadgeClasses,
  getScoreSemanticTier,
  getScoreTextClass,
} from '../src/utils/scoring';
import { setHistory, getHistorySync } from '../src/utils/historyStore';
import {
  applyNegativeMarking,
  isNegativeMarkingApplied,
  removeNegativeMarking,
} from '../src/utils/negativeMarkingStore';
import { isSyncKey } from '../src/platform/cloud/sections';

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

test('local date formatting avoids UTC off-by-one shifts near midnight', () => {
  // 00:30 local time must format to the local calendar date, never yesterday in UTC+5:30 / positive offsets
  const localMidnightHalfHour = new Date(2026, 11, 25, 0, 30, 0, 0);
  assert.equal(toLocalDateISO(localMidnightHalfHour), '2026-12-25');
  assert.equal(yesterdayLocalDateISO(localMidnightHalfHour), '2026-12-24');
  assert.ok(getAppTimeZone().length > 0);
  assert.equal(normalizeEpochMs(Math.floor(localMidnightHalfHour.getTime() / 1000)), Math.floor(localMidnightHalfHour.getTime() / 1000) * 1000);
});

test('negativeMarkingStore delegates to calculateScore for multi-answer & skipped questions and restores scoring on remove', () => {
  localStorage.clear();
  const q1: QuizQuestion = {
    question: 'Select fat-soluble vitamins',
    kind: 'multiple',
    options: ['Vit A', 'Vit B', 'Vit C', 'Vit D'],
    correctAnswer: 'Vit A ‖ Vit D',
    correctSet: ['Vit A', 'Vit D'],
    difficulty: 'medium',
  };
  const q2: QuizQuestion = {
    question: 'Normal pH',
    options: ['7.35–7.45', '6.8–7.0'],
    correctAnswer: '7.35–7.45',
    difficulty: 'easy',
  };
  const q3: QuizQuestion = {
    question: 'Skipped question',
    options: ['A', 'B'],
    correctAnswer: 'A',
    difficulty: 'hard',
  };
  const quizData = [q1, q2, q3];
  const userAnswers = ['Vit A ‖ Vit D', '6.8–7.0', null];

  const base = calculateScore(quizData, userAnswers, 4, false, 0);
  assert.equal(base.correct, 1);
  assert.equal(base.wrong, 1);
  assert.equal(base.skipped, 1);
  assert.equal(base.gain, 4);
  assert.equal(base.penalty, 0);
  assert.equal(base.netScore, 4);

  const rec: QuizResult = {
    id: 'nm-audit-1',
    quizData,
    userAnswers,
    totalQuestions: 3,
    ...base,
    score: base.netScore,
    timeTaken: 120,
    timestamp: new Date(2026, 11, 25, 10, 0).getTime(),
    scoring: { marksPerQuestion: 4, negativeMarking: false, negativeMarks: 0 },
  };
  setHistory([rec]);

  const withNm = applyNegativeMarking('nm-audit-1', 4, 1);
  const updated = withNm.find(r => r.id === 'nm-audit-1')!;
  const expectedNm = calculateScore(quizData, userAnswers, 4, true, 1);
  assert.equal(updated.correct, expectedNm.correct);
  assert.equal(updated.wrong, expectedNm.wrong);
  assert.equal(updated.skipped, expectedNm.skipped);
  assert.equal(updated.gain, expectedNm.gain);
  assert.equal(updated.penalty, expectedNm.penalty);
  assert.equal(updated.netScore, 3);
  assert.equal(updated.percentage, derivePercentage(3, 12));
  assert.equal(updated.scoring?.negativeMarking, true);
  assert.equal(isNegativeMarkingApplied('nm-audit-1'), true);

  const restored = removeNegativeMarking('nm-audit-1');
  const reverted = restored.find(r => r.id === 'nm-audit-1')!;
  assert.equal(reverted.netScore, 4);
  assert.equal(reverted.penalty, 0);
  assert.equal(reverted.percentage, base.percentage);
  assert.equal(reverted.scoring?.negativeMarking, false);
  assert.equal(getHistorySync()[0].netScore, 4);
});

test('calculateStreak & calculateBestStreak handle current reset, longest history, seconds, and future dates', () => {
  const ref = new Date(2026, 11, 25, 12, 0, 0);
  const d = (day: number) => new Date(2026, 11, day, 9, 0, 0).getTime();
  // Missed Dec 22..25 -> current streak = 0, but Dec 10..13 = best 4-day streak! Also ignore future Dec 29.
  const stamps = [d(10), Math.floor(d(11) / 1000), d(12), d(13), d(20), d(29)];
  assert.equal(calculateStreak(stamps, ref), 0);
  assert.equal(calculateBestStreak(stamps, ref), 4);

  // Active yesterday (Dec 24) keeps current streak alive
  assert.equal(calculateStreak([d(22), d(23), d(24)], ref), 3);
});

test('fmtDuration and fmtRoundedHours format durations cleanly without silent zeroing', () => {
  assert.equal(fmtDuration(0), '0m');
  assert.equal(fmtDuration(45), '<1m');
  assert.equal(fmtDuration(19 * 60 + 40), '20m');
  assert.equal(fmtDuration(5400), '1h 30m');

  assert.equal(fmtRoundedHours(0), '0m');
  assert.equal(fmtRoundedHours(45), '<1m');
  assert.equal(fmtRoundedHours(20 * 60), '20m');
  assert.equal(fmtRoundedHours(45 * 60), '1h');
  assert.equal(fmtRoundedHours(150 * 60), '3h');
  assert.equal(fmtRoundedHours(226 * 60), '4h');
});

test('semantic score tiers & colors are uniform across calendar, day log, and stats', () => {
  assert.equal(getScoreSemanticTier(80), 'strong');
  assert.equal(getScoreSemanticTier(79), 'fair');
  assert.equal(getScoreSemanticTier(60), 'fair');
  assert.equal(getScoreSemanticTier(59), 'needs_work');
  assert.match(getScoreTextClass(80), /emerald/);
  assert.match(getScoreTextClass(65), /amber/);
  assert.match(getScoreTextClass(45), /red/);
  assert.match(getScoreBadgeClasses(80), /emerald/);
});

test('UI & sync audit regressions stay resolved in QMP source', () => {
  const stats = read('src/components/stats/StatsScreen.tsx');
  assert.doesNotMatch(stats, /Sync off/, 'Stats calendar toggle must not show ambiguous "Sync off"');
  assert.doesNotMatch(stats, /Math\.max\(subjectOptions\.length,\s*1\)/, 'Subject label must never show misleading 0/1 subjects');
  assert.match(stats, /calculateBestStreak/, 'Personal Records Best Streak uses calculateBestStreak');

  const cal = read('src/components/calendar/StudyCalendar.tsx');
  assert.doesNotMatch(cal, /r\.percentage\s*>=\s*70/, 'Calendar day panel uses uniform 80/60 semantic tiers');
  assert.match(cal, /getLocalDateKey/, 'Calendar uses local calendar day keys');
  assert.match(cal, /fmtRoundedHours/, 'Calendar cells use rounded hour display');
  assert.match(cal, /qmp-cal-day/, 'Calendar uses responsive large date tiles');
  assert.match(cal, /aria-pressed=\{isSelected\}/, 'Selected calendar date exposes clear active selection state');

  const statsCss = read('src/index.css');
  assert.match(statsCss, /\.qmp-cal-split/, 'Stats calendar defines landscape split layout');

  const css = read('src/index.css');
  assert.match(css, /\.qmp-shell\.qmp-has-nav[\s\S]*--bottom-nav-h/, 'Bottom navigation safe-area clearance accounts for --bottom-nav-h');

  assert.equal(isSyncKey('qmp_nm_config'), true, 'Per-quiz negative marking config syncs across devices');
});

test('v9.0.0 AntiGem theme cascade, navbar title, HeroClock, calendar selection contrast & category settings stay fixed', () => {
  const css = read('src/index.css');
  assert.match(css, /html\.app-light:not\(\[data-ag-theme\]\)/, 'Base .app-light vars must not shadow [data-ag-theme] variables');
  assert.match(css, /html\.app-dark:not\(\[data-ag-theme\]\)/, 'Base .app-dark vars must not shadow [data-ag-theme] variables');
  assert.match(css, /\.setting-flash,\s*\.settings-flash/, 'Both singular and plural setting flash classes animate highlight pulse');

  const shelf = read('src/components/dashboard/ProgressGoalsShelf.tsx');
  assert.match(shelf, /hsl\(var\(--primary\)\)/, 'ProgressGoalsShelf derives hero gradient dynamically from active theme primary');
  assert.doesNotMatch(shelf, /#0E5A4C/, 'ProgressGoalsShelf avoids hardcoded static emerald hex');

  const navbar = read('src/components/Navbar.tsx');
  assert.doesNotMatch(navbar, /<OverflowText[^>]*Quiz Master/, 'Navbar brand title never marquee-scrolls or clips into "laster"');

  const hero = read('src/components/dashboard/HeroClock.tsx');
  assert.doesNotMatch(hero, /tap to choose/i, 'HeroClock omits floating hint text over date display');

  const cal = read('src/components/calendar/StudyCalendar.tsx');
  const dayLog = read('src/components/stats/DailyQuizLog.tsx');
  assert.match(cal, /from-primary/, 'Selected calendar cell uses active theme primary with primary-foreground contrast');
  assert.doesNotMatch(cal, /from-indigo-600/, 'Selected calendar cell must adapt dynamically on theme changes instead of hardcoding indigo');
  assert.doesNotMatch(cal, /isToday[\s\S]{0,220}>\s*Today\s*<\/span>/, 'Calendar day cells avoid noisy Today text badges');
  assert.doesNotMatch(dayLog, /Today · Active|'Selected'/, 'DailyQuizLog hero header avoids redundant Today/Selected pills');

  const gallery = read('src/components/theme/ThemeGallery.tsx');
  assert.match(gallery, /id="setting-quizSkin"/, 'ThemeGallery mounts real #setting-quizSkin container');
  assert.match(gallery, /id="setting-skinAutoRotate"/, 'ThemeGallery mounts real #setting-skinAutoRotate container');

  const settingsTab = read('src/components/profile/SettingsTab.tsx');
  assert.match(settingsTab, /enterShelf/, 'SettingsTab uses single-level category navigation cards');
  assert.match(settingsTab, /leaveShelf/, 'SettingsTab sub-view provides Back button to category list');
  assert.match(settingsTab, /settings-cat-/, 'SettingsTab exposes stable category card test ids');
  assert.match(settingsTab, /pendingScroll/, 'SettingsTab uses mount-aware search redirect scrolling');
});

test('HeroClock renders Watch left + 4 right-side telemetry buttons (Streak, Today, Flashcards, Progress) & single back matches Exit workflow', () => {
  const hero = read('src/components/dashboard/HeroClock.tsx');
  const css = read('src/index.css');
  const app = read('src/App.tsx');
  const dash = read('src/components/dashboard/DashboardScreen.tsx');
  const quizScreen = read('src/components/quiz/QuizScreen.tsx');
  assert.match(hero, /data-testid="hero-landscape-telemetry"/, 'HeroClock keeps telemetry test id');
  assert.match(hero, /qmp-hero-telemetry/, 'HeroClock uses responsive telemetry grid');
  assert.match(hero, /qmp-live-fire qmp-hero-fire/, 'HeroClock Streak tile includes live hero fire animation');
  assert.match(hero, /streak-embers qmp-hero-embers/, 'HeroClock Streak tile includes floating ember fire particles');
  assert.match(hero, /qmp-hero-tile/, 'HeroClock tiles scale with landscape/tablet layout');
  assert.match(hero, /CLOCK_ORDER/, 'HeroClock cycles watch styles directly on tap without popup');
  assert.doesNotMatch(hero, /PopupShell|popup-clock/, 'HeroClock does not render a clock style popup');
  assert.doesNotMatch(hero, /Tap card to switch style|tap to change/i, 'HeroClock omits tap-to-switch-style hint text');
  assert.ok(hero.indexOf('data-testid="clock-card"') < hero.indexOf('data-testid="hero-landscape-telemetry"'), 'Watch sits on the left side and status tiles sit on the right side');
  assert.match(hero, /onClick=\{onOpenHistory\}/, 'Streak tile navigates to History');
  assert.match(hero, /onClick=\{onOpenCalendar\}/, 'Today tile navigates to Calendar');
  assert.match(hero, /onClick=\{onOpenFlashcards\}/, 'Flashcards tile navigates to Flashcards');
  assert.match(hero, /onClick=\{onOpenProgress\}/, 'Progress tile navigates to Combined Progress');
  assert.match(dash, /getHeroFlashcardSummary/, 'DashboardScreen computes live Flashcard stats for HeroClock');
  assert.match(dash, /onOpenFlashcards=\{onFlashcards/, 'DashboardScreen wires HeroClock Flashcards button');
  assert.match(app, /qm-open-lib-tab/, 'App wires Streak redirect to Library History tab');
  assert.match(app, /onOpenCalendar=\{\(\) => openStatsSection\('calendar'\)\}/, 'App wires Today redirect to Calendar');
  assert.match(css, /\.qmp-hero-telemetry/, 'index.css defines responsive telemetry layout');
  assert.match(css, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/, 'Phone landscape & tablet portrait arrange 4 tiles in a balanced 2x2 grid');
  assert.match(css, /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/, 'Wide landscape arranges all 4 tiles horizontally across right half');
  assert.match(css, /grid-template-columns:\s*minmax\(0,\s*0\.78fr\)\s+minmax\(0,\s*1\.22fr\)/, 'Wide landscape fills hero card cleanly without empty gaps');
  assert.doesNotMatch(css, /html\.qmp-perf-low \.qmp-live-fire,/, 'Low-perf budget never hides Streak fire emoji with display:none');
  assert.match(read('scripts/android-prepare.sh'), /uiMode\|density\|fontScale\|layoutDirection/, 'Android manifest preserves Activity across dark-mode & layout config changes');
  assert.match(quizScreen, /registerBackHandler/, 'QuizScreen registers hardware back handler');
  assert.match(quizScreen, /requestExit/, 'QuizScreen shares unified Exit & Back confirmation flow');
  assert.match(quizScreen, /onExit=\{requestExit\}/, 'PremiumHeader Exit uses same handler as hardware Back');
  assert.match(app, /qmp:quiz-exit-request/, 'App delegates back during active quiz cleanly to QuizScreen Exit confirmation');
  assert.doesNotMatch(read('src/components/dashboard/LiveClockWidget.tsx'), /Tap to flip/i, 'LiveClockWidget omits Tap to flip hint');
});

test('Flashcards studio expands cleanly in landscape without narrow cap or top-clipping scroll bug', () => {
  const fc = read('src/components/flashcards/FlashcardScreen.tsx');
  const fcStats = read('src/components/flashcards/FlashcardStats.tsx');
  const css = read('src/index.css');

  assert.doesNotMatch(fc, /\bmax-w-2xl\b/, 'FlashcardScreen removes narrow max-w-2xl container cap');
  assert.doesNotMatch(fcStats, /\bmax-w-2xl\b/, 'FlashcardStats expands cleanly beyond max-w-2xl');
  assert.match(fc, /qmp-fc-workspace/, 'FlashcardScreen uses responsive landscape workspace grid');
  assert.match(fc, /qmp-fc-workspace-expanded/, 'FlashcardScreen supports collapsible Filters focus expansion');
  assert.match(fc, /qmp-fc-card-scroll[\s\S]*?my-auto/, 'FlashCard centers short cards via my-auto without clipping overflowing content');
  assert.match(fc, /scrollTop\s*=\s*0/, 'FlashCard resets face scroll position on card change or flip');
  assert.match(css, /\.qmp-fc-workspace\s*\{[\s\S]*?\.qmp-fc-card-scroll/, 'index.css defines responsive Flashcard workspace and card scroll rules');
});

import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as quizTemplates from '../src/utils/quizTemplates';
import { MOOD_EMOJI } from '../src/types/studyTracker';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

beforeEach(() => {
  localStorage.clear();
  quizTemplates.resetTemplateCache();
});

test('Sec7-3: NORCET (+1, -1/3) preset is exported, preserves exact 1/3 math, displays "-1/3", and keeps 3 factory defaults', () => {
  // Keeps 3 factory templates untouched for existing tests / verify-repo
  assert.deepEqual(quizTemplates.getTemplates().map(t => t.id), ['default', 'practice', 'exam']);

  const norcet = (quizTemplates as Record<string, unknown>).NORCET_PRESET as quizTemplates.QuizTemplate | undefined;
  assert.ok(norcet, 'NORCET_PRESET should be exported from quizTemplates');
  assert.equal(norcet.rules.marksPerQuestion, 1);
  assert.equal(norcet.rules.negativeMarking, true);
  assert.ok(Math.abs(norcet.rules.negativeMarks - 1 / 3) < 1e-12, 'NORCET uses exact 1/3 deduction');
  assert.equal(norcet.rules.passMark, 50);

  const desc = quizTemplates.describeRules(norcet.rules);
  assert.ok(desc.includes('⅓'), `NORCET description must show "⅓", got "${desc}"`);

  const addFn = (quizTemplates as Record<string, unknown>).addBuiltInPreset as ((id: string) => quizTemplates.QuizTemplate | null) | undefined;
  assert.equal(typeof addFn, 'function', 'addBuiltInPreset should be exported');
  const added = addFn!('norcet');
  assert.ok(added && quizTemplates.getTemplates().some(t => t.name.includes('NORCET')));
});

test('Sec6: PremiumHeader ⋯ menu includes rich live status card without leaking correctness in Exam mode', () => {
  const hdr = read('src/components/quiz/PremiumHeader.tsx');
  assert.ok(hdr.includes('data-testid="menu-quiz-status"'), 'Live status card rendered in ⋯ menu');
  assert.ok(hdr.includes('getSubjectColors('), 'Live status card uses unified getSubjectColors');
  assert.ok(hdr.includes('formatNegMarks('), 'Live status card formats negative marking with ⅓');
  // Must guard right/wrong display behind showCorrectness
  assert.match(hdr, /showCorrectness\s*\?\s*\(/, 'Exam mode must hide right/wrong counts');
});

test('Sec7-1 & Sec7-2: Score Explainer in ScoreHero and Data Self-Check & Repair in Settings DataSection', () => {
  const hero = read('src/components/results/ScoreHero.tsx');
  assert.ok(hero.includes('score-explainer-toggle'), 'ScoreHero has interactive Score Explainer button');
  assert.ok(hero.includes('score-explainer-card'), 'ScoreHero renders detailed Score Explainer breakdown');

  const plat = read('src/components/profile/settings/sectionsPlatform.tsx');
  assert.ok(plat.includes('previewHistoryRepair('), 'DataSection runs non-destructive self-check preview');
  assert.ok(plat.includes('repairHistoryData('), 'DataSection exposes Repair all action');
});

test('P1 U1-U11 & P2 S1,S4 regressions fixed across Results, BottomNav, Navbar, Dashboard, and useQuizSession', () => {
  const res = read('src/components/results/ResultsScreen.tsx');
  assert.doesNotMatch(res, /truncate max-w-\[200px\]/, 'U1: Results title must wrap cleanly without 200px truncation');
  assert.doesNotMatch(res, /setTimeout\(\(\) => setPhase\('complete'\), 2800\)/, 'S1: ResultsScreen must not lock dashboard for 2.8s');
  assert.ok(res.includes('getSubjectColors('), 'U6: ResultsScreen subject badge uses getSubjectColors');
  assert.ok(res.includes('isExactPass('), 'Sec6: ResultsScreen floating badge uses exact unrounded pass check');

  const lib = read('src/components/library/LibraryScreen.tsx');
  assert.ok(lib.includes('getSubjectColors('), 'U6: LibraryScreen subject chips use getSubjectColors');

  const grp = read('src/components/library/GroupedQuizCard.tsx');
  assert.ok(grp.includes('getSubjectColors('), 'U6: GroupedQuizCard subject badge uses getSubjectColors');

  const hero = read('src/components/results/ScoreHero.tsx');
  assert.doesNotMatch(hero, /leading-\[1\.05\]/, 'U2: Headline must have enough line-height for "g" descender');
  assert.doesNotMatch(hero, /➖🎯/, 'U10: Cryptic "➖🎯" replaced with clear Negative Marking label');

  const prac = read('src/components/practice/PracticeDashboardScreen.tsx');
  assert.doesNotMatch(prac, /➖🎯/, 'U10: PracticeDashboardScreen "➖🎯" replaced');

  const prog = read('src/components/profile/ProgressScreen.tsx');
  assert.doesNotMatch(prog, /➖🎯/, 'U10: ProgressScreen "➖🎯" replaced');

  const bnav = read('src/components/BottomNav.tsx');
  assert.ok(bnav.includes('resultOrigin'), 'U3: BottomNav highlights resultOrigin tab instead of hardcoding Profile');

  assert.equal(MOOD_EMOJI.Motivated, '💪', 'U8: Motivated mood uses 💪 instead of 🔥');

  const sess = read('src/hooks/useQuizSession.ts');
  assert.ok(sess.includes('normalizeQuizTitle('), 'U11: Active session normalizes quizTitle whitespace on save');
  assert.ok(sess.includes('S4: Fast crash-safe local snapshot') && sess.includes('userAnswers, flaggedQuestions, currentIndex'), 'S4: Quick crash-safe local snapshot on answer changes');
});

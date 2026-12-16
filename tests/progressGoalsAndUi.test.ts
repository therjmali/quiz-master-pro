import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import './setup';
import { buildQuizReport, quizDeltaLabel, resolveQuizRange } from '../src/utils/quizProgressReport';
import { extractSearchTerms } from '../src/utils/domHighlight';
import type { QuizResult } from '../src/types/quiz';

const today = '2026-12-16';
const tsAt = (dateStr: string, hour = 10) => new Date(`${dateStr}T${String(hour).padStart(2, '0')}:15:00`).getTime();

const mkResult = (dateStr: string, hour: number, subject: string, correct: number, total: number, timeTaken = 600): QuizResult => ({
  id: `q-${dateStr}-${hour}-${subject}`,
  totalQuestions: total,
  correct,
  wrong: total - correct,
  skipped: 0,
  gain: correct * 4,
  penalty: total - correct,
  netScore: correct * 4 - (total - correct),
  maxScore: total * 4,
  score: correct,
  percentage: Math.round((correct / total) * 100),
  accuracy: Math.round((correct / total) * 100),
  timeTaken,
  timestamp: tsAt(dateStr, hour),
  subject,
  quizTitle: `${subject} Drill`,
});

test('buildQuizReport aggregates today intraday slots, accuracy, subjects and goal score', () => {
  const history: QuizResult[] = [
    mkResult('2026-12-16', 9, 'Anatomy', 18, 20, 600),
    mkResult('2026-12-16', 15, 'Pharmacology', 12, 15, 300),
    mkResult('2026-12-15', 11, 'Anatomy', 10, 20, 420),
  ];

  const report = buildQuizReport({ history, dailyGoal: 2, dailyQuestionGoal: 35 }, 'today', undefined, today);
  assert.equal(report.questions, 35);
  assert.equal(report.quizzes, 2);
  assert.equal(report.accuracyPct, Math.round((30 / 35) * 100));
  assert.equal(report.minutes, 15);
  assert.equal(report.score, 100);
  assert.equal(report.subjects.length, 2);
  assert.equal(report.intraday[1].questions, 20); // 6–12p slot
  assert.equal(report.intraday[2].questions, 15); // 12–6p slot
  assert.deepEqual(report.prev, { questions: 20, quizzes: 1 });
  assert.deepEqual(quizDeltaLabel(35, 20), { text: '+75%', up: true });
});

test('resolveQuizRange and buildQuizReport support week, month, and swapped custom dates', () => {
  const history: QuizResult[] = [
    mkResult('2026-12-16', 10, 'MedSurg', 8, 10),
    mkResult('2026-12-12', 14, 'OBG', 7, 10),
    mkResult('2026-12-01', 16, 'Pediatrics', 9, 10),
  ];

  const week = buildQuizReport({ history, dailyGoal: 1, dailyQuestionGoal: 20 }, 'week', undefined, today);
  assert.equal(week.days, 7);
  assert.equal(week.series.length, 7);
  assert.equal(week.questions, 20);
  assert.equal(week.activeDays, 2);

  const customRange = resolveQuizRange('custom', history, { from: '2026-12-16', to: '2026-12-10' }, today);
  assert.deepEqual(customRange, { from: '2026-12-10', to: '2026-12-16' });

  const month = buildQuizReport({ history, dailyGoal: 1, dailyQuestionGoal: 20 }, 'month', undefined, today);
  assert.equal(month.days, 30);
  assert.equal(month.questions, 30);
});

test('extractSearchTerms deduplicates case-insensitively and sorts longest tokens first', () => {
  assert.deepEqual(extractSearchTerms('  bill Bill   electricity 2026 '), ['electricity', 'bill', '2026']);
  assert.deepEqual(extractSearchTerms(''), []);
});

test('Android widget XMLs specify consistent sans-serif fonts and Sonner configures L/R swipe & right close', () => {
  const root = path.resolve(import.meta.dirname, '..');
  for (const name of ['rj_widget_study.xml', 'rj_widget_subject.xml', 'rj_widget_focus.xml', 'rj_widget_exam.xml', 'rj_widget_fallback.xml']) {
    const xml = fs.readFileSync(path.join(root, 'android-res', 'layout', name), 'utf8');
    assert.ok(xml.includes('android:fontFamily="sans-serif'), `${name} should set explicit android:fontFamily`);
    assert.ok(xml.includes('android:fontFeatureSettings="tnum"'), `${name} should enable tabular numbers`);
  }
  const sonner = fs.readFileSync(path.join(root, 'packages', 'components', 'ui', 'sonner.tsx'), 'utf8');
  assert.ok(sonner.includes('closeButton'), 'Sonner wrapper must enable closeButton');
  assert.ok(sonner.includes("'left', 'right'") || sonner.includes('"left", "right"'), 'Sonner wrapper must enable left/right swipeDirections');
  const css = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.ok(css.includes('[data-sonner-toast] [data-close-button]') && css.includes('right: 9px'), 'Toast close button must align on right corner');
  assert.ok(css.includes('mark.rj-search-hit') && css.includes('#FDE047'), 'Yellow search highlight rule must exist');
});

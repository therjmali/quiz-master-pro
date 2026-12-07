/**
 * Changing the settings of a quiz that is already running (pure, unit-tested).
 *
 * The clocks are the tricky part: the quiz keeps one remaining-seconds number per question (per-question
 * timer) or one for the whole quiz (total timer), and those numbers were made for the OLD settings. Turning a
 * timer on, off or changing its length therefore needs the clocks re-seeded, otherwise a quiz that started
 * without a timer would have 0 seconds on every question and lock them all at once.
 *
 * Rules (also shown to the person in the settings sheet):
 *  - A question that already ran out of time stays locked, whatever the new settings say (its answer was shown).
 *  - 'keep' counts the time already used; 'restart' gives every open question / the whole quiz a fresh clock.
 *  - A change never leaves less than a small floor, so it can not lock a question or end the quiz by itself.
 */
import type { QuizSettings } from '../types/quiz';
import { totalTimerSeconds } from './examModes';

export type ClockPolicy = 'keep' | 'restart';

/** A per-question clock never starts below this many seconds after a change (or the full time when that is shorter). */
export const QUESTION_FLOOR_SECONDS = 10;
/** The total clock never starts below this many seconds after a change (or the full time when that is shorter). */
export const TOTAL_FLOOR_SECONDS = 60;

export interface RunningState {
  settings: QuizSettings;
  questionCount: number;
  timeLeftPerQ: readonly number[];
  forcedNext: readonly boolean[];
  totalTimeLeft: number;
  accumulatedTime: number;
}

export interface Reconfigured {
  settings: QuizSettings;
  timeLeftPerQ: number[];
  totalTimeLeft: number;
  /** Plain-language lines about what happens to the clocks. */
  notes: string[];
}

/** Seconds allowed per question under these settings (0 when the per-question timer is off). */
export function perQuestionSeconds(s: Pick<QuizSettings, 'timerMode' | 'timerValue' | 'timerUnit'>): number {
  return s.timerMode === 'per-question' ? Math.max(0, Math.round((s.timerValue || 0) * (s.timerUnit === 'min' ? 60 : 1))) : 0;
}

/** Make a settings object internally consistent after an edit (mode, mock exam, timer flags). */
export function normalizeSettings(s: QuizSettings): QuizSettings {
  const out: QuizSettings = { ...s };
  out.timerEnabled = out.timerMode === 'per-question';
  // Mock exam is an exam-only rule (no going back, no rationale): instant feedback switches it off.
  if (out.mode === 'live') out.mockExamMode = false;
  // A hand-edited timer leaves the "1 minute x questions" preset behind (same as the Create screen does).
  if (out.timerMode !== 'total') out.totalMinutesPerQuestion = undefined;
  out.marksPerQuestion = Number.isFinite(out.marksPerQuestion) && out.marksPerQuestion > 0 ? out.marksPerQuestion : 1;
  out.negativeMarks = Number.isFinite(out.negativeMarks) && out.negativeMarks >= 0 ? out.negativeMarks : 0;
  out.passMark = Math.min(100, Math.max(0, Number.isFinite(out.passMark) ? out.passMark : 50));
  return out;
}

export function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export function reconfigure(state: RunningState, nextIn: QuizSettings, policy: ClockPolicy = 'keep'): Reconfigured {
  const next = normalizeSettings(nextIn);
  const old = state.settings;
  const n = state.questionCount;
  const notes: string[] = [];

  // ── per-question clocks ──
  const oldFull = perQuestionSeconds(old);
  const newFull = perQuestionSeconds(next);
  const perQ: number[] = [];
  for (let i = 0; i < n; i++) {
    const cur = state.timeLeftPerQ[i];
    const have = typeof cur === 'number' && Number.isFinite(cur) ? Math.max(0, cur) : 0;
    if (newFull <= 0) { perQ.push(state.forcedNext[i] ? 0 : have); continue; }
    if (state.forcedNext[i]) { perQ.push(0); continue; } // out of time earlier: stays locked
    if (policy === 'restart' || oldFull <= 0) { perQ.push(newFull); continue; }
    const used = Math.max(0, oldFull - have);
    const left = newFull - used;
    perQ.push(Math.max(left, Math.min(newFull, QUESTION_FLOOR_SECONDS)));
  }
  if (newFull > 0) {
    const locked = state.forcedNext.filter(Boolean).length;
    if (oldFull <= 0 || policy === 'restart') notes.push(`Every open question gets ${mmss(newFull)}.`);
    else if (newFull !== oldFull) notes.push(`Time already used on each question still counts (limit ${mmss(oldFull)} → ${mmss(newFull)}).`);
    if (locked) notes.push(`${locked} question${locked > 1 ? 's' : ''} that ran out of time stay${locked > 1 ? '' : 's'} locked.`);
  }

  // ── total clock ──
  let total = 0;
  if (next.timerMode === 'total') {
    const newTotal = totalTimerSeconds(next, n);
    const floor = Math.min(newTotal, TOTAL_FLOOR_SECONDS);
    if (policy === 'restart') {
      total = newTotal;
      notes.push(`The quiz clock restarts at ${mmss(newTotal)}.`);
    } else if (old.timerMode === 'total') {
      const oldTotal = totalTimerSeconds(old, n);
      total = Math.max(state.totalTimeLeft + (newTotal - oldTotal), floor);
      if (newTotal !== oldTotal) notes.push(`${mmss(total)} left on the quiz clock (budget ${mmss(oldTotal)} → ${mmss(newTotal)}).`);
    } else {
      total = Math.max(newTotal - state.accumulatedTime, floor);
      notes.push(`${mmss(total)} left on the quiz clock (${mmss(state.accumulatedTime)} already used of ${mmss(newTotal)}).`);
    }
  }

  return { settings: next, timeLeftPerQ: perQ, totalTimeLeft: total, notes };
}

/* ───────────── what changed (shown before the person applies) ───────────── */

export interface SettingChange { key: string; label: string; from: string; to: string }

function timerText(s: QuizSettings, n: number): string {
  if (s.timerMode === 'off') return 'Off';
  if (s.timerMode === 'per-question') return `${mmss(perQuestionSeconds(s))} per question`;
  return `${mmss(totalTimerSeconds(s, n))} for the quiz`;
}

const yn = (v: unknown) => (v ? 'On' : 'Off');

export function describeChanges(prev: QuizSettings, nextIn: QuizSettings, questionCount: number): SettingChange[] {
  const next = normalizeSettings(nextIn);
  const rows: SettingChange[] = [];
  const add = (key: string, label: string, a: string, b: string) => { if (a !== b) rows.push({ key, label, from: a, to: b }); };
  add('mode', 'Feedback', prev.mode === 'live' ? 'Instant feedback' : 'Submit at the end', next.mode === 'live' ? 'Instant feedback' : 'Submit at the end');
  add('timer', 'Timer', timerText(prev, questionCount), timerText(next, questionCount));
  add('delay', 'Auto-next after feedback', `${prev.instantFeedbackDelay ?? 0}s`, `${next.instantFeedbackDelay ?? 0}s`);
  add('marks', 'Marks per question', String(prev.marksPerQuestion), String(next.marksPerQuestion));
  add('neg', 'Negative marking', prev.negativeMarking ? `−${prev.negativeMarks}` : 'Off', next.negativeMarking ? `−${next.negativeMarks}` : 'Off');
  add('partial', 'Part marks', yn(prev.partialMarking), yn(next.partialMarking));
  add('pass', 'Pass mark', `${prev.passMark}%`, `${next.passMark}%`);
  add('mock', 'No going back', yn(prev.mockExamMode), yn(next.mockExamMode));
  add('title', 'Quiz name', prev.quizTitle || '—', next.quizTitle || '—');
  add('subject', 'Subject', prev.subject || '—', next.subject || '—');
  return rows;
}

/** True when two settings objects differ in anything the running quiz uses. */
export function settingsDiffer(a: QuizSettings, b: QuizSettings, questionCount: number): boolean {
  return describeChanges(a, b, questionCount).length > 0;
}

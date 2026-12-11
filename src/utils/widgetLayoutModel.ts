/**
 * Layout + date rules of the Android widgets, written as pure functions.
 *
 * The real widgets are drawn by android-res/java (WidgetRenderer + the four providers). This file mirrors
 * the numbers that decide *what* is drawn (size flags, text scale, how many subject rows fit, exam day
 * counting, local day key) so the in-app preview can lay out exactly like the home-screen widget. The
 * Android side is the source of truth; tests/widgetNative.test.ts keeps the two from drifting.
 */

import type { WidgetSizePreset } from './widgetConfig';

export type WidgetKind = 'study' | 'subject' | 'exam' | 'focus';

export interface WidgetBoundsModel {
  widthDp: number;
  heightDp: number;
  /** short widget: smaller padding, hides the footer / bar below ~80 dp */
  tightHeight: boolean;
  /** tall widget: roomier padding */
  spacious: boolean;
  /** text scale applied to every sp size */
  scale: number;
}

/** Port of WidgetRenderer.boundsFixed. */
export function boundsFixed(widthDp: number, heightDp: number, size: WidgetSizePreset): WidgetBoundsModel {
  const widthD = Math.max(60, Math.round(widthDp));
  const heightD = Math.max(40, Math.round(heightDp));
  const compact = size === 'compact';
  const large = size === 'large';
  const tightHeight = heightD < 100 || (compact && heightD < 130);
  const spacious = !compact && (heightD >= 150 || (large && heightD >= 115));
  let scale = compact ? 0.88 : (large && heightD >= 108 ? 1.1 : 1.0);
  if (heightD < 92) scale = Math.min(scale, 0.84);
  return { widthDp: widthD, heightDp: heightD, tightHeight, spacious, scale };
}

export const SUBJECT_MAX_ROWS = 5;

/** Port of SubjectWidgetProvider.rowsFor: how many subject rows fit into a widget of this height. */
export function subjectRowsFor(heightDp: number, scale: number): number {
  const perRow = Math.round(48 * Math.max(0.9, scale));
  let rows = Math.trunc((heightDp - 52) / Math.max(38, perRow));
  if (rows < 1) rows = 1;
  if (rows > SUBJECT_MAX_ROWS) rows = SUBJECT_MAX_ROWS;
  return rows;
}

/** Launcher grid: a widget n cells wide/tall is about 70n - 30 dp (Android widget design guide). */
export function cellsToDp(cells: number): number {
  return 70 * cells - 30;
}

export interface WidgetSizeOption {
  id: string;
  label: string;
  widthDp: number;
  heightDp: number;
}

/** A cell size never goes below the minimum the provider declares (res/xml/rj_*_widget_info.xml). */
function opt(w: number, h: number, minW = 0, minH = 0): WidgetSizeOption {
  return { id: `${w}x${h}`, label: `${w}×${h}`, widthDp: Math.max(cellsToDp(w), minW), heightDp: Math.max(cellsToDp(h), minH) };
}

/** Sizes each widget can be resized to on a phone home screen. */
export const WIDGET_SIZE_OPTIONS: Record<WidgetKind, WidgetSizeOption[]> = {
  study: [opt(3, 2, 180, 110), opt(4, 2, 250, 110), opt(4, 3, 250, 110)],
  subject: [opt(4, 2, 250, 110), opt(4, 3, 250, 110), opt(4, 4, 250, 110), opt(4, 5, 250, 110)],
  exam: [opt(3, 1, 180, 80), opt(4, 1, 250, 80), opt(4, 2, 250, 80)],
  focus: [opt(2, 2, 140, 110), opt(3, 2, 180, 110), opt(4, 2, 250, 110)],
};

export const DEFAULT_WIDGET_SIZE_ID: Record<WidgetKind, string> = {
  study: '4x2',
  subject: '4x3',
  exam: '4x1',
  focus: '2x2',
};

export function widgetSizeOption(kind: WidgetKind, id?: string): WidgetSizeOption {
  const list = WIDGET_SIZE_OPTIONS[kind];
  return list.find(o => o.id === id) || list.find(o => o.id === DEFAULT_WIDGET_SIZE_ID[kind]) || list[0];
}

/** yyyy-MM-dd of the *local* calendar day (toISOString() would give the UTC day and be off by one at night in India). */
export function localDayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDay(iso: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((iso || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

/** Whole calendar days from today (local) to an ISO date. NaN when the date cannot be read. */
export function calendarDaysUntil(iso: string, now: Date = new Date()): number {
  const p = parseIsoDay(iso);
  if (!p) return Number.NaN;
  const target = new Date(p.y, p.m - 1, p.d).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / 86_400_000);
}

/**
 * Days shown on the exam widget: -1 = exam is over, 0 = exam is today, n >= 1 = the same "days left"
 * number the Dashboard shows (counted to the end of the exam day, so tomorrow's exam reads 2).
 * NaN when the date is unreadable. Mirror of WidgetRenderer.examDaysLeft.
 */
export function examDaysLeft(iso: string, now: Date = new Date()): number {
  const cal = calendarDaysUntil(iso, now);
  if (Number.isNaN(cal)) return Number.NaN;
  if (cal < 0) return -1;
  if (cal === 0) return 0;
  const p = parseIsoDay(iso)!;
  const endOfExamDay = new Date(p.y, p.m - 1, p.d, 23, 59, 59).getTime();
  return Math.max(1, Math.ceil((endOfExamDay - now.getTime()) / 86_400_000));
}

export function examDaysLabel(days: number): string {
  if (Number.isNaN(days)) return 'Set Date';
  if (days < 0) return 'Exam Done';
  if (days === 0) return 'TODAY!';
  return days === 1 ? '1 Day Left' : `${days} Days Left`;
}

/** Short date for the exam pill, e.g. "20 Dec 2026" (formatted in the app so the widget does not depend on a Java locale). */
export function formatExamDate(iso: string, locale?: string): string {
  const p = parseIsoDay(iso);
  if (!p) return iso || 'Not set';
  try {
    return new Date(p.y, p.m - 1, p.d).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
}

/** Daily question pace needed for an exam (same rule the app has always used for the widget). */
export function examTargetPace(daysLeft: number, dailyTarget: number): string {
  if (daysLeft > 0) return `⚡ Target: ${Math.max(20, Math.round(1500 / daysLeft))} Qs / day`;
  return daysLeft === 0 ? '⚡ Exam Day!' : `⚡ Daily Goal: ${dailyTarget} Qs / day`;
}

/** The exam the widget counts down to: the nearest one that is today or later (past exams are skipped). */
export function pickNextExam<T extends { date: string; time?: string }>(exams: readonly T[], now: Date = new Date()): T | null {
  const dated = exams
    .map(e => ({ e, cal: calendarDaysUntil(e.date, now) }))
    .filter(x => !Number.isNaN(x.cal) && x.cal >= 0)
    .sort((a, b) => a.cal - b.cal || (a.e.time || '').localeCompare(b.e.time || ''));
  return dated.length ? dated[0].e : null;
}

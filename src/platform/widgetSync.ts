/**
 * Android Home Screen Widget Synchronization & Pinning Bridge for Quiz Master Pro.
 *
 * Keeps Android AppWidgets (Daily Practice, Subject Mastery, Exam Countdown, Quick Quiz)
 * updated with live stats, customization settings, profile photo, subject logos, and total
 * spend time with payload deduplication.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { WidgetCustomizationConfig } from '../utils/widgetConfig';
import { localDayKey } from '../utils/widgetLayoutModel';

export interface ActiveSubjectWidgetData {
  id: string;
  name: string;
  shortName: string;
  icon?: string;
  logoImage?: string;
  iconShape?: 'rounded' | 'circle';
  color?: string;
  percent: number;
  solvedQuestions: number;
  totalQuestions: number;
  totalMinutes?: number;
  activeUnitName?: string;
  /** question breakdown shown on the widget row (✅ ❌ ⏭️); absent in payloads from older app versions */
  correct?: number;
  wrong?: number;
  skipped?: number;
  /** marks behind `percent`, so the header can show the weighted score of all rows */
  scoreNet?: number;
  scoreMax?: number;
}

export interface ExamWidgetData {
  title: string;
  date: string;
  /** yyyy-MM-dd; lets the widget recount the days itself every time it redraws */
  dateISO?: string;
  /** e.g. "20 Dec 2026" */
  dateLabel?: string;
  daysRemaining: number;
  targetPace?: string;
}

export interface WidgetUserProfileData {
  name?: string;
  avatarEmoji?: string;
  avatarPhoto?: string;
}

export interface WidgetStats {
  todayQuestions: number;
  targetQuestions: number;
  streakDays: number;
  masteryPercent: number;
  todayMinutes: number;
  totalMinutes: number;
  todayTopics?: number;
  targetTopics?: number;
  syllabusPercent?: number;
  activeTimer?: boolean;
  timerDisplay?: string;
  timerStatus?: string;
  appTheme?: 'light' | 'dark';
  userProfile?: WidgetUserProfileData;
  widgetConfig?: WidgetCustomizationConfig & { customBgData?: string };
  activeSubject?: ActiveSubjectWidgetData;
  subjects?: ActiveSubjectWidgetData[];
  widgetSubjectIds?: string[];
  examTarget?: ExamWidgetData;
  /** local calendar day the numbers were written on (the widget zeroes "today" values on a later day) */
  dayKey?: string;
}

export type WidgetType = 'study' | 'focus' | 'subject' | 'exam';

interface NativeWidgetBridge {
  updateWidgetData?: (json: string) => void;
  isPinWidgetSupported?: () => boolean;
  requestPinWidget?: (widgetType: string) => boolean;
  consumePendingWidgetAction?: () => string | null;
}

export interface WidgetIntentAction {
  action: 'open-stats-today' | 'quick-quiz' | 'open-subject' | 'open-exam' | string;
  subject?: string | null;
}

/** Result of drawing the real widget on the phone (same RemoteViews the launcher gets). */
export interface NativeWidgetPreview {
  ok: boolean;
  /** data:image/png;base64,... drawn at 2x density */
  png?: string;
  widthDp?: number;
  heightDp?: number;
  /** size of the widget the user already placed on the home screen (when there is one) */
  placedWidthDp?: number;
  placedHeightDp?: number;
  error?: string;
}

export interface NativeWidgetHealthType {
  ok: boolean;
  error?: string;
  /** widgets of this type on the home screen */
  placed: number;
  widthDp?: number;
  heightDp?: number;
}

export interface NativeWidgetHealth {
  ok: boolean;
  /** set when the check itself could not run */
  error?: string;
  sdk?: number;
  types: Partial<Record<WidgetType, NativeWidgetHealthType>>;
}

interface QmNativePluginType {
  pinShortcut(options: { icon: string; label?: string }): Promise<{ supported: boolean; pinned: boolean }>;
  updateWidgetData(options: { data: string }): Promise<{ success: boolean }>;
  isPinWidgetSupported(): Promise<{ supported: boolean }>;
  requestPinWidget(options: { type: string }): Promise<{ pinned: boolean }>;
  renderWidgetPreview(options: { type: string; payload: string; widthDp: number; heightDp: number }): Promise<NativeWidgetPreview>;
  inspectWidgets(): Promise<NativeWidgetHealth>;
}

const QmNative = registerPlugin<QmNativePluginType>('QmNative');

const getBridge = (): NativeWidgetBridge | undefined => {
  const win = window as unknown as { RJNative?: NativeWidgetBridge; QmNative?: NativeWidgetBridge };
  return win.RJNative || win.QmNative;
};

let lastSyncSignature = '';

/** Check if the Android launcher supports pinning widgets programmatically (Android 8.0+ / API 26+) */
export async function isPinWidgetSupportedAsync(): Promise<boolean> {
  try {
    const bridge = getBridge();
    if (bridge?.isPinWidgetSupported) {
      return Boolean(bridge.isPinWidgetSupported());
    }
    const res = await QmNative.isPinWidgetSupported();
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

export function isPinWidgetSupported(): boolean {
  try {
    const bridge = getBridge();
    return bridge?.isPinWidgetSupported ? Boolean(bridge.isPinWidgetSupported()) : false;
  } catch {
    return false;
  }
}

/** Request pinning a widget to the Android Home Screen */
export async function requestPinWidgetAsync(widgetType: WidgetType): Promise<boolean> {
  try {
    const bridge = getBridge();
    if (bridge?.requestPinWidget) {
      return Boolean(bridge.requestPinWidget(widgetType));
    }
    const res = await QmNative.requestPinWidget({ type: widgetType });
    return Boolean(res?.pinned);
  } catch {
    return false;
  }
}

export function requestPinWidget(widgetType: WidgetType): boolean {
  try {
    const bridge = getBridge();
    if (bridge?.requestPinWidget) {
      return Boolean(bridge.requestPinWidget(widgetType));
    }
    QmNative.requestPinWidget({ type: widgetType }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

let lastStats: WidgetStats | null = null;
const statsListeners = new Set<() => void>();

/** Called whenever the app pushes new numbers to the widgets (the Studio redraws its preview on it). */
export function subscribeWidgetStats(listener: () => void): () => void {
  statsListeners.add(listener);
  return () => { statsListeners.delete(listener); };
}

/** The newest numbers the app pushed to the widgets (the Studio draws its preview from the same data). */
export function getLastWidgetStats(): WidgetStats | null {
  return lastStats;
}

/** The exact JSON the Android side stores and draws from. */
export function buildWidgetPayload(stats: WidgetStats, now: number = Date.now()): string {
  return JSON.stringify({
    ...stats,
    dayKey: stats.dayKey || localDayKey(new Date(now)),
    todayTopics: stats.todayQuestions,
    targetTopics: stats.targetQuestions,
    syllabusPercent: stats.masteryPercent,
    updatedAt: now,
  });
}

/** Sync latest stats to the Android Native AppWidgets */
export function updateNativeWidgets(stats: WidgetStats): void {
  try {
    lastStats = stats;
    statsListeners.forEach(fn => { try { fn(); } catch { /* listener errors never block the sync */ } });
    const sig = JSON.stringify({ ...stats, dayKey: stats.dayKey || localDayKey() });
    if (sig === lastSyncSignature) return;
    lastSyncSignature = sig;

    const payload = buildWidgetPayload(stats);

    const bridge = getBridge();
    if (bridge?.updateWidgetData) {
      bridge.updateWidgetData(payload);
    } else {
      QmNative.updateWidgetData({ data: payload }).catch(() => {});
    }
  } catch {
    // best-effort
  }
}

/** True inside the Android app, where the real widget can be drawn for the Studio preview. */
export function isNativeWidgetPreviewAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Asks the phone to draw the real widget (same code path as the home screen) so the Studio can show it
 * pixel for pixel. widthDp/heightDp <= 0 means "the size of the widget placed on the home screen".
 * Never throws: a failure comes back as { ok: false, error }.
 */
export async function renderNativeWidgetPreview(
  type: WidgetType,
  stats: WidgetStats,
  size: { widthDp: number; heightDp: number } = { widthDp: 0, heightDp: 0 },
): Promise<NativeWidgetPreview> {
  if (!isNativeWidgetPreviewAvailable()) return { ok: false, error: 'Native preview is only available in the Android app.' };
  try {
    const res = await QmNative.renderWidgetPreview({
      type,
      payload: buildWidgetPayload(stats),
      widthDp: Math.round(size.widthDp),
      heightDp: Math.round(size.heightDp),
    });
    if (res && res.ok && typeof res.png === 'string' && res.png.startsWith('data:image/')) return res;
    return { ok: false, error: res?.error || 'The phone returned no preview image.' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Loads every widget layout on this phone and reports what works (null outside the Android app). */
export async function inspectNativeWidgets(): Promise<NativeWidgetHealth | null> {
  if (!isNativeWidgetPreviewAvailable()) return null;
  try {
    const res = await QmNative.inspectWidgets();
    return res && typeof res === 'object' && res.types ? res : null;
  } catch (e) {
    return { ok: false, types: {}, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Listen for home screen widget taps (both cold start and warm resume). */
export function subscribeWidgetActions(handler: (evt: WidgetIntentAction) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as {
    __qmWidgetAction?: (payload: WidgetIntentAction | string) => void;
  };

  const dispatch = (raw: WidgetIntentAction | string | null | undefined) => {
    if (!raw) return;
    try {
      const parsed: WidgetIntentAction = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed.action === 'string') {
        handler(parsed);
      }
    } catch {
      // ignore malformed payload
    }
  };

  win.__qmWidgetAction = (payload) => {
    try { getBridge()?.consumePendingWidgetAction?.(); } catch {}
    dispatch(payload);
  };

  try {
    const pending = getBridge()?.consumePendingWidgetAction?.();
    if (pending) dispatch(pending);
  } catch {
    // ignore
  }

  return () => {
    if (win.__qmWidgetAction) delete win.__qmWidgetAction;
  };
}

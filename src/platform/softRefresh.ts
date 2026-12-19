/**
 * Soft refresh: show data that arrived from the cloud WITHOUT reloading the page.
 *
 * Until v4.6.0 every remote change ended in `location.reload()`. The app then restarted from scratch under the
 * person's hands - a quiz result, an AI chat, a half-typed quiz, the scroll position, all gone - and, because
 * "change theme on every open" ran again on that restart, the reload fed the next sync (see utils/theme.ts).
 *
 * Now, when the sync engine has written remote data to this device:
 *   1. plain localStorage settings are announced with a `storage` event (the theme, profile, widgets, drafts ... hooks
 *      already listen to it), and the Library tree through its own event;
 *   2. `SOFT_REFRESH_EVENT` tells App-level state (history, settings, AI and rationale preferences) to re-read storage;
 *   3. the read-only screens (Home, Practice, Stats, Progress) are re-mounted so they re-read everything else - at
 *      once when the person is idle, otherwise as soon as they stop being busy. A screen change re-mounts the
 *      next screen anyway, so waiting costs nothing.
 *
 * "Busy" = anything but one of those read-only screens, an open popup / sheet / chat, or a focused text field.
 */
import { useSyncExternalStore } from 'react';
import { overlayCount } from '../lib/overlayStack';
import { notifyOrganizerChanged } from '../utils/fileTree';
import { LS_WATCH_KEYS } from './cloud/sections';

export const SOFT_REFRESH_EVENT = 'qm:soft-refresh';

export interface SoftRefreshDetail { keys: string[]; reason: string }

/** Screens that only display data: re-mounting one loses nothing but its scroll position (kept). */
export const IDLE_SCREENS: ReadonlySet<string> = new Set(['dashboard', 'practice-dashboard', 'stats', 'profile']);

/**
 * Sections whose screens already follow a change live (a storage listener or an event of their own): they never
 * need the screens re-mounted. Drafts change every minute or two while another device is taking a quiz - without
 * this the Home screen here would be rebuilt each time.
 */
export const LIVE_KEYS: ReadonlySet<string> = new Set(['qmp_drafts_v1', 'qmp_antigem_theme_v1', 'qmp_theme']);

const RECHECK_MS = 2500;

let epoch = 0;
let waiting = false;                // fresh data is on the device but the screen has not re-read it yet
let timer: ReturnType<typeof setTimeout> | null = null;
let savedScrollY: number | null = null;
const listeners = new Set<() => void>();

/** Minimal slice of `document` the busy check needs (replaceable in tests). */
export interface BusyProbe {
  documentElement: { dataset?: Record<string, string | undefined> };
  activeElement?: { tagName?: string; isContentEditable?: boolean } | null;
  body?: unknown;
}

export function isPersonBusy(doc: BusyProbe | undefined = typeof document === 'undefined' ? undefined : (document as unknown as BusyProbe)): boolean {
  if (!doc) return false;
  const screen = doc.documentElement?.dataset?.qmpScreen ?? '';
  if (!IDLE_SCREENS.has(screen)) return true;
  if (overlayCount() > 0) return true;
  const el = doc.activeElement;
  if (el && el !== doc.body) {
    const tag = String(el.tagName ?? '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
  }
  return false;
}

/* ---- the epoch the screens are keyed by ---------------------------------------------------- */

export function getDataEpoch(): number { return epoch; }

export function subscribeDataEpoch(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function useDataEpoch(): number {
  return useSyncExternalStore(subscribeDataEpoch, getDataEpoch, () => 0);
}

/** The scroll position saved when the screens were last re-mounted (read once, then cleared). */
export function takeSavedScroll(): number | null {
  const y = savedScrollY;
  savedScrollY = null;
  return y;
}

function clearTimer(): void {
  if (timer) { clearTimeout(timer); timer = null; }
}

function bump(): void {
  clearTimer();
  waiting = false;
  try { savedScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0; } catch { savedScrollY = 0; }
  epoch++;
  listeners.forEach(l => { try { l(); } catch { /* a broken subscriber never stops the others */ } });
}

function recheck(): void {
  timer = null;
  if (!waiting) return;
  if (!isPersonBusy()) bump();
  else timer = setTimeout(recheck, RECHECK_MS);
}

/** The screen changed: the new screen mounts fresh and reads the latest data by itself. */
export function noteScreenChanged(): void {
  waiting = false;
  clearTimer();
}

/** True while fresh data waits for the person to stop being busy (diagnostics and tests). */
export function isRefreshWaiting(): boolean { return waiting; }

/* ---- the entry point ----------------------------------------------------------------------- */

function announceStorageKeys(keys: readonly string[]): void {
  if (typeof window === 'undefined' || typeof StorageEvent === 'undefined') return;
  for (const key of keys) {
    if (!LS_WATCH_KEYS.has(key)) continue;
    try {
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key), storageArea: localStorage }));
    } catch { /* one stubborn listener never blocks the rest */ }
  }
}

/** Call after remote data was written to the device. Never reloads the page. */
export function requestSoftRefresh(detail: SoftRefreshDetail): void {
  if (typeof window === 'undefined') return;
  const keys = detail.keys ?? [];
  announceStorageKeys(keys);
  if (keys.some(k => k === 'library_tree' || k === 'library_trash')) notifyOrganizerChanged();
  try { window.dispatchEvent(new CustomEvent<SoftRefreshDetail>(SOFT_REFRESH_EVENT, { detail: { keys: [...keys], reason: detail.reason } })); } catch { /* ignore */ }

  if (keys.length > 0 && keys.every(k => LIVE_KEYS.has(k))) return;   // already on screen, nothing to rebuild
  if (!isPersonBusy()) { bump(); return; }
  waiting = true;
  if (!timer) timer = setTimeout(recheck, RECHECK_MS);
}

export function __resetSoftRefreshForTests(): void {
  clearTimer();
  epoch = 0;
  waiting = false;
  savedScrollY = null;
  listeners.clear();
}

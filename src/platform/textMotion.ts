/**
 * Overflowing Title & Label Motion preferences — shared across Quiz Master Pro & RJ Study Tracker.
 *
 * Modes:
 *   - marquee : Smooth right-to-left continuous slide when text is wider than its slot (plus touch swipe scrubbing).
 *   - swipe   : Horizontal touch-swipe strip so you can drag right-to-left anytime.
 *   - static  : Classic single-line ellipsis truncation.
 */
import { useSyncExternalStore } from 'react';

export type TextMotionMode = 'marquee' | 'swipe' | 'static';
export type TextMotionSpeed = 'slow' | 'normal' | 'fast';

export interface TextMotionPrefs {
  mode: TextMotionMode;
  speed: TextMotionSpeed;
}

export const TEXT_MOTION_KEY = 'rj-text-motion-v1';
const EVENT = 'rj:text-motion-changed';
const DEFAULT_PREFS: TextMotionPrefs = { mode: 'static', speed: 'normal' };

export const SPEED_PX_PER_SEC: Record<TextMotionSpeed, number> = {
  slow: 28,
  normal: 44,
  fast: 66,
};

let cached: TextMotionPrefs = DEFAULT_PREFS;
let rawCache: string | null | undefined = undefined;

function parsePrefs(raw: string | null): TextMotionPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const p = JSON.parse(raw) as Partial<TextMotionPrefs>;
    const mode: TextMotionMode =
      p.mode === 'marquee' || p.mode === 'swipe' || p.mode === 'static' ? p.mode : DEFAULT_PREFS.mode;
    const speed: TextMotionSpeed =
      p.speed === 'slow' || p.speed === 'normal' || p.speed === 'fast' ? p.speed : 'normal';
    if (mode === DEFAULT_PREFS.mode && speed === DEFAULT_PREFS.speed) return DEFAULT_PREFS;
    return { mode, speed };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function getTextMotionPrefs(): TextMotionPrefs {
  let raw: string | null = null;
  try { raw = localStorage.getItem(TEXT_MOTION_KEY); } catch { /* ignore */ }
  if (raw === rawCache) return cached;
  rawCache = raw;
  cached = parsePrefs(raw);
  return cached;
}

export function saveTextMotionPrefs(next: Partial<TextMotionPrefs>): TextMotionPrefs {
  const prev = getTextMotionPrefs();
  const merged: TextMotionPrefs = {
    mode: next.mode === 'marquee' || next.mode === 'swipe' || next.mode === 'static' ? next.mode : prev.mode,
    speed: next.speed === 'slow' || next.speed === 'normal' || next.speed === 'fast' ? next.speed : prev.speed,
  };
  const serialized = JSON.stringify(merged);
  try { localStorage.setItem(TEXT_MOTION_KEY, serialized); } catch { /* ignore */ }
  rawCache = serialized;
  cached = merged;
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* ignore */ }
  return merged;
}

export function useTextMotionPrefs(): TextMotionPrefs {
  return useSyncExternalStore(
    cb => {
      if (typeof window === 'undefined') return () => {};
      const onStorage = (e: StorageEvent) => { if (e.key === TEXT_MOTION_KEY) cb(); };
      window.addEventListener(EVENT, cb);
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener(EVENT, cb);
        window.removeEventListener('storage', onStorage);
      };
    },
    getTextMotionPrefs,
    () => DEFAULT_PREFS,
  );
}

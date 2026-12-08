/**
 * Performance budget for this device.
 *
 * The app's look leans on backdrop blur, layered gradients and motion, which is free on a laptop and
 * expensive on a low-end phone. Rendering every one of those effects at full strength is what makes
 * an Android WebView stutter or restart. This module decides, once, how much of that budget the
 * device can actually pay for, and publishes it as a class on <html>:
 *
 *   html.qmp-perf-low   - drop backdrop blur, freeze decorative animation (still looks the same,
 *                         because the panels are opaque enough at the blur radius we use), and
 *                         stop one-second clocks from repainting while the tab is hidden.
 *   html.qmp-perf-high  - full glass, full motion.
 *
 * Detection is honest: an explicit value in memory, then an explicit user choice in storage, then
 * device signals (hardwareConcurrency, deviceMemory, save-data, reduced motion). The user can always
 * override it in Settings -> Accessibility.
 */
export const PERF_KEY = 'qmp-perf-mode-v1';
export const AUTO_LOW_KEY = 'qmp-perf-auto-low-v1';

export type PerfMode = 'auto' | 'high' | 'low';

export interface NativePerfInfo {
  ramMb?: number;
  availMb?: number;
  lowRam?: boolean;
  lowMemory?: boolean;
  cores?: number;
  crashFallback?: boolean;
  sdk?: number;
}

let cachedNativePerf: NativePerfInfo | null | undefined;
function readNativePerfInfo(): NativePerfInfo | null {
  if (cachedNativePerf !== undefined) return cachedNativePerf;
  try {
    const win = (typeof window !== 'undefined' ? window : null) as
      | (Window & { QmNative?: { getDevicePerfInfo?: () => string }; RJNative?: { getDevicePerfInfo?: () => string } })
      | null;
    const raw = win?.QmNative?.getDevicePerfInfo?.() ?? win?.RJNative?.getDevicePerfInfo?.();
    cachedNativePerf = raw ? (JSON.parse(raw) as NativePerfInfo) : null;
  } catch {
    cachedNativePerf = null;
  }
  return cachedNativePerf;
}

let explicit: PerfMode = 'auto';
const listeners = new Set<() => void>();
let applied: 'high' | 'low' | null = null;

/** Signals that a device is likely to struggle: few cores, little RAM, Android low-RAM/recovery, data-saver, reduced motion. */
export function detectLowEnd(
  nav: { hardwareConcurrency?: number; deviceMemory?: number; connection?: { saveData?: boolean } } = (typeof navigator !== 'undefined' ? navigator as unknown as { hardwareConcurrency?: number; deviceMemory?: number; connection?: { saveData?: boolean } } : {}),
  reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  nativeInfo: NativePerfInfo | null = readNativePerfInfo(),
): boolean {
  if (reducedMotion) return true;
  if (nav?.connection?.saveData === true) return true;
  if (nativeInfo?.crashFallback || nativeInfo?.lowRam || nativeInfo?.lowMemory) return true;
  const nativeRamMb = Number(nativeInfo?.ramMb ?? 0);
  if (nativeRamMb > 0 && nativeRamMb <= 4096) return true;
  const navCores = Number(nav?.hardwareConcurrency ?? 0);
  const cores = navCores > 0 ? navCores : Number(nativeInfo?.cores ?? 0);
  if (cores > 0 && cores <= 4) return true;
  const mem = Number(nav?.deviceMemory ?? 0);
  if (mem > 0 && mem <= 2) return true;
  return false;
}

function readAutoLow(): boolean {
  try { return localStorage.getItem(AUTO_LOW_KEY) === '1'; } catch { return false; }
}

function writeAutoLow(on: boolean): void {
  try {
    if (on) localStorage.setItem(AUTO_LOW_KEY, '1');
    else localStorage.removeItem(AUTO_LOW_KEY);
  } catch { /* ignore */ }
}

export function readStoredMode(): PerfMode {
  try {
    const raw = localStorage.getItem(PERF_KEY);
    return raw === 'low' || raw === 'high' ? raw : 'auto';
  } catch { return 'auto'; }
}

/** Resolve the mode that should be in force right now (pure; unit-tested). */
export function resolveMode(stored: PerfMode, lowEndSignals: boolean): 'high' | 'low' {
  if (stored === 'low' || stored === 'high') return stored;
  return lowEndSignals ? 'low' : 'high';
}

export function currentMode(): 'high' | 'low' {
  return applied ?? resolveMode(readStoredMode(), detectLowEnd() || readAutoLow());
}

function paint(mode: 'high' | 'low'): void {
  applied = mode;
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('qmp-perf-low', mode === 'low');
  root.classList.toggle('qmp-perf-high', mode === 'high');
  root.setAttribute('data-perf', mode);
  listeners.forEach(cb => { try { cb(); } catch { /* ignore */ } });
}

/** Apply once at startup, before the first paint. */
export function applyPerfMode(): 'high' | 'low' {
  explicit = readStoredMode();
  const nativeInfo = readNativePerfInfo();
  if (explicit === 'auto' && nativeInfo?.crashFallback) {
    writeAutoLow(true);
  }
  const mode = resolveMode(explicit, detectLowEnd(undefined, undefined, nativeInfo) || readAutoLow());
  paint(mode);
  return mode;
}

/** Settings switch. `auto` clears the override + remembered runtime downgrade and re-detects. */
export function setPerfMode(mode: PerfMode): 'high' | 'low' {
  explicit = mode;
  try {
    if (mode === 'auto') {
      localStorage.removeItem(PERF_KEY);
      localStorage.removeItem(AUTO_LOW_KEY);
    } else {
      localStorage.setItem(PERF_KEY, mode);
    }
  } catch { /* storage blocked: this session still honours it */ }
  longTaskTimestamps.length = 0;
  const next = resolveMode(mode, detectLowEnd());
  paint(next);
  return next;
}

export function getPerfChoice(): PerfMode {
  return explicit === 'high' || explicit === 'low' ? explicit : readStoredMode();
}

export function subscribePerf(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/* ---- runtime stabilization: scroll shedding, FPS sampling, longtask & memory pressure relief ---- */

export const FPS_LOW = 45;

let guardsInstalled = false;
let scrollShedTimer: number | undefined;
let scrollSampling = false;
let scrollCooldownUntil = 0;
const longTaskTimestamps: number[] = [];

function downgradeToAutoLow(): void {
  if (readStoredMode() !== 'auto' || currentMode() === 'low') return;
  writeAutoLow(true);
  paint('low');
}

function sampleActiveScroll(): void {
  if (scrollSampling || readStoredMode() !== 'auto' || currentMode() === 'low' || document.hidden) return;
  scrollSampling = true;
  let frames = 0;
  const start = performance.now();
  const duration = 1200;
  const tick = () => {
    frames++;
    const elapsed = performance.now() - start;
    if (elapsed < duration && !document.hidden) {
      requestAnimationFrame(tick);
      return;
    }
    scrollSampling = false;
    scrollCooldownUntil = performance.now() + 2600;
    if (!document.hidden && !isPageIdleCheap() && shouldDowngrade(frames, elapsed)) {
      downgradeToAutoLow();
    }
  };
  requestAnimationFrame(tick);
}

function installRuntimeGuards(): void {
  if (guardsInstalled || typeof window === 'undefined' || typeof document === 'undefined') return;
  guardsInstalled = true;
  const bootAt = performance.now();

  if (typeof document.addEventListener === 'function') {
    const onScroll = () => {
      const root = document.documentElement;
      if (root?.classList && !root.classList.contains('qmp-scrolling')) {
        root.classList.add('qmp-scrolling');
      }
      if (scrollShedTimer !== undefined) window.clearTimeout(scrollShedTimer);
      scrollShedTimer = window.setTimeout(() => {
        document.documentElement?.classList?.remove('qmp-scrolling');
        scrollShedTimer = undefined;
      }, 140);

      if (readStoredMode() === 'auto' && currentMode() === 'high' && !scrollSampling && performance.now() >= scrollCooldownUntil) {
        sampleActiveScroll();
      }
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  }

  try {
    if (typeof PerformanceObserver !== 'undefined') {
      const obs = new PerformanceObserver((list) => {
        if (readStoredMode() !== 'auto' || currentMode() === 'low' || document.hidden) return;
        const now = performance.now();
        if (now - bootAt < 4000) return;
        for (const entry of list.getEntries()) {
          if (entry.duration >= 110) longTaskTimestamps.push(now);
        }
        while (longTaskTimestamps.length && now - longTaskTimestamps[0] > 8000) {
          longTaskTimestamps.shift();
        }
        if (longTaskTimestamps.length >= 3) {
          longTaskTimestamps.length = 0;
          downgradeToAutoLow();
        }
      });
      obs.observe({ entryTypes: ['longtask'] });
    }
  } catch { /* longtask unsupported */ }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('qm:memory-pressure', () => {
      downgradeToAutoLow();
    });
  }

  window.setInterval(() => {
    if (readStoredMode() !== 'auto' || currentMode() === 'low' || document.hidden) return;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    if (mem && mem.jsHeapSizeLimit > 0 && mem.usedJSHeapSize / mem.jsHeapSizeLimit > 0.85) {
      downgradeToAutoLow();
    }
  }, 15000);
}

/**
 * Should we drop to light mode after measuring real frames? Pure, so the rule is testable.
 * `frames` rendered during `ms` on a device whose user has NOT chosen a mode explicitly.
 */
export function shouldDowngrade(frames: number, ms: number, sample: { minFps?: number; minMs?: number } = {}): boolean {
  const minFps = sample.minFps ?? FPS_LOW;
  const minMs = sample.minMs ?? 1200;
  if (ms < minMs || frames <= 0) return false;          // too short to judge
  return (frames * 1000) / ms < minFps;
}

/**
 * Measure the real frame rate for ~1.6 s after the first screen is up and monitor ongoing scrolling,
 * main-thread long tasks, and native memory trim events.
 */
export function watchFrameRate(
  onResult?: (fps: number, mode: 'high' | 'low') => void,
  opts: { delayMs?: number; durationMs?: number } = {},
): void {
  if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
  installRuntimeGuards();
  if (readStoredMode() !== 'auto') return;              // the user already decided
  if (currentMode() === 'low') return;                  // already light
  const delay = opts.delayMs ?? 1800;
  const duration = opts.durationMs ?? 1600;

  window.setTimeout(() => {
    if (document.hidden) return;
    let frames = 0;
    const start = performance.now();
    const tick = () => {
      frames++;
      const elapsed = performance.now() - start;
      if (elapsed < duration) { requestAnimationFrame(tick); return; }
      const fps = Math.round((frames * 1000) / elapsed);
      const downgrade = shouldDowngrade(frames, elapsed) && !isPageIdleCheap();
      if (downgrade) downgradeToAutoLow();
      onResult?.(fps, downgrade ? 'low' : 'high');
    };
    requestAnimationFrame(tick);
  }, delay);
}

/** A page with almost nothing on it can report 60 fps even on a slow device: don't reward that. */
function isPageIdleCheap(): boolean {
  try {
    const root = document.getElementById('root');
    return (root?.childElementCount ?? 0) < 2;
  } catch { return false; }
}

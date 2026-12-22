/**
 * Unified scroll-chrome controller for synchronized auto-hiding headers & footers.
 *
 * Used across:
 *  1) Global window scroll (`Navbar` header + `BottomNav` footer + sticky Review filters)
 *  2) Inner scrollable viewports (`ReportPreviewPage` header + tabs/options + floating footer)
 *
 * Uses directional hysteresis + cooldown guards so touch flings, elastic bounce, and
 * inner-container height changes never cause flicker.
 */
import { useEffect, useState } from 'react';
import { overlayCount, subscribeOverlays } from '../lib/overlayStack';

export interface ScrollHideInput {
  y: number;
  prevY: number;
  currentlyHidden: boolean;
  hideThreshold?: number;
  downDelta?: number;
  upDelta?: number;
  topReveal?: number;
}

/** Pure state machine: determines whether header/footer chrome should hide on this scroll step. */
export function computeScrollHideDecision(input: ScrollHideInput): boolean {
  const {
    y,
    prevY,
    currentlyHidden,
    hideThreshold = 96,
    downDelta = 14,
    upDelta = 10,
    topReveal = 48,
  } = input;

  if (!Number.isFinite(y) || y <= topReveal) return false;
  const delta = y - prevY;
  if (delta >= downDelta && y > hideThreshold) return true;
  if (delta <= -upDelta) return false;
  return currentlyHidden;
}

let chromeHidden = false;
const chromeListeners = new Set<() => void>();

function notifyChromeListeners() {
  chromeListeners.forEach(fn => {
    try { fn(); } catch { /* ignore listener errors */ }
  });
}

function applyDomChromeHidden(next: boolean) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.dockHidden = next ? 'true' : 'false';
  root.dataset.headerHidden = next ? 'true' : 'false';
  root.style.setProperty(
    '--qmp-sticky-top',
    next ? 'max(8px, var(--qmp-inset-top, 0px))' : 'calc(64px + var(--qmp-inset-top, 0px))',
  );
  const nav = document.querySelector<HTMLElement>('.qmp-dock');
  nav?.classList.toggle('qmp-dock-hidden', next);
  const header = document.querySelector<HTMLElement>('.qmp-navbar');
  header?.classList.toggle('qmp-navbar-hidden', next);
}

export function setGlobalChromeHidden(next: boolean): void {
  if (chromeHidden === next) {
    applyDomChromeHidden(next);
    return;
  }
  chromeHidden = next;
  applyDomChromeHidden(next);
  notifyChromeListeners();
}

export function getGlobalChromeHidden(): boolean {
  return chromeHidden;
}

export function subscribeChromeHidden(cb: () => void): () => void {
  chromeListeners.add(cb);
  return () => { chromeListeners.delete(cb); };
}

/** Reactive hook for status pills & sticky elements synced to global header/footer visibility. */
export function useGlobalChromeHidden(): boolean {
  const [hidden, setHidden] = useState(getGlobalChromeHidden);
  useEffect(() => {
    setHidden(getGlobalChromeHidden());
    return subscribeChromeHidden(() => setHidden(getGlobalChromeHidden()));
  }, []);
  return hidden;
}

/**
 * Installs synchronized window scroll tracking for global header (`Navbar`) & footer (`BottomNav`).
 * Reveals chrome immediately when:
 *  - Screen changes
 *  - An overlay modal/sheet opens
 *  - Focus moves inside the navbar or footer
 *  - User scrolls upward or back near top of the page
 */
export function useGlobalScrollChrome(screen: string): void {
  useEffect(() => {
    setGlobalChromeHidden(false);
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    let lastY = window.scrollY;
    let ticking = false;
    let lockedUntil = 0;

    const isChromeFocused = () => {
      const active = document.activeElement;
      if (!active) return false;
      return !!(active.closest('.qmp-navbar') || active.closest('.qmp-dock'));
    };

    const canScrollPage = () => {
      const doc = document.documentElement;
      return doc.scrollHeight - window.innerHeight > 140;
    };

    const update = () => {
      ticking = false;
      const y = Math.max(0, window.scrollY);
      const now = performance.now ? performance.now() : Date.now();
      if (overlayCount() > 0 || isChromeFocused() || !canScrollPage()) {
        if (chromeHidden) setGlobalChromeHidden(false);
        lastY = y;
        return;
      }
      if (now < lockedUntil) {
        lastY = y;
        return;
      }
      const next = computeScrollHideDecision({
        y,
        prevY: lastY,
        currentlyHidden: chromeHidden,
      });
      if (next !== chromeHidden) {
        lockedUntil = now + 220;
        setGlobalChromeHidden(next);
      }
      lastY = y;
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };

    const unsubOverlay = subscribeOverlays(() => {
      if (overlayCount() > 0 && chromeHidden) setGlobalChromeHidden(false);
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      unsubOverlay();
      delete document.documentElement.dataset.dockHidden;
      delete document.documentElement.dataset.headerHidden;
      document.documentElement.style.removeProperty('--qmp-sticky-top');
      chromeHidden = false;
    };
  }, [screen]);
}

export function __resetScrollChromeForTests(): void {
  chromeHidden = false;
  notifyChromeListeners();
}

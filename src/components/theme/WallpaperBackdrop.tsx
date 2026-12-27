import { useEffect, useMemo, useRef, useState } from 'react';
import { computeThemeCssVars, getThemeScenicArtId } from '../../utils/antigemThemes';
import { renderScenicArt } from '../../utils/scenicArt';
import { useAntiGemTheme } from '../../utils/theme';
import {
  computeMinFade,
  getCachedUserWallpaper,
  loadUserWallpaper,
  subscribeUserWallpaper,
  type StoredWallpaperPicture,
} from '../../utils/wallpaperStore';
import { currentMode, subscribePerf } from '../../platform/perfMode';

function isMotionAllowed(): boolean {
  if (typeof document === 'undefined') return false;
  if (currentMode() === 'low') return false;
  const root = document.documentElement;
  if (root.classList.contains('qmp-perf-low') || root.classList.contains('qmp-scrolling')) return false;
  if (document.hidden) return false;
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  } catch { /* ignore */ }
  return true;
}

/**
 * Full-viewport fixed wallpaper backdrop behind the entire app.
 * - `theme` mode: renders any of AntiGem's 18 interactive Canvas 2D scenic worlds with gentle
 *   motion & parallax that automatically pauses during scrolling, Smooth mode, hidden tabs,
 *   or reduced-motion preference.
 * - `picture` mode: renders the user's compressed photo with contrast-enforced readability fade
 *   and optional blur soften.
 */
export default function WallpaperBackdrop() {
  const { activeTheme, wallpaperMode, wallpaperFade, wallpaperSoften, wallpaperMotion, customThemes } = useAntiGemTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [userPic, setUserPic] = useState<StoredWallpaperPicture | null>(() => getCachedUserWallpaper());
  const [perfVersion, setPerfVersion] = useState(0);

  const scenicArtId = wallpaperMode === 'theme' ? getThemeScenicArtId(activeTheme) : null;

  const { bgHex, fgHex, primaryHex, secondaryHex, accentHex } = useMemo(() => {
    const computed = computeThemeCssVars(activeTheme, customThemes);
    return {
      bgHex: computed.bgHex || (activeTheme.dark ? '#121214' : '#F9F9FB'),
      fgHex: computed.fgHex || (activeTheme.dark ? '#F5F5F7' : '#18181C'),
      primaryHex: computed.primaryHex || '#6366F1',
      secondaryHex: computed.cssVars['--ag-secondary-hex'] || computed.primaryHex,
      accentHex: computed.cssVars['--ag-accent-hex'] || computed.primaryHex,
    };
  }, [activeTheme, customThemes]);

  useEffect(() => {
    let alive = true;
    if (wallpaperMode === 'picture') {
      void loadUserWallpaper().then(pic => {
        if (alive) setUserPic(pic);
      });
    }
    const unsub = subscribeUserWallpaper(() => {
      if (alive) setUserPic(getCachedUserWallpaper());
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [wallpaperMode]);

  useEffect(() => subscribePerf(() => setPerfVersion(v => v + 1)), []);

  useEffect(() => {
    if (!scenicArtId || typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let timeSec = 0;
    let targetPx = 0;
    let targetPy = 0;
    let curPx = 0;
    let curPy = 0;
    let lastTs = performance.now();
    let lastDrawTs = 0;
    let sizeW = 0;
    let sizeH = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      sizeW = Math.max(320, window.innerWidth || 390);
      sizeH = Math.max(480, window.innerHeight || 844);
      const targetW = Math.round(sizeW * dpr);
      const targetH = Math.round(sizeH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      drawFrame(true);
    };

    const drawFrame = (force = false) => {
      if (!force && sizeW <= 0) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderScenicArt(ctx, sizeW, sizeH, scenicArtId, {
        timeSec: wallpaperMotion ? timeSec : 0,
        parallaxX: curPx,
        parallaxY: curPy,
        bgHex,
      });
      ctx.restore();
    };

    const tick = (now: number) => {
      rafId = 0;
      const canAnimate = wallpaperMotion && isMotionAllowed();
      if (!canAnimate) return;
      const dt = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      timeSec += dt;
      curPx += (targetPx - curPx) * 0.08;
      curPy += (targetPy - curPy) * 0.08;
      if (now - lastDrawTs >= 34) {
        lastDrawTs = now;
        drawFrame();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const scheduleIfNeeded = () => {
      if (!rafId && wallpaperMotion && isMotionAllowed()) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!wallpaperMotion || !isMotionAllowed() || sizeW <= 0) return;
      targetPx = (e.clientX / sizeW - 0.5) * 1.4;
      targetPy = (e.clientY / sizeH - 0.5) * 1.4;
    };

    const onVisibility = () => {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else {
        scheduleIfNeeded();
      }
    };

    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          if (!isMotionAllowed()) {
            if (rafId) {
              window.cancelAnimationFrame(rafId);
              rafId = 0;
            }
          } else {
            scheduleIfNeeded();
          }
        })
      : null;

    resize();
    scheduleIfNeeded();

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
    };
  }, [scenicArtId, bgHex, wallpaperMotion, perfVersion]);

  if (scenicArtId) {
    return (
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden" aria-hidden="true" data-ag-backdrop="scenic">
        <canvas ref={canvasRef} className="block w-full h-full" />
        {/* Gentle readability veil so foreground labels over open canvas stay crisp */}
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(180deg, ${bgHex}42 0%, ${bgHex}22 48%, ${bgHex}38 100%)`,
          }}
        />
      </div>
    );
  }

  if (wallpaperMode === 'picture' && userPic?.dataUrl) {
    const safeMin = computeMinFade(userPic.averageHex, bgHex, fgHex, 7, wallpaperSoften);
    const effectiveFade = Math.max(wallpaperFade, safeMin);
    return (
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden" aria-hidden="true" data-ag-backdrop="picture">
        <img
          src={userPic.dataUrl}
          alt=""
          className={`block w-full h-full object-cover transition-transform duration-300 ${wallpaperSoften ? 'scale-105' : ''}`}
          style={wallpaperSoften ? { filter: 'blur(12px)' } : undefined}
        />
        <div
          className="absolute inset-0"
          style={{ backgroundColor: bgHex, opacity: effectiveFade }}
        />
      </div>
    );
  }

  if (wallpaperMode === 'theme') {
    const isDark = activeTheme.dark;
    const pAlpha1 = isDark ? '34' : '26';
    const sAlpha2 = isDark ? '2E' : '22';
    const aAlpha3 = isDark ? '22' : '18';
    const ribbonA = isDark ? '1E' : '16';
    const ribbonB = isDark ? '18' : '12';
    return (
      <div
        className="fixed inset-0 z-0 pointer-events-none overflow-hidden"
        aria-hidden="true"
        data-ag-backdrop="ambient"
        style={{ backgroundColor: bgHex }}
      >
        <div
          className="absolute inset-0"
          style={{
            background: [
              `radial-gradient(92vmax 62vmax at 6% -4%, ${primaryHex}${pAlpha1} 0%, transparent 64%)`,
              `radial-gradient(84vmax 56vmax at 96% 14%, ${secondaryHex}${sAlpha2} 0%, transparent 62%)`,
              `radial-gradient(76vmax 54vmax at 48% 104%, ${accentHex}${aAlpha3} 0%, transparent 66%)`,
              `linear-gradient(132deg, transparent 14%, ${primaryHex}${ribbonA} 46%, ${secondaryHex}${ribbonB} 66%, transparent 90%)`,
            ].join(', '),
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            opacity: isDark ? 0.16 : 0.10,
            backgroundImage: `radial-gradient(${fgHex} 0.75px, transparent 0.75px)`,
            backgroundSize: '26px 26px',
          }}
        />
      </div>
    );
  }

  return null;
}

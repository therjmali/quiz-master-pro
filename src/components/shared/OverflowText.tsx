import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SPEED_PX_PER_SEC, useTextMotionPrefs } from '../../platform/textMotion';

interface Props {
  children: ReactNode;
  text?: string;
  className?: string;
  gapPx?: number;
  disabled?: boolean;
  as?: 'span' | 'p' | 'div';
}

/**
 * Displays single-line titles/names without cutting them off permanently:
 * - When text fits, renders cleanly as plain static text with zero extra DOM.
 * - When text overflows:
 *     - 'marquee' mode: glides right-to-left seamlessly on the GPU AND supports touch swipe right-to-left!
 *     - 'swipe' mode: renders a touch-scrollable horizontal strip with soft fade edge.
 *     - 'static' mode: classic ellipsis truncation.
 */
export default function OverflowText({
  children,
  text,
  className = '',
  gapPx = 36,
  disabled = false,
  as: Tag = 'span',
}: Props) {
  const { mode, speed } = useTextMotionPrefs();
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);

  const [overflows, setOverflows] = useState(false);
  const [textWidth, setTextWidth] = useState(0);
  const [paused, setPaused] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);

  const pointerRef = useRef<{ active: boolean; startX: number; startY: number; startOffset: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    startOffset: 0,
    moved: false,
  });
  const suppressNextClickRef = useRef(false);
  const resumeTimerRef = useRef<number | null>(null);

  const measure = useCallback(() => {
    const box = containerRef.current;
    const probe = measureRef.current;
    if (!box || !probe) return;
    const cw = box.clientWidth;
    const sw = probe.scrollWidth;
    if (cw <= 0 || sw <= 0) {
      setOverflows(false);
      return;
    }
    const isOver = sw > cw + 2;
    setOverflows(isOver);
    if (isOver) setTextWidth(sw);
  }, []);

  useEffect(() => {
    measure();
    const box = containerRef.current;
    const probe = measureRef.current;
    if (typeof ResizeObserver === 'undefined' || !box || !probe) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(box);
    ro.observe(probe);
    return () => ro.disconnect();
  }, [measure, text, children, mode]);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setScrubbing(false);
    setDragOffset(0);
    setPaused(false);
  }, [text, mode]);

  const effectiveMode = disabled ? 'static' : mode;
  const maxScrub = Math.max(0, textWidth + gapPx - (containerRef.current?.clientWidth || 0));

  const onTouchStart = (e: React.TouchEvent) => {
    if (!overflows || effectiveMode !== 'marquee' || e.touches.length !== 1) return;
    if (resumeTimerRef.current !== null) { window.clearTimeout(resumeTimerRef.current); resumeTimerRef.current = null; }
    pointerRef.current = {
      active: true,
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      startOffset: scrubbing ? dragOffset : 0,
      moved: false,
    };
    setPaused(true);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const st = pointerRef.current;
    if (!st.active || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - st.startX;
    const dy = e.touches[0].clientY - st.startY;
    if (!st.moved && Math.abs(dx) < 6) return;
    if (!st.moved && Math.abs(dy) > Math.abs(dx)) {
      st.active = false;
      setPaused(false);
      return;
    }
    st.moved = true;
    suppressNextClickRef.current = true;
    setScrubbing(true);
    const clamped = Math.max(-maxScrub, Math.min(0, st.startOffset + dx));
    setDragOffset(clamped);
  };

  const onTouchEnd = () => {
    const st = pointerRef.current;
    if (!st.active) return;
    st.active = false;
    resumeTimerRef.current = window.setTimeout(() => {
      setScrubbing(false);
      setDragOffset(0);
      setPaused(false);
      window.setTimeout(() => { suppressNextClickRef.current = false; }, 120);
    }, 1400);
  };

  const onClickCapture = (e: React.MouseEvent) => {
    if (suppressNextClickRef.current) {
      e.stopPropagation();
      e.preventDefault();
      suppressNextClickRef.current = false;
    }
  };

  const swipeStartRef = useRef<{ x: number; moved: boolean }>({ x: 0, moved: false });
  const onSwipeTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) swipeStartRef.current = { x: e.touches[0].clientX, moved: false };
  };
  const onSwipeTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && Math.abs(e.touches[0].clientX - swipeStartRef.current.x) > 8) {
      swipeStartRef.current.moved = true;
      suppressNextClickRef.current = true;
    }
  };
  const onSwipeTouchEnd = () => {
    if (swipeStartRef.current.moved) {
      window.setTimeout(() => { suppressNextClickRef.current = false; }, 120);
    }
  };

  const distance = Math.max(1, textWidth + gapPx);
  const durationSec = Math.max(4, Math.min(28, distance / SPEED_PX_PER_SEC[speed]));

  if (effectiveMode === 'static' || !overflows) {
    return (
      <Tag ref={containerRef as React.RefObject<never>} className={`block min-w-0 line-clamp-2 break-words ${className}`}>
        <span ref={measureRef} className={effectiveMode === 'static' ? 'inline break-words' : 'inline-block whitespace-nowrap'}>{children}</span>
      </Tag>
    );
  }

  if (effectiveMode === 'swipe') {
    return (
      <Tag
        ref={containerRef as React.RefObject<never>}
        className={`relative block min-w-0 overflow-hidden rj-fade-edge-right ${className}`}
        onClickCapture={onClickCapture}
      >
        <div
          onTouchStart={onSwipeTouchStart}
          onTouchMove={onSwipeTouchMove}
          onTouchEnd={onSwipeTouchEnd}
          className="overflow-x-auto no-scrollbar touch-pan-x whitespace-nowrap pr-5"
        >
          <span ref={measureRef} className="inline-block whitespace-nowrap">{children}</span>
        </div>
      </Tag>
    );
  }

  const trackStyle: CSSProperties = scrubbing
    ? { transform: `translate3d(${dragOffset}px, 0, 0)`, transition: 'none' }
    : {
        ['--rj-marquee-duration' as string]: `${durationSec.toFixed(2)}s`,
        animationPlayState: paused ? 'paused' : 'running',
      };

  return (
    <Tag
      ref={containerRef as React.RefObject<never>}
      className={`relative block min-w-0 overflow-hidden rj-fade-edge-both ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onClickCapture={onClickCapture}
    >
      <span
        className={`rj-marquee-track inline-flex items-center whitespace-nowrap will-change-transform ${scrubbing ? '' : 'rj-marquee-anim'}`}
        style={trackStyle}
      >
        <span ref={measureRef} className="inline-block whitespace-nowrap" style={{ paddingRight: `${gapPx}px` }}>
          {children}
        </span>
        <span aria-hidden="true" className="inline-block whitespace-nowrap select-none" style={{ paddingRight: `${gapPx}px` }}>
          {children}
        </span>
      </span>
    </Tag>
  );
}

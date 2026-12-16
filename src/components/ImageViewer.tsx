import { useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import Overlay from './ui/Overlay';
import { sanitizeSvg } from '../visuals/sanitize';

interface ImageViewerProps {
  url?: string;
  svg?: string;
  children: React.ReactNode;
}

/**
 * Full-screen Lightbox viewer for images and sanitized SVGs.
 * Supports pinch-to-zoom, double-tap zoom, drag-to-pan, and + / - zoom controls.
 * Built on the shared Overlay so it owns layer stacking, scroll lock, Escape, and Android back.
 */
export default function ImageViewer({ url, svg, children }: ImageViewerProps) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const inlineTouchRef = useRef<{ x: number; y: number; scrolled: boolean; pinchDist: number | null }>({
    x: 0,
    y: 0,
    scrolled: false,
    pinchDist: null,
  });
  const lastTapRef = useRef<number>(0);

  const safeSvg = useMemo(() => {
    if (!svg) return '';
    const r = sanitizeSvg(svg);
    return r.ok && r.svg ? r.svg : '';
  }, [svg]);

  const setClampedZoom = (next: number) => {
    const clamped = Math.min(4, Math.max(1, Math.round(next * 20) / 20));
    setZoom(clamped);
    if (clamped <= 1.01) setPan({ x: 0, y: 0 });
  };

  const bump = (d: number) => setClampedZoom(zoom + d);

  const openViewer = (e: React.SyntheticEvent, initialZoom = 1) => {
    e.stopPropagation();
    setZoom(initialZoom);
    setPan({ x: 0, y: 0 });
    setOpen(true);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy) || 1, startZoom: zoom };
      dragRef.current = null;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        setClampedZoom(zoom > 1.25 ? 1 : 2.5);
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;
      if (zoom > 1) {
        dragRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, panX: pan.x, panY: pan.y };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy) || 1;
      setClampedZoom(pinchRef.current.startZoom * (dist / pinchRef.current.dist));
    } else if (e.touches.length === 1 && dragRef.current && zoom > 1) {
      setPan({
        x: dragRef.current.panX + (e.touches[0].clientX - dragRef.current.x),
        y: dragRef.current.panY + (e.touches[0].clientY - dragRef.current.y),
      });
    }
  };

  const handleTouchEnd = () => {
    pinchRef.current = null;
    dragRef.current = null;
  };

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        data-testid="image-open"
        aria-label="Open picture to zoom"
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            inlineTouchRef.current = { x: 0, y: 0, scrolled: true, pinchDist: Math.hypot(dx, dy) || 1 };
            return;
          }
          if (e.touches.length === 1) {
            inlineTouchRef.current = {
              x: e.touches[0].clientX,
              y: e.touches[0].clientY,
              scrolled: false,
              pinchDist: null,
            };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && inlineTouchRef.current.pinchDist) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy) || 1;
            const ratio = dist / inlineTouchRef.current.pinchDist;
            if (ratio > 1.15) {
              inlineTouchRef.current.pinchDist = null;
              openViewer(e, Math.min(3, Math.max(1.5, ratio * 1.4)));
            }
            return;
          }
          if (e.touches.length === 1 && !inlineTouchRef.current.scrolled) {
            const dx = Math.abs(e.touches[0].clientX - inlineTouchRef.current.x);
            const dy = Math.abs(e.touches[0].clientY - inlineTouchRef.current.y);
            if (dx > 10 || dy > 10) inlineTouchRef.current.scrolled = true;
          }
        }}
        onClick={(e) => {
          if (inlineTouchRef.current.scrolled) {
            inlineTouchRef.current.scrolled = false;
            return;
          }
          openViewer(e, 1);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openViewer(e, 1);
          }
        }}
        className="relative block w-full cursor-zoom-in text-left select-none"
        style={{ minHeight: 0, minWidth: 0, touchAction: 'pan-y pinch-zoom' }}
      >
        {children}
      </div>

      <Overlay open={open} onClose={() => setOpen(false)} kind="full" layer="panel" label="Picture" hideClose className="bg-black">
        <div
          data-testid="image-viewer"
          className="flex h-full min-h-0 flex-col bg-black"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 px-3 pb-2 pt-[max(0.75rem,var(--qmp-inset-top,0px))]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="image-zoom-out"
                aria-label="Zoom out"
                onClick={() => bump(-0.5)}
                disabled={zoom <= 1}
                className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white disabled:opacity-35"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span data-testid="image-zoom-level" className="min-w-12 text-center text-xs font-black tabular-nums text-white/80">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                data-testid="image-zoom-in"
                aria-label="Zoom in"
                onClick={() => bump(0.5)}
                disabled={zoom >= 4}
                className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white disabled:opacity-35"
              >
                <Plus className="h-4 w-4" />
              </button>
              {zoom > 1 && (
                <button
                  type="button"
                  aria-label="Reset zoom"
                  onClick={() => setClampedZoom(1)}
                  className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              data-testid="image-close"
              aria-label="Close picture"
              onClick={() => setOpen(false)}
              className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3"
            style={{ touchAction: 'none' }}
            onDoubleClick={() => setClampedZoom(zoom > 1.25 ? 1 : 2.5)}
            onWheel={(e) => {
              if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
                setClampedZoom(zoom + (e.deltaY < 0 ? 0.25 : -0.25));
              }
            }}
            onMouseDown={(e) => {
              if (zoom > 1) dragRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
            }}
            onMouseMove={(e) => {
              if (dragRef.current && zoom > 1) {
                setPan({
                  x: dragRef.current.panX + (e.clientX - dragRef.current.x),
                  y: dragRef.current.panY + (e.clientY - dragRef.current.y),
                });
              }
            }}
            onMouseUp={() => { dragRef.current = null; }}
            onMouseLeave={() => { dragRef.current = null; }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            <div
              className="flex max-h-full max-w-full items-center justify-center transition-transform duration-75 will-change-transform"
              style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }}
            >
              {safeSvg ? (
                <div
                  data-testid="image-viewer-svg"
                  className="w-[min(92vw,760px)] rounded-2xl bg-white p-4 [&>svg]:h-auto [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: safeSvg }}
                />
              ) : url ? (
                <img
                  src={url}
                  alt="Question"
                  data-testid="image-viewer-img"
                  draggable={false}
                  className="max-h-[calc(var(--qmp-app-h,100vh)-120px)] max-w-full select-none object-contain"
                />
              ) : null}
            </div>
          </div>
        </div>
      </Overlay>
    </>
  );
}

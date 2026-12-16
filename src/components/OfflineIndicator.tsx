import { useState, useEffect, useRef } from 'react';
import { WifiOff, Wifi, X } from 'lucide-react';

/**
 * Floating status pill (never a full-width bar, never blocks background taps): tells the user the app is
 * running offline - everything still works - and confirms when the connection returns.
 * Supports right-corner close [×] button and left/right swipe dismissal.
 */
export default function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [visible, setVisible] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [showReconnected, setShowReconnected] = useState(false);
  const [dragX, setDragX] = useState(0);
  const pointerStartX = useRef<number | null>(null);

  const dismiss = () => {
    setVisible(false);
    setShowReconnected(false);
    setDragX(0);
    pointerStartX.current = null;
  };

  useEffect(() => {
    let hide: ReturnType<typeof setTimeout> | undefined;
    const flash = (ms: number, after?: () => void) => {
      if (hide) clearTimeout(hide);
      hide = setTimeout(() => { setVisible(false); after?.(); }, ms);
    };
    const goOffline = () => { setIsOffline(true); setShowReconnected(false); setVisible(true); setDragX(0); flash(5000); };
    const goOnline = () => { setIsOffline(false); setShowReconnected(true); setVisible(true); setDragX(0); flash(3000, () => setShowReconnected(false)); };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    if (isOffline) flash(5000);
    return () => {
      if (hide) clearTimeout(hide);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible || (!isOffline && !showReconnected)) return null;

  return (
    <div
      className="pointer-events-none fixed left-1/2 z-[calc(var(--qmp-z-toast)-10)] -translate-x-1/2 animate-fade-in"
      style={{ top: 'calc(var(--qmp-inset-top) + 8px)' }}
      role="status"
      aria-live="polite"
    >
      <div
        onPointerDown={(e) => { pointerStartX.current = e.clientX; }}
        onPointerMove={(e) => {
          if (pointerStartX.current === null) return;
          const dx = e.clientX - pointerStartX.current;
          setDragX(dx);
          if (Math.abs(dx) > 48) dismiss();
        }}
        onPointerUp={() => { pointerStartX.current = null; setDragX(0); }}
        onPointerCancel={() => { pointerStartX.current = null; setDragX(0); }}
        style={{
          transform: dragX ? `translateX(${dragX}px)` : undefined,
          opacity: dragX ? Math.max(0.25, 1 - Math.abs(dragX) / 90) : 1,
          touchAction: 'pan-y',
        }}
        className={`pointer-events-auto flex items-center gap-2 rounded-full border pl-3.5 pr-2 py-1.5 text-xs font-bold shadow-lg backdrop-blur-xl select-none transition-transform duration-150 ${
          isOffline
            ? 'border-amber-400/30 bg-amber-500/90 text-white'
            : 'border-emerald-400/30 bg-emerald-600/90 text-white'
        }`}
      >
        {isOffline ? (
          <>
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Offline mode — everything works, saved on this device</span>
          </>
        ) : (
          <>
            <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Back online ✓</span>
          </>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss status notice"
          className="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15 hover:bg-white/30 active:scale-90 transition"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

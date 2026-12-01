import { useState } from 'react';
import { Maximize2, Minus, Plus, X } from 'lucide-react';
import Overlay from './ui/Overlay';

/**
 * A question picture you can open full screen: tap the picture, zoom with + / - (or pinch), scroll to pan.
 * Built on the shared Overlay so it gets the right layer, scroll lock, Escape and Android back.
 */
export default function ImageViewer({ url, children }: { url: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const bump = (d: number) => setZoom(z => Math.min(4, Math.max(1, Math.round((z + d) * 4) / 4)));
  return (
    <>
      <button type="button" data-testid="image-open" aria-label="Open the picture full screen" onClick={() => { setZoom(1); setOpen(true); }}
        className="relative block w-full cursor-zoom-in text-left" style={{ minHeight: 0, minWidth: 0 }}>
        {children}
        <span className="pointer-events-none absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white"><Maximize2 className="h-3.5 w-3.5" /></span>
      </button>
      <Overlay open={open} onClose={() => setOpen(false)} kind="full" layer="panel" label="Picture" hideClose className="bg-black">
        <div data-testid="image-viewer" className="flex h-full min-h-0 flex-col bg-black">
          <div className="flex shrink-0 items-center justify-between gap-2 px-3 pb-2 pt-[max(0.75rem,var(--qmp-inset-top,0px))]">
            <div className="flex items-center gap-1.5">
              <button type="button" data-testid="image-zoom-out" aria-label="Zoom out" onClick={() => bump(-0.5)} disabled={zoom <= 1} className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white disabled:opacity-35"><Minus className="h-4 w-4" /></button>
              <span data-testid="image-zoom-level" className="min-w-12 text-center text-xs font-black tabular-nums text-white/80">{Math.round(zoom * 100)}%</span>
              <button type="button" data-testid="image-zoom-in" aria-label="Zoom in" onClick={() => bump(0.5)} disabled={zoom >= 4} className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white disabled:opacity-35"><Plus className="h-4 w-4" /></button>
            </div>
            <button type="button" data-testid="image-close" aria-label="Close picture" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white"><X className="h-4 w-4" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto" style={{ touchAction: 'pan-x pan-y pinch-zoom' }}>
            <div className="flex min-h-full min-w-full items-center justify-center p-3">
              <img src={url} alt="Question" data-testid="image-viewer-img" draggable={false} className="shrink-0 select-none object-contain" style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? '100%' : 'none', maxHeight: zoom === 1 ? 'calc(var(--qmp-app-h, 100vh) - 120px)' : 'none' }} />
            </div>
          </div>
        </div>
      </Overlay>
    </>
  );
}

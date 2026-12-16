import { useEffect, useRef, useState } from 'react';
import {
  Check, Contrast, ImagePlus, Loader2, RotateCw, Scissors, Trash2, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import Overlay from '../ui/Overlay';
import { cropAndProcessImage } from '../../visuals/imageProcessor';
import { AssetStorageService } from '../../storage/AssetStorageService';
import type { BookQueueItem } from './BookImageQueueBar';
import AssetImage from '../visuals/AssetImage';

interface BookPagePhoto {
  id: string;
  file: File;
  url: string;
}

interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface BookCropperModalProps {
  open: boolean;
  items: BookQueueItem[];
  initialTargetId?: string;
  onClose: () => void;
  onAssignAsset: (item: BookQueueItem, assetRef: string) => void;
  onDetachItem: (item: BookQueueItem) => void;
}

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | null;

export default function BookCropperModal({
  open,
  items,
  initialTargetId,
  onClose,
  onAssignAsset,
  onDetachItem,
}: BookCropperModalProps) {
  const [pages, setPages] = useState<BookPagePhoto[]>([]);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [targetId, setTargetId] = useState<string>('');
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [zoom, setZoom] = useState(1);
  const [cleanContrast, setCleanContrast] = useState(true);
  const [crop, setCrop] = useState<CropRect>({ x: 0.12, y: 0.15, width: 0.76, height: 0.6 });
  const [rotatedPreviewUrl, setRotatedPreviewUrl] = useState<string>('');
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startCrop: CropRect;
    stageW: number;
    stageH: number;
  } | null>(null);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      pages.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [pages]);

  // Select initial target placeholder
  useEffect(() => {
    if (!open) return;
    if (initialTargetId && items.some((i) => i.id === initialTargetId)) {
      setTargetId(initialTargetId);
      return;
    }
    const nextUnresolved = items.find((i) => !i.attachedRef) ?? items[0];
    if (nextUnresolved) setTargetId(nextUnresolved.id);
  }, [open, initialTargetId, items]);

  const activePage = pages[activePageIdx];
  const activeTarget = items.find((i) => i.id === targetId) ?? items.find((i) => !i.attachedRef) ?? items[0];

  // Build rotated display image when page or rotation changes so crop box is 1:1 with cropAndProcessImage
  useEffect(() => {
    if (!activePage) {
      setRotatedPreviewUrl('');
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = rotation % 180 === 0 ? img.naturalWidth : img.naturalHeight;
      const h = rotation % 180 === 0 ? img.naturalHeight : img.naturalWidth;
      const maxPrev = 1200;
      const s = Math.min(1, maxPrev / Math.max(w, h, 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * s));
      c.height = Math.max(1, Math.round(h * s));
      const ctx = c.getContext('2d');
      if (!ctx) {
        setRotatedPreviewUrl(activePage.url);
        return;
      }
      ctx.save();
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(img, (-img.naturalWidth * s) / 2, (-img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
      ctx.restore();
      setRotatedPreviewUrl(c.toDataURL('image/jpeg', 0.86));
    };
    img.src = activePage.url;
    return () => { cancelled = true; };
  }, [activePage, rotation]);

  // Debounced live cropped preview
  useEffect(() => {
    if (!activePage) {
      setCroppedPreviewUrl('');
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await cropAndProcessImage(activePage.file, crop, {
          rotation,
          cleanPageContrast: cleanContrast,
          maxDim: 420,
          quality: 0.78,
        });
        if (!active) return;
        const url = URL.createObjectURL(res.blob);
        setCroppedPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      } catch { /* ignore preview error */ }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activePage, crop, rotation, cleanContrast]);

  const handleAddPages = (fileList: FileList | null) => {
    if (!fileList) return;
    const added: BookPagePhoto[] = [];
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) continue;
      added.push({
        id: `page_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        url: URL.createObjectURL(file),
      });
    }
    if (added.length === 0) return;
    setPages((prev) => {
      const next = [...prev, ...added];
      if (prev.length === 0) setActivePageIdx(0);
      else setActivePageIdx(prev.length);
      return next;
    });
    setRotation(0);
    setZoom(1);
  };

  const startDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
      stageW: rect.width,
      stageH: rect.height,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || !d.mode) return;
    const dx = (e.clientX - d.startX) / d.stageW;
    const dy = (e.clientY - d.startY) / d.stageH;
    const min = 0.08;
    const sc = d.startCrop;
    if (d.mode === 'move') {
      setCrop({
        x: Math.max(0, Math.min(1 - sc.width, sc.x + dx)),
        y: Math.max(0, Math.min(1 - sc.height, sc.y + dy)),
        width: sc.width,
        height: sc.height,
      });
      return;
    }
    let left = sc.x;
    let top = sc.y;
    let right = sc.x + sc.width;
    let bottom = sc.y + sc.height;
    if (d.mode.includes('w')) left = Math.max(0, Math.min(right - min, sc.x + dx));
    if (d.mode.includes('e')) right = Math.min(1, Math.max(left + min, right + dx));
    if (d.mode.includes('n')) top = Math.max(0, Math.min(bottom - min, sc.y + dy));
    if (d.mode.includes('s')) bottom = Math.min(1, Math.max(top + min, bottom + dy));
    setCrop({ x: left, y: top, width: right - left, height: bottom - top });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const handleAssignNext = async () => {
    if (!activePage || !activeTarget) return;
    setSaving(true);
    try {
      const processed = await cropAndProcessImage(activePage.file, crop, {
        rotation,
        cleanPageContrast: cleanContrast,
        maxDim: 1200,
        quality: 0.82,
      });
      const rec = await AssetStorageService.storeAsset({
        blob: processed.blob,
        mimeType: processed.mimeType,
        filename: `book-p${activeTarget.page || activeTarget.index}.webp`,
      });
      onAssignAsset(activeTarget, rec.ref);
      toast.success(`Attached to #${activeTarget.index}${activeTarget.page ? ` (Page ${activeTarget.page})` : ''}`);

      // Advance to the next unresolved placeholder automatically while retaining pages
      const next = items.find((i) => i.id !== activeTarget.id && !i.attachedRef);
      if (next) {
        setTargetId(next.id);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to crop image');
    } finally {
      setSaving(false);
    }
  };

  const attachedCount = items.filter((i) => Boolean(i.attachedRef)).length;

  return (
    <Overlay open={open} onClose={onClose} kind="full" layer="panel" label="Crop Physical Book Pages" hideClose className="bg-background">
      <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2.5 pt-[max(0.75rem,var(--qmp-inset-top,0px))]">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-black">Crop Book Figures ({attachedCount}/{items.length} attached)</h2>
            {activeTarget ? (
              <p className="truncate text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                Target #{activeTarget.index}{activeTarget.page ? ` · Page ${activeTarget.page}` : ''} — {activeTarget.description}
              </p>
            ) : (
              <p className="text-[11px] text-foreground/50">Upload book page photos to crop figures</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cropper"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-foreground/10 text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Responsive Workspace */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[1fr_290px]">
          {/* Left: Interactive Crop Stage + Page Controls */}
          <div className="flex min-h-0 flex-col">
            {/* Crop Controls Bar */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 bg-foreground/[0.02] px-3 py-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">
                <ImagePlus className="h-3.5 w-3.5" /> Add Book Pages
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handleAddPages(e.target.files)}
                />
              </label>

              <button
                type="button"
                disabled={!activePage}
                onClick={() => setRotation((r) => ((r + 90) % 360) as 0 | 90 | 180 | 270)}
                className="inline-flex items-center gap-1 rounded-xl border border-border px-2.5 py-1.5 text-xs font-bold disabled:opacity-40"
              >
                <RotateCw className="h-3.5 w-3.5" /> Rotate 90°
              </button>

              <div className="flex items-center gap-1 rounded-xl border border-border px-2 py-1">
                <button
                  type="button"
                  disabled={zoom <= 1 || !activePage}
                  onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))}
                  aria-label="Zoom out"
                  className="p-0.5 disabled:opacity-40"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-9 text-center text-[11px] font-bold tabular-nums">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  disabled={zoom >= 3 || !activePage}
                  onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                  aria-label="Zoom in"
                  className="p-0.5 disabled:opacity-40"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setCleanContrast((v) => !v)}
                aria-pressed={cleanContrast}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  cleanContrast
                    ? 'border-primary/50 bg-primary/15 text-primary'
                    : 'border-border text-foreground/70'
                }`}
              >
                <Contrast className="h-3.5 w-3.5" /> Clean White Page
              </button>
            </div>

            {/* Uploaded Book Pages Strip */}
            {pages.length > 0 && (
              <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border/50 px-3 py-1.5">
                {pages.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setActivePageIdx(i); setRotation(0); }}
                    className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                      i === activePageIdx ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground/65'
                    }`}
                  >
                    <img src={p.url} alt="" className="h-6 w-6 rounded object-cover" />
                    <span>Page Photo {i + 1}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Main Interactive Crop Viewport */}
            <div className="min-h-0 flex-1 overflow-auto bg-black/90 p-4 flex items-center justify-center">
              {!activePage ? (
                <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-white/25 px-8 py-10 text-center text-white/75">
                  <ImagePlus className="h-8 w-8 text-primary" />
                  <span className="text-sm font-bold">Upload one or more textbook page photos</span>
                  <span className="text-xs text-white/50">Retained across the queue so you can crop multiple figures from one photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => handleAddPages(e.target.files)}
                  />
                </label>
              ) : (
                <div
                  ref={stageRef}
                  className="relative inline-block select-none touch-none"
                  style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom === 1 ? '100%' : 'none' }}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  <img
                    src={rotatedPreviewUrl || activePage.url}
                    alt="Book page"
                    draggable={false}
                    className="block max-h-[60vh] w-auto max-w-full rounded object-contain"
                  />
                  {/* Crop Box Overlay */}
                  <div
                    onPointerDown={(e) => startDrag('move', e)}
                    className="absolute cursor-move border-2 border-primary bg-primary/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
                    style={{
                      left: `${crop.x * 100}%`,
                      top: `${crop.y * 100}%`,
                      width: `${crop.width * 100}%`,
                      height: `${crop.height * 100}%`,
                    }}
                  >
                    {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                      <div
                        key={corner}
                        onPointerDown={(e) => startDrag(corner, e)}
                        className={`absolute h-5 w-5 rounded-full border-2 border-white bg-primary shadow ${
                          corner === 'nw' ? '-left-2.5 -top-2.5 cursor-nwse-resize' :
                          corner === 'ne' ? '-right-2.5 -top-2.5 cursor-nesw-resize' :
                          corner === 'sw' ? '-bottom-2.5 -left-2.5 cursor-nesw-resize' :
                          '-bottom-2.5 -right-2.5 cursor-nwse-resize'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Preview + Placeholder Queue */}
          <div className="flex min-h-0 flex-col border-t border-border bg-card lg:border-l lg:border-t-0">
            <div className="shrink-0 border-b border-border/60 p-3">
              <p className="mb-1.5 text-[10px] font-black uppercase tracking-wider text-foreground/50">Cropped Output Preview (WebP)</p>
              <div className="flex h-28 items-center justify-center rounded-xl border border-border/60 bg-white dark:bg-black/30 p-1.5">
                {croppedPreviewUrl ? (
                  <img src={croppedPreviewUrl} alt="Cropped preview" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-[11px] text-foreground/40">Select a photo region</span>
                )}
              </div>
              <button
                type="button"
                disabled={!activePage || !activeTarget || saving}
                onClick={() => void handleAssignNext()}
                className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-black text-primary-foreground shadow-sm disabled:opacity-40"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
                Crop & Assign to Next
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-foreground/50">Placeholder Queue</p>
              {items.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setTargetId(item.id)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs transition-colors ${
                    activeTarget?.id === item.id ? 'border-primary bg-primary/[0.08]' : 'border-border/60 bg-foreground/[0.02]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {item.attachedRef ? (
                      <div className="h-8 w-8 shrink-0 overflow-hidden rounded border border-border/40">
                        <AssetImage src={item.attachedRef} maxHeight={32} compact />
                      </div>
                    ) : (
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded bg-amber-500/15 text-[10px] font-black text-amber-600 dark:text-amber-300">
                        #{item.index}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-bold text-foreground">
                        #{item.index}{item.page ? ` · P.${item.page}` : ''}
                      </p>
                      <p className="truncate text-[10px] text-foreground/55">{item.description}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.attachedRef && <Check className="h-3.5 w-3.5 text-emerald-500" />}
                    {item.attachedRef && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onDetachItem(item); }}
                        aria-label="Detach image"
                        className="p-1 text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Overlay>
  );
}

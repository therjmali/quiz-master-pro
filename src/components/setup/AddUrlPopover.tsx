import { useEffect, useState } from 'react';
import { Check, ExternalLink, Link2, Loader2, AlertCircle } from 'lucide-react';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import { dataUrlToBlob, verifyExternalImageLoads, type ExternalImageProbe } from '../../visuals/imageProcessor';
import { AssetStorageService } from '../../storage/AssetStorageService';

interface AddUrlPopoverProps {
  open: boolean;
  onClose: () => void;
  onInsert: (imgTag: string) => void;
}

export default function AddUrlPopover({ open, onClose, onInsert }: AddUrlPopoverProps) {
  const [url, setUrl] = useState('');
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ExternalImageProbe | null>(null);

  useEffect(() => {
    if (!open) {
      setUrl('');
      setProbe(null);
      setProbing(false);
    }
  }, [open]);

  const runProbe = async (candidate: string) => {
    const trimmed = candidate.trim();
    if (!trimmed) {
      setProbe(null);
      return;
    }
    setProbing(true);
    try {
      const res = await verifyExternalImageLoads(trimmed);
      setProbe(res);
    } finally {
      setProbing(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const trimmed = url.trim();
    if (!trimmed) {
      setProbe(null);
      return;
    }
    const timer = window.setTimeout(() => { void runProbe(trimmed); }, 420);
    return () => window.clearTimeout(timer);
  }, [url, open]);

  const handleConfirm = async () => {
    if (!probe?.ok || !probe.url) return;
    if (probe.offlineDataUrl) {
      const parsed = dataUrlToBlob(probe.offlineDataUrl);
      if (parsed) {
        const rec = await AssetStorageService.storeProcessedImage(parsed.blob, probe.filename || 'url-image.webp').catch(() => null);
        if (rec) {
          onInsert(`[IMG: ${rec.ref}]`);
          onClose();
          return;
        }
      }
    }
    onInsert(`[IMG: ${probe.url}]`);
    onClose();
  };

  return (
    <Overlay open={open} onClose={onClose} kind="center" layer="dialog" label="Add Image URL">
      <OverlayHeader
        title="Add External Image URL"
        subtitle="HTTPS/HTTP images only — verified before inserting"
        icon={<Link2 className="h-4 w-4 text-primary" />}
        onClose={onClose}
      />
      <OverlayBody className="space-y-3">
        <div>
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-foreground/50">
            Image URL
          </label>
          <div className="flex gap-2">
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://cdn.example.com/ecg-strip.png"
              autoComplete="off"
              className="min-w-0 flex-1 rounded-xl border border-border bg-foreground/[0.04] px-3 py-2 text-sm text-foreground placeholder:text-foreground/30 focus:border-primary/50 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void runProbe(url)}
              disabled={!url.trim() || probing}
              className="shrink-0 rounded-xl border border-border bg-foreground/[0.06] px-3 py-2 text-xs font-bold text-foreground/80 disabled:opacity-40"
            >
              {probing ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Verify'}
            </button>
          </div>
        </div>

        {probing && (
          <div className="flex items-center gap-2 rounded-xl border border-border/50 bg-foreground/[0.03] px-3 py-3 text-xs font-semibold text-foreground/60">
            <Loader2 className="h-4 w-4 animate-spin text-primary" /> Checking image availability…
          </div>
        )}

        {!probing && probe && !probe.ok && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/[0.08] px-3 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{probe.error || 'Could not load image from this URL.'}</span>
          </div>
        )}

        {!probing && probe?.ok && probe.url && (
          <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] p-3">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5" /> Image verified
                {probe.width && probe.height ? ` · ${probe.width}×${probe.height}` : ''}
              </span>
              {probe.detectedType && (
                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] uppercase">
                  {probe.detectedType.replace('image/', '')}
                </span>
              )}
            </div>
            <div className="flex justify-center rounded-lg border border-border/40 bg-white/80 dark:bg-black/30 p-2">
              <img
                src={probe.offlineDataUrl || probe.url}
                alt={probe.filename || 'Preview'}
                referrerPolicy="no-referrer"
                className="max-h-40 max-w-full rounded object-contain"
              />
            </div>
            <div className="flex items-center justify-between text-[10px] text-foreground/55">
              <span className="truncate">{probe.filename || probe.url}</span>
              {probe.corsRestricted && (
                <span className="inline-flex shrink-0 items-center gap-1 text-amber-600 dark:text-amber-400">
                  <ExternalLink className="h-3 w-3" /> Display-only (CORS)
                </span>
              )}
            </div>
          </div>
        )}
      </OverlayBody>
      <OverlayFooter>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-border px-4 py-2 text-xs font-bold text-foreground/70"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!probe?.ok || probing}
          onClick={handleConfirm}
          className="rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground disabled:opacity-40"
        >
          Insert [IMG] Tag
        </button>
      </OverlayFooter>
    </Overlay>
  );
}

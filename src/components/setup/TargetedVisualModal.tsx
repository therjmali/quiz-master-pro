import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Check, Clipboard, FileCode, Image as ImageIcon, Layers, Link2, Loader2, Search, Sparkles, Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import AssetImage from '../visuals/AssetImage';
import { AssetStorageService } from '../../storage/AssetStorageService';
import { dataUrlToBlob, verifyExternalImageLoads, type ExternalImageProbe } from '../../visuals/imageProcessor';
import { processBatchUploadFiles } from '../../visuals/importers';
import { sanitizeHtmlVisual } from '../../visuals/sanitize';
import { readClipboardRich } from '../../platform/clipboard';
import {
  parseBatchNumberedUrls,
  scanEditorVisualTargets,
  type VisualTargetSlot,
} from '../../question/visualTarget';

export interface VisualCandidate {
  snippet: string;
  previewUrl?: string;
  label: string;
  kind: 'image' | 'svg' | 'html' | 'url';
}

interface BatchUrlItem {
  questionNumber: number;
  rawUrl: string;
  status: 'probing' | 'ok' | 'error';
  probe?: ExternalImageProbe;
  storedRef?: string;
}

interface Props {
  open: boolean;
  mode: 'image' | 'url' | 'visual_file';
  rawText: string;
  preloaded?: VisualCandidate | null;
  onClose: () => void;
  onAttach: (targetId: string, slot: VisualTargetSlot, snippet: string, optionKey?: string) => void;
  onBatchAttach?: (entries: { questionNumber: number; snippet: string; slot?: VisualTargetSlot }[]) => void;
  onInsertAtCursor: (snippet: string) => void;
}

export default function TargetedVisualModal({
  open,
  mode,
  rawText,
  preloaded,
  onClose,
  onAttach,
  onBatchAttach,
  onInsertAtCursor,
}: Props) {
  const targets = useMemo(() => scanEditorVisualTargets(rawText), [rawText]);
  const pendingTargets = useMemo(() => targets.filter(t => t.hasPendingImage), [targets]);

  const [activeMode, setActiveMode] = useState<'image' | 'url' | 'visual_file'>(mode);
  const [candidate, setCandidate] = useState<VisualCandidate | null>(preloaded ?? null);
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [slot, setSlot] = useState<VisualTargetSlot>('stem');
  const [optionKey, setOptionKey] = useState<string>('a');
  const [addAnother, setAddAnother] = useState<boolean>(false);
  const [onlyPending, setOnlyPending] = useState<boolean>(false);
  const [search, setSearch] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  // URL probe + batch numbered URL mode state
  const [urlSubMode, setUrlSubMode] = useState<'single' | 'batch'>('single');
  const [urlInput, setUrlInput] = useState<string>('');
  const [probing, setProbing] = useState<boolean>(false);
  const [probe, setProbe] = useState<ExternalImageProbe | null>(null);
  const [saveOfflineCopy, setSaveOfflineCopy] = useState<boolean>(true);
  const [batchUrlText, setBatchUrlText] = useState<string>('');
  const [batchSlot, setBatchSlot] = useState<'stem' | 'rationale'>('stem');
  const [batchItems, setBatchItems] = useState<BatchUrlItem[]>([]);

  const imgInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const batchSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    setActiveMode(mode);
    setUrlSubMode('single');
    setCandidate(preloaded ?? null);
    setSearch('');
    setUrlInput('');
    setBatchUrlText('');
    setBatchItems([]);
    setBatchSlot('stem');
    setProbe(null);
    setOnlyPending(pendingTargets.length > 0 && preloaded == null && mode !== 'visual_file');
    const first = pendingTargets[0] ?? targets.find(t => t.kind === 'question') ?? targets[0];
    if (first) {
      setSelectedTargetId(first.id);
      setSlot(first.kind === 'question' ? 'stem' : 'case');
      setOptionKey(first.optionKeys[0] || 'a');
    } else {
      setSelectedTargetId('');
    }
  }, [open, mode, preloaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedTarget = useMemo(
    () => targets.find(t => t.id === selectedTargetId) ?? targets[0],
    [targets, selectedTargetId],
  );

  // Keep valid slot when changing between Case and Question target
  useEffect(() => {
    if (!selectedTarget) return;
    if (selectedTarget.kind !== 'question') {
      setSlot('case');
    } else if (slot === 'case') {
      setSlot('stem');
    }
    if (selectedTarget.optionKeys.length > 0 && !selectedTarget.optionKeys.includes(optionKey)) {
      setOptionKey(selectedTarget.optionKeys[0]);
    }
  }, [selectedTarget?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const tryCacheProbeOffline = async (res: ExternalImageProbe): Promise<string | null> => {
    if (!res.ok || !res.url) return null;
    if (res.offlineDataUrl) {
      const parsed = dataUrlToBlob(res.offlineDataUrl);
      if (parsed) {
        const rec = await AssetStorageService.storeProcessedImage(parsed.blob, res.filename || 'url-image.webp');
        return rec.ref;
      }
    }
    if (!saveOfflineCopy || res.corsRestricted) return null;
    try {
      const resp = await fetch(res.url, { mode: 'cors' });
      if (!resp.ok) return null;
      const blob = await resp.blob();
      if (!blob.type.startsWith('image/') && blob.size < 32) return null;
      const rec = await AssetStorageService.storeProcessedImage(blob, res.filename || 'url-image.webp');
      return rec.ref;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!open || activeMode !== 'url' || urlSubMode !== 'single') return;
    const trimmed = urlInput.trim();
    if (!trimmed) { setProbe(null); return; }
    const maybeBatch = parseBatchNumberedUrls(trimmed);
    if (maybeBatch.length >= 2 || (trimmed.includes('\n') && maybeBatch.length >= 1)) {
      setBatchUrlText(trimmed);
      setUrlInput('');
      setUrlSubMode('batch');
      return;
    }
    const timer = window.setTimeout(async () => {
      setProbing(true);
      try {
        const res = await verifyExternalImageLoads(trimmed);
        setProbe(res);
        if (res.ok && res.url) {
          const cachedRef = await tryCacheProbeOffline(res).catch(() => null);
          const finalSrc = cachedRef || res.url;
          setCandidate({
            snippet: `[IMG: ${finalSrc}]`,
            previewUrl: finalSrc,
            label: cachedRef ? `${res.filename || 'Image'} · Offline Synced` : (res.filename || res.url),
            kind: cachedRef ? 'image' : 'url',
          });
        }
      } finally {
        setProbing(false);
      }
    }, 420);
    return () => window.clearTimeout(timer);
  }, [urlInput, open, activeMode, urlSubMode, saveOfflineCopy]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || activeMode !== 'url' || urlSubMode !== 'batch') return;
    const parsed = parseBatchNumberedUrls(batchUrlText);
    if (parsed.length === 0) {
      setBatchItems([]);
      return;
    }
    const seq = ++batchSeqRef.current;
    setBatchItems(parsed.map(p => ({ questionNumber: p.questionNumber, rawUrl: p.url, status: 'probing' })));

    const timer = window.setTimeout(async () => {
      await Promise.all(parsed.map(async (p, idx) => {
        const res = await verifyExternalImageLoads(p.url);
        let storedRef: string | undefined;
        if (res.ok) {
          storedRef = (await tryCacheProbeOffline(res).catch(() => null)) || undefined;
        }
        if (batchSeqRef.current !== seq) return;
        setBatchItems(prev => prev.map((it, i) => (
          i === idx
            ? { ...it, status: res.ok ? 'ok' : 'error', probe: res, storedRef }
            : it
        )));
      }));
    }, 320);

    return () => window.clearTimeout(timer);
  }, [batchUrlText, open, activeMode, urlSubMode, saveOfflineCopy]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleConfirmBatchAttach = () => {
    if (!onBatchAttach) return;
    const ready = batchItems.filter(it => it.status === 'ok' && (it.storedRef || it.probe?.url));
    if (ready.length === 0) return;
    onBatchAttach(ready.map(it => ({
      questionNumber: it.questionNumber,
      snippet: `[IMG: ${it.storedRef || it.probe!.url!}]`,
      slot: batchSlot,
    })));
    onClose();
  };

  const handleDirectClipboardPasteEvent = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const files = Array.from(dt.files || []).filter(f => f.type.startsWith('image/'));
    if (!files.length && dt.items) {
      for (const item of Array.from(dt.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      setBusy(true);
      try {
        const rec = await AssetStorageService.storeProcessedImage(files[0], files[0].name || `clip-${Date.now()}.png`);
        setCandidate({
          snippet: `[IMG: ${rec.ref}]`,
          previewUrl: rec.ref,
          label: rec.filename,
          kind: 'image',
        });
        toast.success('📋 Image ready from clipboard!');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not store pasted image');
      } finally {
        setBusy(false);
      }
      return;
    }
    const txt = dt.getData('text/plain')?.trim() || '';
    if (txt) {
      const batchParsed = parseBatchNumberedUrls(txt);
      if (batchParsed.length >= 2 || (txt.includes('\n') && batchParsed.length >= 1)) {
        e.preventDefault();
        setActiveMode('url');
        setUrlSubMode('batch');
        setBatchUrlText(txt);
      } else if (/^https?:\/\//i.test(txt)) {
        e.preventDefault();
        setActiveMode('url');
        setUrlSubMode('single');
        setUrlInput(txt);
      }
    }
  };

  const filteredTargets = useMemo(() => {
    const base = onlyPending ? pendingTargets : targets;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(t => t.label.toLowerCase().includes(q) || t.title.toLowerCase().includes(q));
  }, [onlyPending, pendingTargets, targets, search]);

  const handleImageFilePicked = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const file = files[0];
    setBusy(true);
    try {
      const rec = await AssetStorageService.storeProcessedImage(file, file.name);
      setCandidate({
        snippet: `[IMG: ${rec.ref}]`,
        previewUrl: rec.ref,
        label: rec.filename,
        kind: rec.mimeType === 'image/svg+xml' ? 'svg' : 'image',
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not read image');
    } finally {
      setBusy(false);
      if (imgInputRef.current) imgInputRef.current.value = '';
    }
  };

  const handleVisualCodeFilePicked = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const file = files[0];
    const lower = file.name.toLowerCase();
    setBusy(true);
    try {
      if (lower.endsWith('.svg')) {
        const raw = await file.text();
        setCandidate({
          snippet: `\`\`\`svg\n${raw.trim()}\n\`\`\``,
          label: file.name,
          kind: 'svg',
        });
      } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const raw = await file.text();
        const san = sanitizeHtmlVisual(raw);
        if (!san.ok || !san.html) {
          toast.error(san.error || 'Unsafe HTML visual');
          return;
        }
        setCandidate({
          snippet: `\`\`\`html-visual\n${san.html.trim()}\n\`\`\``,
          label: file.name,
          kind: 'html',
        });
      } else {
        const res = await processBatchUploadFiles([file]);
        if (res.errors.length) toast.error(res.errors[0]);
        if (res.standaloneAssetTags.length) {
          setCandidate({
            snippet: res.standaloneAssetTags[0],
            previewUrl: res.storedAssets[0]?.ref,
            label: file.name,
            kind: 'image',
          });
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to process visual file');
    } finally {
      setBusy(false);
      if (codeInputRef.current) codeInputRef.current.value = '';
    }
  };

  const handleClipboardImage = async () => {
    setBusy(true);
    try {
      const res = await readClipboardRich();
      if (res.kind === 'image') {
        const rec = await AssetStorageService.storeProcessedImage(res.blob, res.filename);
        setCandidate({
          snippet: `[IMG: ${rec.ref}]`,
          previewUrl: rec.ref,
          label: rec.filename,
          kind: 'image',
        });
        toast.success('📋 Image ready from clipboard');
      } else if (res.kind === 'text' && res.text.trim()) {
        const txt = res.text.trim();
        const maybeBatch = parseBatchNumberedUrls(txt);
        if (maybeBatch.length >= 2) {
          setActiveMode('url');
          setUrlSubMode('batch');
          setBatchUrlText(txt);
        } else if (/^https?:\/\//i.test(txt)) {
          setActiveMode('url');
          setUrlSubMode('single');
          setUrlInput(txt);
        } else {
          toast.error('Clipboard has text — pick from gallery or tap keyboard paste box below');
        }
      } else {
        toast.error('No image in clipboard — pick from gallery or tap keyboard paste box below');
      }
    } catch {
      toast.error('Clipboard unavailable — choose from gallery');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAttach = () => {
    if (!candidate) return;
    if (!selectedTarget) {
      onInsertAtCursor(candidate.snippet);
      onClose();
      return;
    }

    const currentIdx = targets.findIndex(t => t.id === selectedTarget.id);
    onAttach(selectedTarget.id, slot, candidate.snippet, slot === 'option' ? optionKey : undefined);
    toast.success(`Attached to ${selectedTarget.label}${slot === 'option' ? ` (${optionKey})` : slot === 'rationale' ? ' Rationale' : ''}`);

    if (!addAnother) {
      onClose();
      return;
    }

    // Advance cleanly to the next pending target or next sequential item
    setCandidate(null);
    setUrlInput('');
    setProbe(null);
    const remainingPending = pendingTargets.filter(t => t.id !== selectedTarget.id);
    const next = remainingPending[0] ?? targets[currentIdx + 1];
    if (next) {
      setSelectedTargetId(next.id);
      setSlot(next.kind === 'question' ? 'stem' : 'case');
      setOptionKey(next.optionKeys[0] || 'a');
    }
  };

  const modalTitle =
    activeMode === 'url'
      ? 'Attach Image URL to Question'
      : activeMode === 'visual_file'
        ? 'Attach Visual / Code File'
        : 'Attach Visual to Question';

  return (
    <Overlay open={open} onClose={onClose} kind="sheet" layer="sheet" className="max-w-xl" label={modalTitle} hideClose={false}>
      <OverlayHeader
        title={modalTitle}
        subtitle="Select target Question, Case, Option, or Rationale slot"
        icon={activeMode === 'url' ? <Link2 className="h-4 w-4 text-primary" /> : activeMode === 'visual_file' ? <FileCode className="h-4 w-4 text-primary" /> : <ImageIcon className="h-4 w-4 text-primary" />}
        onClose={onClose}
      />
      <OverlayBody className="space-y-4">
        {/* Source mode switcher */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-foreground/[0.03] p-1">
          {[
            { id: 'image' as const, label: 'Image / Clip', icon: <ImageIcon className="h-3.5 w-3.5" /> },
            { id: 'url' as const, label: 'Image URL', icon: <Link2 className="h-3.5 w-3.5" /> },
            { id: 'visual_file' as const, label: 'SVG / HTML', icon: <FileCode className="h-3.5 w-3.5" /> },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveMode(tab.id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-bold transition-all ${
                activeMode === tab.id
                  ? 'bg-background text-primary shadow-sm border border-border/70'
                  : 'text-foreground/50 hover:text-foreground/80'
              }`}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        {/* 1. Preview & Source Picker */}
        <div className="rounded-2xl border border-border bg-foreground/[0.02] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-foreground/45">
              1. Visual Source &amp; Preview
            </span>
            {candidate && (
              <button
                type="button"
                onClick={() => { setCandidate(null); setProbe(null); setUrlInput(''); }}
                className="text-[11px] font-bold text-primary hover:underline"
              >
                Change
              </button>
            )}
          </div>

          {candidate ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">
              {candidate.previewUrl ? (
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-background/80 flex items-center justify-center">
                  <AssetImage src={candidate.previewUrl} alt={candidate.label} maxHeight={56} compact />
                </div>
              ) : (
                <div className="grid h-14 w-14 shrink-0 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                  <FileCode className="h-6 w-6" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-black text-foreground">{candidate.label}</p>
                <p className="truncate text-[10px] font-mono text-foreground/55 mt-0.5">
                  {candidate.snippet.replace(/\n/g, ' ').slice(0, 70)}
                </p>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  <Check className="h-3 w-3" /> Ready to attach
                </span>
              </div>
            </div>
          ) : activeMode === 'url' ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-border bg-foreground/[0.03] p-0.5">
                  <button
                    type="button"
                    onClick={() => setUrlSubMode('single')}
                    className={`rounded-lg px-2.5 py-1 text-[10.5px] font-black transition-all ${
                      urlSubMode === 'single' ? 'bg-background text-primary shadow-sm' : 'text-foreground/55'
                    }`}
                    style={{ minHeight: 0, minWidth: 0 }}
                  >
                    Single URL
                  </button>
                  <button
                    type="button"
                    onClick={() => setUrlSubMode('batch')}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-black transition-all ${
                      urlSubMode === 'batch' ? 'bg-background text-primary shadow-sm' : 'text-foreground/55'
                    }`}
                    style={{ minHeight: 0, minWidth: 0 }}
                  >
                    <Layers className="h-3 w-3" /> Batch (1. link, 2. link…)
                  </button>
                </div>
                <label className="flex items-center gap-1 text-[10px] font-bold text-foreground/60 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveOfflineCopy}
                    onChange={e => setSaveOfflineCopy(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-primary"
                  />
                  Offline Sync
                </label>
              </div>

              {urlSubMode === 'single' ? (
                <>
                  <textarea
                    rows={2}
                    value={urlInput}
                    onChange={e => setUrlInput(e.target.value)}
                    placeholder="Paste image URL, share/Drive link, or numbered list (1. link, 2. link…)"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground focus:border-primary/50 focus:outline-none resize-none"
                  />
                  {probing && (
                    <div className="flex items-center gap-2 text-xs text-foreground/60">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Resolving &amp; verifying image URL…
                    </div>
                  )}
                  {!probing && probe && !probe.ok && (
                    <div className="flex items-start gap-1.5 text-xs font-semibold text-rose-500">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{probe.error || 'Could not load image URL'}</span>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-2.5">
                  <textarea
                    rows={4}
                    value={batchUrlText}
                    onChange={e => setBatchUrlText(e.target.value)}
                    placeholder={'Paste numbered URLs matching Q# in your quiz:\n1. https://cdn.example.com/a.png\n2. https://cdn.example.com/b.jpg\n4. https://cdn.example.com/c.webp\n10. https://cdn.example.com/d.png'}
                    className="w-full rounded-xl border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground focus:border-primary/50 focus:outline-none"
                  />
                  {batchItems.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-bold">
                        <span className="text-foreground/60">
                          {batchItems.filter(i => i.status === 'ok').length}/{batchItems.length} verified · attach to:
                        </span>
                        <div className="flex items-center gap-1">
                          {(['stem', 'rationale'] as const).map(s => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setBatchSlot(s)}
                              className={`rounded-lg border px-2 py-0.5 text-[10px] font-black ${
                                batchSlot === s ? 'border-primary bg-primary/12 text-primary' : 'border-border text-foreground/60'
                              }`}
                              style={{ minHeight: 0, minWidth: 0 }}
                            >
                              {s === 'stem' ? '📌 Stem' : '📖 Rationale'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-1 pr-1 thin-scrollbar">
                        {batchItems.map((item, idx) => {
                          const hasQ = targets.some(t => t.kind === 'question' && t.label.toUpperCase() === `Q${item.questionNumber}`);
                          const thumbSrc = item.storedRef || item.probe?.url;
                          return (
                            <div key={`${item.questionNumber}-${idx}`} className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/70 px-2.5 py-1.5">
                              <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                                hasQ ? 'bg-primary text-primary-foreground' : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              }`}>
                                Q{item.questionNumber}
                              </span>
                              {item.status === 'probing' ? (
                                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                              ) : item.status === 'ok' && thumbSrc ? (
                                <div className="h-8 w-8 shrink-0 overflow-hidden rounded border border-border bg-white/80">
                                  <AssetImage src={thumbSrc} alt={`Q${item.questionNumber}`} maxHeight={32} compact />
                                </div>
                              ) : (
                                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[10.5px] font-semibold text-foreground/80">
                                  {item.status === 'ok'
                                    ? `${item.probe?.filename || 'Image'}${item.probe?.unwrappedFrom ? ' (unwrapped)' : ''}`
                                    : item.status === 'probing'
                                      ? 'Verifying URL…'
                                      : item.probe?.error || 'Could not load image'}
                                </p>
                                {!hasQ && (
                                  <p className="text-[9.5px] font-bold text-amber-600 dark:text-amber-400">Q{item.questionNumber} not found in editor</p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : activeMode === 'visual_file' ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => codeInputRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5 text-xs font-black text-primary active:scale-95"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Choose .SVG / .HTML Diagram / Image
              </button>
              <input
                ref={codeInputRef}
                type="file"
                accept=".svg,.html,.htm,.png,.jpg,.jpeg,.webp,.gif"
                className="hidden"
                onChange={e => void handleVisualCodeFilePicked(e.target.files)}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => imgInputRef.current?.click()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5 text-xs font-black text-primary active:scale-95"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
                  Gallery / File
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleClipboardImage()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-2.5 text-xs font-black text-emerald-700 dark:text-emerald-300 active:scale-95"
                >
                  <Clipboard className="h-4 w-4" /> Paste Clipboard
                </button>
                <input
                  ref={imgInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.gif,.svg,image/*"
                  className="hidden"
                  onChange={e => void handleImageFilePicked(e.target.files)}
                />
              </div>
              <input
                type="text"
                readOnly
                value=""
                onChange={() => {}}
                onPaste={(e) => void handleDirectClipboardPasteEvent(e)}
                placeholder="📋 Tap here to paste screenshot from Keyboard Clipboard Manager…"
                className="w-full rounded-xl border border-dashed border-foreground/20 bg-background/60 px-3 py-2 text-[11px] font-semibold text-foreground/70 placeholder:text-foreground/45 focus:border-primary/50 focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* 2. Target Question / Case selector */}
        {!(activeMode === 'url' && urlSubMode === 'batch') && (targets.length > 0 ? (
          <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-foreground/45">
                  2. Select Target ({targets.length} Detected)
                </span>
                {pendingTargets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOnlyPending(p => !p)}
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black transition-all ${
                      onlyPending
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'border-border bg-foreground/[0.03] text-foreground/55'
                    }`}
                  >
                    ⏳ Needs Image ({pendingTargets.length})
                  </button>
                )}
              </div>

              {targets.length > 6 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/35" />
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Filter Q# or keyword…"
                    className="w-full rounded-xl border border-border bg-background pl-8 pr-3 py-1.5 text-xs text-foreground focus:border-primary/50 focus:outline-none"
                  />
                </div>
              )}

              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1 thin-scrollbar">
                {filteredTargets.map(t => {
                  const active = selectedTarget?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTargetId(t.id)}
                      className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left transition-all ${
                        active
                          ? 'border-primary bg-primary/10 text-foreground'
                          : t.hasPendingImage
                            ? 'border-amber-500/35 bg-amber-500/[0.06] text-foreground/85'
                            : 'border-border/70 bg-foreground/[0.02] text-foreground/75 hover:border-foreground/20'
                      }`}
                    >
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                        t.kind !== 'question'
                          ? 'bg-[#0ea5a4]/15 text-[#0f766e] dark:text-[#2dd4bf]'
                          : active
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-foreground/10 text-foreground/75'
                      }`}>
                        {t.label}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold">{t.title}</span>
                      {t.hasPendingImage && (
                        <span className="shrink-0 rounded-full bg-amber-500/20 px-2 py-0.5 text-[9.5px] font-black text-amber-700 dark:text-amber-300">
                          Needs Image
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Exact Slot Selector */}
            {selectedTarget && (
              <div className="space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-foreground/45 block">
                  3. Exact Slot inside {selectedTarget.label}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {selectedTarget.kind !== 'question' ? (
                    <button
                      type="button"
                      onClick={() => setSlot('case')}
                      className="rounded-xl border border-primary bg-primary/12 px-3 py-1.5 text-xs font-black text-primary"
                    >
                      📋 {selectedTarget.kind === 'emq' ? 'EMQ Passage' : 'Case Scenario'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setSlot('stem')}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                          slot === 'stem'
                            ? 'border-primary bg-primary/12 text-primary'
                            : 'border-border bg-foreground/[0.03] text-foreground/65'
                        }`}
                      >
                        📌 Question Stem {selectedTarget.hasPendingImage ? '(Replaces waiting tag)' : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSlot('rationale')}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                          slot === 'rationale'
                            ? 'border-primary bg-primary/12 text-primary'
                            : 'border-border bg-foreground/[0.03] text-foreground/65'
                        }`}
                      >
                        📖 Rationale
                      </button>
                      {(selectedTarget.optionKeys.length ? selectedTarget.optionKeys : ['a', 'b', 'c', 'd']).map(k => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => { setSlot('option'); setOptionKey(k); }}
                          className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-all ${
                            slot === 'option' && optionKey === k
                              ? 'border-primary bg-primary/12 text-primary'
                              : 'border-border bg-foreground/[0.03] text-foreground/65'
                          }`}
                        >
                          🔘 ({k})
                        </button>
                      ))}
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="rounded-xl border border-border/60 bg-foreground/[0.02] p-3 text-xs text-foreground/60">
            No <code>Q#</code> or <code>CASE</code> blocks detected yet — attaching will insert directly at the editor cursor.
          </div>
        ))}

        {!(activeMode === 'url' && urlSubMode === 'batch') && (
          <label className="flex items-center gap-2 pt-1 text-xs font-semibold text-foreground/75 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={addAnother}
              onChange={e => setAddAnother(e.target.checked)}
              className="h-4 w-4 rounded accent-primary"
            />
            <span>Attach &amp; Add Another (advance automatically across Q1–Q20+)</span>
          </label>
        )}
      </OverlayBody>

      <OverlayFooter className="flex-wrap justify-between gap-2">
        {!(activeMode === 'url' && urlSubMode === 'batch') && (
          <button
            type="button"
            disabled={!candidate}
            onClick={() => {
              if (!candidate) return;
              onInsertAtCursor(candidate.snippet);
              onClose();
            }}
            className="rounded-xl border border-border bg-foreground/[0.04] px-3 py-2 text-xs font-bold text-foreground/75 disabled:opacity-40"
          >
            Insert at Cursor
          </button>
        )}
        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-border px-3 py-2 text-xs font-bold text-foreground/60"
          >
            Done
          </button>
          {activeMode === 'url' && urlSubMode === 'batch' ? (
            <button
              type="button"
              disabled={!onBatchAttach || batchItems.filter(i => i.status === 'ok').length === 0}
              onClick={handleConfirmBatchAttach}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground shadow-md shadow-primary/25 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Attach {batchItems.filter(i => i.status === 'ok').length} Ready Image{batchItems.filter(i => i.status === 'ok').length === 1 ? '' : 's'}
            </button>
          ) : (
            <button
              type="button"
              disabled={!candidate}
              onClick={handleConfirmAttach}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground shadow-md shadow-primary/25 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {selectedTarget ? `Attach to ${selectedTarget.label}` : 'Insert Visual'}
            </button>
          )}
        </div>
      </OverlayFooter>
    </Overlay>
  );
}

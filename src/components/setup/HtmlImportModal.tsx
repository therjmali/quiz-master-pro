import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Code2, FileCode, ListChecks } from 'lucide-react';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import type { HtmlExtractionPreview } from '../../visuals/importers';
import { AssetStorageService } from '../../storage/AssetStorageService';
import HtmlVisualFrame from '../visuals/HtmlVisualFrame';

interface HtmlImportModalProps {
  previews: HtmlExtractionPreview[];
  onClose: () => void;
  onApplyText: (snippet: string, label: string) => void;
}

export default function HtmlImportModal({ previews, onClose, onApplyText }: HtmlImportModalProps) {
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<'choice' | 'extract-preview' | 'embed-preview'>('choice');
  const [savingAsset, setSavingAsset] = useState(false);

  const current = previews[idx];
  if (!current) return null;

  const advanceOrClose = () => {
    if (idx + 1 < previews.length) {
      setIdx(idx + 1);
      setMode('choice');
    } else {
      onClose();
    }
  };

  const handleConfirmExtract = () => {
    onApplyText(current.extractedText, `Extracted ${current.questions.length} MCQ(s) from ${current.sourceName}`);
    advanceOrClose();
  };

  const handleConfirmEmbed = async () => {
    setSavingAsset(true);
    try {
      await AssetStorageService.storeAsset({
        blob: new Blob([current.sanitizedHtmlForEmbed], { type: 'text/html' }),
        mimeType: 'text/html',
        filename: current.sourceName,
      });
    } catch {
      // Visual block in editor text still works independently
    } finally {
      setSavingAsset(false);
    }
    onApplyText(current.visualHtmlBlock, `Embedded HTML visual from ${current.sourceName}`);
    advanceOrClose();
  };

  return (
    <Overlay open={previews.length > 0} onClose={onClose} kind="sheet" layer="dialog" label="HTML File Import">
      <OverlayHeader
        title={`HTML Import (${idx + 1}/${previews.length}): ${current.sourceName}`}
        subtitle="Choose how to import this HTML document"
        icon={<FileCode className="h-4 w-4 text-primary" />}
        onClose={onClose}
      />
      <OverlayBody className="space-y-3">
        {current.warnings.length > 0 && (
          <div className="space-y-1 rounded-xl border border-amber-500/35 bg-amber-500/[0.08] p-3 text-xs text-amber-700 dark:text-amber-300">
            <p className="flex items-center gap-1.5 font-black">
              <AlertTriangle className="h-4 w-4 shrink-0" /> Inspection Notes
            </p>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px] font-medium">
              {current.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {mode === 'choice' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('extract-preview')}
              className="flex flex-col items-start gap-2 rounded-2xl border border-border bg-foreground/[0.03] p-4 text-left hover:border-primary/50 hover:bg-primary/[0.05] transition-colors"
            >
              <div className="flex items-center gap-2 text-sm font-black text-foreground">
                <ListChecks className="h-4 w-4 text-primary" />
                Extract as Native MCQs
              </div>
              <p className="text-xs text-foreground/60">
                Detected <strong>{current.questions.length}</strong> valid question{current.questions.length === 1 ? '' : 's'}. Preview parsed questions & warnings before importing.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('embed-preview')}
              className="flex flex-col items-start gap-2 rounded-2xl border border-border bg-foreground/[0.03] p-4 text-left hover:border-primary/50 hover:bg-primary/[0.05] transition-colors"
            >
              <div className="flex items-center gap-2 text-sm font-black text-foreground">
                <Code2 className="h-4 w-4 text-primary" />
                Embed as Visual Diagram
              </div>
              <p className="text-xs text-foreground/60">
                Sanitize & embed inside an isolated CSP-hardened <code>html-visual</code> viewer inside your quiz.
              </p>
            </button>
          </div>
        )}

        {mode === 'extract-preview' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                {current.questions.length} Question{current.questions.length === 1 ? '' : 's'} Ready for Import
              </span>
              <button type="button" onClick={() => setMode('choice')} className="text-xs font-bold text-primary underline">
                Switch mode
              </button>
            </div>
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-border bg-foreground/[0.02] p-2.5">
              {current.questions.length === 0 ? (
                <p className="text-xs text-foreground/60 p-2">
                  No structured MCQs matched automatically. Raw normalized text is shown below — or switch to "Embed as Visual Diagram".
                </p>
              ) : (
                current.questions.slice(0, 8).map((q, qi) => (
                  <div key={qi} className="rounded-xl border border-border/50 bg-background/70 p-2.5 text-xs">
                    <p className="font-bold text-foreground">Q{qi + 1}. {q.question}</p>
                    <p className="mt-1 text-[11px] text-foreground/60">
                      {q.options.length} options · Answer: {q.correctAnswer}
                    </p>
                  </div>
                ))
              )}
              {current.questions.length === 0 && current.extractedText && (
                <pre className="whitespace-pre-wrap text-[11px] text-foreground/75 p-2">{current.extractedText.slice(0, 1200)}</pre>
              )}
            </div>
          </div>
        )}

        {mode === 'embed-preview' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-foreground/80">Sandboxed Visual Preview</span>
              <button type="button" onClick={() => setMode('choice')} className="text-xs font-bold text-primary underline">
                Switch mode
              </button>
            </div>
            <HtmlVisualFrame html={current.sanitizedHtmlForEmbed} maxHeight={260} />
          </div>
        )}
      </OverlayBody>
      <OverlayFooter>
        <button type="button" onClick={advanceOrClose} className="rounded-xl border border-border px-4 py-2 text-xs font-bold text-foreground/70">
          Skip File
        </button>
        {mode === 'extract-preview' && (
          <button
            type="button"
            disabled={!current.extractedText.trim()}
            onClick={handleConfirmExtract}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground disabled:opacity-40"
          >
            Confirm Import {current.questions.length > 0 ? `${current.questions.length} MCQs` : 'Extracted Text'}
          </button>
        )}
        {mode === 'embed-preview' && (
          <button
            type="button"
            disabled={!current.visualHtmlBlock || savingAsset}
            onClick={() => void handleConfirmEmbed()}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground disabled:opacity-40"
          >
            {savingAsset ? 'Embedding…' : 'Confirm Embed Diagram'}
          </button>
        )}
      </OverlayFooter>
    </Overlay>
  );
}

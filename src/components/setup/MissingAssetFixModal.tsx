import { useState } from 'react';
import { AlertCircle, Check, ImagePlus } from 'lucide-react';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import type { MissingLocalRef } from '../../visuals/importers';
import { AssetStorageService } from '../../storage/AssetStorageService';

interface MissingAssetFixModalProps {
  missingRefs: MissingLocalRef[];
  onClose: () => void;
  onHealRef: (rawRef: string, localAssetRef: string) => void;
}

export default function MissingAssetFixModal({ missingRefs, onClose, onHealRef }: MissingAssetFixModalProps) {
  const [resolved, setResolved] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const handleAttachFile = async (refItem: MissingLocalRef, file: File) => {
    setBusy(refItem.basename);
    try {
      const rec = await AssetStorageService.storeProcessedImage(file, file.name || refItem.basename);
      onHealRef(refItem.rawRef, rec.ref);
      setResolved((prev) => ({ ...prev, [refItem.basename]: rec.ref }));
    } finally {
      setBusy(null);
    }
  };

  const handleBatchAttach = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      const lower = f.name.toLowerCase();
      const match = missingRefs.find((m) => m.basename === lower && !resolved[m.basename]);
      if (match) await handleAttachFile(match, f);
    }
  };

  return (
    <Overlay open={missingRefs.length > 0} onClose={onClose} kind="sheet" layer="dialog" label="Attach Referenced Images">
      <OverlayHeader
        title="Missing Referenced Images"
        subtitle="Attach matching local images so quiz references heal cleanly"
        icon={<AlertCircle className="h-4 w-4 text-amber-500" />}
        onClose={onClose}
      />
      <OverlayBody className="space-y-3">
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/[0.06] px-3 py-2.5 text-xs font-bold text-primary">
          <ImagePlus className="h-4 w-4" /> Attach Multiple Images (Auto-Match by Filename)
          <input
            type="file"
            accept="image/*,.svg"
            multiple
            className="hidden"
            onChange={(e) => void handleBatchAttach(e.target.files)}
          />
        </label>

        <div className="space-y-2">
          {missingRefs.map((m) => {
            const doneRef = resolved[m.basename];
            return (
              <div
                key={`${m.sourceFile}:${m.rawRef}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-foreground/[0.03] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-foreground">{m.rawRef}</p>
                  <p className="truncate text-[10px] text-foreground/50">Referenced in {m.sourceFile}</p>
                </div>
                {doneRef ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    <Check className="h-3.5 w-3.5" /> Fixed
                  </span>
                ) : (
                  <label className="shrink-0 cursor-pointer rounded-xl bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground">
                    {busy === m.basename ? 'Saving…' : 'Attach'}
                    <input
                      type="file"
                      accept="image/*,.svg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleAttachFile(m, f);
                      }}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
      </OverlayBody>
      <OverlayFooter>
        <button type="button" onClick={onClose} className="rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground">
          Done
        </button>
      </OverlayFooter>
    </Overlay>
  );
}

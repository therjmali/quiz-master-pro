import { useRef, useState } from 'react';
import { ImagePlus, Check, X, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { attachedImageRefs, getQuestionImage, normalizeImageRef, pictureToDataUrl, removeQuestionImage, setQuestionImage } from '../../question/images';

/**
 * Pictures for `Image - [IMAGE_001]` lines. The pasted text only names a picture; the student attaches the
 * files here (one by one, or several at once named like the placeholder, e.g. IMAGE_001.png).
 * The questions that were waiting for a picture load the moment it is attached.
 */
export default function ImageAttachPanel({ needs }: { needs: { label: string; ref: string }[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const multi = useRef<HTMLInputElement>(null);
  const missing = [...new Map(needs.map(n => [n.ref, n])).values()];
  const attached = attachedImageRefs();
  if (missing.length === 0 && attached.length === 0) return null;

  const attach = async (ref: string, file: File): Promise<void> => {
    setBusy(ref);
    try { setQuestionImage(ref, await pictureToDataUrl(file)); }
    catch { toast.error(`Could not read ${file.name} as a picture.`); }
    finally { setBusy(null); }
  };

  const onMany = async (files: FileList | null): Promise<void> => {
    if (!files || !files.length) return;
    const list = [...files];
    if (missing.length === 1 && list.length === 1) { await attach(missing[0].ref, list[0]); return; }
    for (const f of list) {
      const ref = normalizeImageRef(f.name.replace(/\.[^.]+$/, ''));
      if (missing.some(m => m.ref === ref) || attached.includes(ref)) await attach(ref, f);
      else toast.warning(`${f.name} does not match any picture named in your questions.`);
    }
    if (multi.current) multi.current.value = '';
  };

  return (
    <div data-testid="image-attach" className="rounded-2xl border border-[#0ea5a4]/30 bg-[#0ea5a4]/[0.07] px-3.5 py-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-black uppercase tracking-[0.12em] text-[#0f766e] dark:text-[#2dd4bf]">🖼️ Pictures for your questions</p>
        <button type="button" data-testid="image-attach-many" onClick={() => multi.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background/70 px-3 py-1.5 text-[11px] font-black text-foreground/80 active:scale-[0.97]" style={{ minHeight: 0, minWidth: 0 }}>
          <ImagePlus className="h-3.5 w-3.5" /> Attach pictures
        </button>
        <input ref={multi} type="file" accept="image/*" multiple className="hidden" data-testid="image-attach-input" onChange={e => void onMany(e.target.files)} />
      </div>
      {missing.length > 0 && <p className="text-[11px] leading-snug text-foreground/60">{missing.length === 1 ? 'This picture is' : 'These pictures are'} named in your questions. Those questions load as soon as {missing.length === 1 ? 'it is' : 'they are'} attached. Name files like the placeholder (IMAGE_001.png) to attach several at once.</p>}
      <ul className="space-y-1.5">
        {missing.map(m => (
          <li key={m.ref} data-testid="image-missing" data-ref={m.ref} className="flex items-center gap-2 rounded-xl bg-background/60 px-2.5 py-2">
            <span className="text-[12px] font-black text-foreground">{m.ref}</span>
            <span className="text-[11px] text-foreground/45">needed by {needs.filter(n => n.ref === m.ref).map(n => n.label).join(', ')}</span>
            <label className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-black text-primary-foreground">
              {busy === m.ref ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImagePlus className="h-3 w-3" />} Choose
              <input type="file" accept="image/*" className="hidden" data-testid={`image-input-${m.ref}`} onChange={e => { const f = e.target.files?.[0]; if (f) void attach(m.ref, f); }} />
            </label>
          </li>
        ))}
        {attached.map(ref => (
          <li key={ref} data-testid="image-attached" data-ref={ref} className="flex items-center gap-2 rounded-xl bg-background/60 px-2.5 py-1.5">
            <img src={getQuestionImage(ref)} alt={ref} className="h-8 w-8 rounded-md object-cover" />
            <span className="text-[12px] font-black text-foreground">{ref}</span>
            <Check className="h-3.5 w-3.5 text-emerald-500" />
            <button type="button" aria-label={`Remove ${ref}`} onClick={() => removeQuestionImage(ref)} className="ml-auto rounded-lg p-1 text-foreground/40 active:text-destructive" style={{ minHeight: 0, minWidth: 0 }}><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

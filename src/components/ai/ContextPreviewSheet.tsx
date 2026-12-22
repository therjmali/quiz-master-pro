/**
 * ContextPreviewSheet — inspect & configure what study data is shared with the AI Tutor
 * or exported to Claude / Gemini. Built strictly on the app's unified Overlay primitive.
 */
import { useEffect, useState } from 'react';
import { Database, ShieldCheck, Check, Loader2, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import Overlay, { OverlayHeader, OverlayBody, OverlayFooter } from '../ui/Overlay';
import {
  CONTEXT_BUDGETS,
  buildStudyContextPack,
  copyTextSafely,
  useAiContextSettings,
  type ContextTier,
  type StudyContextPack,
} from '../../platform/aiHub';
import type { QuestionContext } from '../AIChatbot';

interface Props {
  open: boolean;
  onClose: () => void;
  questionContext?: QuestionContext;
  onOpenShareSheet?: () => void;
}

const TIERS: { id: ContextTier; label: string; badge: string }[] = [
  { id: 'compact', label: 'Compact', badge: '~15 KB' },
  { id: 'smart', label: 'Smart', badge: '~60 KB' },
  { id: 'full', label: 'Full', badge: 'Full data' },
];

const TOGGLES: { key: 'includeExams' | 'includeWeakAreas' | 'includeMistakes' | 'includeBookmarks' | 'includeQuestionHistory' | 'includeNotes'; label: string }[] = [
  { key: 'includeWeakAreas', label: 'Subject mastery & weak topics' },
  { key: 'includeMistakes', label: 'Active mistake bank' },
  { key: 'includeQuestionHistory', label: 'Recent question-level answers' },
  { key: 'includeExams', label: 'Exam dates & target scores' },
  { key: 'includeBookmarks', label: 'Bookmarked questions' },
  { key: 'includeNotes', label: 'Library quizzes & study notes' },
];

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ContextPreviewSheet({ open, onClose, questionContext, onOpenShareSheet }: Props) {
  const { settings, updateSettings } = useAiContextSettings();
  const [pack, setPack] = useState<StudyContextPack | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    buildStudyContextPack({ settings, questionContext })
      .then(res => { if (alive) setPack(res); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, settings, questionContext]);

  const handleCopy = async () => {
    if (!pack?.content) return;
    const ok = await copyTextSafely(pack.content);
    toast[ok ? 'success' : 'error'](ok ? 'Copied redacted study context to clipboard' : 'Could not copy to clipboard');
  };

  return (
    <Overlay open={open} onClose={onClose} kind="sheet" layer="dialog" label="My study data preview">
      <OverlayHeader
        title="My Study Data"
        subtitle="Personalized AI Context · Secrets & emails automatically redacted"
        icon={<Database className="w-4 h-4" />}
        onClose={onClose}
      />

      <OverlayBody className="space-y-4">
        {/* Privacy guarantee pill */}
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/20 bg-emerald-500/8 px-3.5 py-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed text-foreground/75">
            API keys, tokens, personal emails, and large media blobs are stripped before leaving your device. Budget cap:{' '}
            <span className="font-bold text-foreground">{formatKb(CONTEXT_BUDGETS[settings.tier])}</span>.
          </p>
        </div>

        {/* Tier segmented selector */}
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-foreground/45 mb-2">Context Detail</p>
          <div className="grid grid-cols-3 gap-2">
            {TIERS.map(t => {
              const active = settings.tier === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => updateSettings({ tier: t.id })}
                  className={`min-h-[44px] rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-primary bg-primary/12 text-foreground shadow-2xs'
                      : 'border-border bg-card text-foreground/65 hover:border-primary/30'
                  }`}
                >
                  <p className="text-xs font-extrabold">{t.label}</p>
                  <p className="text-[10px] text-foreground/45 font-semibold">{t.badge}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section toggles */}
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-foreground/45 mb-2">Included Sections</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {TOGGLES.map(item => {
              const checked = settings[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => updateSettings({ [item.key]: !checked })}
                  className={`min-h-[42px] flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                    checked
                      ? 'border-primary/30 bg-primary/6 text-foreground'
                      : 'border-border bg-card/60 text-foreground/45'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                      checked ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/25'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </span>
                  <span className="text-xs font-semibold truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live stats + preview */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-foreground/45">Live Context Preview</p>
            {pack && (
              <span className="text-[11px] font-bold text-primary tabular-nums">
                {pack.stats.quizCount} quizzes · {pack.stats.activeMistakes} mistakes · {formatKb(pack.stats.byteCount)}
              </span>
            )}
          </div>
          <div className="rounded-2xl border border-border bg-muted/40 p-3 max-h-56 overflow-auto">
            {loading ? (
              <div className="flex items-center gap-2 py-8 justify-center text-xs text-foreground/50">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                Building personalized snapshot…
              </div>
            ) : (
              <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/75">
                {pack?.content || 'No study data recorded yet — complete a quiz to populate your AI study profile.'}
              </pre>
            )}
          </div>
        </div>
      </OverlayBody>

      <OverlayFooter className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleCopy}
          disabled={!pack?.content || loading}
          className="flex-1 min-h-[44px] rounded-xl border border-border bg-card hover:bg-muted px-4 py-2.5 text-xs font-bold text-foreground transition-colors cursor-pointer disabled:opacity-40"
        >
          Copy Context
        </button>
        {onOpenShareSheet && (
          <button
            type="button"
            onClick={() => { onClose(); onOpenShareSheet(); }}
            className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-extrabold text-primary-foreground hover:brightness-110 transition-all cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" /> Share to Claude / Gemini
          </button>
        )}
      </OverlayFooter>
    </Overlay>
  );
}

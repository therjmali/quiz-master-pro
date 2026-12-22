/**
 * ShareToAiSheet — unified 1-tap Share to Official AI Apps (Claude, Gemini, Any AI App)
 * + Copy + Save File across Study Overview, Progress/Backup Dashboard, Library, Setup & Quiz Complete Dashboard.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  Share2, Copy, Download, ShieldCheck, Loader2, Sparkles, CheckCircle2, FileText, FileJson,
} from 'lucide-react';
import { toast } from 'sonner';
import Overlay, { OverlayHeader, OverlayBody } from '../ui/Overlay';
import { saveBlobFile } from '../../platform/files';
import type { QuizQuestion, QuizResult, ScoreResult } from '../../types/quiz';
import type { QuestionContext } from '../AIChatbot';
import {
  SHARE_TARGETS,
  buildContextFileName,
  buildCustomQuizSharePack,
  buildProgressBackupSharePack,
  buildStudyContextPack,
  copyTextSafely,
  getPromptsForScope,
  getStarterPrompt,
  isOfficialAppInstalled,
  shareContextToAi,
  useAiContextSettings,
  type PromptScope,
  type ShareFormat,
  type ShareTarget,
} from '../../platform/aiHub';
import { utf8ByteLength } from '../../platform/aiHub/redaction';

export type ShareToAiPayload =
  | {
      kind: 'study';
      questionContext?: QuestionContext;
    }
  | {
      kind: 'backup';
      history?: QuizResult[];
      title?: string;
    }
  | {
      kind: 'custom_quiz';
      title: string;
      subject?: string;
      questions: QuizQuestion[];
      userAnswers?: (string | null)[];
      scoreResult?: Partial<ScoreResult> | null;
      notes?: string;
      defaultIncludeAnswers?: boolean;
      sourceLabel?: string;
    };

interface Props {
  open: boolean;
  onClose: () => void;
  payload: ShareToAiPayload | null;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ShareToAiSheet({ open, onClose, payload }: Props) {
  const { settings, updateSettings } = useAiContextSettings();
  const scope: PromptScope = useMemo(() => {
    if (!payload) return 'overview';
    if (payload.kind === 'custom_quiz') return 'custom_quiz';
    if (payload.kind === 'backup') return 'backup';
    return payload.questionContext ? 'question' : 'overview';
  }, [payload]);

  const [format, setFormat] = useState<ShareFormat>('markdown');
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [mistakesOnly, setMistakesOnly] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyTarget, setBusyTarget] = useState<ShareTarget | 'copy' | 'save' | null>(null);

  const claudeInstalled = useMemo(() => (open ? isOfficialAppInstalled('claude') : false), [open]);
  const geminiInstalled = useMemo(() => (open ? isOfficialAppInstalled('gemini') : false), [open]);
  const prompts = useMemo(() => getPromptsForScope(scope), [scope]);

  // Reset defaults cleanly when opened for a new payload
  useEffect(() => {
    if (!open || !payload) return;
    setFormat('markdown');
    setMistakesOnly(false);
    if (payload.kind === 'custom_quiz') {
      setIncludeAnswers(payload.defaultIncludeAnswers ?? true);
      setPromptText(getStarterPrompt('custom_quiz', payload.title));
    } else if (payload.kind === 'backup') {
      setPromptText(getStarterPrompt('backup'));
    } else {
      setPromptText(getStarterPrompt(payload.questionContext ? 'question' : 'overview'));
    }
  }, [open, payload]);

  // Build live share content whenever options change
  useEffect(() => {
    if (!open || !payload) return;
    let alive = true;
    setLoading(true);
    const run = async () => {
      if (payload.kind === 'custom_quiz') {
        const built = buildCustomQuizSharePack({
          title: payload.title,
          subject: payload.subject,
          questions: payload.questions,
          userAnswers: payload.userAnswers,
          scoreResult: payload.scoreResult,
          notes: payload.notes,
          includeAnswers,
          mistakesOnly,
          format,
          sourceLabel: payload.sourceLabel,
        });
        return built.content;
      }
      if (payload.kind === 'backup') {
        const built = await buildProgressBackupSharePack({ format, history: payload.history });
        return built.content;
      }
      const pack = await buildStudyContextPack({
        settings,
        format,
        questionContext: payload.questionContext,
      });
      return pack.content;
    };
    run()
      .then(txt => { if (alive) setContent(txt); })
      .catch(() => { if (alive) setContent(''); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, payload, format, includeAnswers, mistakesOnly, settings]);

  if (!payload) return null;

  const ext = format === 'json' ? 'json' : 'md';
  const mimeType = format === 'json' ? 'application/json' : 'text/markdown';
  const fileName = payload.kind === 'custom_quiz'
    ? buildContextFileName('quiz', payload.title, ext)
    : payload.kind === 'backup'
      ? buildContextFileName('progress-backup', 'snapshot', ext)
      : buildContextFileName('study-context', settings.tier, ext);
  const titleLabel = payload.kind === 'custom_quiz'
    ? `Share Custom Quiz to AI`
    : payload.kind === 'backup'
      ? 'Share Progress & Backup to AI'
      : 'Share Study Context to AI';
  const subtitleLabel = payload.kind === 'custom_quiz'
    ? `${payload.title} · ${payload.questions.length} Qs`
    : payload.kind === 'backup'
      ? 'Progress Analytics & Backup Digest for External AI'
      : 'Send personalized context file to Claude, Gemini, or any AI app';

  const byteCount = utf8ByteLength(content);
  const hasAttempts = payload.kind === 'custom_quiz' && Array.isArray(payload.userAnswers) && payload.userAnswers.length > 0;

  const handleShare = async (target: ShareTarget) => {
    if (!content || busyTarget) return;
    setBusyTarget(target);
    try {
      const res = await shareContextToAi({
        target,
        title: titleLabel,
        content,
        starterPrompt: promptText,
        fileName,
        mimeType,
      });
      if (res.method === 'cancelled') return;
      if (res.ok) {
        const appName = SHARE_TARGETS.find(t => t.id === target)?.shortLabel || 'AI App';
        if (res.method === 'native') {
          toast.success(
            res.fallbackUsed
              ? `Opened Android Share Sheet (prompt copied!)`
              : `Sent ${fileName} to ${appName} · prompt copied`,
          );
        } else if (res.method === 'webshare') {
          toast.success(`Shared ${fileName} (prompt copied!)`);
        } else {
          toast.success(`Saved ${fileName} · starter prompt copied to clipboard`);
        }
      } else {
        toast.error(res.error || 'Could not share file');
      }
    } finally {
      setBusyTarget(null);
    }
  };

  const handleCopyAll = async () => {
    if (!content || busyTarget) return;
    setBusyTarget('copy');
    const combined = `${promptText.trim()}\n\n---\n\n${content}`;
    const ok = await copyTextSafely(combined);
    toast[ok ? 'success' : 'error'](ok ? 'Copied prompt + full context!' : 'Clipboard copy failed');
    setBusyTarget(null);
  };

  const handleSaveFile = async () => {
    if (!content || busyTarget) return;
    setBusyTarget('save');
    try {
      await saveBlobFile(fileName, new Blob([content], { type: mimeType }));
      toast.success(`Saved ${fileName}`);
    } catch {
      toast.error('Failed to save file');
    } finally {
      setBusyTarget(null);
    }
  };

  return (
    <Overlay open={open} onClose={onClose} kind="sheet" layer="dialog" label={titleLabel}>
      <OverlayHeader
        title={titleLabel}
        subtitle={subtitleLabel}
        icon={<Share2 className="w-4 h-4" />}
        onClose={onClose}
      />

      <OverlayBody className="space-y-4">
        {/* Privacy pill */}
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/8 px-3 py-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          <p className="text-[11px] font-medium text-foreground/75 leading-snug">
            Auto-redacted before export: API keys, private tokens, emails & oversized images are removed.
          </p>
        </div>

        {/* Mode-specific controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFormat('markdown')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              format === 'markdown' ? 'border-primary bg-primary/12 text-primary' : 'border-border bg-card text-foreground/65'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Markdown (.md)
          </button>
          <button
            type="button"
            onClick={() => setFormat('json')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              format === 'json' ? 'border-primary bg-primary/12 text-primary' : 'border-border bg-card text-foreground/65'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" /> {payload.kind === 'backup' ? 'Backup JSON (.json)' : 'Structured JSON'}
          </button>

          {payload.kind === 'study' && (
            <select
              aria-label="Context detail level"
              value={settings.tier}
              onChange={e => updateSettings({ tier: e.target.value as 'compact' | 'smart' | 'full' })}
              className="min-h-[38px] rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground cursor-pointer"
            >
              <option value="compact">Compact (~15 KB)</option>
              <option value="smart">Smart (~60 KB)</option>
              <option value="full">Full Context</option>
            </select>
          )}
        </div>

        {payload.kind === 'custom_quiz' && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setIncludeAnswers(v => !v)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                includeAnswers ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'border-border bg-card text-foreground/60'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {includeAnswers ? 'Answers & rationales included' : 'Questions only (hide answers)'}
            </button>
            {hasAttempts && (
              <button
                type="button"
                onClick={() => setMistakesOnly(v => !v)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  mistakesOnly ? 'border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'border-border bg-card text-foreground/60'
                }`}
              >
                {mistakesOnly ? 'Wrong & skipped focus' : 'All questions'}
              </button>
            )}
          </div>
        )}

        {/* Quick starter prompts */}
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-foreground/45 mb-1.5">Starter Prompt for AI App</p>
          <div className="flex gap-1.5 overflow-x-auto pb-1.5 no-scrollbar">
            {prompts.map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPromptText(p.prompt)}
                className="shrink-0 rounded-full border border-border bg-card hover:border-primary/40 hover:bg-primary/8 px-3 py-1.5 text-[11px] font-bold text-foreground/75 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3 h-3 inline mr-1 text-primary" />
                {p.label}
              </button>
            ))}
          </div>
          <textarea
            value={promptText}
            onChange={e => setPromptText(e.target.value)}
            rows={2}
            className="mt-1.5 w-full rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-foreground placeholder:text-foreground/35 focus:outline-none focus:ring-1 focus:ring-primary/50"
            placeholder="Write what you want Claude / Gemini to help with…"
          />
        </div>

        {/* Share targets */}
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-foreground/45 mb-2">Send Directly To</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {SHARE_TARGETS.map(t => {
              const isBusy = busyTarget === t.id;
              const statusTag = t.id === 'claude'
                ? (claudeInstalled ? 'Installed' : 'Will open chooser if missing')
                : t.id === 'gemini'
                  ? (geminiInstalled ? 'Installed' : 'Will open chooser if missing')
                  : t.subtitle;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={loading || !!busyTarget || !content}
                  onClick={() => handleShare(t.id)}
                  className="min-h-[54px] flex items-center justify-between gap-2 rounded-2xl border border-border bg-card hover:border-primary/40 hover:bg-primary/6 px-3.5 py-2.5 text-left transition-all active:scale-[0.98] disabled:opacity-45 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-foreground">{t.label}</p>
                    <p className="text-[10px] text-foreground/45 font-medium truncate">{statusTag}</p>
                  </div>
                  {isBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
                  ) : (
                    <Share2 className="w-4 h-4 text-primary shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Fallback Copy / Save row */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={loading || !!busyTarget || !content}
            onClick={handleCopyAll}
            className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card hover:bg-muted px-3 py-2 text-xs font-bold text-foreground transition-colors cursor-pointer disabled:opacity-40"
          >
            <Copy className="w-3.5 h-3.5" /> Copy Prompt + Data
          </button>
          <button
            type="button"
            disabled={loading || !!busyTarget || !content}
            onClick={handleSaveFile}
            className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card hover:bg-muted px-3 py-2 text-xs font-bold text-foreground transition-colors cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" /> Save `.{ext}` File
          </button>
        </div>

        {/* Payload preview */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold text-foreground/45">Attached Payload Preview</span>
            <span className="text-[11px] font-bold text-primary tabular-nums">{fileName} · {formatSize(byteCount)}</span>
          </div>
          <div className="rounded-xl border border-border bg-muted/40 p-2.5 max-h-40 overflow-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-5 text-xs text-foreground/50">
                <Loader2 className="w-4 h-4 animate-spin text-primary" /> Preparing…
              </div>
            ) : (
              <pre className="whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-foreground/70">
                {content}
              </pre>
            )}
          </div>
        </div>
      </OverlayBody>
    </Overlay>
  );
}

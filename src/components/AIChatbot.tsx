import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Send, Sparkles, Trash2, Loader2, Bot, User, ArrowLeft,
  Share2, KeyRound, Database, WifiOff, CheckCircle2,
} from 'lucide-react';
import { chatGuest } from 'zitejs/api';
import { Markdown } from '@project/components/markdown';
import type { QuestionKind } from '../types/quiz';
import Overlay, { OverlayLayer, OverlayHeader, OverlayBody } from './ui/Overlay';
import ApiKeysTab from './profile/ApiKeysTab';
import ContextPreviewSheet from './ai/ContextPreviewSheet';
import ShareToAiSheet, { type ShareToAiPayload } from './ai/ShareToAiSheet';
import {
  PROVIDERS,
  availableProviders,
  hasAnyAiKey,
  modelFor,
} from '../platform/ai/providers';
import { hasBackend } from '../platform/ai/caller';
import {
  buildQuestionAiDraft,
  buildStudyContextPack,
  getPromptsForScope,
  useAiContextSettings,
  type StudyContextPack,
} from '../platform/aiHub';
import { getHistorySync } from '../utils/historyStore';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface QuestionContext {
  question: string;
  options: string[];
  correctAnswer: string;
  userAnswer: string | null;
  rationale?: string;
  difficulty?: string;
  questionType?: string;
  kind?: QuestionKind;
}

interface Props {
  onClose: () => void;
  questionContext?: QuestionContext;
}

function gatherLocalSettings(): Record<string, string | undefined> {
  const get = (k: string) => { try { return localStorage.getItem(k) || undefined; } catch { return undefined; } };
  return {
    settings: get('qmp_settings'),
    aiPrefs: get('qmp_ai_prefs'),
    theme: get('qmp_theme'),
  };
}

function buildCompactFallbackSummary(): string {
  try {
    const history = getHistorySync();
    if (!history.length) return 'No local quiz history recorded yet.';
    const total = history.length;
    const avgPct = Math.round(history.reduce((a, r) => a + (r.percentage || 0), 0) / total);
    return `Total Quizzes: ${total} · Average Score: ${avgPct}%`;
  } catch {
    return 'Quiz data available on device.';
  }
}

export default function AIChatbot({ onClose, questionContext }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState(() =>
    questionContext
      ? buildQuestionAiDraft(questionContext, { userAnswer: questionContext.userAnswer }).composerDraft
      : '',
  );
  const [streaming, setStreaming] = useState(false);
  const [attachContext, setAttachContext] = useState(true);
  const [pack, setPack] = useState<StudyContextPack | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [keyVersion, setKeyVersion] = useState(0);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));

  const { settings: contextSettings } = useAiContextSettings();
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastPrefilledQuestionRef = useRef<QuestionContext | undefined>(questionContext);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Refresh question draft only when questionContext prop changes explicitly
  useEffect(() => {
    if (questionContext && questionContext !== lastPrefilledQuestionRef.current) {
      lastPrefilledQuestionRef.current = questionContext;
      const draft = buildQuestionAiDraft(questionContext, { userAnswer: questionContext.userAnswer });
      setInput(draft.composerDraft);
    }
  }, [questionContext]);

  // Build hydrated personalized Study Context Pack
  useEffect(() => {
    let alive = true;
    buildStudyContextPack({ settings: contextSettings, questionContext })
      .then(res => { if (alive) setPack(res); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [contextSettings, questionContext]);

  const activeProviders = useMemo(() => {
    void keyVersion;
    return availableProviders();
  }, [keyVersion]);

  const primaryProvider = activeProviders[0]?.provider;
  const hasAnyKeyOrBackend = useMemo(() => {
    void keyVersion;
    return hasBackend() || hasAnyAiKey();
  }, [keyVersion]);

  const subtitleLabel = useMemo(() => {
    if (primaryProvider) {
      return `Powered by ${PROVIDERS[primaryProvider].label} (${modelFor(primaryProvider)})`;
    }
    if (hasBackend()) return 'Connected · Personalized Study Data Ready';
    return 'No AI key set · Add a free key or Share to Claude / Gemini';
  }, [primaryProvider]);

  const suggestions = useMemo(
    () => getPromptsForScope(questionContext ? 'question' : 'overview'),
    [questionContext],
  );

  const sharePayload: ShareToAiPayload = useMemo(
    () => ({ kind: 'study', questionContext }),
    [questionContext],
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, []);

  const sendMessage = useCallback(async (text: string, retryAttempt = 0) => {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    if (retryAttempt === 0) {
      setMessages(prev => [...prev, { role: 'user', content: trimmed }]);
      setInput('');
    } else {
      setMessages(prev => {
        const last = prev[prev.length - 1];
        if (last?.role === 'assistant' && last.content.startsWith('❌')) return prev.slice(0, -1);
        return prev;
      });
    }
    setStreaming(true);

    const history = messages.slice(-10);
    const localSettings = JSON.stringify(gatherLocalSettings());

    // Build latest pack if not ready yet
    let studyContext = pack?.content;
    if (attachContext && !studyContext) {
      try {
        const built = await buildStudyContextPack({ settings: contextSettings, questionContext });
        studyContext = built.content;
        setPack(built);
      } catch { /* fall back cleanly inside endpoint */ }
    }

    const MAX_RETRIES = 2;
    const attempt = async (tryNum: number): Promise<void> => {
      try {
        const streamResponse = (chatGuest as (input: Record<string, unknown>) => AsyncIterable<string>)({
          message: trimmed,
          conversationHistory: history,
          localSettings,
          localHistorySummary: buildCompactFallbackSummary(),
          studyContext: attachContext ? studyContext : undefined,
          attachContext,
        });

        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        for await (const chunk of streamResponse) {
          setMessages(prev => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last?.role === 'assistant') {
              next[next.length - 1] = { ...last, content: last.content + chunk };
            }
            return next;
          });
        }
      } catch (err) {
        setMessages(prev => {
          const last = prev[prev.length - 1];
          if (last?.role === 'assistant' && !last.content) return prev.slice(0, -1);
          return prev;
        });

        const errCode = err instanceof Error && 'code' in err ? String((err as { code?: unknown }).code) : '';
        const isNonRetryable = err instanceof Error && err.name === 'AiError' && ['no_key', 'auth', 'unsupported', 'network'].includes(errCode);
        if (!isNonRetryable && tryNum < MAX_RETRIES) {
          await new Promise(r => setTimeout(r, (tryNum + 1) * 900));
          return attempt(tryNum + 1);
        }

        const errMsg = err instanceof Error ? err.message : '';
        const friendlyMsg = errMsg || 'Could not reach the AI provider. Check your key or internet connection.';
        setMessages(prev => [
          ...prev,
          { role: 'assistant', content: `❌ ${friendlyMsg}` },
        ]);
      }
    };

    await attempt(retryAttempt > 0 ? 1 : 0);
    setStreaming(false);
  }, [messages, streaming, pack, attachContext, contextSettings, questionContext]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const contextChipText = pack
    ? `${pack.stats.quizCount} quizzes · ${pack.stats.activeMistakes} mistakes · ${(pack.stats.byteCount / 1024).toFixed(1)} KB`
    : 'Preparing study data…';

  return (
    <OverlayLayer layer="panel">
      <div
        className="fixed inset-0 flex flex-col bg-background animate-fade-in"
        style={{
          zIndex: 'var(--qmp-z-panel)',
          paddingTop: 'var(--qmp-inset-top, 0px)',
        }}
        data-screen="ai-tutor"
      >
        {/* Single-line Header */}
        <header className="flex items-center gap-2 px-3 sm:px-4 py-2.5 border-b border-border bg-card/85 backdrop-blur-xl flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Tutor"
            className="w-10 h-10 rounded-xl bg-foreground/5 hover:bg-foreground/10 border border-border flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-foreground/70" />
          </button>

          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4 text-primary-foreground" />
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-black text-foreground leading-tight truncate">RJ AI Tutor</p>
            <p className="text-[10px] text-foreground/50 font-semibold truncate">{subtitleLabel}</p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 text-[11px] font-extrabold text-primary bg-primary/10 border border-primary/25 px-2.5 sm:px-3 py-1.5 rounded-xl hover:bg-primary/15 transition-colors cursor-pointer"
              title="Share study context or question to Claude, Gemini, or any AI app"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Share to AI</span>
            </button>

            <button
              type="button"
              onClick={() => setKeysOpen(true)}
              aria-label="Configure AI API keys"
              title="Manage API Keys"
              className="w-9 h-9 rounded-xl border border-border bg-card hover:bg-muted flex items-center justify-center text-foreground/65 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                aria-label="Clear conversation"
                title="Clear chat"
                className="w-9 h-9 rounded-xl text-foreground/40 hover:text-destructive hover:bg-destructive/10 flex items-center justify-center transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Status notices (Offline / Missing Key) */}
        {(!online || !hasAnyKeyOrBackend) && (
          <div className="px-3 sm:px-4 pt-2.5 space-y-2 flex-shrink-0 max-w-2xl w-full mx-auto">
            {!online && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span className="font-semibold">Offline — In-app chat requires internet, or tap <strong>Share to AI</strong> to export your context offline.</span>
              </div>
            )}
            {!hasAnyKeyOrBackend && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/8 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-foreground">Set up your private AI Tutor key</p>
                  <p className="text-[11px] text-foreground/60 leading-snug">
                    Add your free Gemini / Claude / OpenAI / Cohere key on-device, or export directly via Share to AI.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setKeysOpen(true)}
                  className="shrink-0 min-h-[36px] rounded-xl bg-primary px-3 py-1.5 text-[11px] font-extrabold text-primary-foreground hover:brightness-110 transition-all cursor-pointer"
                >
                  Add an AI key
                </button>
              </div>
            )}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-4 pt-3 sm:pt-6 max-w-xl mx-auto">
              <div className="text-center">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-primary/20 to-accent/20 border border-primary/25 flex items-center justify-center mx-auto mb-3">
                  <Sparkles className="w-6 h-6 text-primary" />
                </div>
                <h2 className="text-base sm:text-lg font-black text-foreground">Your Personalized AI Study Coach</h2>
                <p className="text-xs sm:text-sm text-foreground/55 mt-1 leading-relaxed max-w-md mx-auto">
                  Automatically calibrated to your scores, active mistake bank, subject mastery, exam countdowns, and bookmarks.
                </p>
              </div>

              {questionContext && (
                <div className="rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-[10px] font-black text-primary uppercase tracking-widest">Focused Question Ready Below</p>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                      questionContext.userAnswer === questionContext.correctAnswer
                        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                        : questionContext.userAnswer
                          ? 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25'
                          : 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25'
                    }`}>
                      {questionContext.userAnswer === questionContext.correctAnswer ? 'Correct' : questionContext.userAnswer ? 'Wrong' : 'Skipped'}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-foreground/80 leading-relaxed line-clamp-3">{questionContext.question}</p>
                  <p className="text-[10px] text-foreground/50 mt-1.5">
                    Question &amp; options prefilled in composer (full Q + key + rationale copied to clipboard).
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {suggestions.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => sendMessage(s.prompt)}
                    className="min-h-[44px] text-left text-xs sm:text-sm font-semibold px-3.5 py-2.5 rounded-xl border border-border bg-card hover:bg-primary/8 hover:border-primary/30 text-foreground/80 transition-all active:scale-[0.98] cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 inline mr-1.5 text-primary" />
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, i) => (
            <div key={i} className={`flex gap-2.5 max-w-2xl mx-auto ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {msg.role === 'assistant' && (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary/85 to-accent/85 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Bot className="w-4 h-4 text-primary-foreground" />
                </div>
              )}
              <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-primary text-primary-foreground rounded-br-md whitespace-pre-wrap'
                  : 'bg-card border border-border text-foreground rounded-bl-md'
              }`}>
                {msg.role === 'assistant' ? (
                  msg.content ? (
                    <div>
                      <div className="prose prose-sm dark:prose-invert max-w-none [&_p]:mb-2 [&_p]:mt-0 [&_li]:mb-1 [&_ul]:mb-2 [&_h1]:text-base [&_h2]:text-sm [&_h3]:text-sm [&_strong]:text-foreground">
                        <Markdown>{msg.content}</Markdown>
                      </div>
                      {msg.content.startsWith('❌') && i === messages.length - 1 && !streaming && (() => {
                        const lastUserMsg = [...messages].reverse().find(m => m.role === 'user');
                        return lastUserMsg ? (
                          <button
                            type="button"
                            onClick={() => sendMessage(lastUserMsg.content, 1)}
                            className="mt-2 min-h-[36px] flex items-center gap-1.5 text-xs font-bold text-primary bg-primary/10 border border-primary/25 px-3 py-1.5 rounded-lg hover:bg-primary/15 transition-all cursor-pointer"
                          >
                            Retry
                          </button>
                        ) : null;
                      })()}
                    </div>
                  ) : streaming && i === messages.length - 1 ? (
                    <div className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      <span className="text-foreground/50">Analyzing your study data…</span>
                    </div>
                  ) : null
                ) : (
                  <span>{msg.content}</span>
                )}
              </div>
              {msg.role === 'user' && (
                <div className="w-8 h-8 rounded-full bg-foreground/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <User className="w-4 h-4 text-foreground/65" />
                </div>
              )}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        {/* Context Bar + Composer */}
        <div
          className="flex-shrink-0 px-3 sm:px-4 pt-2 pb-3 border-t border-border bg-card/75 backdrop-blur-xl"
          style={{ paddingBottom: 'calc(var(--qmp-inset-bottom, 0px) + 10px)' }}
        >
          <div className="max-w-2xl mx-auto space-y-2">
            {/* Interactive My Study Data chip */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/80 hover:border-primary/35 px-3 py-1 text-[11px] font-bold text-foreground/75 transition-colors cursor-pointer"
              >
                <Database className="w-3 h-3 text-primary" />
                <span>My study data:</span>
                <span className="text-foreground font-extrabold tabular-nums">{contextChipText}</span>
              </button>

              <button
                type="button"
                onClick={() => setAttachContext(v => !v)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold transition-colors cursor-pointer ${
                  attachContext
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-border bg-background/60 text-foreground/45'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                {attachContext ? 'Context attached' : 'Context paused'}
              </button>
            </div>

            <div className="flex gap-2 items-end">
              <textarea
                ref={inputRef}
                rows={questionContext ? 3 : 1}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask your AI tutor anything about your progress, mistakes, or topics…"
                disabled={streaming}
                className="flex-1 min-h-[44px] max-h-36 resize-y bg-background/70 border border-border rounded-xl px-3.5 py-2.5 text-sm text-foreground placeholder:text-foreground/35 focus:outline-none focus:ring-1 focus:ring-primary/50 disabled:opacity-50"
              />
              <button
                type="button"
                aria-label="Send message"
                onClick={() => sendMessage(input)}
                disabled={!input.trim() || streaming}
                className="w-11 h-11 rounded-xl bg-primary flex items-center justify-center text-primary-foreground disabled:opacity-35 hover:brightness-110 transition-all active:scale-95 flex-shrink-0 cursor-pointer"
              >
                {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Preview Sheet */}
      <ContextPreviewSheet
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        questionContext={questionContext}
        onOpenShareSheet={() => setShareOpen(true)}
      />

      {/* Unified Share to Claude / Gemini / Any AI App */}
      <ShareToAiSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        payload={sharePayload}
      />

      {/* Inline API Key Configuration inside Overlay */}
      <Overlay
        open={keysOpen}
        onClose={() => { setKeysOpen(false); setKeyVersion(v => v + 1); }}
        kind="sheet"
        layer="dialog"
        label="Configure AI API keys"
      >
        <OverlayHeader
          title="AI API Keys"
          subtitle="Keys are stored strictly on your device"
          icon={<KeyRound className="w-4 h-4" />}
          onClose={() => { setKeysOpen(false); setKeyVersion(v => v + 1); }}
        />
        <OverlayBody>
          <ApiKeysTab />
        </OverlayBody>
      </Overlay>
    </OverlayLayer>
  );
}

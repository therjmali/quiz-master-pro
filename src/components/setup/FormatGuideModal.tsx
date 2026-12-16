import { useEffect, useState } from 'react';
import Overlay from '../ui/Overlay';
import { X, Copy, Check } from 'lucide-react';
import { MCQ_SAMPLE, MCQ_RULES } from '../../utils/quizParser';
import { ALL_KINDS, COPY_PROMPT_ALL_TYPES, COPY_PROMPT_IMAGE_ONLY, COPY_PROMPT_TEXT_ONLY, KIND_META, TYPE_EXAMPLES } from '../../question';

import { writeClipboardText } from '../../platform/clipboard';
interface Props {
  open: boolean;
  onClose: () => void;
  onInsertSample?: (text: string, title: string) => void;
  initialSection?: string;
}

const EXAMPLE_MCQ = MCQ_SAMPLE;

function TypeGuide({ onInsertSample }: { onInsertSample?: (text: string, title: string) => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) => { writeClipboardText(text).then(() => { setCopied(key); setTimeout(() => setCopied(null), 1800); }).catch(() => {}); };
  return (
    <div className="space-y-3" data-testid="type-guide">
      <p className="text-xs text-foreground/60 leading-relaxed">
        Besides the classic one-answer question, the importer reads 14 more kinds. Add a <code className="rounded bg-foreground/[0.06] px-1">Type - NAME</code> line (or just write the structure and the kind is recognised) and paste.
        Questions that are not valid are never skipped silently: the paste box names the question and the exact problem.
      </p>
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => copy('__text', COPY_PROMPT_TEXT_ONLY)}
          className="flex items-center justify-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-2 py-2 text-[10.5px] font-black text-emerald-700 dark:text-emerald-300 active:scale-[0.98]"
          style={{ minHeight: 0, minWidth: 0 }}
        >
          {copied === '__text' ? <><Check className="h-3 w-3" /> Copied</> : <>📝 Text Only</>}
        </button>
        <button
          type="button"
          onClick={() => copy('__img', COPY_PROMPT_IMAGE_ONLY)}
          className="flex items-center justify-center gap-1 rounded-xl border border-sky-500/35 bg-sky-500/10 px-2 py-2 text-[10.5px] font-black text-sky-700 dark:text-sky-300 active:scale-[0.98]"
          style={{ minHeight: 0, minWidth: 0 }}
        >
          {copied === '__img' ? <><Check className="h-3 w-3" /> Copied</> : <>🖼️ Image Only</>}
        </button>
        <button
          type="button"
          data-testid="copy-all-types-prompt"
          onClick={() => copy('__all', COPY_PROMPT_ALL_TYPES)}
          className="flex items-center justify-center gap-1 rounded-xl border border-primary/35 bg-primary/12 px-2 py-2 text-[10.5px] font-black text-primary active:scale-[0.98]"
          style={{ minHeight: 0, minWidth: 0 }}
        >
          {copied === '__all' ? <><Check className="h-3 w-3" /> Copied</> : <>⚡ Both</>}
        </button>
      </div>
      {ALL_KINDS.map(k => (
        <div key={k} data-testid={`type-card-${k}`} className="rounded-2xl border border-border bg-foreground/[0.03] p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[12.5px] font-black text-foreground"><span aria-hidden>{KIND_META[k].emoji}</span> {TYPE_EXAMPLES[k].title}</p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-foreground/50">{TYPE_EXAMPLES[k].how}</p>
              <p className="mt-1 text-[9.5px] font-black uppercase tracking-wider text-primary/70">Type - {KIND_META[k].id}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {onInsertSample && (
                <button
                  type="button"
                  data-testid={`type-insert-${k}`}
                  onClick={() => onInsertSample(TYPE_EXAMPLES[k].text, TYPE_EXAMPLES[k].title)}
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-primary px-2 py-1 text-[10px] font-black text-primary-foreground active:scale-95"
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  ⚡ Insert
                </button>
              )}
              <button type="button" data-testid={`type-copy-${k}`} onClick={() => copy(k, TYPE_EXAMPLES[k].text)} className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background/70 px-2 py-1 text-[10px] font-black text-foreground/70 active:scale-95" style={{ minHeight: 0, minWidth: 0 }}>
                {copied === k ? <><Check className="h-3 w-3" /> Copied</> : <><Copy className="h-3 w-3" /> Copy</>}
              </button>
            </div>
          </div>
          <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-foreground/[0.04] p-2.5 font-mono text-[10px] leading-relaxed text-foreground/60">{TYPE_EXAMPLES[k].text}</pre>
        </div>
      ))}
    </div>
  );
}

const SECTIONS = [
  {
    id: 'format',
    emoji: '📋',
    title: 'Required MCQ Format',
    content: (
      <div className="space-y-3">
        <p className="text-xs text-foreground/60 leading-relaxed">
          Pasted MCQs must follow this exact format. Only questions that match it are counted and loaded:
        </p>
        <div className="space-y-2 text-[11px] text-foreground/70">
          {MCQ_RULES.map(r => <FormatRule key={r.label} label={r.label} example={r.example} />)}
        </div>
      </div>
    ),
  },
  {
    id: 'types',
    emoji: '🧩',
    title: 'Question types',
    content: <TypeGuide />,
  },
  {
    id: 'files',
    emoji: '📁',
    title: 'Supported File Types',
    content: (
      <div className="grid grid-cols-2 gap-2">
        {[
          { icon: '🖼️', ext: 'Images & SVG', desc: 'PNG, JPG, WebP, GIF, SVG' },
          { icon: '🌐', ext: 'HTML & Code', desc: 'HTML MCQs or sandboxed visuals' },
          { icon: '📃', ext: 'TXT / MD / JSON', desc: 'Plain text, Markdown fences, JSON' },
          { icon: '📄', ext: 'PDF / DOCX', desc: 'Scanned or text documents (AI)' },
        ].map(f => (
          <div key={f.ext} className="flex items-center gap-2 bg-foreground/[0.04] border border-border rounded-xl px-3 py-2.5">
            <span className="text-base">{f.icon}</span>
            <div>
              <p className="text-xs font-bold text-foreground/80">{f.ext}</p>
              <p className="text-[10px] text-foreground/40">{f.desc}</p>
            </div>
          </div>
        ))}
      </div>
    ),
  },
  {
    id: 'ai',
    emoji: '🤖',
    title: 'How AI Generation Works',
    content: (
      <div className="space-y-2 text-xs text-foreground/60 leading-relaxed">
        <p><strong className="text-foreground/80">From Notes:</strong> Paste any study notes, textbook content, or lecture material. The AI reads it and generates MCQs with correct answers, distractors, and rationales.</p>
        <p><strong className="text-foreground/80">From Files:</strong> Upload PDFs or images of textbook pages. The AI extracts text via OCR and generates questions.</p>
        <p><strong className="text-foreground/80">Difficulty:</strong> Set difficulty in settings — AI adjusts question complexity accordingly.</p>
        <div className="bg-primary/8 border border-primary/15 rounded-xl p-2.5 mt-2">
          <p className="text-[10px] font-bold text-primary/80">💡 The AI prompt instructs the model to return a JSON array of questions with options, correct answers, difficulty levels, and rationales.</p>
        </div>
      </div>
    ),
  },
  {
    id: 'offline',
    emoji: '⚡',
    title: 'Offline Parser',
    content: (
      <div className="space-y-2 text-xs text-foreground/60 leading-relaxed">
        <p>If your text follows the required MCQ format, the <strong className="text-foreground/80">offline parser</strong> loads it <em>instantly</em> — no AI, no internet needed!</p>
        <p>Any question that doesn't match the format is skipped, and the paste box tells you which one and why, so you can fix it.</p>
        <div className="flex items-center gap-2 bg-emerald-500/8 border border-emerald-500/15 rounded-xl p-2.5">
          <span className="text-sm">⚡</span>
          <p className="text-[10px] font-bold text-emerald-400/80">Look for the green "questions detected" badge — the number is exactly how many questions will load.</p>
        </div>
      </div>
    ),
  },
  {
    id: 'tips',
    emoji: '💡',
    title: 'Pro Tips',
    content: (
      <div className="space-y-2">
        {[
          { tip: 'Add "Topic: Chapter 5" at the top', desc: 'Auto-fills the quiz name' },
          { tip: 'Add "Subject: Biology" at the top', desc: 'Auto-fills the subject field' },
          { tip: 'Paste multiple MCQ sets at once', desc: 'Parser handles them all in one go' },
          { tip: 'Use CSV Import for spreadsheet MCQs', desc: 'Supports question,optA,optB,optC,optD,answer columns' },
          { tip: 'Upload up to 5 files at once', desc: 'Mix PDFs, images, and text (max 10MB each)' },
        ].map((t, i) => (
          <div key={i} className="flex items-start gap-2 bg-foreground/[0.03] border border-border rounded-xl px-3 py-2.5">
            <span className="text-amber-400 text-xs mt-0.5">✦</span>
            <div>
              <p className="text-xs font-bold text-foreground/80">{t.tip}</p>
              <p className="text-[10px] text-foreground/40">{t.desc}</p>
            </div>
          </div>
        ))}
      </div>
    ),
  },
];

function FormatRule({ label, example }: { label: string; example: string }) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-[10px] font-black text-primary/60 uppercase tracking-wider w-20 flex-shrink-0 pt-0.5">{label}</span>
      <code className="text-[10px] bg-foreground/[0.06] border border-border px-2 py-1 rounded-lg font-mono text-foreground/60 flex-1">{example}</code>
    </div>
  );
}

export default function FormatGuideModal({ open, onClose, onInsertSample, initialSection = 'format' }: Props) {
  const [copied, setCopied] = useState(false);
  const [activeSection, setActiveSection] = useState(initialSection);

  useEffect(() => {
    if (open) setActiveSection(initialSection);
  }, [open, initialSection]);

  if (!open) return null;

  const sections = SECTIONS.map(s =>
    s.id === 'types' ? { ...s, content: <TypeGuide onInsertSample={onInsertSample} /> } : s,
  );

  const handleCopyExample = () => {
    writeClipboardText(EXAMPLE_MCQ).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  const currentSection = sections.find(s => s.id === activeSection) || sections[0];

  return (
    <Overlay open onClose={onClose} kind="sheet" layer="sheet" className="max-w-lg" label="Quiz format guide" hideClose>
      <div className="flex min-h-0 flex-col">
        {/* Header */}
        <div className="flex flex-shrink-0 items-center justify-between border-b border-border/50 px-5 pb-3 pt-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center">
              <span className="text-base">📋</span>
            </div>
            <div>
              <h3 className="text-sm font-black text-foreground">Quiz Format Guide</h3>
              <p className="text-[10px] text-foreground/40 font-bold">How to create quizzes like a pro</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="qmp-panel-close-inline">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section tabs */}
        <div className="flex gap-1.5 px-4 py-2.5 overflow-x-auto no-scrollbar border-b border-border/30 flex-shrink-0">
          {SECTIONS.map(s => (
            <button
              key={s.id}
              onClick={() => setActiveSection(s.id)}
              className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all active:scale-95 ${
                activeSection === s.id
                  ? 'bg-primary/15 border border-primary/30 text-foreground'
                  : 'text-foreground/50 hover:text-foreground/75 border border-transparent'
              }`}
              style={{ minHeight: 0, minWidth: 0 }}
            >
              <span className="text-xs shrink-0">{s.emoji}</span>
              <span>{s.title}</span>
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="qmp-panel-body thin-scrollbar px-5 py-4">
          <div className="animate-fade-in" key={activeSection}>
            <h4 className="text-xs font-black text-foreground/60 uppercase tracking-widest mb-3 flex items-center gap-2">
              <span className="text-base">{currentSection.emoji}</span>
              {currentSection.title}
            </h4>
            {currentSection.content}
          </div>

          {/* Example MCQ block — always visible */}
          {activeSection === 'format' && (
            <div className="mt-4">
              <div className="flex items-center justify-between mb-2">
                <p className="text-[9px] font-black text-foreground/30 uppercase tracking-widest">Example</p>
                <button
                  onClick={handleCopyExample}
                  className="flex items-center gap-1 text-[10px] font-bold text-primary/70 hover:text-primary transition-colors"
                >
                  {copied ? <><Check className="w-3 h-3" /> Copied!</> : <><Copy className="w-3 h-3" /> Copy Example</>}
                </button>
              </div>
              <pre className="text-[10px] font-mono text-foreground/60 bg-foreground/[0.04] border border-border rounded-xl p-3 whitespace-pre-wrap leading-relaxed overflow-x-auto">
                {EXAMPLE_MCQ}
              </pre>
            </div>
          )}
        </div>
      </div>
    </Overlay>
  );
}

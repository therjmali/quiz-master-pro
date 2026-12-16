import { Fragment, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { QuizQuestion } from '../../types/quiz';
import { KIND_META, blankSegments, kindOf, negationSegments, prioritySegments, type Segment } from '../../question';
import VisualContent from '../visuals/VisualContent';

/**
 * The question as the student sees it: the kind badge, the shared case scenario, and the question laid out
 * for its kind (assertion / reason cards, numbered statements, two columns, items to put in order, a blank to
 * fill, NOT / EXCEPT words lit up). The same body is used while answering and in the review.
 *
 * A classic single-answer question without a scenario does NOT come through here, so it looks exactly as before.
 * `parts` is only trusted while it still describes the current text (an edited question falls back to plain text).
 */
type Size = 'quiz' | 'review';

const T = {
  quiz:   { lead: 'text-xl sm:text-2xl font-extrabold leading-relaxed text-foreground tracking-tight', item: 'text-[15px] sm:text-base font-semibold leading-relaxed text-foreground', label: 'text-[10px]' },
  review: { lead: 'text-[1.075rem] md:text-[1.2rem] font-semibold leading-relaxed text-foreground', item: 'text-[0.95rem] font-medium leading-relaxed text-foreground', label: 'text-[9.5px]' },
} as const;

function Marked({
  segs,
  testId,
  blankFill,
}: {
  segs: Segment[];
  testId: string;
  blankFill?: string | null;
}) {
  return (
    <>
      {segs.map((s, i) => {
        if (!s.hit) return <Fragment key={i}>{s.text}</Fragment>;
        if (testId === 'qb-blank' && blankFill) {
          return (
            <mark
              key={i}
              data-testid={testId}
              className="qmp-blank inline-flex items-center rounded-lg border border-primary/40 bg-primary/15 px-2 py-0.5 text-[0.92em] font-black text-primary"
            >
              {blankFill}
            </mark>
          );
        }
        return <mark key={i} data-testid={testId} className={testId === 'qb-blank' ? 'qmp-blank' : 'qmp-hl'}>{s.text}</mark>;
      })}
    </>
  );
}

function Lines({
  lines,
  kind,
  className,
  selectedAnswer,
}: {
  lines: string[];
  kind: string;
  className: string;
  selectedAnswer?: string | null;
}) {
  if (!lines.length) return null;
  const seg = (t: string): ReactNode => {
    if (kind === 'negative') return <Marked segs={negationSegments(t)} testId="qb-neg" />;
    if (kind === 'clinical') return <Marked segs={prioritySegments(t)} testId="qb-priority" />;
    if (kind === 'fill_blank') return <Marked segs={blankSegments(t)} testId="qb-blank" blankFill={selectedAnswer} />;
    return t;
  };
  return (
    <p className={className}>
      {lines.map((l, i) => <span key={i}>{i > 0 && <br />}{seg(l)}</span>)}
    </p>
  );
}

const Num = ({ children, tone = 'primary' }: { children: ReactNode; tone?: 'primary' | 'violet' }) => (
  <span className={`mt-0.5 grid h-6 min-w-6 shrink-0 place-items-center rounded-lg px-1 text-[11px] font-black tabular-nums ${tone === 'violet' ? 'bg-[#7c3aed]/12 text-[#7c3aed]' : 'bg-primary/12 text-primary'}`}>{children}</span>
);

export function CaseScenarioCard({
  q,
  size = 'quiz',
  caseProgress,
  collapsible = true,
}: {
  q: QuizQuestion;
  size?: Size;
  caseProgress?: { pos: number; total: number };
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const t = T[size];
  if (!q.passage && !q.caseTitle && !q.passageBlocks?.length) return null;

  return (
    <div
      data-testid="case-passage"
      className="rounded-2xl border border-[#0ea5a4]/30 bg-gradient-to-br from-[#0ea5a4]/[0.10] to-transparent px-3.5 py-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`font-black uppercase tracking-[0.12em] text-[#0f766e] dark:text-[#2dd4bf] ${t.label}`}>
          {q.kind === 'emq' ? '🧬' : '📋'} {q.caseTitle || 'Clinical Scenario'}
          {caseProgress && caseProgress.total > 1 ? ` · Question ${caseProgress.pos} of ${caseProgress.total}` : ''}
        </p>
        {collapsible && (
          <button
            type="button"
            onClick={() => setOpen(o => !o)}
            aria-label={open ? 'Collapse scenario' : 'Expand scenario'}
            className="rounded-lg p-1 text-[#0f766e] dark:text-[#2dd4bf] hover:bg-[#0ea5a4]/15 transition-colors"
            style={{ minHeight: 0, minWidth: 0 }}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      {open && (
        q.passageBlocks?.some(b => b.type !== 'text') ? (
          <VisualContent blocks={q.passageBlocks} textClassName={`${t.item} whitespace-pre-line`} compact={size === 'review'} />
        ) : (
          q.passage && <p className={`${t.item} whitespace-pre-line`}>{q.passage}</p>
        )
      )}
    </div>
  );
}

export default function QuestionBody({
  q,
  size = 'quiz',
  selectedAnswer,
  caseProgress,
  hideCasePassage = false,
}: {
  q: QuizQuestion;
  size?: Size;
  selectedAnswer?: string | null;
  caseProgress?: { pos: number; total: number };
  hideCasePassage?: boolean;
}) {
  const kind = kindOf(q);
  const meta = KIND_META[kind];
  const t = T[size];
  const parts = q.parts && q.parts.raw === q.question ? q.parts : undefined;
  const plain = q.question.split('\n').map(l => l.trim()).filter(Boolean);
  const lead = parts ? parts.lead : plain;

  const chipTone =
    kind === 'negative'
      ? 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300'
      : kind === 'clinical'
        ? 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300'
        : 'border-primary/25 bg-primary/[0.08] text-primary';

  const chipEmoji = kind === 'negative' ? '⚠️' : kind === 'clinical' ? '🚨' : meta.emoji;
  const chipLabel = kind === 'negative' ? 'Negative Stem' : meta.label;
  // Omit redundant self-evident structural badges ("Image Based", "Fill in the blank", etc.)
  // while keeping helpful cues for Multiple Correct, Clinical Priority / Negative, and Review metadata.
  const showKindChip =
    kind === 'negative' ||
    kind === 'clinical' ||
    (size === 'review' && (kind === 'multiple' || kind === 'case' || kind === 'emq'));

  return (
    <div data-testid="question-body" data-kind={kind} className="space-y-3">
      {(showKindChip || kind === 'multiple' || (kind === 'emq' && q.options.length > 0)) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {showKindChip && (
            <span data-testid="kind-chip" data-kind={kind} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-black uppercase tracking-wide ${chipTone}`}>
              <span aria-hidden>{chipEmoji}</span>{chipLabel}
            </span>
          )}
          {kind === 'multiple' && <span data-testid="multi-hint" className="text-[11px] font-bold text-foreground/55">Select all that apply</span>}
          {kind === 'emq' && q.options.length > 0 && (
            <span className="text-[11px] font-bold text-foreground/50">Shared Option Pool (a)–({String.fromCharCode(96 + q.options.length)})</span>
          )}
        </div>
      )}

      {!hideCasePassage && (q.passage || q.caseTitle || q.passageBlocks?.length) && (
        <CaseScenarioCard q={q} size={size} caseProgress={caseProgress} />
      )}

      {!parts && q.promptBlocks?.some(b => b.type !== 'text') ? (
        <VisualContent
          blocks={q.promptBlocks}
          textClassName={t.lead}
          compact={size === 'review'}
        />
      ) : (
        <>
          <Lines lines={lead} kind={kind} className={t.lead} selectedAnswer={selectedAnswer} />
          {q.promptBlocks?.some(b => b.type !== 'text') && (
            <VisualContent blocks={q.promptBlocks} visualsOnly compact={size === 'review'} />
          )}
        </>
      )}

      {parts?.assertion !== undefined && parts.reason !== undefined && kind === 'assertion_reason' && (
        <div className="space-y-2">
          <div data-testid="qb-assertion" className="rounded-2xl border border-primary/25 bg-primary/[0.06] px-3.5 py-3">
            <p className={`mb-0.5 font-black uppercase tracking-[0.12em] text-primary ${t.label}`}>Assertion (A)</p>
            <p className={t.item}>{parts.assertion}</p>
          </div>
          <div data-testid="qb-reason" className="rounded-2xl border border-[#7c3aed]/25 bg-[#7c3aed]/[0.06] px-3.5 py-3">
            <p className={`mb-0.5 font-black uppercase tracking-[0.12em] text-[#7c3aed] ${t.label}`}>Reason (R)</p>
            <p className={t.item}>{parts.reason}</p>
          </div>
        </div>
      )}

      {parts?.statements && kind === 'statement' && (
        <ol className="space-y-2" data-testid="qb-statements">
          {parts.statements.map((s, i) => (
            <li key={i} data-testid="qb-statement" className="flex items-start gap-2.5 rounded-2xl border border-border/60 bg-foreground/[0.03] px-3 py-2.5">
              <Num>{i + 1}</Num><span className={t.item}>{s}</span>
            </li>
          ))}
        </ol>
      )}

      {parts?.columnA && parts.columnB && (kind === 'match' || (kind === 'matrix' && !(q.directAnswerMode && size === 'quiz' && q.matrixSpec))) && !(q.directAnswerMode && size === 'quiz' && kind === 'match') && (
        <div data-testid="qb-columns" className="grid grid-cols-2 items-start gap-x-2">
          <div className="space-y-1.5">
            <p className={`px-1 font-black uppercase tracking-[0.12em] text-primary ${t.label}`}>Column A</p>
            {parts.columnA.map((a, i) => (
              <div key={i} data-testid="qb-col-a" className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/[0.05] px-2.5 py-2"><Num>{i + 1}</Num><span className={`${t.item} min-w-0 break-words`}>{a}</span></div>
            ))}
          </div>
          <div className="space-y-1.5">
            <p className={`px-1 font-black uppercase tracking-[0.12em] text-[#7c3aed] ${t.label}`}>Column B</p>
            {parts.columnB.map((b, i) => (
              <div key={i} data-testid="qb-col-b" className="flex items-start gap-2 rounded-xl border border-[#7c3aed]/20 bg-[#7c3aed]/[0.05] px-2.5 py-2"><Num tone="violet">{String.fromCharCode(65 + i)}</Num><span className={`${t.item} min-w-0 break-words`}>{b}</span></div>
            ))}
          </div>
        </div>
      )}

      {parts?.items && kind === 'sequence' && !(q.directAnswerMode && size === 'quiz') && (
        <ol className="space-y-1.5" data-testid="qb-items">
          {parts.items.map((s, i) => (
            <li key={i} data-testid="qb-item" className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-foreground/[0.03] px-3 py-2">
              <Num>{i + 1}</Num><span className={t.item}>{s}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Whether a question needs the structured body (classic questions keep their original, untouched layout). */
export const needsQuestionBody = (q: Pick<QuizQuestion, 'kind' | 'passage' | 'caseTitle' | 'promptBlocks' | 'passageBlocks' | 'matrixSpec' | 'numericSpec' | 'directAnswerMode'>): boolean =>
  !!(q.kind || q.passage || q.caseTitle || q.promptBlocks?.length || q.passageBlocks?.length || q.matrixSpec || q.numericSpec || q.directAnswerMode);

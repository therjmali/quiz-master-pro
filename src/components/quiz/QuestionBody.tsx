import { Fragment, type ReactNode } from 'react';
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

function Marked({ segs, testId }: { segs: Segment[]; testId: string }) {
  return (
    <>
      {segs.map((s, i) => s.hit
        ? <mark key={i} data-testid={testId} className={testId === 'qb-blank' ? 'qmp-blank' : 'qmp-hl'}>{s.text}</mark>
        : <Fragment key={i}>{s.text}</Fragment>)}
    </>
  );
}

function Lines({ lines, kind, className }: { lines: string[]; kind: string; className: string }) {
  if (!lines.length) return null;
  const seg = (t: string): ReactNode => {
    if (kind === 'negative') return <Marked segs={negationSegments(t)} testId="qb-neg" />;
    if (kind === 'clinical') return <Marked segs={prioritySegments(t)} testId="qb-priority" />;
    if (kind === 'fill_blank') return <Marked segs={blankSegments(t)} testId="qb-blank" />;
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

export default function QuestionBody({ q, size = 'quiz' }: { q: QuizQuestion; size?: Size }) {
  const kind = kindOf(q);
  const meta = KIND_META[kind];
  const t = T[size];
  const parts = q.parts && q.parts.raw === q.question ? q.parts : undefined;
  const plain = q.question.split('\n').map(l => l.trim()).filter(Boolean);
  const lead = parts ? parts.lead : plain;

  return (
    <div data-testid="question-body" data-kind={kind} className="space-y-3">
      {(kind !== 'single' || q.passage || q.caseTitle) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {kind !== 'single' && (
            <span data-testid="kind-chip" data-kind={kind} className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/[0.08] px-2.5 py-1 text-[10.5px] font-black uppercase tracking-wide text-primary">
              <span aria-hidden>{meta.emoji}</span>{meta.label}
            </span>
          )}
          {kind === 'multiple' && <span data-testid="multi-hint" className="text-[11px] font-bold text-foreground/50">Select all that apply</span>}
        </div>
      )}

      {(q.passage || q.caseTitle || q.passageBlocks?.length) && (
        <div data-testid="case-passage" className="rounded-2xl border border-[#0ea5a4]/30 bg-gradient-to-br from-[#0ea5a4]/[0.10] to-transparent px-3.5 py-3 space-y-2">
          <p className={`mb-1 font-black uppercase tracking-[0.12em] text-[#0f766e] dark:text-[#2dd4bf] ${t.label}`}>{q.kind === 'emq' ? '🧬' : '🏥'} {q.caseTitle || 'Case'}</p>
          {q.passageBlocks?.some(b => b.type !== 'text') ? (
            <VisualContent blocks={q.passageBlocks} textClassName={`${t.item} whitespace-pre-line`} compact={size === 'review'} />
          ) : (
            q.passage && <p className={`${t.item} whitespace-pre-line`}>{q.passage}</p>
          )}
        </div>
      )}

      {!parts && q.promptBlocks?.some(b => b.type !== 'text') ? (
        <VisualContent
          blocks={q.promptBlocks}
          textClassName={t.lead}
          compact={size === 'review'}
        />
      ) : (
        <>
          <Lines lines={lead} kind={kind} className={t.lead} />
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

      {parts?.columnA && parts.columnB && (kind === 'match' || kind === 'matrix') && (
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

      {parts?.items && kind === 'sequence' && (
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
export const needsQuestionBody = (q: Pick<QuizQuestion, 'kind' | 'passage' | 'caseTitle' | 'promptBlocks' | 'passageBlocks'>): boolean =>
  !!(q.kind || q.passage || q.caseTitle || q.promptBlocks?.length || q.passageBlocks?.length);

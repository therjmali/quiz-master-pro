import { useMemo } from 'react';
import type { QuizResult } from '../../types/quiz';
import { computeCaseBreakdown, computeTypeBreakdown } from '../../utils/scoring';

interface Props {
  results: QuizResult[];
  title?: string;
}

/**
 * Type-aware and Case-level performance breakdown for Quiz Results and Analytics.
 * Keeps single-type classic quizzes quiet unless special question types, partial credit, or cases exist.
 */
export default function QuestionTypeAnalytics({ results, title = 'Question Type Breakdown' }: Props) {
  const typeRows = useMemo(() => computeTypeBreakdown(results), [results]);
  const caseRows = useMemo(() => computeCaseBreakdown(results), [results]);

  const showTypeCard = useMemo(() => {
    if (typeRows.length === 0) return false;
    if (typeRows.length > 1) return true;
    if (typeRows[0].kind !== 'single') return true;
    return caseRows.length > 0 || typeRows[0].partial > 0;
  }, [typeRows, caseRows]);

  if (!showTypeCard && caseRows.length === 0) return null;

  const totalNegLost = Math.round(typeRows.reduce((s, r) => s + r.negativeLost, 0) * 100) / 100;
  const totalPartial = typeRows.reduce((s, r) => s + r.partial, 0);

  return (
    <div className="glass-card px-5 py-4 mb-6 space-y-4" data-testid="question-type-analytics">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[10px] font-black uppercase tracking-widest text-foreground/45">
          🧩 {title}
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {totalPartial > 0 && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
              {totalPartial} Partial Credit
            </span>
          )}
          {totalNegLost > 0 && (
            <span className="rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-400">
              -{totalNegLost} Negative Marks
            </span>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        {typeRows.map(r => {
          const barColor =
            r.accuracy >= 75 ? 'bg-emerald-500' : r.accuracy >= 50 ? 'bg-amber-500' : 'bg-red-500';
          const textColor =
            r.accuracy >= 75
              ? 'text-emerald-600 dark:text-emerald-400'
              : r.accuracy >= 50
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-red-600 dark:text-red-400';

          return (
            <div key={r.kind} className="rounded-xl border border-border/50 bg-foreground/[0.02] px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold mb-1.5">
                <span className="text-foreground/85 flex items-center gap-1.5 min-w-0 truncate">
                  <span aria-hidden>{r.emoji}</span>
                  <span className="truncate">{r.label}</span>
                  <span className="text-[10px] font-semibold text-foreground/40 shrink-0">
                    ({r.correct}/{r.total})
                  </span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {r.partial > 0 && (
                    <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      +{r.partial} part
                    </span>
                  )}
                  {r.skipped > 0 && (
                    <span className="text-[10px] font-semibold text-amber-500/80">
                      {r.skipped} skip
                    </span>
                  )}
                  <span className={`font-black tabular-nums ${textColor}`}>{r.accuracy}%</span>
                </div>
              </div>
              <div className="h-1.5 bg-foreground/10 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-500 ${barColor}`} style={{ width: `${r.accuracy}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {caseRows.length > 0 && (
        <div className="pt-2 border-t border-border/40 space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-foreground/40">
            🏥 Case &amp; EMQ Accuracy
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {caseRows.map(c => (
              <div key={c.caseId} className="rounded-xl border border-[#0ea5a4]/25 bg-[#0ea5a4]/[0.05] px-3 py-2">
                <div className="flex items-center justify-between gap-2 text-xs font-bold mb-1">
                  <span className="truncate text-foreground/80">{c.title}</span>
                  <span className="tabular-nums font-black text-[#0f766e] dark:text-[#2dd4bf]">
                    {c.correct}/{c.total} · {c.accuracy}%
                  </span>
                </div>
                <div className="h-1.5 bg-foreground/10 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-[#0ea5a4]" style={{ width: `${c.accuracy}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Calculator, Check, Delete, RotateCcw } from 'lucide-react';
import type { QuizQuestion } from '../../types/quiz';
import { formatMatrixCells, matchPairs, parseMatrixCells, sequenceOf } from '../../question/answers';

/** Safe, dependency-free recursive-descent arithmetic evaluator (+, -, *, /, parentheses). */
export function evaluateSafeArithmetic(expr: string): number | null {
  const s = String(expr || '').replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '').trim();
  if (!s || s.length > 80 || /[^0-9+\-*/().\s]/.test(s)) return null;
  let i = 0;

  const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (true) {
      skip();
      if (s[i] === '+') { i++; left += parseTerm(); }
      else if (s[i] === '-') { i++; left -= parseTerm(); }
      else break;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (true) {
      skip();
      if (s[i] === '*') { i++; left *= parseFactor(); }
      else if (s[i] === '/') {
        i++;
        const rhs = parseFactor();
        if (rhs === 0) throw new Error('div0');
        left /= rhs;
      } else break;
    }
    return left;
  };

  const parseFactor = (): number => {
    skip();
    if (s[i] === '+') { i++; return parseFactor(); }
    if (s[i] === '-') { i++; return -parseFactor(); }
    if (s[i] === '(') {
      i++;
      const v = parseExpr();
      skip();
      if (s[i] !== ')') throw new Error('paren');
      i++;
      return v;
    }
    const start = i;
    while (i < s.length && /[0-9.]/.test(s[i])) i++;
    if (i === start) throw new Error('nan');
    const v = Number(s.slice(start, i));
    if (!Number.isFinite(v)) throw new Error('nan');
    return v;
  };

  try {
    const val = parseExpr();
    skip();
    if (i !== s.length || !Number.isFinite(val)) return null;
    return Math.round(val * 1e6) / 1e6;
  } catch {
    return null;
  }
}

export function MiniClinicalCalculator({
  onUseValue,
}: {
  onUseValue?: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expr, setExpr] = useState('');
  const computed = useMemo(() => evaluateSafeArithmetic(expr), [expr]);

  const keys = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '(', '+', ')'];

  return (
    <div className="mt-3" data-testid="mini-calculator">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/[0.08] px-3 py-1.5 text-xs font-bold text-primary transition-all active:scale-95"
      >
        <Calculator className="h-3.5 w-3.5" />
        <span>{open ? 'Hide Scratchpad Calculator' : 'Scratchpad Calculator'}</span>
      </button>

      {open && (
        <div className="mt-2 rounded-2xl border border-border bg-card/85 p-3 shadow-sm space-y-2.5 max-w-xs">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={expr}
              onChange={e => setExpr(e.target.value)}
              placeholder="e.g. 500 / 250"
              aria-label="Calculator expression"
              className="w-full rounded-xl border border-border bg-background/70 px-3 py-2 font-mono text-sm text-foreground focus:border-primary/50 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setExpr(p => p.slice(0, -1))}
              aria-label="Backspace"
              className="rounded-xl border border-border bg-muted/60 p-2 text-foreground/70 active:scale-95"
            >
              <Delete className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setExpr('')}
              aria-label="Clear calculator"
              className="rounded-xl border border-border bg-muted/60 p-2 text-foreground/70 active:scale-95"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold text-foreground/45">Result</span>
            <span className="font-mono text-base font-black text-primary tabular-nums">
              {computed !== null ? computed : '—'}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {keys.map(k => (
              <button
                key={k}
                type="button"
                onClick={() => setExpr(p => p + k)}
                className="rounded-lg border border-border/70 bg-foreground/[0.04] py-2 font-mono text-sm font-bold text-foreground active:scale-95"
              >
                {k === '*' ? '×' : k === '/' ? '÷' : k}
              </button>
            ))}
            {onUseValue && (
              <button
                type="button"
                disabled={computed === null}
                onClick={() => { if (computed !== null) onUseValue(String(computed)); }}
                className="col-span-3 rounded-lg bg-primary px-2 py-2 text-xs font-black text-primary-foreground disabled:opacity-40"
              >
                Use Result
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface DirectResponderProps {
  q: QuizQuestion;
  userAnswer: string | null;
  disabled: boolean;
  isLiveMode: boolean;
  onChange: (val: string | null, commitNow: boolean) => void;
}

export default function DirectQuestionResponder({
  q,
  userAnswer,
  disabled,
  isLiveMode,
  onChange,
}: DirectResponderProps) {
  const kind = q.kind ?? 'single';
  const [numericDraft, setNumericDraft] = useState(userAnswer ?? '');
  const [seqDraft, setSeqDraft] = useState<number[]>(() => {
    const parsed = sequenceOf(userAnswer || '');
    if (parsed && parsed.length === (q.parts?.items?.length ?? 0)) return parsed;
    return Array.from({ length: q.parts?.items?.length ?? 0 }, (_, idx) => idx + 1);
  });

  useEffect(() => {
    if (kind === 'numerical') setNumericDraft(userAnswer ?? '');
    if (kind === 'sequence') {
      const parsed = sequenceOf(userAnswer || '');
      if (parsed && parsed.length === (q.parts?.items?.length ?? 0)) {
        setSeqDraft(parsed);
      } else {
        setSeqDraft(Array.from({ length: q.parts?.items?.length ?? 0 }, (_, idx) => idx + 1));
      }
    }
  }, [q, userAnswer, kind]);

  // 1. Direct MATRIX (Rows × Columns interactive grid)
  if (kind === 'matrix' && q.matrixSpec) {
    const cells = parseMatrixCells(userAnswer) ?? {};
    const { rows, cols, correctCells } = q.matrixSpec;

    const toggleCell = (rowIdx: number, colIdx: number) => {
      if (disabled) return;
      const rKey = String(rowIdx + 1);
      const colLetter = String.fromCharCode(65 + colIdx);
      const next: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(cells)) next[k] = [...v];
      const existing = next[rKey] ?? [];
      next[rKey] = existing.includes(colLetter)
        ? existing.filter(x => x !== colLetter)
        : [...existing, colLetter].sort();
      if (next[rKey].length === 0) delete next[rKey];
      const encoded = formatMatrixCells(next);
      onChange(encoded || null, false);
    };

    const allRowsChecked = rows.every((_, rIdx) => (cells[String(rIdx + 1)]?.length ?? 0) > 0);

    return (
      <div className="mt-4 space-y-3" data-testid="direct-matrix-responder">
        <p className="text-xs font-bold text-foreground/60">
          Select matching column(s) for each row:
        </p>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card/60">
          <table className="w-full min-w-[360px] border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-border/70 bg-foreground/[0.03]">
                <th className="p-3 font-black uppercase tracking-wider text-[10px] text-foreground/50">Row Item</th>
                {cols.map((col, cIdx) => {
                  const letter = String.fromCharCode(65 + cIdx);
                  return (
                    <th key={cIdx} className="p-2.5 text-center font-bold text-foreground/85 min-w-[82px]">
                      <span className="inline-block rounded-md bg-[#7c3aed]/12 px-1.5 py-0.5 text-[10px] font-black text-[#7c3aed] mr-1">
                        {letter}
                      </span>
                      <span className="text-[11px] font-semibold block mt-0.5 leading-tight">{col}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => {
                const rKey = String(rIdx + 1);
                const selectedCols = cells[rKey] ?? [];
                const targetCols = correctCells[rKey] ?? [];
                return (
                  <tr key={rIdx} className="border-b last:border-b-0 border-border/50">
                    <td className="p-3 font-semibold text-foreground align-middle">
                      <span className="inline-block rounded-md bg-primary/12 px-1.5 py-0.5 text-[10px] font-black text-primary mr-1.5">
                        {rKey}
                      </span>
                      {row}
                    </td>
                    {cols.map((_, cIdx) => {
                      const colLetter = String.fromCharCode(65 + cIdx);
                      const checked = selectedCols.includes(colLetter);
                      const isTarget = targetCols.includes(colLetter);
                      let cellTone = checked
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background/70 text-transparent hover:border-primary/40';
                      if (disabled && userAnswer) {
                        if (isTarget) cellTone = 'border-emerald-500 bg-emerald-500 text-white';
                        else if (checked && !isTarget) cellTone = 'border-red-500 bg-red-500 text-white';
                      }
                      return (
                        <td key={cIdx} className="p-2 text-center align-middle">
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => toggleCell(rIdx, cIdx)}
                            aria-label={`Row ${rKey}, Column ${colLetter}`}
                            aria-pressed={checked}
                            className={`mx-auto grid h-8 w-8 place-items-center rounded-xl border-2 font-black transition-all active:scale-95 ${cellTone}`}
                          >
                            {(checked || (disabled && isTarget)) ? <Check className="h-4 w-4" /> : colLetter}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {isLiveMode && !disabled && (
          <button
            type="button"
            disabled={!allRowsChecked}
            onClick={() => onChange(formatMatrixCells(cells), true)}
            className="w-full rounded-2xl bg-primary px-5 py-3.5 text-sm font-black text-primary-foreground shadow-lg shadow-primary/25 transition-all active:scale-[0.98] disabled:opacity-40"
          >
            {allRowsChecked ? 'Check Matrix Answer' : 'Select at least 1 column per row'}
          </button>
        )}
      </div>
    );
  }

  // 2. Direct MATCH_FOLLOWING (Interactive Column A -> Column B pairing)
  if (kind === 'match' && q.parts?.columnA && q.parts?.columnB) {
    const colA = q.parts.columnA;
    const colB = q.parts.columnB;
    const currentPairs = matchPairs(userAnswer || '') ?? new Map<string, string>();

    const updatePair = (rowIdx: number, letter: string) => {
      if (disabled) return;
      const next = new Map(currentPairs);
      if (!letter) next.delete(String(rowIdx + 1));
      else next.set(String(rowIdx + 1), letter);
      const formatted = Array.from({ length: colA.length }, (_, k) => {
        const l = next.get(String(k + 1));
        return l ? `${k + 1}-${l}` : '';
      }).filter(Boolean).join(', ');
      onChange(formatted || null, false);
    };

    const complete = colA.every((_, k) => currentPairs.has(String(k + 1)));

    return (
      <div className="mt-4 space-y-2.5" data-testid="direct-match-responder">
        <p className="text-xs font-bold text-foreground/60">Pair each item in Column A with Column B:</p>
        {colA.map((label, rIdx) => {
          const picked = currentPairs.get(String(rIdx + 1)) || '';
          return (
            <div key={rIdx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border border-border bg-card/60 px-3.5 py-2.5">
              <span className="text-sm font-semibold text-foreground">
                <span className="inline-block rounded-md bg-primary/12 px-1.5 py-0.5 text-[11px] font-black text-primary mr-2">
                  {rIdx + 1}
                </span>
                {label}
              </span>
              <select
                disabled={disabled}
                value={picked}
                onChange={e => updatePair(rIdx, e.target.value)}
                aria-label={`Match for item ${rIdx + 1}`}
                className="rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-bold text-foreground focus:border-primary/50 focus:outline-none sm:max-w-[220px]"
              >
                <option value="">Select match…</option>
                {colB.map((bText, cIdx) => {
                  const letter = String.fromCharCode(65 + cIdx);
                  return (
                    <option key={letter} value={letter}>
                      {letter}. {bText}
                    </option>
                  );
                })}
              </select>
            </div>
          );
        })}

        {isLiveMode && !disabled && (
          <button
            type="button"
            disabled={!complete}
            onClick={() => {
              const formatted = Array.from({ length: colA.length }, (_, k) => `${k + 1}-${currentPairs.get(String(k + 1))}`).join(', ');
              onChange(formatted, true);
            }}
            className="w-full rounded-2xl bg-primary px-5 py-3.5 text-sm font-black text-primary-foreground shadow-lg shadow-primary/25 transition-all active:scale-[0.98] disabled:opacity-40"
          >
            {complete ? 'Check Matching Pairs' : 'Pair all items to check'}
          </button>
        )}
      </div>
    );
  }

  // 3. Direct SEQUENCE (Interactive step reorder)
  if (kind === 'sequence' && q.parts?.items) {
    const items = q.parts.items;
    const move = (idx: number, dir: -1 | 1) => {
      if (disabled) return;
      const target = idx + dir;
      if (target < 0 || target >= seqDraft.length) return;
      const copy = [...seqDraft];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      setSeqDraft(copy);
      onChange(copy.join(', '), false);
    };

    return (
      <div className="mt-4 space-y-2.5" data-testid="direct-sequence-responder">
        <div className="flex items-center justify-between text-xs font-bold text-foreground/60">
          <span>Arrange steps in the correct sequence:</span>
          <span className="font-mono text-primary">Order: {seqDraft.join(' → ')}</span>
        </div>
        <div className="space-y-2">
          {seqDraft.map((itemNum, pos) => (
            <div key={itemNum} className="flex items-center gap-2 rounded-2xl border border-border bg-card/60 px-3 py-2.5">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/12 text-xs font-black text-primary tabular-nums">
                #{pos + 1}
              </span>
              <span className="flex-1 text-sm font-semibold text-foreground">
                <span className="mr-1.5 text-xs font-bold text-foreground/45">[{itemNum}]</span>
                {items[itemNum - 1]}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={disabled || pos === 0}
                  onClick={() => move(pos, -1)}
                  aria-label={`Move step ${itemNum} up`}
                  className="rounded-lg border border-border bg-background/80 p-1.5 text-foreground/75 disabled:opacity-30 active:scale-95"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={disabled || pos === seqDraft.length - 1}
                  onClick={() => move(pos, 1)}
                  aria-label={`Move step ${itemNum} down`}
                  className="rounded-lg border border-border bg-background/80 p-1.5 text-foreground/75 disabled:opacity-30 active:scale-95"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(seqDraft.join(', '), isLiveMode)}
          className="w-full rounded-2xl bg-primary px-5 py-3.5 text-sm font-black text-primary-foreground shadow-lg shadow-primary/25 transition-all active:scale-[0.98] disabled:opacity-40"
        >
          {isLiveMode ? `Check Order (${seqDraft.join(', ')})` : `Save Sequence (${seqDraft.join(' → ')})`}
        </button>
      </div>
    );
  }

  // 4. Direct NUMERICAL_MCQ (numeric input box + scratchpad calculator)
  if (kind === 'numerical') {
    const unit = q.numericSpec?.unit;
    const tol = q.numericSpec?.tolerance ?? 0;

    return (
      <div className="mt-4 space-y-3" data-testid="direct-numeric-responder">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              inputMode="decimal"
              disabled={disabled}
              value={numericDraft}
              onChange={e => {
                const v = e.target.value;
                setNumericDraft(v);
                if (!isLiveMode) onChange(v.trim() ? v : null, false);
              }}
              placeholder={`Enter value${unit ? ` (${unit})` : ''}…`}
              aria-label="Numeric answer"
              className="w-full rounded-2xl border-2 border-border bg-card px-4 py-3.5 font-mono text-base font-bold text-foreground focus:border-primary focus:outline-none"
            />
            {unit && (
              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-foreground/50">
                {unit}
              </span>
            )}
          </div>
          {isLiveMode && !disabled && (
            <button
              type="button"
              disabled={!numericDraft.trim()}
              onClick={() => onChange(numericDraft.trim(), true)}
              className="rounded-2xl bg-primary px-6 py-3.5 text-sm font-black text-primary-foreground shadow-lg shadow-primary/25 transition-all active:scale-[0.98] disabled:opacity-40"
            >
              Check Answer
            </button>
          )}
        </div>
        {tol > 0 && (
          <p className="text-[11px] font-semibold text-foreground/45">
            Accepted tolerance: ±{tol}{unit ? ` ${unit}` : ''}
          </p>
        )}
        <MiniClinicalCalculator
          onUseValue={(val) => {
            if (disabled) return;
            setNumericDraft(val);
            if (!isLiveMode) onChange(val, false);
          }}
        />
      </div>
    );
  }

  return null;
}

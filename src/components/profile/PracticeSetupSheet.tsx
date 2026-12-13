import { useMemo, useState } from 'react';
import { Crosshair, Layers, Minus, Play, Plus, Shuffle } from 'lucide-react';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import type { QuizSettings } from '../../types/quiz';
import type { AttemptItem } from '../../utils/attemptStats';
import { hapticTap } from '../../utils/haptics';
import { draftsWithProgress } from '../../utils/drafts';
import { MAX_PARTS, buildPracticePool, buildSeries, createSeriesDrafts, planParts, type PracticeKind, type PracticeOrder } from '../../utils/practiceSeries';

interface Props {
  /** every question of the quizzes in the current Progress scope, in scope order */
  items: readonly AttemptItem[];
  /** the filter in words, always with a subject word and a date word: ['OBG', 'Last 7 days', 'Low % first'] */
  scopeWords: readonly string[];
  /** a short line saying what the scope is, for the header ("OBG · Last 7 days") */
  scopeLine: string;
  quizSettings: QuizSettings;
  /** the series is saved to Drafts; this opens part 1 */
  onStart: (firstDraftId: string) => void;
  onClose: () => void;
}

const small = { minHeight: 0, minWidth: 0 } as const;
const PER_QUIZ = [15, 25, 50];

export default function PracticeSetupSheet({ items, scopeWords, scopeLine, quizSettings, onStart, onClose }: Props) {
  const [kinds, setKinds] = useState<PracticeKind[]>(['wrong', 'skipped']);
  const [order, setOrder] = useState<PracticeOrder>('scope');
  const pool = useMemo(() => buildPracticePool(items, kinds, order), [items, kinds, order]);
  const stats = useMemo(() => buildPracticePool(items, ['wrong', 'skipped']), [items]);
  const total = pool.questions.length;

  const [count, setCount] = useState<number | null>(null); // null = all
  const [parts, setParts] = useState<number | null>(null); // null = about 25 per quiz
  const n = count === null ? total : Math.max(1, Math.min(count, total));
  const autoParts = Math.max(1, Math.min(MAX_PARTS, Math.round(n / 25)));
  const p = Math.max(1, Math.min(parts ?? autoParts, MAX_PARTS, Math.max(1, n)));
  const plan = useMemo(() => planParts(n, p), [n, p]);

  const series = useMemo(() => (total === 0 ? null : buildSeries({ questions: pool.questions, count: n, parts: p, kinds, scopeWords, subject: pool.subject, settings: quizSettings })), [pool, total, n, p, kinds, scopeWords, quizSettings]);
  const restarting = useMemo(() => (series ? draftsWithProgress(series.drafts.map(d => d.id)).length : 0), [series]);

  const toggleKind = (k: PracticeKind) => { hapticTap(); setKinds(prev => (prev.includes(k) ? (prev.length > 1 ? prev.filter(x => x !== k) : prev) : [...prev, k])); setCount(null); };

  const start = () => {
    if (!series) return;
    const saved = createSeriesDrafts(series);
    hapticTap();
    onStart(saved[0].id);
  };

  return (
    <Overlay open onClose={onClose} kind="sheet" label="Practice mistakes" hideClose className="qmp-switch-panel">
      <div className="flex min-h-0 flex-1 flex-col" data-testid="practice-sheet">
        <OverlayHeader title="Practice mistakes" subtitle={scopeLine || 'All quizzes'} icon={<Crosshair className="h-4 w-4" />} onClose={onClose} />
        <OverlayBody padded={false} className="qmp-switch-body">
          <div className="space-y-4 px-4 pb-3 pt-3">
            {/* what to practise */}
            <section>
              <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">Practise</p>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Which questions" data-testid="practice-kinds">
                {([['wrong', '❌', 'Wrong', stats.wrong, 'border-red-500/40 bg-red-500/10'], ['skipped', '⏭️', 'Skipped', stats.skipped, 'border-amber-500/40 bg-amber-500/10']] as const).map(([k, emoji, label, num, on]) => {
                  const active = kinds.includes(k);
                  return (
                    <button key={k} type="button" aria-pressed={active} data-testid={`practice-kind-${k}`} data-count={num} style={small} onClick={() => toggleKind(k)}
                      className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all active:scale-[0.97] ${active ? on : 'border-border bg-foreground/[0.03] opacity-60'}`}>
                      <span className="text-2xl leading-none" aria-hidden>{emoji}</span>
                      <span className="min-w-0"><span className="block text-[22px] font-black leading-none tabular-nums text-foreground">{num}</span><span className="mt-1 block text-[10px] font-black uppercase tracking-widest text-foreground/55">{label}</span></span>
                    </button>
                  );
                })}
              </div>
              {(pool.merged > 0 || pool.corrected > 0) && (
                <p className="mt-1.5 text-[10.5px] font-semibold text-foreground/50" data-testid="practice-notes">
                  {pool.merged > 0 && `${pool.merged} repeat${pool.merged === 1 ? '' : 's'} merged`}{pool.merged > 0 && pool.corrected > 0 && ' · '}{pool.corrected > 0 && `${pool.corrected} already corrected on a later attempt`}
                </p>
              )}
            </section>

            {total === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm font-semibold text-foreground/60" data-testid="practice-empty">
                Nothing to practise here 🎉<br /><span className="text-xs font-medium text-foreground/45">No {kinds.length === 2 ? 'wrong or skipped' : kinds[0]} questions in this scope.</span>
              </p>
            ) : (
              <>
                {/* how many */}
                <section>
                  <div className="mb-1.5 flex items-end justify-between">
                    <p className="text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">Practice range</p>
                    <p className="text-xs font-black tabular-nums text-foreground" data-testid="practice-count" data-n={n}>Q 1-{n} <span className="font-semibold text-foreground/45">of {total}</span></p>
                  </div>
                  <input type="range" min={1} max={total} value={n} onChange={e => setCount(Number(e.target.value))} aria-label="How many questions" data-testid="practice-range" className="w-full accent-[hsl(var(--primary))]" disabled={total === 1} />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[total, 100, 50, 25].filter((v, i, a) => v <= total && v > 0 && a.indexOf(v) === i).map(v => (
                      <button key={v} type="button" aria-pressed={n === v} data-testid={`practice-count-${v === total ? 'all' : v}`} style={small} onClick={() => { hapticTap(); setCount(v === total ? null : v); }}
                        className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${n === v ? 'border-primary bg-primary/15 text-foreground' : 'border-border bg-foreground/[0.04] text-foreground/70'}`}>{v === total ? `All ${total}` : v}</button>
                    ))}
                  </div>
                </section>

                {/* split */}
                <section>
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45"><Layers className="h-3 w-3" aria-hidden /> Split into equal quizzes</p>
                    <div className="flex items-center gap-1.5" role="group" aria-label="Number of quizzes">
                      <button type="button" aria-label="Fewer quizzes" data-testid="practice-parts-minus" disabled={p <= 1} style={small} onClick={() => { hapticTap(); setParts(Math.max(1, p - 1)); }} className="grid h-8 w-8 place-items-center rounded-full border border-border disabled:opacity-35 active:scale-90"><Minus className="h-4 w-4" /></button>
                      <span className="min-w-[2.5rem] text-center text-lg font-black tabular-nums text-foreground" data-testid="practice-parts" data-parts={p}>{p}</span>
                      <button type="button" aria-label="More quizzes" data-testid="practice-parts-plus" disabled={p >= Math.min(MAX_PARTS, n)} style={small} onClick={() => { hapticTap(); setParts(Math.min(MAX_PARTS, n, p + 1)); }} className="grid h-8 w-8 place-items-center rounded-full border border-border disabled:opacity-35 active:scale-90"><Plus className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PER_QUIZ.map(size => {
                      const target = Math.max(1, Math.min(MAX_PARTS, Math.ceil(n / size)));
                      return (
                        <button key={size} type="button" aria-pressed={p === target} data-testid={`practice-per-${size}`} style={small} onClick={() => { hapticTap(); setParts(target); }}
                          className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${p === target ? 'border-primary bg-primary/15 text-foreground' : 'border-border bg-foreground/[0.04] text-foreground/70'}`}>~{size} per quiz</button>
                      );
                    })}
                  </div>
                  <ol className="mt-2.5 grid gap-1.5" data-testid="practice-plan">
                    {plan.map(pt => (
                      <li key={pt.part} data-testid="practice-plan-row" className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-[11.5px] ${pt.part === 1 ? 'border-primary/40 bg-primary/10' : 'border-border bg-foreground/[0.03]'}`}>
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-foreground text-[11px] font-black text-background">{pt.part}</span>
                        <span className="min-w-0 flex-1 truncate font-bold text-foreground">{series?.drafts[pt.part - 1]?.title}</span>
                        <span className="shrink-0 font-black tabular-nums text-foreground/55">{pt.size} Qs</span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-1.5 text-[10.5px] font-semibold text-foreground/50">Part 1 opens now. The others wait in <b>Drafts</b> on Home. Each one is a normal quiz once you finish it.</p>
                </section>

                {/* order */}
                <section>
                  <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">Order</p>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Question order">
                    {([['scope', 'As in your quizzes', Layers], ['shuffle', 'Shuffled', Shuffle]] as const).map(([v, label, Icon]) => (
                      <button key={v} type="button" role="radio" aria-checked={order === v} data-testid={`practice-order-${v}`} style={small} onClick={() => { hapticTap(); setOrder(v); }}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[11.5px] font-bold ${order === v ? 'border-primary bg-primary/15 text-foreground' : 'border-border bg-foreground/[0.04] text-foreground/70'}`}><Icon className="h-3.5 w-3.5" aria-hidden />{label}</button>
                    ))}
                  </div>
                </section>

                {restarting > 0 && (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300" data-testid="practice-restart-note">
                    {restarting} of these quizzes {restarting === 1 ? 'is' : 'are'} already in Drafts with answers. Starting again replaces {restarting === 1 ? 'it' : 'them'}.
                  </p>
                )}
              </>
            )}
          </div>
        </OverlayBody>
        <OverlayFooter className="justify-between">
          <button type="button" onClick={onClose} className="rounded-full border border-border px-4 py-2 text-xs font-bold text-foreground/70 active:scale-95">Cancel</button>
          <button type="button" data-testid="practice-start" disabled={!series} onClick={start} className="flex items-center gap-1.5 rounded-full bg-foreground px-5 py-2 text-xs font-black text-background disabled:opacity-40 active:scale-95">
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden />{p > 1 ? `Save ${p} quizzes · start Part 1` : `Start ${n} question${n === 1 ? '' : 's'}`}
          </button>
        </OverlayFooter>
      </div>
    </Overlay>
  );
}

import { useMemo, useState } from 'react';
import { CalendarDays, Check, CheckCheck, ChevronRight, FolderOpen, ListChecks, Search, SlidersHorizontal, Target, X } from 'lucide-react';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import { DmyDateInput } from '../ui/DmyDateInput';
import type { QuizResult } from '../../types/quiz';
import { derivePercentage } from '../../utils/scoring';
import { getSubjectColors } from '../../utils/subjects';
import { hapticTap } from '../../utils/haptics';
import { subjectCounts, subjectOf } from '../../utils/quizSwitcher';
import {
  DEFAULT_SCOPE, NO_FOLDER, SCOPE_PRESETS, SCOPE_SORTS, activeFilterCount, filterScope, folderFacts, setTicks, toggleTick,
  type ProgressScope,
} from '../../utils/progressScope';
import { keyOfResult, folderLabel, type FolderMembership, type FolderRef } from '../../utils/quizFolders';

export type DiffFilter = 'all' | 'easy' | 'medium' | 'hard';

interface Props {
  /** every quiz of the current session view (main / practice), before any filter */
  history: readonly QuizResult[];
  scope: ProgressScope;
  onScopeChange: (next: ProgressScope | ((prev: ProgressScope) => ProgressScope)) => void;
  membership: readonly FolderMembership[];
  folderIndex: ReadonlyMap<string, FolderRef[]>;
  difficulty: DiffFilter;
  onDifficultyChange: (d: DiffFilter) => void;
  /** open one quiz's own dashboard */
  onOpenQuiz: (r: QuizResult) => void;
  onClose: () => void;
}

const PAGE = 50;
const DIFFS: { v: DiffFilter; label: string }[] = [{ v: 'all', label: 'All' }, { v: 'easy', label: '🟢 Easy' }, { v: 'medium', label: '🟡 Medium' }, { v: 'hard', label: '🔴 Hard' }];
const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
const chipCls = (on: boolean) => `flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all active:scale-95 ${on ? 'border-primary bg-primary/15 text-foreground' : 'border-border bg-foreground/[0.04] text-foreground/70'}`;
// phones force 44px on every button; these small controls opt out so the sheet stays compact
const small = { minHeight: 0, minWidth: 0 } as const;

/**
 * Progress filter centre. Filter by subject, folder, date and sort, tick quizzes by hand (or all of them) and the whole
 * Progress screen becomes the combined report of exactly those quizzes. Each row has two zones: tap the row to tick it,
 * tap the arrow on the right to open that quiz's own dashboard.
 */
export default function ProgressFilterSheet({ history, scope, onScopeChange, membership, folderIndex, difficulty, onDifficultyChange, onOpenQuiz, onClose }: Props) {
  const [visible, setVisible] = useState(PAGE);
  const facts = useMemo(() => folderFacts(membership), [membership]);
  const subjects = useMemo(() => subjectCounts(history), [history]);
  const shown = useMemo(() => filterScope(history, scope, facts), [history, scope, facts]);
  const ticked = useMemo(() => new Set(scope.selected), [scope.selected]);
  const tickedShown = useMemo(() => shown.filter(r => ticked.has(keyOfResult(r))).length, [shown, ticked]);
  const filters = activeFilterCount(scope);
  const unfiled = useMemo(() => history.filter(r => !facts.filed.has(keyOfResult(r))).length, [history, facts]);
  const questions = useMemo(() => shown.reduce((a, r) => a + (r.totalQuestions || 0), 0), [shown]);
  const allTicked = shown.length > 0 && tickedShown === shown.length;
  const inScope = tickedShown > 0 ? tickedShown : shown.length;

  /** Changes a filter and drops ticks that the new filter no longer shows, so a hidden tick can never count. */
  const patch = (p: Partial<ProgressScope>) => {
    setVisible(PAGE);
    onScopeChange(prev => {
      const next = { ...prev, ...p };
      if (!next.selected.length) return next;
      const keep = new Set(filterScope(history, next, facts).map(keyOfResult));
      const selected = next.selected.filter(k => keep.has(k));
      return selected.length === next.selected.length ? next : { ...next, selected };
    });
  };
  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  return (
    <Overlay open onClose={onClose} kind="sheet" label="Progress filters" hideClose className="qmp-switch-panel">
      <div className="flex min-h-0 flex-1 flex-col" data-testid="progress-filter-sheet">
        <OverlayHeader title="Filter centre" subtitle="Choose what Progress shows" icon={<SlidersHorizontal className="h-4 w-4" />} onClose={onClose} />
        <OverlayBody padded={false} className="qmp-switch-body">
          <div className="space-y-3.5 px-4 pb-3 pt-3">
            {/* search */}
            <label className="flex items-center gap-2 rounded-2xl border border-border bg-foreground/[0.04] px-3 py-2.5 focus-within:border-primary/50">
              <Search className="h-4 w-4 shrink-0 text-foreground/45" aria-hidden />
              <input type="search" value={scope.query} onChange={e => patch({ query: e.target.value })} placeholder="Search a quiz or subject" aria-label="Search quizzes"
                data-testid="pf-search" className="min-w-0 flex-1 bg-transparent text-[0.95rem] font-semibold text-foreground outline-none placeholder:text-foreground/40" />
              {scope.query && <button type="button" aria-label="Clear search" onClick={() => patch({ query: '' })} className="text-foreground/45" style={small}><X className="h-4 w-4" /></button>}
            </label>

            {/* subject */}
            {subjects.length > 0 && (
              <section>
                <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">Subject</p>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Subjects (select one or more)" data-testid="pf-subjects">
                  <button type="button" aria-pressed={scope.subjects.length === 0} data-testid="pf-subject-all" onClick={() => { hapticTap(); patch({ subjects: [] }); }} className={chipCls(scope.subjects.length === 0)} style={small}>🌐 All</button>
                  {subjects.map(({ subject, count }) => {
                    const on = scope.subjects.includes(subject);
                    const c = getSubjectColors(subject);
                    return (
                      <button key={subject} type="button" aria-pressed={on} data-testid={`pf-subject-${subject}`} style={small}
                        onClick={() => { hapticTap(); patch({ subjects: toggleIn(scope.subjects, subject) }); }} className={chipCls(on)}>
                        <span className={`h-2 w-2 rounded-full ${c.dot}`} aria-hidden />{subject}<span className="text-[10px] opacity-60">{count}</span>
                        {on && <Check className="h-3 w-3" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* folder */}
            {(membership.length > 0 || unfiled > 0) && (
              <section>
                <p className="mb-1.5 flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45"><FolderOpen className="h-3 w-3" aria-hidden /> Folder</p>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Folders (select one or more)" data-testid="pf-folders">
                  <button type="button" aria-pressed={scope.folders.length === 0} data-testid="pf-folder-all" onClick={() => { hapticTap(); patch({ folders: [] }); }} className={chipCls(scope.folders.length === 0)} style={small}>📁 All</button>
                  {membership.map(f => {
                    const on = scope.folders.includes(f.id);
                    const n = history.reduce((a, r) => a + (f.keys.has(keyOfResult(r)) ? 1 : 0), 0);
                    if (!n) return null;
                    return (
                      <button key={f.id} type="button" aria-pressed={on} data-testid={`pf-folder-${f.id}`} title={f.label} style={small}
                        onClick={() => { hapticTap(); patch({ folders: toggleIn(scope.folders, f.id) }); }} className={chipCls(on)}>
                        {f.depth > 0 ? f.name : f.label}<span className="text-[10px] opacity-60">{n}</span>{on && <Check className="h-3 w-3" aria-hidden />}
                      </button>
                    );
                  })}
                  {unfiled > 0 && (
                    <button type="button" aria-pressed={scope.folders.includes(NO_FOLDER)} data-testid="pf-folder-none" style={small}
                      onClick={() => { hapticTap(); patch({ folders: toggleIn(scope.folders, NO_FOLDER) }); }} className={chipCls(scope.folders.includes(NO_FOLDER))}>
                      No folder<span className="text-[10px] opacity-60">{unfiled}</span>
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* date */}
            <section>
              <p className="mb-1.5 flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45"><CalendarDays className="h-3 w-3" aria-hidden /> Date</p>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Date" data-testid="pf-dates">
                {SCOPE_PRESETS.map(p => (
                  <button key={p.v} type="button" role="radio" aria-checked={scope.preset === p.v} data-testid={`pf-date-${p.v}`} style={small}
                    onClick={() => { hapticTap(); patch({ preset: p.v }); }} className={chipCls(scope.preset === p.v)}>{p.label}</button>
                ))}
              </div>
              {scope.preset === 'custom' && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {([['from', 'From'], ['to', 'To']] as const).map(([k, label]) => (
                    <label key={k} className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-foreground/50">{label}
                      <DmyDateInput value={scope[k]} onChange={e => patch({ [k]: e.target.value } as Partial<ProgressScope>)} data-testid={`pf-${k}`}
                        className="rounded-xl border border-border bg-foreground/[0.04] px-2.5 py-2 text-sm font-semibold normal-case tracking-normal text-foreground outline-none focus:border-primary/50" />
                    </label>
                  ))}
                </div>
              )}
            </section>

            {/* sort + difficulty */}
            <section className="grid gap-2.5">
              <div>
                <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45">Sort by</p>
                <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Sort" data-testid="pf-sorts">
                  {SCOPE_SORTS.map(s => (
                    <button key={s.v} type="button" role="radio" aria-checked={scope.sort === s.v} data-testid={`pf-sort-${s.v}`} style={small} onClick={() => { hapticTap(); patch({ sort: s.v }); }}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors ${scope.sort === s.v ? 'bg-foreground text-background' : 'bg-foreground/[0.05] text-foreground/65'}`}>{s.label}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.14em] text-foreground/45"><Target className="h-3 w-3" aria-hidden /> Difficulty</p>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Difficulty" data-testid="pf-diffs">
                  {DIFFS.map(d => (
                    <button key={d.v} type="button" role="radio" aria-checked={difficulty === d.v} data-testid={`pf-diff-${d.v}`} style={small}
                      onClick={() => { hapticTap(); onDifficultyChange(d.v); }} className={chipCls(difficulty === d.v)}>{d.label}</button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* selection bar (sticks while the list scrolls) */}
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y border-border bg-card/95 px-4 py-2 backdrop-blur" data-testid="pf-selection-bar">
            <p className="min-w-0 text-[11px] font-bold text-foreground/70" data-testid="pf-count" data-shown={shown.length} data-ticked={tickedShown} data-questions={questions}>
              <span className="font-black text-foreground">{shown.length}</span> of {history.length} quizzes · {questions} Qs
              {tickedShown > 0 && <span className="ml-1 font-black text-primary">· {tickedShown} picked</span>}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" disabled={shown.length === 0} data-testid="pf-select-all" style={small}
                onClick={() => { hapticTap(); onScopeChange(prev => setTicks(prev, allTicked ? [] : shown.map(keyOfResult))); }}
                className="flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-[11px] font-black text-primary disabled:opacity-40 active:scale-95">
                <CheckCheck className="h-3.5 w-3.5" aria-hidden />{allTicked ? 'Unselect all' : 'Select all'}
              </button>
              {tickedShown > 0 && !allTicked && (
                <button type="button" data-testid="pf-clear-ticks" style={small} onClick={() => { hapticTap(); onScopeChange(prev => setTicks(prev, [])); }}
                  className="rounded-full border border-border px-3 py-1.5 text-[11px] font-bold text-foreground/65 active:scale-95">Clear</button>
              )}
            </div>
          </div>

          {/* quizzes */}
          <ul className="flex flex-col gap-2 px-4 pb-3 pt-3" data-testid="pf-list">
            {shown.slice(0, visible).map(r => {
              const key = keyOfResult(r);
              const on = ticked.has(key);
              const pct = derivePercentage(r.netScore ?? r.score ?? 0, r.maxScore);
              const passed = pct >= (r.passMark ?? 50);
              const sub = subjectOf(r);
              const c = getSubjectColors(sub);
              const folders = folderIndex.get(key) ?? [];
              return (
                <li key={key} className={`flex items-stretch overflow-hidden rounded-2xl border transition-colors ${on ? 'border-primary/55 bg-primary/10' : 'border-border bg-foreground/[0.03]'}`} data-testid="pf-row" data-key={key} data-ticked={on}>
                  <button type="button" role="checkbox" aria-checked={on} data-testid="pf-row-toggle" style={{ minHeight: 0 }}
                    onClick={() => { hapticTap(); onScopeChange(prev => toggleTick(prev, key)); }}
                    className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 pr-2 text-left active:bg-foreground/5">
                    <span className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-lg border-2 transition-colors ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/25 text-transparent'}`} aria-hidden><Check className="h-3.5 w-3.5" strokeWidth={3.5} /></span>
                    <span className={`h-10 w-1.5 shrink-0 rounded-full ${c.dot}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.92rem] font-extrabold text-foreground">{r.quizTitle || 'Untitled quiz'}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] font-semibold text-foreground/55">
                        <span className={`rounded-md border px-1.5 py-px text-[10px] font-bold ${c.badge}`}>{sub}</span>
                        {folders.length > 0 && <span className="max-w-[9rem] truncate" title={folders.map(f => folderLabel(f.path)).join(', ')}>📁 {folders[0].name}{folders.length > 1 ? ` +${folders.length - 1}` : ''}</span>}
                        <span>{fmtDate(r.timestamp)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-[10.5px] font-black tabular-nums">
                        <span className="text-emerald-600 dark:text-emerald-400">✅{r.correct}</span><span className="text-red-600 dark:text-red-400">❌{r.wrong}</span><span className="text-amber-600 dark:text-amber-400">⏭️{r.skipped}</span>
                        <span className="font-semibold text-foreground/40">{r.totalQuestions} Qs</span>
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-black tabular-nums ${passed ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' : 'border-red-500/30 bg-red-500/12 text-red-600 dark:text-red-400'}`}>{pct}%</span>
                  </button>
                  <button type="button" data-testid="pf-row-open" aria-label={`Open ${r.quizTitle || 'quiz'} dashboard`} title="Open this quiz's dashboard"
                    onClick={() => { hapticTap(); onOpenQuiz(r); }}
                    className="grid w-12 shrink-0 place-items-center border-l border-border/70 bg-foreground/[0.03] text-foreground/55 active:bg-primary/15 active:text-primary" style={{ minHeight: 0, minWidth: 0 }}>
                    <ChevronRight className="h-5 w-5" aria-hidden />
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && (
              <li className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm font-semibold text-foreground/55" data-testid="pf-empty">No quiz matches these filters.</li>
            )}
            {shown.length > visible && (
              <li><button type="button" onClick={() => setVisible(v => v + PAGE)} className="w-full rounded-2xl border border-border py-2.5 text-xs font-bold text-foreground/70">Show more ({shown.length - visible})</button></li>
            )}
          </ul>
        </OverlayBody>
        <OverlayFooter className="justify-between">
          <button type="button" data-testid="pf-reset" disabled={filters === 0 && scope.sort === 'new' && scope.selected.length === 0 && difficulty === 'all'}
            onClick={() => { onScopeChange(DEFAULT_SCOPE); onDifficultyChange('all'); setVisible(PAGE); }}
            className="rounded-full border border-border px-4 py-2 text-xs font-bold text-foreground/70 disabled:opacity-35 active:scale-95">Reset{filters > 0 ? ` (${filters})` : ''}</button>
          <button type="button" data-testid="pf-apply" onClick={onClose} className="flex items-center gap-1.5 rounded-full bg-foreground px-5 py-2 text-xs font-black text-background active:scale-95">
            <ListChecks className="h-3.5 w-3.5" aria-hidden />Show {inScope} quiz{inScope === 1 ? '' : 'zes'}
          </button>
        </OverlayFooter>
      </div>
    </Overlay>
  );
}

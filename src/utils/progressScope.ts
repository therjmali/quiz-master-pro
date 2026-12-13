/**
 * The Progress "scope": which quizzes the whole Progress screen (score, breakdown, reports, question lists,
 * practice) is built from.
 *
 *   filters  (search, subjects, folders, date, sort)  ->  the CANDIDATES (what the filter sheet lists)
 *   selected (quizzes ticked by hand)                 ->  narrows the candidates; nothing ticked = every candidate
 *
 * Everything here is pure (new arrays out, nothing mutated) except the tiny store at the bottom, which keeps the
 * scope in localStorage so it survives a restart and lets a widget tap set it before Progress is on screen.
 */
import { useSyncExternalStore } from 'react';
import type { QuizResult } from '../types/quiz';
import { dateWindow, subjectOf, type DatePreset } from './quizSwitcher';
import { derivePercentage } from './scoring';
import { keyOfResult, type FolderMembership } from './quizFolders';

export type ScopeSort = 'new' | 'old' | 'high' | 'low';

export interface ProgressScope {
  /** quiz title / subject text */
  query: string;
  /** several subjects at once; empty = every subject */
  subjects: string[];
  /** folder ids (a folder includes its sub-folders); NO_FOLDER = quizzes that are in no folder; empty = everywhere */
  folders: string[];
  preset: DatePreset;
  /** custom range, YYYY-MM-DD (local time) */
  from: string;
  to: string;
  sort: ScopeSort;
  /** quizzes ticked by hand (result keys); empty = all the candidates */
  selected: string[];
}

export const NO_FOLDER = '__no_folder__';
export const DEFAULT_SCOPE: ProgressScope = Object.freeze({ query: '', subjects: [], folders: [], preset: 'all', from: '', to: '', sort: 'new', selected: [] }) as ProgressScope;

export const SCOPE_SORTS: { v: ScopeSort; label: string; long: string }[] = [
  { v: 'new', label: 'Newest', long: 'Newest first' },
  { v: 'old', label: 'Oldest', long: 'Oldest first' },
  { v: 'high', label: 'Top %', long: 'Top % first' },
  { v: 'low', label: 'Low %', long: 'Low % first' },
];
export const SCOPE_PRESETS: { v: DatePreset; label: string; long: string }[] = [
  { v: 'all', label: 'Any date', long: 'All time' },
  { v: 'today', label: 'Today', long: 'Today' },
  { v: '7d', label: '7 days', long: 'Last 7 days' },
  { v: '30d', label: '30 days', long: 'Last 30 days' },
  { v: 'custom', label: 'Range', long: 'Date range' },
];

const isPreset = (v: unknown): v is DatePreset => v === 'all' || v === 'today' || v === '7d' || v === '30d' || v === 'custom';
const isSort = (v: unknown): v is ScopeSort => v === 'new' || v === 'old' || v === 'high' || v === 'low';
const strings = (v: unknown, max = 500): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))].slice(0, max) : []);
const day = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

/** Whatever was stored (or typed) becomes a valid scope: unknown keys dropped, bad values fall back to the defaults. */
export function normalizeScope(input: unknown): ProgressScope {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    query: typeof o.query === 'string' ? o.query.slice(0, 120) : '',
    subjects: strings(o.subjects, 60),
    folders: strings(o.folders, 120),
    preset: isPreset(o.preset) ? o.preset : 'all',
    from: day(o.from),
    to: day(o.to),
    sort: isSort(o.sort) ? o.sort : 'new',
    selected: strings(o.selected),
  };
}

/** How many NARROWING filters are on (search, subjects, folders, date). Sort and ticks are not filters. */
export function activeFilterCount(s: ProgressScope): number {
  return (s.query.trim() ? 1 : 0) + (s.subjects.length ? 1 : 0) + (s.folders.length ? 1 : 0) + (s.preset !== 'all' ? 1 : 0);
}

/** True when anything differs from the default scope (filters, sort or ticks). */
export function isScopeActive(s: ProgressScope): boolean {
  return activeFilterCount(s) > 0 || s.sort !== 'new' || s.selected.length > 0;
}

export interface FolderFacts {
  /** folder id -> result keys under it (sub-folders included) */
  byFolder: ReadonlyMap<string, ReadonlySet<string>>;
  /** every result key that is in at least one folder */
  filed: ReadonlySet<string>;
}

export function folderFacts(membership: readonly FolderMembership[]): FolderFacts {
  const byFolder = new Map<string, ReadonlySet<string>>();
  const filed = new Set<string>();
  for (const f of membership) { byFolder.set(f.id, f.keys); f.keys.forEach(k => filed.add(k)); }
  return { byFolder, filed };
}

const EMPTY_FACTS: FolderFacts = { byFolder: new Map(), filed: new Set() };
const pct = (r: QuizResult) => derivePercentage(r.netScore ?? r.score ?? 0, r.maxScore);

/** The quizzes the filters let through, sorted. Returns a NEW array; `list` is never touched. */
export function filterScope(list: readonly QuizResult[], s: ProgressScope, facts: FolderFacts = EMPTY_FACTS, now: number = Date.now()): QuizResult[] {
  const q = s.query.trim().toLowerCase();
  const { from, to } = dateWindow(s.preset, s.from, s.to, now);
  const wantNone = s.folders.includes(NO_FOLDER);
  const folderSets = s.folders.filter(f => f !== NO_FOLDER).map(f => facts.byFolder.get(f)).filter((x): x is ReadonlySet<string> => !!x);
  const folderOn = s.folders.length > 0;
  const out = list.filter(r => {
    if (q && !`${r.quizTitle || ''} ${subjectOf(r)}`.toLowerCase().includes(q)) return false;
    if (s.subjects.length && !s.subjects.includes(subjectOf(r))) return false;
    if (!Number.isNaN(from) && r.timestamp < from) return false;
    if (!Number.isNaN(to) && r.timestamp > to) return false;
    if (folderOn) {
      const k = keyOfResult(r);
      if (!((wantNone && !facts.filed.has(k)) || folderSets.some(set => set.has(k)))) return false;
    }
    return true;
  });
  return out.sort((a, b) => {
    if (s.sort === 'old') return a.timestamp - b.timestamp;
    if (s.sort === 'high') return pct(b) - pct(a) || b.timestamp - a.timestamp;
    if (s.sort === 'low') return pct(a) - pct(b) || b.timestamp - a.timestamp;
    return b.timestamp - a.timestamp;
  });
}

export interface ResolvedScope {
  /** what the filters let through, in the chosen order */
  candidates: QuizResult[];
  /** what the screen is built from: the ticked candidates, or every candidate when nothing (valid) is ticked */
  scoped: QuizResult[];
  /** how many candidates are ticked right now (ticks that fell out of the filters do not count) */
  tickedCount: number;
}

export function resolveScope(list: readonly QuizResult[], s: ProgressScope, facts: FolderFacts = EMPTY_FACTS, now: number = Date.now()): ResolvedScope {
  const candidates = filterScope(list, s, facts, now);
  if (!s.selected.length) return { candidates, scoped: candidates, tickedCount: 0 };
  const ticked = new Set(s.selected);
  const scoped = candidates.filter(r => ticked.has(keyOfResult(r)));
  return scoped.length ? { candidates, scoped, tickedCount: scoped.length } : { candidates, scoped: candidates, tickedCount: 0 };
}

/** Selection that only keeps quizzes that still exist in `list` (after a delete or a cloud sync). Same array when nothing changed. */
export function pruneSelection(s: ProgressScope, list: readonly QuizResult[]): ProgressScope {
  if (!s.selected.length) return s;
  const have = new Set(list.map(keyOfResult));
  const kept = s.selected.filter(k => have.has(k));
  return kept.length === s.selected.length ? s : { ...s, selected: kept };
}

/** Adds / removes one quiz from the ticks. */
export function toggleTick(s: ProgressScope, key: string): ProgressScope {
  const has = s.selected.includes(key);
  return { ...s, selected: has ? s.selected.filter(k => k !== key) : [...s.selected, key] };
}

/** Ticks exactly these quizzes (the "Select all" of the filtered list), or clears the ticks when `keys` is empty. */
export function setTicks(s: ProgressScope, keys: readonly string[]): ProgressScope {
  return { ...s, selected: [...new Set(keys)] };
}

const pad = (n: number) => String(n).padStart(2, '0');
const short = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, (m || 1) - 1, dd || 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

/** "All time", "Last 7 days", "12 Nov - 20 Nov" ... */
export function dateLabel(s: Pick<ProgressScope, 'preset' | 'from' | 'to'>): string {
  if (s.preset === 'custom') {
    if (s.from && s.to) return `${short(s.from)} - ${short(s.to)}`;
    if (s.from) return `From ${short(s.from)}`;
    if (s.to) return `Until ${short(s.to)}`;
    return 'Date range';
  }
  return SCOPE_PRESETS.find(p => p.v === s.preset)?.long ?? 'All time';
}

/**
 * The words that describe a scope, most important first (used for the summary chips, the practice quiz names and
 * the widget deep link). `folderNames` maps folder ids to names. Parts that are "everything" are left out.
 */
export function scopeParts(s: ProgressScope, folderNames: ReadonlyMap<string, string> = new Map()): string[] {
  const parts: string[] = [];
  if (s.subjects.length === 1) parts.push(s.subjects[0]);
  else if (s.subjects.length > 1) parts.push(s.subjects.length <= 3 ? s.subjects.join(' + ') : `${s.subjects.length} subjects`);
  if (s.folders.length === 1) parts.push(s.folders[0] === NO_FOLDER ? 'No folder' : (folderNames.get(s.folders[0]) ?? 'Folder'));
  else if (s.folders.length > 1) parts.push(`${s.folders.length} folders`);
  if (s.preset !== 'all') parts.push(dateLabel(s));
  if (s.query.trim()) parts.push(`“${s.query.trim().slice(0, 18)}”`);
  if (s.sort !== 'new') parts.push(SCOPE_SORTS.find(x => x.v === s.sort)?.long ?? '');
  return parts.filter(Boolean);
}

/**
 * The scope in words for a practice quiz name: ALWAYS a subject word and a date word ("All subjects · All time"), then
 * folder, search, sort and "N picked" when they apply. Order = most important first, so a long name loses the tail first.
 */
export function practiceScopeWords(s: ProgressScope, folderNames: ReadonlyMap<string, string> = new Map(), pickedCount = 0): string[] {
  const words: string[] = [];
  words.push(s.subjects.length === 0 ? 'All subjects' : s.subjects.length <= 3 ? s.subjects.join(' + ') : `${s.subjects.length} subjects`);
  words.push(dateLabel(s));
  if (s.sort !== 'new') words.push(SCOPE_SORTS.find(x => x.v === s.sort)?.long ?? '');
  if (s.folders.length === 1) words.push(s.folders[0] === NO_FOLDER ? 'No folder' : (folderNames.get(s.folders[0]) ?? 'Folder'));
  else if (s.folders.length > 1) words.push(`${s.folders.length} folders`);
  if (s.query.trim()) words.push(`“${s.query.trim().slice(0, 18)}”`);
  if (pickedCount > 0) words.push(`${pickedCount} picked`);
  return words.filter(Boolean);
}

/** The scope the home-screen Subject widget opens: just this one subject, everything else default. */
export function scopeForSubject(subject: string): ProgressScope {
  return { ...DEFAULT_SCOPE, subjects: subject.trim() ? [subject.trim()] : [] };
}

/** Finds the subject a widget row name stands for (the widget sends the name it was drawn with). Case/space-insensitive. */
export function matchSubjectName(name: string | null | undefined, history: readonly Pick<QuizResult, 'subject'>[]): string | null {
  const want = (name || '').trim().toLowerCase();
  if (!want) return null;
  const seen = new Set<string>();
  for (const r of history) {
    const sub = (r.subject || '').trim();
    if (!sub || seen.has(sub)) continue;
    seen.add(sub);
    if (sub.toLowerCase() === want) return sub;
  }
  return null;
}

/* ───────── tiny persisted store ───────── */

export const SCOPE_KEY = 'qmp_pref_progress_scope_v2';
const LEGACY_SUBJECT_KEY = 'qmp_pref_profile_subject';

function readInitial(): ProgressScope {
  try {
    const raw = localStorage.getItem(SCOPE_KEY);
    if (raw !== null) return normalizeScope(JSON.parse(raw));
    // first run of this version: carry the old single-subject filter over
    const legacy = localStorage.getItem(LEGACY_SUBJECT_KEY);
    if (legacy !== null) {
      let v: unknown = legacy;
      try { v = JSON.parse(legacy); } catch { /* plain string */ }
      if (typeof v === 'string' && v && v !== 'all') return scopeForSubject(v);
    }
  } catch { /* storage unavailable */ }
  return DEFAULT_SCOPE;
}

let current: ProgressScope | null = null;
const listeners = new Set<() => void>();
const get = (): ProgressScope => (current ??= readInitial());

export const getProgressScope = get;

export function setProgressScope(next: ProgressScope | ((prev: ProgressScope) => ProgressScope)): void {
  const value = normalizeScope(typeof next === 'function' ? next(get()) : next);
  if (JSON.stringify(value) === JSON.stringify(get())) return;
  current = value;
  try { localStorage.setItem(SCOPE_KEY, JSON.stringify(value)); } catch { /* storage full */ }
  listeners.forEach(l => { try { l(); } catch { /* a listener never blocks the others */ } });
}

/** Test helper: forget the in-memory copy so the next read goes to storage again. */
export function resetProgressScopeStore(): void { current = null; listeners.forEach(l => l()); }

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useProgressScope(): [ProgressScope, typeof setProgressScope] {
  const value = useSyncExternalStore(subscribe, get, get);
  return [value, setProgressScope];
}

/** YYYY-MM-DD of a timestamp in local time (used by tests and the date inputs). */
export const dayString = (t: number): string => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

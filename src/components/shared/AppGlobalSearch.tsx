import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, X, ArrowRight, SlidersHorizontal, FileQuestion, BookOpen,
  Bookmark, AlertTriangle, FolderOpen, Compass, Sparkles,
} from 'lucide-react';
import Overlay, { OverlayBody, OverlayHeader } from '../ui/Overlay';
import type { QuizResult, Screen } from '../../types/quiz';
import { SETTINGS, SECTION_META, highlightParts, type SectionId } from '../profile/settings/settingsSearch';
import { getBookmarkStore } from '../../utils/bookmarkStore';
import { loadMistakeStore } from '../../utils/globalMistakes';
import { loadFileTree, getAllFiles, countFiles, countQuestions, type FileNode } from '../../utils/fileTree';
import { formatDateShort } from '../../utils/dateFormat';

type Scope = 'all' | 'quizzes' | 'questions' | 'library' | 'bookmarks' | 'mistakes' | 'settings';

interface Props {
  open: boolean;
  onClose: () => void;
  history: QuizResult[];
  rationaleCache?: Record<string, string>;
  onOpenSetting: (id: string, section: SectionId, query: string) => void;
  onOpenQuizResult: (result: QuizResult, query: string) => void;
  onNavigateScreen: (screen: Screen, query: string, target?: 'calendar' | 'daily-today' | 'widgets') => void;
}

function norm(s: string): string {
  return (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

function tokenize(q: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of norm(q).split(' ')) {
    if (w && !seen.has(w)) {
      seen.add(w);
      out.push(w);
      if (out.length >= 6) break;
    }
  }
  return out;
}

function HighlightYellow({ text, query }: { text: string; query: string }) {
  const safe = String(text ?? '');
  if (!query.trim()) return <>{safe}</>;
  const parts = highlightParts(safe, query);
  return (
    <>
      {parts.map((p, i) =>
        p.match ? <mark key={i} className="rj-search-hit">{p.text}</mark> : <span key={i}>{p.text}</span>,
      )}
    </>
  );
}

function makeSnippet(text: string, tokens: string[]): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  let at = -1;
  for (const t of tokens) {
    const idx = low.indexOf(t);
    if (idx >= 0 && (at < 0 || idx < at)) at = idx;
  }
  if (at < 0) return clean.slice(0, 120) + (clean.length > 120 ? '…' : '');
  const start = Math.max(0, at - 36);
  const end = Math.min(clean.length, at + 90);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

interface QuickDestination {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  keywords: string[];
  screen: Screen;
  target?: 'calendar' | 'daily-today' | 'widgets';
}

const QUICK_DESTINATIONS: QuickDestination[] = [
  { id: 'calendar', title: 'Progress Calendar & Daily Quiz Log', subtitle: 'Day-by-day calendar heatmap and session breakdown', icon: '📅', keywords: ['calendar', 'daily', 'log', 'heatmap', 'stats', 'today'], screen: 'stats', target: 'calendar' },
  { id: 'shelf', title: 'Progress & Goals Shelf', subtitle: 'Today, Yesterday, 1 week, 30 days & Custom progress with Graph', icon: '📊', keywords: ['progress', 'goals', 'shelf', 'graph', 'chart', 'range'], screen: 'dashboard' },
  { id: 'flashcards', title: 'Flashcards & Spaced Review', subtitle: 'Swipe flashcards across missed and bookmarked topics', icon: '🃏', keywords: ['flashcard', 'srs', 'memory', 'card', 'spaced'], screen: 'flashcards' },
  { id: 'create', title: 'Create New Quiz', subtitle: 'Build from text, PDF, photo, JSON or template', icon: '✨', keywords: ['create', 'new quiz', 'generate', 'upload', 'pdf', 'photo'], screen: 'setup' },
  { id: 'widgets', title: 'Android Widgets Studio', subtitle: 'Customize widget themes, user photo, subject logos & pins', icon: '📱', keywords: ['widget', 'home screen', 'pin', 'shortcut', 'theme'], screen: 'settings', target: 'widgets' },
];

const QUICK_CHIPS = ['Skin', 'Daily goal', 'NORCET', 'Calendar', 'Graph', 'Backup', 'Widgets', 'Dark mode'];

export default function AppGlobalSearch({
  open,
  onClose,
  history,
  rationaleCache = {},
  onOpenSetting,
  onOpenQuizResult,
  onNavigateScreen,
}: Props) {
  const [rawQuery, setRawQuery] = useState('');
  const query = useDeferredValue(rawQuery);
  const [scope, setScope] = useState<Scope>('all');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setScope('all');
    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [open]);

  const tokens = useMemo(() => tokenize(query), [query]);

  // Snapshot local stores once when opened
  const libraryFiles = useMemo<Array<{ node: FileNode; path: string }>>(() => {
    if (!open) return [];
    try {
      const root = loadFileTree();
      const files = getAllFiles(root);
      const out: Array<{ node: FileNode; path: string }> = [];
      const walk = (n: FileNode, prefix: string[]) => {
        if (n.type === 'folder') {
          const next = n.id === 'root' ? prefix : [...prefix, n.name];
          if (n.id !== 'root') out.push({ node: n, path: next.join(' › ') });
          n.children?.forEach(c => walk(c, next));
        } else {
          out.push({ node: n, path: [...prefix, n.name].join(' › ') });
        }
      };
      walk(root, []);
      if (out.length === 0) files.forEach(f => out.push({ node: f, path: f.name }));
      return out;
    } catch {
      return [];
    }
  }, [open]);

  const bookmarks = useMemo(() => {
    if (!open) return [];
    try {
      const store = getBookmarkStore();
      return store.folders.flatMap(f =>
        f.questions.map((q, idx) => ({ folder: f, q, key: `${f.id}-${idx}` })),
      );
    } catch {
      return [];
    }
  }, [open]);

  const mistakes = useMemo(() => {
    if (!open) return [];
    try {
      return loadMistakeStore().entries || [];
    } catch {
      return [];
    }
  }, [open]);

  const destinationHits = useMemo(() => {
    if (!tokens.length) return [];
    return QUICK_DESTINATIONS.filter(d => {
      const hay = norm(`${d.title} ${d.subtitle} ${d.keywords.join(' ')}`);
      return tokens.every(t => hay.includes(t));
    });
  }, [tokens]);

  const settingHits = useMemo(() => {
    if (!tokens.length) return [];
    return SETTINGS.filter(s => {
      const sec = SECTION_META[s.section];
      const hay = norm(`${s.title} ${s.hint} ${(s.keywords || []).join(' ')} ${sec?.title || ''}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 14);
  }, [tokens]);

  const quizHits = useMemo(() => {
    if (!tokens.length) return [];
    return history.filter(r => {
      const hay = norm(`${r.quizTitle || ''} ${r.subject || ''} ${r.difficulty || ''} ${formatDateShort(r.timestamp)}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 20);
  }, [tokens, history]);

  const questionHits = useMemo(() => {
    if (!tokens.length) return [];
    const out: Array<{ result: QuizResult; qIdx: number; question: string; snippet: string }> = [];
    for (const r of history) {
      if (!r.quizData?.length) continue;
      for (let i = 0; i < r.quizData.length; i++) {
        const q = r.quizData[i];
        const aiExp = rationaleCache[q.question] || '';
        const text = `${q.question} ${(q.options || []).join(' ')} ${q.rationale || ''} ${q.passage || ''} ${q.questionType || ''} ${aiExp}`;
        if (tokens.every(t => norm(text).includes(t))) {
          out.push({
            result: r,
            qIdx: i,
            question: q.question,
            snippet: makeSnippet(`${q.question} ${q.rationale || ''} ${aiExp}`, tokens),
          });
          if (out.length >= 25) return out;
        }
      }
    }
    return out;
  }, [tokens, history, rationaleCache]);

  const libraryHits = useMemo(() => {
    if (!tokens.length) return [];
    return libraryFiles.filter(({ node, path }) => {
      const qNames = (node.questions || []).slice(0, 20).map(q => q.question).join(' ');
      const hay = norm(`${node.name} ${path} ${node.description || ''} ${(node.tags || []).join(' ')} ${qNames}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 18);
  }, [tokens, libraryFiles]);

  const bookmarkHits = useMemo(() => {
    if (!tokens.length) return [];
    return bookmarks.filter(({ folder, q }) => {
      const hay = norm(`${folder.name} ${folder.subject} ${q.question} ${q.subject || ''} ${q.questionType || ''}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 16);
  }, [tokens, bookmarks]);

  const mistakeHits = useMemo(() => {
    if (!tokens.length) return [];
    return mistakes.filter(m => {
      const hay = norm(`${m.question} ${m.subject || ''} ${m.quizTitle || ''} ${m.rationale || ''}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 16);
  }, [tokens, mistakes]);

  const totalCount =
    destinationHits.length +
    quizHits.length +
    questionHits.length +
    libraryHits.length +
    bookmarkHits.length +
    mistakeHits.length +
    settingHits.length;

  const counts: Record<Scope, number> = {
    all: totalCount,
    quizzes: quizHits.length,
    questions: questionHits.length,
    library: libraryHits.length,
    bookmarks: bookmarkHits.length,
    mistakes: mistakeHits.length,
    settings: settingHits.length + destinationHits.length,
  };

  const visibleCount = counts[scope];

  return (
    <Overlay open={open} onClose={onClose} kind="sheet" layer="sheet" hideClose label="Global App Search">
      <OverlayHeader
        title="Search Entire App"
        subtitle="Quizzes, questions, library, bookmarks, mistakes & settings"
        icon={<Search className="w-4 h-4" />}
        onClose={onClose}
      />
      <OverlayBody className="space-y-3">
        {/* Search Input */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none" />
          <input
            ref={inputRef}
            type="search"
            value={rawQuery}
            onChange={e => setRawQuery(e.target.value)}
            placeholder="Type any word — topic, quiz, question, skin, goal, setting…"
            aria-label="Search entire app"
            autoComplete="off"
            spellCheck={false}
            className="w-full h-11 pl-10 pr-10 rounded-2xl bg-background border border-border focus:border-primary/60 focus:ring-2 focus:ring-primary/20 text-sm text-foreground placeholder:text-foreground/35 outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {rawQuery && (
            <button
              type="button"
              onClick={() => { setRawQuery(''); inputRef.current?.focus(); }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-foreground/45 hover:text-foreground hover:bg-foreground/10"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Quick suggestions when empty */}
        {!tokens.length && (
          <div className="space-y-3 py-2">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_CHIPS.map(chip => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setRawQuery(chip)}
                  className="px-3 py-1 rounded-full border border-border bg-card text-xs font-bold text-foreground/75 hover:border-primary/40 hover:text-primary active:scale-95 transition"
                >
                  {chip}
                </button>
              ))}
            </div>
            <div className="rounded-2xl border border-border/60 bg-muted/20 p-4 text-center space-y-1">
              <Sparkles className="w-6 h-6 text-primary/70 mx-auto" />
              <p className="text-xs font-bold text-foreground">Instant Search &amp; Auto-Highlight</p>
              <p className="text-[11px] text-foreground/55">
                Matched words are highlighted in yellow and tapping any result scrolls straight to its section.
              </p>
            </div>
          </div>
        )}

        {/* Scope Category Filter Pills */}
        {tokens.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {([
              ['all', 'All'],
              ['quizzes', 'Quizzes'],
              ['questions', 'Questions'],
              ['library', 'Library'],
              ['bookmarks', 'Saved'],
              ['mistakes', 'Mistakes'],
              ['settings', 'Settings'],
            ] as const).map(([id, label]) => {
              const active = scope === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScope(id)}
                  className={`shrink-0 px-3 py-1 rounded-full text-[11px] font-bold border transition-all inline-flex items-center gap-1 ${
                    active
                      ? 'bg-foreground text-background border-foreground shadow-sm'
                      : 'bg-card border-border text-foreground/65 hover:text-foreground'
                  }`}
                >
                  <span>{label}</span>
                  <span className={`text-[10px] font-mono ${active ? 'opacity-80' : 'opacity-55'}`}>{counts[id]}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Results */}
        {tokens.length > 0 && (
          <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-0.5">
            {visibleCount === 0 ? (
              <div className="rounded-2xl border border-border/60 bg-muted/20 p-6 text-center space-y-2">
                <p className="text-sm font-bold text-foreground">No matches for &ldquo;{query.trim()}&rdquo;</p>
                <p className="text-[11px] text-foreground/50">Try another keyword like &ldquo;skin&rdquo;, &ldquo;ECG&rdquo;, &ldquo;backup&rdquo;, or switch tabs above.</p>
              </div>
            ) : (
              <>
                {/* Quick Navigation Matches */}
                {(scope === 'all' || scope === 'settings') && destinationHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <Compass className="w-3 h-3 text-primary" /> App Sections ({destinationHits.length})
                    </p>
                    {destinationHits.map(d => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => { onNavigateScreen(d.screen, query.trim(), d.target); onClose(); }}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-primary/40 text-left transition-all"
                      >
                        <span className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-lg shrink-0">{d.icon}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground truncate"><HighlightYellow text={d.title} query={query} /></p>
                          <p className="text-[11px] text-foreground/55 truncate"><HighlightYellow text={d.subtitle} query={query} /></p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Settings Matches */}
                {(scope === 'all' || scope === 'settings') && settingHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3 h-3 text-primary" /> Settings ({settingHits.length})
                    </p>
                    {settingHits.map(s => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => { onOpenSetting(s.id, s.section, query.trim()); onClose(); }}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-primary/40 text-left transition-all"
                      >
                        <span className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                          <SlidersHorizontal className="w-4 h-4" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground truncate"><HighlightYellow text={s.title} query={query} /></p>
                          <p className="text-[11px] text-foreground/55 truncate"><HighlightYellow text={s.hint} query={query} /></p>
                          <span className="text-[9px] font-bold text-primary">Settings › {SECTION_META[s.section]?.title}</span>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Quiz Result Matches */}
                {(scope === 'all' || scope === 'quizzes') && quizHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <BookOpen className="w-3 h-3 text-emerald-500" /> Quizzes &amp; Attempts ({quizHits.length})
                    </p>
                    {quizHits.map(r => (
                      <button
                        key={r.id || r.timestamp}
                        type="button"
                        onClick={() => { onOpenQuizResult(r, query.trim()); onClose(); }}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-emerald-500/40 text-left transition-all"
                      >
                        <span className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-xs font-black text-emerald-500 shrink-0 tabular-nums">
                          {Math.round(r.percentage)}%
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground truncate"><HighlightYellow text={r.quizTitle || 'Untitled Quiz'} query={query} /></p>
                          <p className="text-[10px] text-foreground/55 truncate">
                            <HighlightYellow text={r.subject || 'General'} query={query} /> · {r.totalQuestions} Qs · {formatDateShort(r.timestamp)}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Question & Rationale Matches */}
                {(scope === 'all' || scope === 'questions') && questionHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <FileQuestion className="w-3 h-3 text-amber-500" /> Questions &amp; Rationales ({questionHits.length})
                    </p>
                    {questionHits.map(h => (
                      <button
                        key={`${h.result.id || h.result.timestamp}-${h.qIdx}`}
                        type="button"
                        onClick={() => { onOpenQuizResult(h.result, query.trim()); onClose(); }}
                        className="w-full flex items-start gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-amber-500/40 text-left transition-all"
                      >
                        <span className="px-2 py-1 rounded-lg bg-amber-500/12 border border-amber-500/25 text-[10px] font-black text-amber-600 dark:text-amber-300 shrink-0">
                          Q{h.qIdx + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground line-clamp-2"><HighlightYellow text={h.snippet} query={query} /></p>
                          <p className="text-[10px] text-foreground/50 mt-0.5 truncate">
                            {h.result.quizTitle || 'Quiz'} · {h.result.subject || 'General'}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0 mt-1" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Library Folders & Saved Quizzes */}
                {(scope === 'all' || scope === 'library') && libraryHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <FolderOpen className="w-3 h-3 text-indigo-500" /> Library ({libraryHits.length})
                    </p>
                    {libraryHits.map(({ node, path }) => (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => { onNavigateScreen('library', query.trim()); onClose(); }}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-indigo-500/40 text-left transition-all"
                      >
                        <span className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-base shrink-0">{node.icon || (node.type === 'folder' ? '📁' : '📄')}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground truncate"><HighlightYellow text={node.name} query={query} /></p>
                          <p className="text-[10px] text-foreground/55 truncate">
                            <HighlightYellow text={path} query={query} /> · {node.type === 'folder' ? `${countFiles(node)} files` : `${countQuestions(node)} Qs`}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Bookmarked Questions */}
                {(scope === 'all' || scope === 'bookmarks') && bookmarkHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <Bookmark className="w-3 h-3 text-sky-500" /> Bookmarks ({bookmarkHits.length})
                    </p>
                    {bookmarkHits.map(({ folder, q, key }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => { onNavigateScreen('library', query.trim()); onClose(); }}
                        className="w-full flex items-start gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-sky-500/40 text-left transition-all"
                      >
                        <span className="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-500 shrink-0">
                          <Bookmark className="w-4 h-4" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground line-clamp-2"><HighlightYellow text={q.question} query={query} /></p>
                          <p className="text-[10px] text-foreground/55 truncate mt-0.5">{folder.name} · {folder.subject}</p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0 mt-1" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Mistakes */}
                {(scope === 'all' || scope === 'mistakes') && mistakeHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <AlertTriangle className="w-3 h-3 text-rose-500" /> Mistakes ({mistakeHits.length})
                    </p>
                    {mistakeHits.map((m, idx) => (
                      <button
                        key={`${m.question.slice(0, 24)}-${idx}`}
                        type="button"
                        onClick={() => { onNavigateScreen('library', query.trim()); onClose(); }}
                        className="w-full flex items-start gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-rose-500/40 text-left transition-all"
                      >
                        <span className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500 shrink-0">
                          <AlertTriangle className="w-4 h-4" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-foreground line-clamp-2"><HighlightYellow text={m.question} query={query} /></p>
                          <p className="text-[10px] text-foreground/55 truncate mt-0.5">{m.subject || 'General'} · {m.quizTitle || 'Mistake Bank'}</p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0 mt-1" />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </OverlayBody>
    </Overlay>
  );
}

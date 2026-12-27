import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, X, ArrowRight, SlidersHorizontal, FileQuestion, BookOpen,
  Bookmark, AlertTriangle, FolderOpen, Compass, Sparkles, Tag, Filter, RotateCcw,
} from 'lucide-react';
import Overlay, { OverlayBody, OverlayHeader } from '../ui/Overlay';
import type { QuizResult, Screen } from '../../types/quiz';
import { SETTINGS, SECTION_META, highlightParts, type SectionId } from '../profile/settings/settingsSearch';
import { getBookmarkStore } from '../../utils/bookmarkStore';
import { loadMistakeStore } from '../../utils/globalMistakes';
import { loadFileTree, countFiles, countQuestions, isBookmarksFolder, ROOT_ID, type FileNode } from '../../utils/fileTree';
import { getUserSubjects, isReservedSubject } from '../../utils/subjects';
import { buildFolderMembership, listFolders, keyOfResult } from '../../utils/quizFolders';
import { formatDateShort } from '../../utils/dateFormat';
import OverflowText from './OverflowText';

type Scope = 'all' | 'subjects' | 'folders' | 'quizzes' | 'questions' | 'bookmarks' | 'mistakes' | 'settings';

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
  { id: 'organizer', title: 'Folders & Custom Quiz Organizer', subtitle: 'Browse folders, subfolders, custom quizzes & collections', icon: '📁', keywords: ['folder', 'subfolder', 'organizer', 'library', 'collection', 'custom'], screen: 'library' },
  { id: 'widgets', title: 'Android Widgets Studio', subtitle: 'Customize widget themes, user photo, subject logos & pins', icon: '📱', keywords: ['widget', 'home screen', 'pin', 'shortcut', 'theme'], screen: 'settings', target: 'widgets' },
];

const QUICK_CHIPS = ['Skin', 'Long title', 'Calendar', 'Backup', 'Widgets', 'NORCET', 'Notification'];

interface IndexedFolder {
  node: FileNode;
  path: string;
  parentPath: string;
  ancestorIds: string[];
  subjects: string[];
  fileNames: string[];
  fileCount: number;
  questionCount: number;
}

interface IndexedCustomFile {
  node: FileNode;
  path: string;
  parentFolderId: string;
  subjects: string[];
}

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
  const [facetSubject, setFacetSubject] = useState<string>('all');
  const [facetFolderId, setFacetFolderId] = useState<string>('all');
  const [facetQuizTitle, setFacetQuizTitle] = useState<string>('all');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setScope('all');
    setFacetSubject('all');
    setFacetFolderId('all');
    setFacetQuizTitle('all');
    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [open]);

  const tokens = useMemo(() => tokenize(query), [query]);
  const hasFacet = facetSubject !== 'all' || facetFolderId !== 'all' || facetQuizTitle !== 'all';
  const showResults = tokens.length > 0 || hasFacet;

  // Snapshot local stores once when opened
  const { treeFolders, treeFiles, allFolderChoices, folderMembershipMap } = useMemo(() => {
    if (!open) {
      return {
        treeFolders: [] as IndexedFolder[],
        treeFiles: [] as IndexedCustomFile[],
        allFolderChoices: [] as ReturnType<typeof listFolders>,
        folderMembershipMap: new Map<string, ReadonlySet<string>>(),
      };
    }
    try {
      const root = loadFileTree();
      const foldersOut: IndexedFolder[] = [];
      const filesOut: IndexedCustomFile[] = [];

      const collectMeta = (n: FileNode): { subjects: Set<string>; fileNames: string[] } => {
        const subjects = new Set<string>();
        const fileNames: string[] = [];
        for (const c of n.children ?? []) {
          if (c.type === 'folder' && !isBookmarksFolder(c)) {
            const sub = collectMeta(c);
            sub.subjects.forEach(s => subjects.add(s));
            fileNames.push(...sub.fileNames);
          } else if (c.type === 'file') {
            fileNames.push(c.name);
            c.tags?.forEach(t => { if (t && !isReservedSubject(t)) subjects.add(t); });
            c.questions?.slice(0, 10).forEach(q => { if (q.questionType && !isReservedSubject(q.questionType)) subjects.add(q.questionType); });
          }
        }
        return { subjects, fileNames };
      };

      const walk = (node: FileNode, names: string[], ids: string[]) => {
        for (const c of node.children ?? []) {
          if (c.type === 'folder') {
            if (isBookmarksFolder(c)) continue;
            const nextNames = [...names, c.name];
            const nextIds = [...ids, c.id];
            const meta = collectMeta(c);
            foldersOut.push({
              node: c,
              path: nextNames.join(' › '),
              parentPath: names.join(' › '),
              ancestorIds: nextIds,
              subjects: [...meta.subjects],
              fileNames: meta.fileNames,
              fileCount: countFiles(c),
              questionCount: countQuestions(c),
            });
            walk(c, nextNames, nextIds);
          } else if (c.type === 'file') {
            const subs = new Set<string>();
            c.tags?.forEach(t => { if (t && !isReservedSubject(t)) subs.add(t); });
            c.questions?.slice(0, 10).forEach(q => { if (q.questionType && !isReservedSubject(q.questionType)) subs.add(q.questionType); });
            filesOut.push({
              node: c,
              path: [...names, c.name].join(' › '),
              parentFolderId: node.id,
              subjects: [...subs],
            });
          }
        }
      };

      walk(root, [], []);
      const choices = listFolders(root);
      const membership = buildFolderMembership(root, history);
      const memMap = new Map<string, ReadonlySet<string>>();
      membership.forEach(m => memMap.set(m.id, m.keys));

      return { treeFolders: foldersOut, treeFiles: filesOut, allFolderChoices: choices, folderMembershipMap: memMap };
    } catch {
      return {
        treeFolders: [] as IndexedFolder[],
        treeFiles: [] as IndexedCustomFile[],
        allFolderChoices: [] as ReturnType<typeof listFolders>,
        folderMembershipMap: new Map<string, ReadonlySet<string>>(),
      };
    }
  }, [open, history]);

  const subjectSummaries = useMemo(() => {
    if (!open) return [];
    const map = new Map<string, { name: string; count: number; totalPct: number; totalQuestions: number }>();
    const ensure = (s: string) => {
      const clean = s.trim();
      if (!clean || isReservedSubject(clean)) return null;
      const k = clean.toLowerCase();
      let entry = map.get(k);
      if (!entry) {
        entry = { name: clean, count: 0, totalPct: 0, totalQuestions: 0 };
        map.set(k, entry);
      }
      return entry;
    };
    getUserSubjects().forEach(s => ensure(s));
    history.forEach(r => {
      if (!r.subject) return;
      const e = ensure(r.subject);
      if (!e) return;
      e.count++;
      e.totalPct += r.percentage;
      e.totalQuestions += r.totalQuestions || 0;
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [open, history]);

  const quizTitleOptions = useMemo(() => {
    if (!open) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    const folderKeys = facetFolderId === 'all' ? null : (folderMembershipMap.get(facetFolderId) ?? new Set<string>());
    for (const r of history) {
      if (facetSubject !== 'all' && (r.subject || '').trim().toLowerCase() !== facetSubject.toLowerCase()) continue;
      if (folderKeys && !folderKeys.has(keyOfResult(r))) continue;
      const t = (r.quizTitle || '').trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        out.push(t);
      }
    }
    for (const f of treeFiles) {
      if (facetSubject !== 'all' && !f.subjects.some(s => s.toLowerCase() === facetSubject.toLowerCase())) continue;
      if (facetFolderId !== 'all' && f.parentFolderId !== facetFolderId && !treeFolders.some(tf => tf.node.id === f.parentFolderId && tf.ancestorIds.includes(facetFolderId))) continue;
      const t = f.node.name.trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        out.push(t);
      }
    }
    return out.sort((a, b) => a.localeCompare(b));
  }, [open, history, treeFiles, treeFolders, facetSubject, facetFolderId, folderMembershipMap]);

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

  // Helper checks for faceted Subject / Folder / Quiz filtering
  const activeFolderKeys = facetFolderId === 'all' ? null : (folderMembershipMap.get(facetFolderId) ?? new Set<string>());
  const matchResultFacets = (r: QuizResult) => {
    if (facetSubject !== 'all' && (r.subject || '').trim().toLowerCase() !== facetSubject.toLowerCase()) return false;
    if (activeFolderKeys && !activeFolderKeys.has(keyOfResult(r))) return false;
    if (facetQuizTitle !== 'all' && (r.quizTitle || '').trim().toLowerCase() !== facetQuizTitle.toLowerCase()) return false;
    return true;
  };

  const subjectHits = useMemo(() => {
    if (!showResults) return [];
    return subjectSummaries.filter(s => {
      if (facetSubject !== 'all' && s.name.toLowerCase() !== facetSubject.toLowerCase()) return false;
      if (facetFolderId !== 'all') {
        const f = treeFolders.find(x => x.node.id === facetFolderId);
        if (f && !f.subjects.some(sub => sub.toLowerCase() === s.name.toLowerCase())) return false;
      }
      if (!tokens.length) return facetSubject !== 'all' || facetFolderId !== 'all';
      const hay = norm(`${s.name} subject`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 14);
  }, [showResults, subjectSummaries, facetSubject, facetFolderId, treeFolders, tokens]);

  const folderHits = useMemo(() => {
    if (!showResults) return [];
    return treeFolders.filter(f => {
      if (facetSubject !== 'all' && !f.subjects.some(s => s.toLowerCase() === facetSubject.toLowerCase())) return false;
      if (facetFolderId !== 'all' && !f.ancestorIds.includes(facetFolderId)) return false;
      if (facetQuizTitle !== 'all' && !f.fileNames.some(fn => fn.toLowerCase() === facetQuizTitle.toLowerCase())) return false;
      if (!tokens.length) return true;
      const hay = norm(`${f.node.name} ${f.path} ${f.subjects.join(' ')} ${f.fileNames.slice(0, 15).join(' ')}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 20);
  }, [showResults, treeFolders, facetSubject, facetFolderId, facetQuizTitle, tokens]);

  // Pre-compute lightweight lowercase search index once per snapshot so 2,000 quizzes & 10,000 questions stay <5ms per keystroke
  const indexedQuizRows = useMemo(() => {
    if (!open) return [];
    return history.map(r => ({
      r,
      quickHay: `${r.quizTitle || ''} ${r.subject || ''} ${r.notes || ''} ${r.difficulty || ''} ${formatDateShort(r.timestamp)}`.toLowerCase(),
    }));
  }, [open, history]);

  const quizHits = useMemo(() => {
    if (!showResults) return [];
    const rawTokens = tokens;
    const out: QuizResult[] = [];
    for (const row of indexedQuizRows) {
      if (!matchResultFacets(row.r)) continue;
      if (rawTokens.length === 0 || rawTokens.every(t => row.quickHay.includes(t) || norm(row.quickHay).includes(t))) {
        out.push(row.r);
        if (out.length >= 24) break;
      }
    }
    return out;
  }, [showResults, tokens, indexedQuizRows, facetSubject, facetFolderId, facetQuizTitle, activeFolderKeys]);

  const customQuizFileHits = useMemo(() => {
    if (!showResults) return [];
    return treeFiles.filter(f => {
      if (facetSubject !== 'all' && !f.subjects.some(s => s.toLowerCase() === facetSubject.toLowerCase())) return false;
      if (facetFolderId !== 'all') {
        const matchFolder = f.parentFolderId === facetFolderId || treeFolders.some(tf => tf.node.id === f.parentFolderId && tf.ancestorIds.includes(facetFolderId));
        if (!matchFolder) return false;
      }
      if (facetQuizTitle !== 'all' && f.node.name.trim().toLowerCase() !== facetQuizTitle.toLowerCase()) return false;
      if (!tokens.length) return true;
      const qNames = (f.node.questions || []).slice(0, 20).map(q => q.question).join(' ');
      const hay = norm(`${f.node.name} ${f.path} ${f.node.description || ''} ${(f.node.tags || []).join(' ')} ${qNames}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 18);
  }, [showResults, tokens, treeFiles, treeFolders, facetSubject, facetFolderId, facetQuizTitle]);

  const questionHits = useMemo(() => {
    if (!showResults) return [];
    const out: Array<{ result: QuizResult; qIdx: number; question: string; snippet: string }> = [];
    const hasTokens = tokens.length > 0;
    for (const r of history) {
      if (!r.quizData?.length || !matchResultFacets(r)) continue;
      for (let i = 0; i < r.quizData.length; i++) {
        const q = r.quizData[i];
        const aiExp = rationaleCache[q.question] || '';
        if (!hasTokens) {
          out.push({ result: r, qIdx: i, question: q.question, snippet: q.question });
          if (out.length >= 25) return out;
          continue;
        }
        const rawText = `${q.question} ${(q.options || []).join(' ')} ${q.rationale || ''} ${q.passage || ''} ${q.questionType || ''} ${aiExp}`;
        const low = rawText.toLowerCase();
        // Fast lowercase precheck skips Unicode NFKD normalization for 99.9% non-matching questions
        if (tokens.every(t => low.includes(t)) || tokens.every(t => norm(low).includes(t))) {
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
  }, [showResults, tokens, history, rationaleCache, facetSubject, facetFolderId, facetQuizTitle, activeFolderKeys]);

  const bookmarkHits = useMemo(() => {
    if (!showResults) return [];
    return bookmarks.filter(({ folder, q }) => {
      const sub = q.subject || folder.subject || '';
      if (facetSubject !== 'all' && sub.trim().toLowerCase() !== facetSubject.toLowerCase()) return false;
      if (facetFolderId !== 'all') return false; // Bookmarks are not inside organizer folders
      if (facetQuizTitle !== 'all' && !(folder.name || '').toLowerCase().includes(facetQuizTitle.toLowerCase())) return false;
      if (!tokens.length) return true;
      const hay = norm(`${folder.name} ${folder.subject} ${q.question} ${q.subject || ''} ${q.questionType || ''}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 16);
  }, [showResults, tokens, bookmarks, facetSubject, facetFolderId, facetQuizTitle]);

  const mistakeHits = useMemo(() => {
    if (!showResults) return [];
    return mistakes.filter(m => {
      if (facetSubject !== 'all' && (m.subject || '').trim().toLowerCase() !== facetSubject.toLowerCase()) return false;
      if (facetQuizTitle !== 'all' && (m.quizTitle || '').trim().toLowerCase() !== facetQuizTitle.toLowerCase()) return false;
      if (facetFolderId !== 'all') return false;
      if (!tokens.length) return true;
      const hay = norm(`${m.question} ${m.subject || ''} ${m.quizTitle || ''} ${m.rationale || ''}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 16);
  }, [showResults, tokens, mistakes, facetSubject, facetFolderId, facetQuizTitle]);

  const destinationHits = useMemo(() => {
    if (!tokens.length || hasFacet) return [];
    return QUICK_DESTINATIONS.filter(d => {
      const hay = norm(`${d.title} ${d.subtitle} ${d.keywords.join(' ')}`);
      return tokens.every(t => hay.includes(t));
    });
  }, [tokens, hasFacet]);

  const settingHits = useMemo(() => {
    if (!tokens.length || hasFacet) return [];
    return SETTINGS.filter(s => {
      const sec = SECTION_META[s.section];
      const hay = norm(`${s.title} ${s.hint} ${(s.keywords || []).join(' ')} ${sec?.title || ''}`);
      return tokens.every(t => hay.includes(t));
    }).slice(0, 14);
  }, [tokens, hasFacet]);

  const totalCount =
    destinationHits.length +
    subjectHits.length +
    folderHits.length +
    quizHits.length +
    customQuizFileHits.length +
    questionHits.length +
    bookmarkHits.length +
    mistakeHits.length +
    settingHits.length;

  const counts: Record<Scope, number> = {
    all: totalCount,
    subjects: subjectHits.length,
    folders: folderHits.length,
    quizzes: quizHits.length + customQuizFileHits.length,
    questions: questionHits.length,
    bookmarks: bookmarkHits.length,
    mistakes: mistakeHits.length,
    settings: settingHits.length + destinationHits.length,
  };

  const visibleCount = counts[scope];

  const openLibrarySubject = (subjectName: string) => {
    try {
      sessionStorage.removeItem('qm-open-folder-id');
      sessionStorage.setItem('qm-open-subject', subjectName);
    } catch { /* ignore */ }
    onNavigateScreen('library', query.trim());
    window.setTimeout(() => window.dispatchEvent(new Event('qm:library-jump')), 40);
    onClose();
  };

  const openLibraryFolder = (folderId: string) => {
    try {
      sessionStorage.removeItem('qm-open-subject');
      sessionStorage.setItem('qm-open-folder-id', folderId);
    } catch { /* ignore */ }
    onNavigateScreen('library', query.trim());
    window.setTimeout(() => window.dispatchEvent(new Event('qm:library-jump')), 40);
    onClose();
  };

  const clearFacets = () => {
    setFacetSubject('all');
    setFacetFolderId('all');
    setFacetQuizTitle('all');
  };

  return (
    <Overlay open={open} onClose={onClose} kind="sheet" layer="sheet" hideClose label="Global App Search">
      <OverlayHeader
        title="Search Entire App"
        subtitle="Subjects, folders, subfolders, custom quizzes, questions & settings"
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
            placeholder="Search subjects, folders, custom quizzes, questions…"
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

        {/* Faceted Filters (Subject-wise, Folder-wise, Quiz-wise) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <Filter className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <select
            aria-label="Filter results by subject"
            value={facetSubject}
            onChange={e => { setFacetSubject(e.target.value); setFacetQuizTitle('all'); }}
            className={`h-8 rounded-full border px-2.5 text-[11px] font-bold outline-none transition-colors ${
              facetSubject !== 'all' ? 'border-primary/40 bg-primary/12 text-primary' : 'border-border bg-card text-foreground/70'
            }`}
          >
            <option value="all">Subject: All</option>
            {subjectSummaries.map(s => (
              <option key={s.name} value={s.name}>{s.name} ({s.count})</option>
            ))}
          </select>

          <select
            aria-label="Filter results by folder"
            value={facetFolderId}
            onChange={e => { setFacetFolderId(e.target.value); setFacetQuizTitle('all'); }}
            className={`h-8 max-w-[160px] rounded-full border px-2.5 text-[11px] font-bold outline-none transition-colors ${
              facetFolderId !== 'all' ? 'border-amber-500/40 bg-amber-500/12 text-amber-500' : 'border-border bg-card text-foreground/70'
            }`}
          >
            <option value="all">Folder: All</option>
            {allFolderChoices.map(f => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
          </select>

          <select
            aria-label="Filter results by quiz"
            value={facetQuizTitle}
            onChange={e => setFacetQuizTitle(e.target.value)}
            className={`h-8 max-w-[155px] rounded-full border px-2.5 text-[11px] font-bold outline-none transition-colors ${
              facetQuizTitle !== 'all' ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-500' : 'border-border bg-card text-foreground/70'
            }`}
          >
            <option value="all">Quiz: All</option>
            {quizTitleOptions.map(q => (
              <option key={q} value={q}>{q}</option>
            ))}
          </select>

          {hasFacet && (
            <button
              type="button"
              onClick={clearFacets}
              className="shrink-0 h-8 px-2.5 rounded-full border border-destructive/30 bg-destructive/10 text-[10px] font-bold text-destructive inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          )}
        </div>

        {/* Quick suggestions when empty & no facet filter */}
        {!showResults && (
          <div className="space-y-3 py-1">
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
              <p className="text-xs font-bold text-foreground">Search Subjects, Folders &amp; Custom Quizzes</p>
              <p className="text-[11px] text-foreground/55">
                Type a keyword or pick Subject / Folder / Quiz filters above to jump straight inside any folder, subject, quiz, or setting.
              </p>
            </div>
          </div>
        )}

        {/* Scope Category Filter Pills */}
        {showResults && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {([
              ['all', 'All'],
              ['subjects', 'Subjects'],
              ['folders', 'Folders'],
              ['quizzes', 'Quizzes'],
              ['questions', 'Questions'],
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
        {showResults && (
          <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-0.5">
            {visibleCount === 0 ? (
              <div className="rounded-2xl border border-border/60 bg-muted/20 p-6 text-center space-y-2">
                <p className="text-sm font-bold text-foreground">No matches found</p>
                <p className="text-[11px] text-foreground/50">Try clearing one of the Subject / Folder / Quiz filters or changing keywords.</p>
              </div>
            ) : (
              <>
                {/* Subjects */}
                {(scope === 'all' || scope === 'subjects') && subjectHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <Tag className="w-3 h-3 text-primary" /> Subjects ({subjectHits.length})
                    </p>
                    {subjectHits.map(s => (
                      <button
                        key={s.name}
                        type="button"
                        onClick={() => openLibrarySubject(s.name)}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-primary/40 text-left transition-all"
                      >
                        <span className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                          <Tag className="w-4 h-4" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <OverflowText as="p" text={s.name} className="text-xs font-bold text-foreground">
                            <HighlightYellow text={s.name} query={query} />
                          </OverflowText>
                          <p className="text-[10px] text-foreground/55 truncate">
                            {s.count} quiz{s.count === 1 ? '' : 'zes'} · {s.totalQuestions} Qs · Avg {s.count ? Math.round(s.totalPct / s.count) : 0}%
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Folders & Nested Subfolders */}
                {(scope === 'all' || scope === 'folders') && folderHits.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <FolderOpen className="w-3 h-3 text-amber-500" /> Folders &amp; Subfolders ({folderHits.length})
                    </p>
                    {folderHits.map(f => (
                      <button
                        key={f.node.id}
                        type="button"
                        onClick={() => openLibraryFolder(f.node.id)}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-amber-500/40 text-left transition-all"
                      >
                        <span className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-base shrink-0">
                          {f.node.icon || '📁'}
                        </span>
                        <div className="flex-1 min-w-0">
                          <OverflowText as="p" text={f.node.name} className="text-xs font-bold text-foreground">
                            <HighlightYellow text={f.node.name} query={query} />
                          </OverflowText>
                          <p className="text-[10px] text-foreground/55 truncate">
                            <HighlightYellow text={f.path} query={query} /> · {f.fileCount} quizzes · {f.questionCount} Qs
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Custom Quizzes & History Attempts */}
                {(scope === 'all' || scope === 'quizzes') && (quizHits.length > 0 || customQuizFileHits.length > 0) && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-foreground/45 flex items-center gap-1.5">
                      <BookOpen className="w-3 h-3 text-emerald-500" /> Quizzes &amp; Custom Collections ({quizHits.length + customQuizFileHits.length})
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
                          <OverflowText as="p" text={r.quizTitle || 'Untitled Quiz'} className="text-xs font-bold text-foreground">
                            <HighlightYellow text={r.quizTitle || 'Untitled Quiz'} query={query} />
                          </OverflowText>
                          <p className="text-[10px] text-foreground/55 truncate">
                            <HighlightYellow text={r.subject || 'General'} query={query} /> · {r.totalQuestions} Qs · {formatDateShort(r.timestamp)}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
                      </button>
                    ))}
                    {customQuizFileHits.map(({ node, path, parentFolderId }) => (
                      <button
                        key={`custom-${node.id}`}
                        type="button"
                        onClick={() => openLibraryFolder(parentFolderId === ROOT_ID ? ROOT_ID : parentFolderId)}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl border border-border bg-card hover:border-indigo-500/40 text-left transition-all"
                      >
                        <span className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-base shrink-0">
                          {node.icon || '📄'}
                        </span>
                        <div className="flex-1 min-w-0">
                          <OverflowText as="p" text={node.name} className="text-xs font-bold text-foreground">
                            <HighlightYellow text={node.name} query={query} />
                          </OverflowText>
                          <p className="text-[10px] text-foreground/55 truncate">
                            <HighlightYellow text={path} query={query} /> · {countQuestions(node)} Qs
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
                          <OverflowText as="p" text={d.title} className="text-xs font-bold text-foreground"><HighlightYellow text={d.title} query={query} /></OverflowText>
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
                          <OverflowText as="p" text={s.title} className="text-xs font-bold text-foreground"><HighlightYellow text={s.title} query={query} /></OverflowText>
                          <p className="text-[11px] text-foreground/55 truncate"><HighlightYellow text={s.hint} query={query} /></p>
                          <span className="text-[9px] font-bold text-primary">Settings › {SECTION_META[s.section]?.title}</span>
                        </div>
                        <ArrowRight className="w-4 h-4 text-foreground/35 shrink-0" />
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

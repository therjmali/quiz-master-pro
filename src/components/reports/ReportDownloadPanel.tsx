import { useEffect, useMemo, useState } from 'react';
import { BarChart2, CheckSquare, ClipboardList, Download, Eye, FileEdit, FileText, Loader2, Palette, Share2, SkipForward, XSquare } from 'lucide-react';
import { toast } from 'sonner';
import { generateRevisionSheet, explainQuestion } from 'zitejs/api';
import type { AIMode, QuizResult, RationalePrefs, ReportOrder } from '../../types/quiz';
import type { ReportKind, ReportLayoutTheme } from '../../utils/reports/pdf/types';
import { buildQuestionDoc, KIND_TITLES, reportFilename, styleFor, type Difficulty } from '../../utils/reports/pdf/model';
import { loadReportPrefs, useReportPrefs } from '../../utils/reports/reportPrefs';
import { REPORT_THEME_LIST, getThemeSwatches } from '../../utils/reports/pdf/reportThemes';
import { summarizeResults, toCounts, type StatusCounts } from '../../utils/attemptStats';
import { loadFullResults } from '../../utils/reports/loadFull';
import { browserFontSource, warmBrowserFonts } from '../../utils/reports/pdf/browserFonts';
import { warmReportFontMetrics } from '../../utils/reports/pdf/reportFonts';
import { announceSaved, exportReportDoc, friendlyError, openSavedReportToast, shareSavedReportToast } from '../../utils/reports/exportReport';
import { getRevisionCache, setRevisionCache } from '../../utils/revisionCache';
import { listSavedReports, openSavedReport, shareSavedReport, hasNativeReportSaver, type SavedReport } from '../../platform/reportFiles';
import RationaleControlsButton from '../RationaleControlsButton';
import { warmPdfFontFaces } from './PdfPages';
import ReportPreviewPage from './ReportPreviewPage';
import type { ReportPreviewData, ReportSession } from './reportSession';
import { formatNotesForReadability } from '../../utils/notesFormatter';

export type { ReportPreviewData } from './reportSession';

interface Props {
  /** The master attempts (with their questions when they are on the device). Exports are always built from these, never from a displayed/filtered list. */
  results: QuizResult[];
  /** Tile numbers. Pass the SAME object the status filter bar shows; without it they are worked out from `results`. */
  counts?: StatusCounts;
  rationaleCache: Record<string, string>;
  scope?: 'quiz' | 'profile';
  reportOrder: ReportOrder;
  onOrderChange: (v: ReportOrder) => void;
  rationalePrefs: RationalePrefs;
  onRationalePrefsChange: (p: RationalePrefs) => void;
  reportHelper: AIMode;
  onReportHelperChange: (m: AIMode) => void;
  onOpenPreviewPage?: (data: ReportPreviewData) => void;
  getAiRationale?: ReportSession['getAiRationale'];
  controlledSubject?: string | null;
  controlledUnit?: string | null;
  controlledDiffFilter?: Difficulty;
  onSubjectChange?: (v: string | null) => void;
  onUnitChange?: (v: string | null) => void;
  onDiffFilterChange?: (v: Difficulty) => void;
}

interface Card { type: ReportKind; label: string; desc: string; Icon: React.FC<{ className?: string }>; tone: string }
const CARDS: Card[] = [
  { type: 'all', label: 'Full Report', desc: 'Every question with answers, your choices and explanations', Icon: BarChart2, tone: 'text-primary bg-primary/10 border-primary/20' },
  { type: 'correct', label: 'Correct Answers', desc: 'Only what you got right', Icon: CheckSquare, tone: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' },
  { type: 'wrong', label: 'Mistakes', desc: 'Wrong answers to review and fix', Icon: XSquare, tone: 'text-red-400 bg-red-500/10 border-red-500/20' },
  { type: 'skipped', label: 'Skipped', desc: 'Questions you did not attempt', Icon: SkipForward, tone: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
  { type: 'exam', label: 'Exam Paper', desc: 'Clean paper with an answer key at the end', Icon: ClipboardList, tone: 'text-teal-400 bg-teal-500/10 border-teal-500/20' },
  { type: 'revision', label: 'Notes', desc: 'High-yield revision notes and key concepts from your mistakes', Icon: FileEdit, tone: 'text-accent bg-accent/10 border-accent/20' },
];
const DIFFS: { v: Difficulty; l: string }[] = [{ v: 'all', l: 'All levels' }, { v: 'easy', l: '🟢 Easy' }, { v: 'medium', l: '🟡 Medium' }, { v: 'hard', l: '🔴 Hard' }];

const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const size = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

export default function ReportDownloadPanel({
  results, counts: countsProp, rationaleCache, scope = 'profile', reportOrder, onOrderChange, rationalePrefs, onRationalePrefsChange, reportHelper, onReportHelperChange,
  onOpenPreviewPage, getAiRationale, controlledSubject, controlledUnit, controlledDiffFilter, onDiffFilterChange,
}: Props) {
  const [diffLocal, setDiffLocal] = useState<Difficulty>('all');
  const difficulty = controlledDiffFilter ?? diffLocal;
  const setDifficulty = (d: Difficulty) => { if (onDiffFilterChange) onDiffFilterChange(d); else setDiffLocal(d); };
  const [reportPrefs, setReportPrefs] = useReportPrefs();
  const [busy, setBusy] = useState<{ type: ReportKind; mode: 'preview' | 'pdf' } | null>(null);
  const [local, setLocal] = useState<ReportPreviewData | null>(null);
  const [recent, setRecent] = useState<SavedReport[]>(() => listSavedReports().slice(0, 5));
  useEffect(() => {
    const on = () => setRecent(listSavedReports().slice(0, 5));
    window.addEventListener('qm:reports-changed', on);
    return () => window.removeEventListener('qm:reports-changed', on);
  }, []);

  // Warm bundled fonts in idle time so opening report preview requires zero font load wait.
  useEffect(() => {
    const warm = () => {
      warmBrowserFonts();
      warmReportFontMetrics(browserFontSource);
      warmPdfFontFaces();
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warm, { timeout: 1200 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(warm, 300);
    return () => clearTimeout(t);
  }, []);

  const filtered = useMemo(() => results.filter(r => (!controlledSubject || r.subject === controlledSubject) && (!controlledUnit || r.quizTitle === controlledUnit)), [results, controlledSubject, controlledUnit]);
  // Tile numbers are static: they describe the whole master set and never react to a status filter or a difficulty pick.
  const masterCounts = useMemo(() => countsProp ?? toCounts(summarizeResults(filtered)), [countsProp, filtered]);
  const counts = useMemo(() => ({ ...masterCounts, exam: masterCounts.all, revision: masterCounts.wrong }) as Record<ReportKind, number>, [masterCounts]);
  // When the difficulty pick narrows the export (and the caller's counts do not already include it), say how many questions the PDF holds.
  const exportScope = useMemo(() => (countsProp || difficulty === 'all' ? null : summarizeResults(filtered, difficulty)), [countsProp, filtered, difficulty]);

  const attempted = masterCounts.correct + masterCounts.wrong;
  const accuracy = attempted > 0 ? Math.round((masterCounts.correct / attempted) * 100) : 0;
  const totalQ = Math.max(1, masterCounts.all);
  const okPct = (masterCounts.correct / totalQ) * 100;
  const noPct = (masterCounts.wrong / totalQ) * 100;
  const skPct = Math.max(0, 100 - okPct - noPct);

  const makeSession = (full: QuizResult[], kind: ReportKind): ReportSession => {
    const subject = full[0]?.subject;
    const title = full.length === 1 ? full[0].quizTitle : undefined;
    return {
      scope, results: full, rationaleCache, kind, order: reportOrder, difficulty, rationale: rationalePrefs, onRationalePrefsChange, onOrderChange,
      getAiRationale: getAiRationale ?? (async (question, correctAnswer, userAnswer, status, options) => {
        const r = await explainQuestion({ question, correctAnswer, userAnswer: userAnswer ?? undefined, options, status });
        return r.rationale;
      }),
      getRevisionMarkdown: async () => {
        const wrong = full.flatMap(r => (r.quizData || []).map((q, i) => ({ q, ua: r.userAnswers?.[i] ?? null })).filter(x => x.ua && x.ua.trim() !== x.q.correctAnswer.trim())
          .map(x => ({ question: x.q.question, correctAnswer: x.q.correctAnswer, userAnswer: x.ua ?? undefined, rationale: x.q.rationale || rationaleCache[x.q.question] || undefined })));
        if (!wrong.length) return '## 🎉 Perfect Score!\n\n• **All Correct** — You answered every question correctly. Amazing work — no revision needed!\n\n> Keep up the momentum and challenge yourself with harder quizzes.';
        const cacheKey = full.length === 1 ? full[0].timestamp : null;
        if (cacheKey) { const cached = await getRevisionCache(cacheKey); if (cached) return formatNotesForReadability(cached); }
        try {
          const data = await generateRevisionSheet({ wrongQuestions: wrong.slice(0, 40), subject: subject || undefined, quizTitle: title || undefined });
          const formatted = formatNotesForReadability(data.revisionSheet);
          if (cacheKey && formatted) await setRevisionCache(cacheKey, formatted).catch(() => undefined);
          return formatted;
        } catch {
          const lines = ['## Quick Notes & Key Takeaways\n'];
          wrong.slice(0, 30).forEach((w, i) => {
            lines.push(`• **Q${i + 1} (${w.correctAnswer})** — ${w.rationale || w.question}`);
          });
          return formatNotesForReadability(lines.join('\n'));
        }
      },
    };
  };

  const prepare = async (type: ReportKind): Promise<QuizResult[] | null> => {
    if (!filtered.length) { toast.error('No quizzes match the current filters.'); return null; }
    const { results: full, missing } = await loadFullResults(filtered);
    if (!full.some(r => r.quizData?.length)) { toast.error('The questions of this quiz are not stored on this device. Open it once while online to cache it.'); return null; }
    if (missing > 0) toast.warning(`${missing} older quiz${missing === 1 ? '' : 'zes'} could not be loaded and ${missing === 1 ? 'was' : 'were'} left out.`);
    void type;
    return full.filter(r => r.quizData?.length);
  };

  const preview = async (type: ReportKind) => {
    if (busy) return;
    if (!filtered.length) { toast.error('No quizzes match the current filters.'); return; }
    const open = (full: QuizResult[]) => {
      const base = scope === 'quiz' ? (full[0].quizTitle || 'Quiz') : 'Profile Analysis';
      const data: ReportPreviewData = { title: `${KIND_TITLES[type]} — ${base}`, session: makeSession(full, type) };
      if (onOpenPreviewPage) onOpenPreviewPage(data); else setLocal(data);
    };
    if (filtered.every(r => r.quizData?.length > 0)) {
      open(filtered);
      return;
    }
    setBusy({ type, mode: 'preview' });
    try {
      const full = await prepare(type); if (!full) return;
      open(full);
    } catch (e) { toast.error(friendlyError(e)); } finally { setBusy(null); }
  };

  const quickPdf = async (type: ReportKind) => {
    if (busy) return;
    if (type === 'revision') { await preview(type); return; }
    setBusy({ type, mode: 'pdf' });
    const tid = toast.loading('Building PDF…');
    try {
      const full = await prepare(type); if (!full) return;
      const doc = buildQuestionDoc(full, { kind: type, order: reportOrder, difficulty, rationale: rationalePrefs, rationaleCache, scope });
      if (!doc.items?.length) { toast.error(type === 'wrong' ? 'No mistakes to put in a report. 🎉' : 'No questions match these options.'); return; }
      const prefs = loadReportPrefs();
      const saved = await exportReportDoc(doc, styleFor(type, prefs), 'pdf', { filename: reportFilename(type, full, 'pdf') });
      announceSaved(saved, openSavedReportToast, shareSavedReportToast);
    } catch (e) { toast.error(friendlyError(e)); } finally { toast.dismiss(tid); setBusy(null); }
  };

  const [showSaved, setShowSaved] = useState(false);
  const TILE: Record<ReportKind, { short: string; grad: string; ring: string; text: string; pill: string }> = {
    all: { short: 'Full', grad: 'from-primary/18 via-primary/8 to-transparent', ring: 'border-primary/30 hover:border-primary/50', text: 'text-primary', pill: 'bg-primary/15 text-primary' },
    correct: { short: 'Correct', grad: 'from-emerald-500/18 via-emerald-500/6 to-transparent', ring: 'border-emerald-500/30 hover:border-emerald-500/50', text: 'text-emerald-500', pill: 'bg-emerald-500/15 text-emerald-500' },
    wrong: { short: 'Mistakes', grad: 'from-red-500/18 via-red-500/6 to-transparent', ring: 'border-red-500/30 hover:border-red-500/50', text: 'text-red-500', pill: 'bg-red-500/15 text-red-500' },
    skipped: { short: 'Skipped', grad: 'from-amber-500/18 via-amber-500/6 to-transparent', ring: 'border-amber-500/30 hover:border-amber-500/50', text: 'text-amber-500', pill: 'bg-amber-500/15 text-amber-500' },
    notes: { short: 'Full', grad: 'from-accent/18 via-accent/6 to-transparent', ring: 'border-accent/30', text: 'text-accent', pill: 'bg-accent/15 text-accent' },
    exam: { short: 'Exam', grad: 'from-teal-500/18 via-teal-500/6 to-transparent', ring: 'border-teal-500/30 hover:border-teal-500/50', text: 'text-teal-500', pill: 'bg-teal-500/15 text-teal-500' },
    revision: { short: 'Notes', grad: 'from-accent/18 via-accent/6 to-transparent', ring: 'border-accent/30 hover:border-accent/50', text: 'text-accent', pill: 'bg-accent/15 text-accent' },
    custom: { short: 'Report', grad: 'from-slate-500/18 via-slate-500/6 to-transparent', ring: 'border-slate-500/30', text: 'text-slate-500', pill: 'bg-slate-500/15 text-slate-500' },
  };

  return (
    <section className="glass-prismatic relative mb-4 overflow-hidden rounded-3xl border border-border p-4 sm:p-5 shadow-lg" aria-label="Reports">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-primary/80 via-[hsl(var(--ag-partner,var(--accent))/0.8)] to-primary/25" />
      <div className="pointer-events-none absolute -left-10 -top-10 h-36 w-36 rounded-full bg-primary/12 blur-3xl" />

      {/* Studio Header */}
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-[0.14em] text-primary">
              Pro Max Studio
            </span>
            {masterCounts.all > 0 && (
              <span className="text-[10px] font-extrabold text-foreground/55 tabular-nums">{accuracy}% accuracy</span>
            )}
          </div>
          <h3 className="mt-1 text-lg font-black leading-tight text-foreground tracking-tight">Download your report</h3>
        </div>
        <RationaleControlsButton prefs={rationalePrefs} onChange={onRationalePrefsChange} reportHelper={reportHelper} onReportHelperChange={onReportHelperChange} />
      </div>
      <p className="relative mt-0.5 whitespace-nowrap text-[11px] text-foreground/50" data-testid="reports-subtitle">Made on your device. Works offline. Saved to Downloads.</p>

      {/* Mastery distribution strip */}
      {masterCounts.all > 0 && (
        <div className="relative mt-2.5 space-y-1" aria-hidden="true">
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.08]">
            {okPct > 0 && <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${okPct}%` }} />}
            {noPct > 0 && <div className="h-full bg-rose-500 transition-all duration-500" style={{ width: `${noPct}%` }} />}
            {skPct > 0 && <div className="h-full bg-amber-500 transition-all duration-500" style={{ width: `${skPct}%` }} />}
          </div>
        </div>
      )}

      {/* Pro Max Report Layout Style Swatch Strip */}
      <div className="relative mt-3 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]" data-testid="report-style-strip" aria-label="Report style preset">
        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-black uppercase tracking-wider text-foreground/45 pr-0.5">
          <Palette className="h-3 w-3 text-primary" /> Style
        </span>
        {REPORT_THEME_LIST.map(t => {
          const active = (reportPrefs.layoutTheme ?? 'theme') === t.id;
          const sw = getThemeSwatches(t.id as ReportLayoutTheme);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { setReportPrefs({ layoutTheme: t.id }); toast.success(`Report layout: ${t.name}`); }}
              aria-pressed={active}
              title={t.tagline}
              className={`qmp-pill-btn inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold transition-all active:scale-95 ${
                active
                  ? 'border-primary bg-primary/14 text-foreground shadow-sm'
                  : 'border-border bg-card/60 text-foreground/60 hover:text-foreground'
              }`}
            >
              <span className="flex items-center -space-x-1" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full border border-white/60" style={{ backgroundColor: sw[0] }} />
                <span className="h-2.5 w-2.5 rounded-full border border-white/60" style={{ backgroundColor: sw[2] }} />
              </span>
              <span>{t.short}</span>
            </button>
          );
        })}
      </div>

      {/* Filters: one straight, swipeable capsule line */}
      <div className="qmp-capsules relative mt-2.5" data-testid="report-filters">
        <button type="button" className="qmp-capsule" aria-pressed={reportOrder === 'original'} onClick={() => onOrderChange('original')}>📖 Book order</button>
        <button type="button" className="qmp-capsule" aria-pressed={reportOrder === 'attempt'} onClick={() => onOrderChange('attempt')}>🎯 Attempt order</button>
        {DIFFS.map(d => (
          <button key={d.v} type="button" className={`qmp-capsule ${d.v === 'all' ? '' : 'qmp-capsule--emoji'}`} aria-pressed={difficulty === d.v} aria-label={d.l} title={d.l} onClick={() => setDifficulty(d.v)}>
            {d.v === 'all' ? 'All levels' : d.l.split(' ')[0]}
          </button>
        ))}
      </div>

      {exportScope && (
        <p className="relative mt-2 text-[11px] font-semibold text-foreground/55" data-testid="report-scope-note">
          {DIFFS.find(d => d.v === difficulty)?.l} only · the PDF holds {exportScope.all} of {masterCounts.all} questions
        </p>
      )}

      {/* Pro Max 4x2 Bento Report Grid: equal squircles, leading label + trailing count preserved */}
      <div className="relative mt-3 grid grid-cols-4 gap-2" role="list" data-testid="report-grid">
        {CARDS.map(c => {
          const t = TILE[c.type];
          const n = counts[c.type] ?? 0;
          const disabled = !!busy || filtered.length === 0;
          const isBusy = busy?.type === c.type;
          return (
            <div key={c.type} role="listitem" className={`group relative overflow-hidden rounded-[22px] border bg-gradient-to-b ${t.grad} ${t.ring} bg-card/65 backdrop-blur-sm shadow-[0_8px_20px_-14px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all`}>
              <button type="button" onClick={() => void preview(c.type)} disabled={disabled} aria-label={`Preview ${c.label}`} title={c.desc}
                className="flex h-[88px] w-full flex-col items-center justify-center gap-1 rounded-[22px] px-1 pt-2 active:scale-95 disabled:opacity-45 transition-transform">
                <span className="text-[11px] font-black leading-none text-foreground">{t.short}</span>
                <span className={`grid h-8 w-8 place-items-center rounded-xl border border-current/15 ${t.pill} transition-transform group-hover:scale-105`}>
                  {isBusy && busy?.mode === 'preview' ? <Loader2 className={`h-4 w-4 animate-spin ${t.text}`} /> : <c.Icon className={`h-4 w-4 ${t.text}`} />}
                </span>
                <span className="h-3 text-[9.5px] font-extrabold tabular-nums leading-none text-foreground/55">{c.type !== 'revision' ? n : ''}</span>
              </button>
              <button type="button" onClick={() => void quickPdf(c.type)} disabled={disabled} aria-label={c.type === 'revision' ? `Open ${c.label}` : `Download ${c.label} as PDF`}
                style={{ minHeight: 0, minWidth: 0 }} className="qmp-pill-btn absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground shadow-md active:scale-90 disabled:opacity-40">
                {isBusy && busy?.mode === 'pdf' ? <Loader2 className="h-3 w-3 animate-spin" /> : c.type === 'revision' ? <Eye className="h-3 w-3" /> : <Download className="h-3 w-3" />}
              </button>
            </div>
          );
        })}
        <div role="listitem" className={`group relative overflow-hidden rounded-[22px] border bg-gradient-to-b from-foreground/[0.08] to-foreground/[0.02] bg-card/65 shadow-[0_8px_20px_-14px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.22)] transition-all ${showSaved ? 'border-primary/45 ring-1 ring-primary/25' : 'border-border hover:border-primary/30'}`}>
          <button type="button" onClick={() => setShowSaved(v => !v)} aria-pressed={showSaved} aria-label="Recently saved reports"
            className="flex h-[88px] w-full flex-col items-center justify-center gap-1 rounded-[22px] px-1 pt-2 active:scale-95 transition-transform">
            <span className="text-[11px] font-black leading-none text-foreground">Saved</span>
            <span className="grid h-8 w-8 place-items-center rounded-xl border border-border bg-card/70 text-foreground/65 transition-transform group-hover:scale-105">
              <FileText className="h-4 w-4" />
            </span>
            <span className="h-3 text-[9.5px] font-extrabold tabular-nums leading-none text-foreground/55">{recent.length || ''}</span>
          </button>
        </div>
      </div>

      {showSaved && (
        <div className="relative mt-3.5 rounded-2xl border border-border/80 bg-card/70 p-2.5">
          {recent.length === 0 ? <p className="py-3 text-center text-[12px] text-foreground/45">Reports you download appear here.</p> : (
            <ul className="space-y-1.5">
              {recent.map(r => (
                <li key={r.id} className="flex items-center gap-2.5 rounded-xl border border-border/80 bg-background/60 px-3 py-2">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary"><FileText className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-bold text-foreground">{r.name}</span>
                    <span className="block text-[10px] text-foreground/45">{when(r.savedAt)} · {size(r.size)}{r.pages ? ` · ${r.pages} pages` : ''}</span>
                  </span>
                  {hasNativeReportSaver() && r.uri && (
                    <>
                      <button type="button" aria-label={`Open ${r.name}`} onClick={async () => { if (!(await openSavedReport(r))) toast.error('No app can open this file, or it was moved. Try Share.'); }} className="qmp-pill-btn rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold active:scale-95">Open</button>
                      <button type="button" aria-label={`Share ${r.name}`} onClick={() => void shareSavedReport(r)} className="qmp-pill-btn grid h-7 w-7 place-items-center rounded-lg border border-border bg-card active:scale-95"><Share2 className="h-3.5 w-3.5" /></button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {local && <ReportPreviewPage data={local} onBack={() => setLocal(null)} />}
    </section>
  );
}

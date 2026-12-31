import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Download, Eye, EyeOff, FileText, FileType2, ListChecks, Loader2, Minus, Palette, Plus, Share2, Sparkles, X, Code2, Maximize2, Minimize2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageView, ensureFontFaces } from './PdfPages';
import type { ReportPreviewData } from './reportSession';
import { preparePreviewReport } from '../../utils/reports/pdf/generate';
import { ReportAbortedError } from '../../utils/reports/pdf/masterTemplate';
import { browserFontSource } from '../../utils/reports/pdf/browserFonts';
import { buildMarkdownDoc, buildQuestionDoc, reportFilename, styleFor, KIND_TITLES, type Difficulty } from '../../utils/reports/pdf/model';
import { htmlToBlocks } from '../../utils/reports/pdf/markdown';
import type { AnswerMode, LaidOutReport, ReportDoc, ReportKind, ReportStyle } from '../../utils/reports/pdf/types';
import { REPORT_THEME_LIST, getThemeSwatches } from '../../utils/reports/pdf/reportThemes';
import { ANTIGEM_EVENT } from '../../utils/theme';
import { announceSaved, exportReportDoc, friendlyError, openSavedReportToast, shareSavedReportToast, type ExportFormat } from '../../utils/reports/exportReport';
import { useReportPrefs } from '../../utils/reports/reportPrefs';
import { OverlayLayer } from '../ui/Overlay';
import { ChoiceList, PopupSection, PopupShell, PopupTrigger, SwitchRow } from '../ui/ChoicePopup';
import { shareSavedReport } from '../../platform/reportFiles';
import type { PreviewFonts } from '../../utils/reports/pdf/reportFonts';
import { syncFromCloud } from '../../platform/cloud/syncEngine';
import { computeScrollHideDecision } from '../../platform/scrollChrome';

export type { ReportPreviewData } from './reportSession';

const TABS: { key: ReportKind; label: string; icon: string }[] = [
  { key: 'all', label: 'Full report', icon: '📊' }, { key: 'correct', label: 'Correct', icon: '✅' }, { key: 'wrong', label: 'Mistakes', icon: '❌' },
  { key: 'skipped', label: 'Skipped', icon: '⏭️' }, { key: 'exam', label: 'Exam paper', icon: '📝' }, { key: 'revision', label: 'Notes', icon: '📒' },
];
const FORMATS: { fmt: ExportFormat; label: string; sub: string; Icon: typeof FileText }[] = [
  { fmt: 'pdf', label: 'PDF Edition', sub: 'Vector print quality', Icon: FileText },
  { fmt: 'html', label: 'Web Page', sub: 'Pro Max offline HTML', Icon: Code2 },
  { fmt: 'doc', label: 'Word Document', sub: 'Editable .doc format', Icon: FileType2 },
  { fmt: 'text', label: 'Plain Text', sub: 'Clean copy & paste', Icon: FileText },
];
const ANSWER_SHORT: Record<AnswerMode, string> = { inline: 'After each', key: 'At the end', none: 'Hidden' };
const ANSWER_ICON: Record<AnswerMode, React.ReactNode> = { inline: <Eye className="h-4 w-4" />, key: <ListChecks className="h-4 w-4" />, none: <EyeOff className="h-4 w-4" /> };
const ANSWER_ARIA: Record<AnswerMode, string> = { inline: 'Answers shown after each question', key: 'Answers shown at the end', none: 'Answers hidden' };
const LEVEL_LABEL: Record<Difficulty, string> = { all: 'All levels', easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const SIZE_LABEL = { sm: 'Small', md: 'Medium', lg: 'Large' } as const;
type PopupName = 'answers' | 'include' | 'layout' | 'questions' | null;
const DIFFS: Difficulty[] = ['all', 'easy', 'medium', 'hard'];

interface Opts { kind: ReportKind; answers: AnswerMode | null; bookAnswer: boolean; examShowUser: boolean; book: boolean; ai: boolean; difficulty: Difficulty; order: 'original' | 'attempt'; rev: number }
type Built =
  | { status: 'loading'; progress: { done: number; total: number } | null }
  | { status: 'error'; message: string }
  | { status: 'empty'; why: string }
  | { status: 'ready'; report: LaidOutReport; fonts: PreviewFonts; doc: ReportDoc; style: ReportStyle; renderId: number };

const MAX_CACHED_VIEWS = 12;

export default function ReportPreviewPage({ data, onBack }: { data: ReportPreviewData; onBack: () => void }) {
  const session = data.session;
  const [prefs, setPrefs] = useReportPrefs();
  const initialKind = session?.kind ?? 'custom';
  const [opts, setOpts] = useState<Opts>({
    kind: initialKind, answers: null, bookAnswer: initialKind !== 'exam', examShowUser: false,
    book: session?.rationale.showBook ?? true, ai: session?.rationale.showAi ?? true,
    difficulty: session?.difficulty ?? 'all', order: session?.order ?? 'attempt', rev: 0,
  });
  const [appThemeTick, setAppThemeTick] = useState(0);
  useEffect(() => {
    const onTheme = () => setAppThemeTick(t => t + 1);
    window.addEventListener(ANTIGEM_EVENT, onTheme);
    return () => window.removeEventListener(ANTIGEM_EVENT, onTheme);
  }, []);

  const [built, setBuilt] = useState<Built>({ status: 'loading', progress: null });
  const cacheRef = useRef<Map<string, Built>>(new Map());
  const renderIdRef = useRef(0);
  const prevSourceRef = useRef<{ session: typeof session; html: typeof data.html; title: string } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [popup, setPopup] = useState<PopupName>(null);
  const [fullScreen, setFullScreen] = useState(false);
  const [barsHidden, setBarsHidden] = useState(false);
  const barsHiddenRef = useRef(false);
  barsHiddenRef.current = barsHidden;
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(null);
  const aiCancel = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(360);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;

  const toggleFullScreen = useCallback(() => {
    setFullScreen(prev => {
      const next = !prev;
      if (next) {
        try {
          const el = containerRef.current;
          if (el?.requestFullscreen) void el.requestFullscreen().catch(() => {});
        } catch { /* fallback to in-app fullscreen */ }
      } else {
        try {
          if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen().catch(() => {});
        } catch { /* ignore */ }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onFsChange = () => { if (!document.fullscreenElement) setFullScreen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullScreen) {
        setFullScreen(false);
        if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('fullscreenchange', onFsChange); window.removeEventListener('keydown', onKey); };
  }, [fullScreen]);

  const patch = (p: Partial<Opts>) => setOpts(o => ({ ...o, ...p }));
  const activeLayoutTheme = prefs.layoutTheme ?? 'theme';
  const activeThemeMeta = REPORT_THEME_LIST.find(t => t.id === activeLayoutTheme) ?? REPORT_THEME_LIST[0];
  const activeSwatches = getThemeSwatches(activeLayoutTheme);

  // ── build + lay out whenever an option or layout style changes ──
  useEffect(() => {
    const srcPrev = prevSourceRef.current;
    if (!srcPrev || srcPrev.session !== session || srcPrev.html !== data.html || srcPrev.title !== data.title) {
      cacheRef.current.clear();
      prevSourceRef.current = { session, html: data.html, title: data.title };
    }

    const themeSalt = activeLayoutTheme === 'theme' ? appThemeTick : 0;
    const cacheKey = `${opts.kind}|${opts.answers ?? 'auto'}|${opts.bookAnswer}|${opts.examShowUser}|${opts.book}|${opts.ai}|${opts.difficulty}|${opts.order}|${opts.rev}|${prefs.columns}|${prefs.fontSize}|${prefs.paper}|${prefs.brand}|${prefs.showUserAnswer}|${prefs.examNumbers}|${activeLayoutTheme}|${themeSalt}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached && cached.status !== 'loading') {
      setBuilt(cached.status === 'ready' ? { ...cached, renderId: ++renderIdRef.current } : cached);
      setPage(1);
      scroller.current?.scrollTo({ top: 0 });
      return;
    }

    const ac = new AbortController();
    setBuilt({ status: 'loading', progress: null });

    const run = async () => {
      try {
        let doc: ReportDoc;
        if (session && opts.kind !== 'revision') {
          doc = buildQuestionDoc(session.results, { kind: opts.kind, order: opts.order, difficulty: opts.difficulty, rationale: { showBook: opts.book, showAi: opts.ai }, rationaleCache: session.rationaleCache, scope: session.scope });
          if (!doc.items?.length) {
            const emptyState: Built = { status: 'empty', why: emptyWhy(opts.kind, session.results.some(r => r.quizData?.length)) };
            if (!ac.signal.aborted) { cacheRef.current.set(cacheKey, emptyState); setBuilt(emptyState); }
            return;
          }
        } else if (session) {
          if (!session.getRevisionMarkdown) { setBuilt({ status: 'empty', why: 'Revision sheets are not available here.' }); return; }
          const md = await session.getRevisionMarkdown();
          if (ac.signal.aborted) return;
          doc = buildMarkdownDoc('revision', `Notes — ${session.results[0]?.quizTitle || 'Profile Analysis'}`, md, [new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })]);
        } else {
          doc = { kind: 'custom', title: data.title, meta: [new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })], blocks: htmlToBlocks(data.html || '') };
          if (!doc.blocks?.length) { setBuilt({ status: 'empty', why: 'There is nothing to show in this report.' }); return; }
        }
        const base = styleFor(doc.kind, {
          columns: doc.blocks ? 1 : prefs.columns,
          fontSize: prefs.fontSize,
          paper: prefs.paper,
          brand: prefs.brand,
          showUserAnswer: doc.kind === 'exam' ? opts.examShowUser : prefs.showUserAnswer,
          showBookAnswer: opts.bookAnswer,
          examNumbers: prefs.examNumbers,
          layoutTheme: activeLayoutTheme,
          ...(opts.answers ? { answers: opts.answers } : {}),
        });
        const style: ReportStyle = { ...base, answers: opts.answers ?? base.answers, showBookAnswer: opts.bookAnswer };
        const totalItems = doc.items?.length ?? 0;
        const { report, fonts } = await preparePreviewReport(doc, style, browserFontSource, {
          signal: ac.signal,
          onProgress: totalItems > 80 ? (done, total) => {
            if (!ac.signal.aborted) setBuilt(b => (b.status === 'loading' ? { status: 'loading', progress: { done, total } } : b));
          } : undefined,
        });
        await ensureFontFaces(fonts.keys);
        if (!ac.signal.aborted) {
          const entry: Built = { status: 'ready', report, fonts, doc, style, renderId: ++renderIdRef.current };
          if (cacheRef.current.size >= MAX_CACHED_VIEWS) {
            const oldest = cacheRef.current.keys().next().value;
            if (oldest !== undefined) cacheRef.current.delete(oldest);
          }
          cacheRef.current.set(cacheKey, entry);
          setBuilt(entry);
          setPage(1);
          scroller.current?.scrollTo({ top: 0 });
        }
      } catch (e) {
        if (e instanceof ReportAbortedError || ac.signal.aborted) return;
        setBuilt({ status: 'error', message: friendlyError(e) });
        toast('Showing offline data. Tap to retry sync.', {
          action: { label: 'Retry', onClick: () => { void syncFromCloud('report-retry'); patch({ rev: opts.rev + 1 }); } },
        });
      }
    };

    void Promise.resolve().then(run);
    return () => { ac.abort(); };
  }, [opts, prefs.columns, prefs.fontSize, prefs.paper, prefs.brand, prefs.showUserAnswer, prefs.examNumbers, activeLayoutTheme, appThemeTick, session, data.html, data.title]);

  // ── page width follows the screen; pinch to zoom ──
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el); setBoxW(el.clientWidth);
    let d0 = 0, z0 = 1;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e: TouchEvent) => { if (e.touches.length === 2) { d0 = dist(e.touches); z0 = zoomRef.current; } };
    const move = (e: TouchEvent) => { if (e.touches.length === 2 && d0 > 0) { e.preventDefault(); setZoom(Math.min(3, Math.max(0.6, z0 * (dist(e.touches) / d0)))); } };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); };
  }, []);

  // ── Auto-hide top bar & bottom pill on downward scroll inside report viewer ──
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let lastY = el.scrollTop;
    let ticking = false;
    let lockedUntil = 0;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = Math.max(0, el.scrollTop);
        const now = performance.now ? performance.now() : Date.now();
        if (fullScreen || popup || menu || el.scrollHeight - el.clientHeight <= 200) {
          if (barsHiddenRef.current) setBarsHidden(false);
          lastY = y;
          return;
        }
        if (now < lockedUntil) { lastY = y; return; }
        const next = computeScrollHideDecision({
          y, prevY: lastY, currentlyHidden: barsHiddenRef.current,
          hideThreshold: 96, downDelta: 14, upDelta: 10, topReveal: 48,
        });
        if (next !== barsHiddenRef.current) { lockedUntil = now + 320; setBarsHidden(next); }
        lastY = y;
      });
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [fullScreen, popup, menu]);

  useEffect(() => { if (popup || menu || fullScreen) setBarsHidden(false); }, [popup, menu, fullScreen, opts.kind]);
  const fitWidth = Math.min(Math.max(boxW - (fullScreen ? 12 : 24), 240), fullScreen ? 980 : 860);
  const onVisible = useCallback((i: number) => setPage(i + 1), []);
  const total = built.status === 'ready' ? built.report.pages.length : 0;
  const goto = (n: number) => {
    const el = scroller.current?.querySelector(`[data-page="${Math.min(Math.max(n, 1), total)}"]`) as HTMLElement | null;
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ── AI explanations (on-device keys) ──
  const missingAi = useMemo(() => (built.status === 'ready' && opts.ai && session?.getAiRationale ? (built.doc.items ?? []).filter(i => !i.ai?.trim()).length : 0), [built, opts.ai, session]);
  const generateAi = async () => {
    if (built.status !== 'ready' || !session?.getAiRationale) return;
    const todo = (built.doc.items ?? []).filter(i => !i.ai?.trim());
    aiCancel.current = false; setAiProgress({ done: 0, total: todo.length });
    let ok = 0, failed = 0;
    for (const it of todo) {
      if (aiCancel.current) break;
      try {
        const txt = await session.getAiRationale(it.question, it.correct[0] ?? '', it.user, it.status === 'unknown' ? 'skipped' : it.status, it.options);
        if (txt?.trim()) { session.rationaleCache[it.question] = txt.trim(); ok++; } else failed++;
      } catch (e) {
        failed++;
        const m = e instanceof Error ? e.message : '';
        if (/key|auth|offline|network|unavailable/i.test(m)) { toast.error(/key/i.test(m) ? 'Add an AI key in Settings → AI first.' : 'AI is not reachable right now. Try again when online.'); break; }
      }
      setAiProgress(p => (p ? { ...p, done: p.done + 1 } : p));
    }
    setAiProgress(null);
    if (ok) { toast.success(`Added ${ok} AI explanation${ok === 1 ? '' : 's'}`); patch({ rev: opts.rev + 1 }); }
    else if (failed && !aiCancel.current) toast.error('Could not create explanations.');
  };

  // ── export ──
  const nameFor = (ext: string) => (session ? reportFilename(opts.kind, session.results, ext) : `${data.title.replace(/[^\w\- ]+/g, '').trim().replace(/ +/g, '_') || 'Report'}.${ext}`);
  const doExport = async (fmt: ExportFormat, share = false) => {
    if (built.status !== 'ready' || busy) return;
    setMenu(false); setBusy(fmt === 'pdf' ? 'Building your PDF…' : 'Saving…');
    try {
      const saved = await exportReportDoc(built.doc, built.style, fmt, {
        filename: nameFor('x'), onStage: s => setBusy(s), prepared: { report: built.report, fonts: built.fonts },
      });
      if (share) { if (!(await shareSavedReport(saved))) announceSaved(saved, openSavedReportToast, shareSavedReportToast); }
      else announceSaved(saved, openSavedReportToast, shareSavedReportToast);
    } catch (e) { toast.error(friendlyError(e)); } finally { setBusy(null); }
  };

  const items = built.status === 'ready' ? built.doc.items : undefined;
  const isExam = opts.kind === 'exam';
  const hasAttempted = !!items && items.some(i => i.status === 'correct' || i.status === 'wrong');
  const showUserToggle = !!items && (opts.kind === 'all' || opts.kind === 'wrong' || (isExam && hasAttempted));
  const userChecked = isExam ? opts.examShowUser : prefs.showUserAnswer;
  const answerMode = built.status === 'ready' ? built.style.answers : (opts.answers ?? (isExam ? 'key' : 'inline'));
  const includeCount = (opts.bookAnswer ? 1 : 0) + (showUserToggle && userChecked ? 1 : 0) + (opts.book ? 1 : 0) + (opts.ai ? 1 : 0);
  const scopeBaseTitle = session ? (session.scope === 'quiz' ? (session.results[0]?.quizTitle || 'Quiz') : 'Profile Analysis') : data.title;
  const activeTitle = built.status === 'ready' ? built.doc.title : (session ? `${KIND_TITLES[opts.kind]} — ${scopeBaseTitle}` : data.title);

  return (
    <OverlayLayer layer="panel">
    <div ref={containerRef} className="fixed inset-0 flex flex-col bg-background text-foreground" style={{ paddingTop: fullScreen ? '0px' : 'var(--qmp-inset-top, 0px)', zIndex: 'var(--qmp-z-panel)' }} data-screen="report-preview" data-fullscreen={fullScreen ? 'true' : undefined} data-bars-hidden={barsHidden ? 'true' : undefined}>
      {/* Pro Max collapsible studio top bar + tabs + options + missing AI */}
      {!fullScreen && (
      <div className={`qmp-report-topbar ${barsHidden ? 'is-hidden' : ''}`}>
        <div className="qmp-report-topbar-inner">
          <header className="relative flex items-center gap-2 border-b border-border bg-card/85 px-3 py-2.5 backdrop-blur-2xl">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary/70 via-[hsl(var(--ag-partner,var(--accent))/0.7)] to-primary/20" />
            <button type="button" onClick={onBack} aria-label="Back" className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl border border-border bg-card/80 text-foreground/75 active:scale-95"><ArrowLeft className="h-4 w-4" /></button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-[9px] font-black uppercase tracking-[0.14em] text-primary">Pro Max Studio</p>
                {session && (
                  <button
                    type="button"
                    onClick={() => setPopup('layout')}
                    className="qmp-pill-btn hidden min-[370px]:inline-flex items-center gap-1 rounded-full border border-border bg-background/70 px-1.5 py-0.5 text-[9px] font-bold text-foreground/70 hover:border-primary/40"
                    title={isExam ? 'Change paper layout' : 'Change report style'}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: isExam ? '#111111' : activeSwatches[0] }} />
                    <span>{isExam ? 'B&W Paper' : activeThemeMeta.short}</span>
                  </button>
                )}
              </div>
              <h2 className="truncate text-[14.5px] font-black leading-tight">{activeTitle}</h2>
            </div>
            {built.status === 'ready' && <span className="hidden shrink-0 rounded-full border border-border bg-card px-2.5 py-1 text-[10px] font-black text-foreground/60 tabular-nums min-[400px]:inline">{page}/{total}</span>}
            <button type="button" onClick={() => void doExport('pdf')} disabled={built.status !== 'ready' || !!busy} aria-label="Download PDF"
              className="flex h-9 items-center gap-1.5 rounded-2xl bg-gradient-to-r from-primary to-[hsl(var(--ag-partner,var(--accent)))] px-3.5 text-[12px] font-black text-primary-foreground shadow-lg shadow-primary/25 transition-transform active:scale-95 disabled:opacity-40">
              <Download className="h-4 w-4" /> PDF
            </button>
            <button type="button" onClick={() => setMenu(true)} disabled={built.status !== 'ready' || !!busy} aria-label="More formats and share"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl border border-border bg-card/80 text-foreground/75 active:scale-95 disabled:opacity-40"><Share2 className="h-4 w-4" /></button>
          </header>

          {/* Report type tabs */}
          {session && (
            <nav className="flex gap-1.5 overflow-x-auto border-b border-border bg-card/55 px-3 py-2 [scrollbar-width:none]" role="tablist" aria-label="Report type">
              {TABS.map(t => (
                <button key={t.key} type="button" role="tab" aria-selected={opts.kind === t.key} onClick={() => patch({ kind: t.key, answers: null, bookAnswer: t.key !== 'exam', examShowUser: false })}
                  className={`qmp-pill-btn shrink-0 whitespace-nowrap rounded-xl border px-3 py-1.5 text-[11.5px] font-black transition-all active:scale-95 ${opts.kind === t.key ? 'border-primary/40 bg-primary/14 text-primary shadow-sm' : 'border-transparent text-foreground/55 hover:text-foreground'}`}>
                  <span className="mr-1">{t.icon}</span>{t.label}
                </button>
              ))}
            </nav>
          )}

          {/* Options row: popup triggers */}
          {session && opts.kind !== 'revision' && (
            <div className="flex gap-1.5 overflow-x-auto border-b border-border bg-background/90 px-3 py-2 [scrollbar-width:none]" aria-label="Report options">
              <PopupTrigger testId="opt-answers" icon={ANSWER_ICON[answerMode]} label="Answers" value={ANSWER_SHORT[answerMode]} active={answerMode !== 'none'} onClick={() => setPopup('answers')} />
              <PopupTrigger testId="opt-include" icon="📖" label="Include" value={`${includeCount} on`} active={includeCount > 0} onClick={() => setPopup('include')} />
              <PopupTrigger testId="opt-layout" icon={<Palette className="h-3.5 w-3.5" />} label="Layout" value={isExam ? `B&W Paper · ${prefs.columns} col` : `${activeThemeMeta.short} · ${prefs.columns} col`} active={!isExam && activeLayoutTheme !== 'theme'} onClick={() => setPopup('layout')} />
              <PopupTrigger testId="opt-questions" icon="🎚️" label="Questions" value={`${LEVEL_LABEL[opts.difficulty]} · ${opts.order === 'original' ? 'Book' : 'Attempt'}`} active={opts.difficulty !== 'all'} onClick={() => setPopup('questions')} />
            </div>
          )}

          {missingAi > 0 && (
            <div className="flex items-center gap-2 border-b border-primary/20 bg-primary/6 px-3 py-2 text-[11px]">
              <Sparkles className="h-4 w-4 shrink-0 text-primary" />
              {aiProgress ? (
                <>
                  <span className="flex-1 font-bold">Writing AI explanations… {aiProgress.done}/{aiProgress.total}</span>
                  <button type="button" onClick={() => { aiCancel.current = true; }} className="rounded-full border border-border px-3 py-1 font-bold">Stop</button>
                </>
              ) : (
                <>
                  <span className="flex-1 text-foreground/75">{missingAi} question{missingAi === 1 ? ' has' : 's have'} no AI explanation yet.</span>
                  <button type="button" onClick={() => void generateAi()} className="rounded-full bg-primary px-3 py-1.5 font-black text-primary-foreground active:scale-95">Generate</button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Floating Reading Status Pill when report bars auto-hide */}
      {!fullScreen && barsHidden && built.status === 'ready' && (
        <button
          type="button"
          onClick={() => setBarsHidden(false)}
          data-testid="report-status-pill"
          aria-label="Show report header and page controls"
          className="qmp-floating-status fixed left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11px] font-bold text-foreground transition-all active:scale-95 cursor-pointer"
          style={{ top: 'calc(var(--qmp-inset-top, 0px) + 10px)' }}
        >
          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: activeSwatches[0] }} />
          <span className="max-w-[10.5rem] truncate font-black text-foreground/85">{activeTitle}</span>
          <span className="h-3 w-px bg-border" />
          <span className="tabular-nums text-primary font-black">{page}/{total}</span>
          <span className="text-foreground/45 tabular-nums">{Math.round(zoom * 100)}%</span>
          <span className="rounded-full bg-primary/14 px-2 py-0.5 text-[10px] font-black text-primary">Studio</span>
        </button>
      )}

      {/* Floating Exit Full Screen pill */}
      {fullScreen && (
        <button
          type="button"
          onClick={toggleFullScreen}
          data-testid="report-exit-fullscreen"
          aria-label="Exit full screen"
          className="fixed right-3 z-50 flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-3 py-1.5 text-[11px] font-black text-foreground shadow-lg backdrop-blur-xl active:scale-95"
          style={{ top: 'calc(var(--qmp-inset-top, 0px) + 10px)' }}
        >
          <Minimize2 className="h-3.5 w-3.5 text-primary" />
          <span>Exit Full</span>
        </button>
      )}

      {/* Studio Desk Viewport */}
      <main
        ref={scroller}
        className="relative min-h-0 flex-1 overflow-auto bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.07),transparent_58%)] bg-muted/65 px-3 pb-36 sm:pb-44 pt-4 [scroll-behavior:smooth] [overscroll-behavior:contain]"
        style={{ touchAction: 'pan-x pan-y pinch-zoom', scrollBehavior: 'smooth', overscrollBehavior: 'contain' }}
      >
        {built.status === 'loading' && (
          <div className="mx-auto mt-6 flex max-w-sm flex-col items-center gap-3 text-center" role="status">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
            <p className="text-sm font-bold">
              {built.progress ? `Laying out ${KIND_TITLES[opts.kind]}… ${built.progress.done}/${built.progress.total}` : `Laying out ${KIND_TITLES[opts.kind]}…`}
            </p>
            <div className="w-full animate-pulse rounded-[5px] bg-card shadow-xl" style={{ height: 380 }} />
          </div>
        )}
        {built.status === 'error' && (
          <div className="mx-auto mt-10 max-w-sm rounded-3xl border border-amber-500/30 bg-amber-500/10 p-5 text-center" role="alert">
            <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
            <p className="text-sm font-black text-amber-900 dark:text-amber-200">Showing offline data</p>
            <p className="mt-1 text-[12px] text-foreground/70">{built.message || 'Remote data not yet synchronized. Operating in offline resilience mode.'}</p>
            <button type="button" onClick={() => { void syncFromCloud('report-fallback-retry'); patch({ rev: opts.rev + 1 }); }}
              className="mt-3 rounded-2xl bg-primary px-4 py-2 text-[12px] font-black text-primary-foreground active:scale-95 shadow-sm">
              Retry Sync
            </button>
          </div>
        )}
        {built.status === 'empty' && (
          <div className="mx-auto mt-10 max-w-sm rounded-3xl border border-border bg-card p-6 text-center">
            <p className="text-3xl">🗂️</p>
            <p className="mt-2 text-sm font-black">Nothing to show here</p>
            <p className="mt-1 text-[12px] text-foreground/55">{built.why}</p>
            {session && opts.kind !== 'all' && <button type="button" onClick={() => patch({ kind: 'all', answers: null, bookAnswer: true, examShowUser: false, difficulty: 'all' })} className="mt-3 rounded-2xl border border-border px-4 py-2 text-[12px] font-bold active:scale-95">Show full report</button>}
          </div>
        )}
        {built.status === 'ready' && (
          <div
            className="flex justify-center transition-all duration-150"
            style={{
              minWidth: '100%',
              width: zoom > 1 ? `${Math.round(fitWidth * zoom)}px` : '100%',
              paddingBottom: zoom > 1 ? `${Math.round((built.report.pages.length * fitWidth * 1.414) * (zoom - 1))}px` : undefined,
            }}
          >
            <div
              style={{
                width: fitWidth,
                transform: `scale(${zoom})`,
                transformOrigin: 'top center',
                transition: 'transform 0.15s cubic-bezier(0.2, 0, 0, 1)',
                willChange: zoom !== 1 ? 'transform' : 'auto',
                backfaceVisibility: 'hidden',
              }}
              data-testid="report-pages"
            >
              {built.report.pages.map((p, i) => (
                <PageView key={`${built.renderId}-${i}`} page={p} set={built.fonts.set} width={fitWidth} index={i} onVisible={onVisible} />
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Floating page / zoom / full screen controls */}
      {built.status === 'ready' && (
        <div
          className={`pointer-events-none absolute inset-x-0 flex justify-center px-2 transition-all duration-300 ${barsHidden ? 'translate-y-24 opacity-0' : 'translate-y-0 opacity-100'}`}
          style={{ bottom: 'calc(var(--qmp-inset-bottom, 0px) + 14px)' }}
        >
          <div className={`${barsHidden ? 'pointer-events-none' : 'pointer-events-auto'} flex items-center gap-0.5 sm:gap-1 rounded-full border border-border bg-card/90 p-1 shadow-2xl backdrop-blur-xl`}>
            <button type="button" aria-label="Previous page" onClick={() => goto(page - 1)} disabled={page <= 1} className="grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full active:scale-90 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
            <span className="min-w-[42px] sm:min-w-[50px] text-center text-[11px] sm:text-[12px] font-black tabular-nums" data-testid="page-indicator">{page} / {total}</span>
            <button type="button" aria-label="Next page" onClick={() => goto(page + 1)} disabled={page >= total} className="grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full active:scale-90 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
            {session && opts.kind !== 'revision' && (
              <>
                <span className="mx-0.5 sm:mx-1 h-5 w-px bg-border" />
                <button type="button" data-testid="answers-eye" aria-label={ANSWER_ARIA[answerMode]} title={ANSWER_ARIA[answerMode]} onClick={() => setPopup('answers')}
                  className={`grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full active:scale-90 ${answerMode === 'none' ? 'text-foreground/55' : 'text-primary'}`}>{ANSWER_ICON[answerMode]}</button>
              </>
            )}
            <span className="mx-0.5 sm:mx-1 h-5 w-px bg-border" />
            <button type="button" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(0.6, +(z - 0.2).toFixed(2)))} className="grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full active:scale-90"><Minus className="h-4 w-4" /></button>
            <button type="button" aria-label="Reset zoom to fit width" onClick={() => setZoom(1)} className="grid h-8 sm:h-9 min-w-[38px] sm:min-w-[42px] place-items-center rounded-full px-1 text-[10.5px] sm:text-[11px] font-black tabular-nums text-foreground/75 active:scale-90">{Math.round(zoom * 100)}%</button>
            <button type="button" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(3, +(z + 0.2).toFixed(2)))} className="grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full active:scale-90"><Plus className="h-4 w-4" /></button>
            <span className="mx-0.5 sm:mx-1 h-5 w-px bg-border" />
            <button type="button" data-testid="report-fullscreen-btn" aria-label={fullScreen ? 'Exit full screen' : 'Enter full screen'} aria-pressed={fullScreen} title={fullScreen ? 'Exit full screen' : 'Full screen'} onClick={toggleFullScreen}
              className={`grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full transition-colors active:scale-90 ${fullScreen ? 'bg-primary text-primary-foreground' : 'text-foreground/75 hover:bg-foreground/5'}`}>
              {fullScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}

      {/* Option popups */}
      <PopupShell open={popup === 'answers'} onClose={() => setPopup(null)} title="Answers" subtitle="Show or hide the answers" icon={ANSWER_ICON[answerMode]} testId="popup-answers">
        <ChoiceList label="Answers" value={answerMode} onSelect={v => { patch({ answers: v, bookAnswer: v === 'inline' }); setPopup(null); }} options={[
          { value: 'inline', label: 'Show after each question', hint: 'Answer line right under every question', icon: <Eye className="h-4 w-4" /> },
          { value: 'key', label: 'Show at the end', hint: 'One answer key after the last question', icon: <ListChecks className="h-4 w-4" /> },
          { value: 'none', label: 'Hidden', hint: 'A clean paper without answers', icon: <EyeOff className="h-4 w-4" /> },
        ]} />
      </PopupShell>

      <PopupShell open={popup === 'include'} onClose={() => setPopup(null)} title="Include" subtitle="Choose what to show per item" icon="📖" testId="popup-include">
        <SwitchRow
          label="Book answer (Correct answer)"
          hint={isExam ? 'Marks the right option & answer line on each question' : 'Highlights & marks the right option'}
          icon="✅"
          checked={opts.bookAnswer}
          onChange={v => {
            if (v) {
              patch(isExam ? { bookAnswer: true, ...(answerMode === 'none' ? { answers: 'inline' } : {}) } : { bookAnswer: true, ...(answerMode !== 'inline' ? { answers: 'inline' } : {}) });
            } else {
              patch(isExam ? { bookAnswer: false, ...(answerMode === 'inline' ? { answers: 'key' } : {}) } : { bookAnswer: false });
            }
          }}
        />
        {showUserToggle && (
          <SwitchRow
            label="Your answer"
            hint="Marks the option you picked"
            icon="🙋"
            checked={userChecked}
            onChange={v => (isExam ? patch({ examShowUser: v }) : setPrefs({ showUserAnswer: v }))}
          />
        )}
        <SwitchRow label="Book rationale" hint="The explanation from your notes" icon="📖" checked={opts.book} onChange={v => { patch({ book: v }); session?.onRationalePrefsChange?.({ showBook: v, showAi: opts.ai }); }} />
        <SwitchRow label="AI rationale" hint="Explanations written by your AI key" icon="💡" checked={opts.ai} onChange={v => { patch({ ai: v }); session?.onRationalePrefsChange?.({ showBook: opts.book, showAi: v }); }} />
      </PopupShell>

      <PopupShell open={popup === 'layout'} onClose={() => setPopup(null)} title={isExam ? 'Exam Paper Layout' : 'Pro Max Style & Layout'} subtitle={isExam ? 'B&W print paper · columns & size' : 'Visual edition, columns & typography'} icon={<Palette className="h-4 w-4" />} testId="popup-layout">
        {isExam && (
          <div className="rounded-2xl border border-border bg-foreground/[0.04] px-3 py-2 text-[11px] font-semibold text-foreground/70">
            Paper mode uses crisp ink-saver Monochrome B&amp;W for clean exam printing.
          </div>
        )}
        <PopupSection title="Document Style">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Document style">
            {REPORT_THEME_LIST.map(t => {
              const active = activeLayoutTheme === t.id;
              const sw = getThemeSwatches(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPrefs({ layoutTheme: t.id })}
                  className={`flex items-start gap-2.5 rounded-2xl border p-2.5 text-left transition-all active:scale-[0.98] ${
                    active ? 'border-primary bg-primary/12 shadow-sm' : 'border-border bg-card/70 hover:border-primary/35'
                  }`}
                >
                  <div className="flex flex-col gap-0.5 pt-0.5 shrink-0" aria-hidden="true">
                    <span className="h-3.5 w-3.5 rounded-md border border-white/40 shadow-sm" style={{ backgroundColor: sw[0] }} />
                    <span className="h-1.5 w-3.5 rounded-full" style={{ backgroundColor: sw[2] }} />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-black text-foreground">{t.name}</p>
                    <p className="line-clamp-2 text-[9.5px] leading-snug text-foreground/55 mt-0.5">{t.tagline}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </PopupSection>
        <PopupSection title="Columns">
          <ChoiceList label="Columns" value={prefs.columns} onSelect={v => { setPrefs({ columns: v === 1 ? 1 : 2 }); setPopup(null); }} options={[{ value: 2, label: '2 columns', hint: 'Compact, fits more per page', icon: '▥' }, { value: 1, label: '1 column', hint: 'Wide, easiest to read', icon: '▭' }]} />
        </PopupSection>
        <PopupSection title="Text size">
          <ChoiceList label="Text size" value={prefs.fontSize} onSelect={v => { setPrefs({ fontSize: v }); setPopup(null); }} options={[{ value: 'sm', label: 'Small', icon: 'A' }, { value: 'md', label: 'Medium', icon: 'A' }, { value: 'lg', label: 'Large', icon: 'A' }]} />
        </PopupSection>
        <PopupSection title="Paper size">
          <ChoiceList label="Paper size" value={prefs.paper} onSelect={v => { setPrefs({ paper: v }); setPopup(null); }} options={[{ value: 'a4', label: 'A4 Standard', icon: '📄' }, { value: 'letter', label: 'US Letter', icon: '📄' }]} />
        </PopupSection>
      </PopupShell>

      <PopupShell open={popup === 'questions'} onClose={() => setPopup(null)} title="Questions" subtitle="Level and order" icon="🎚️" testId="popup-questions">
        <PopupSection title="Level">
          <ChoiceList label="Level" value={opts.difficulty} onSelect={v => { patch({ difficulty: v }); setPopup(null); }} options={[
            { value: 'all', label: 'All levels', icon: '🎯' }, { value: 'easy', label: 'Easy', icon: '🟢' }, { value: 'medium', label: 'Medium', icon: '🟡' }, { value: 'hard', label: 'Hard', icon: '🔴' },
          ]} />
        </PopupSection>
        <PopupSection title="Order">
          <ChoiceList label="Order" value={opts.order} onSelect={v => { patch({ order: v }); session?.onOrderChange?.(v); setPopup(null); }} options={[
            { value: 'attempt', label: 'Attempt order', hint: 'The order you answered them in', icon: '⏱️' }, { value: 'original', label: 'Book order', hint: 'The order in your book / notes', icon: '📚' },
          ]} />
        </PopupSection>
      </PopupShell>

      {/* Pro Max Save / Share Formats Bottom Sheet */}
      {menu && (
        <div className="fixed inset-0 flex items-end bg-black/55 backdrop-blur-sm" style={{ zIndex: 'calc(var(--qmp-z-panel) + 20)' }} onClick={() => setMenu(false)} role="dialog" aria-modal="true" aria-label="Download or share">
          <div className="w-full rounded-t-3xl border-t border-border bg-card p-4 pb-6" style={{ paddingBottom: 'calc(var(--qmp-inset-bottom, 0px) + 20px)' }} onClick={e => e.stopPropagation()}>
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-foreground/15" />
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">Export &amp; Share</h3>
                <p className="text-[11px] text-foreground/50">{isExam ? 'Monochrome B&W Paper' : `${activeThemeMeta.name} style`} · {total} page{total === 1 ? '' : 's'}</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setMenu(false)} className="grid h-8 w-8 place-items-center rounded-full bg-foreground/6"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {FORMATS.map(f => (
                <button key={f.fmt} type="button" onClick={() => void doExport(f.fmt)} className="flex flex-col gap-1.5 rounded-2xl border border-border bg-background/65 p-3 text-left transition-all hover:border-primary/40 active:scale-[0.98]">
                  <div className="flex items-center justify-between">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/12 text-primary"><f.Icon className="h-4 w-4" /></span>
                    <Download className="h-3.5 w-3.5 text-foreground/35" />
                  </div>
                  <div>
                    <span className="block text-xs font-black">{f.label}</span>
                    <span className="block text-[10px] text-foreground/50">{f.sub}</span>
                  </div>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => void doExport('pdf', true)} className="mt-2.5 flex w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-primary to-[hsl(var(--ag-partner,var(--accent)))] p-3.5 text-left text-primary-foreground shadow-lg shadow-primary/25 active:scale-[0.99]">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/20"><Share2 className="h-5 w-5" /></span>
              <span className="flex-1"><span className="block text-sm font-black">Share PDF Report</span><span className="block text-[11px] opacity-85">WhatsApp, Telegram, Drive, Email…</span></span>
            </button>
            <p className="mt-3 text-center text-[10px] text-foreground/45">Generated 100% offline. Saved to Downloads/RJ QUIZ on Android.</p>
          </div>
        </div>
      )}

      {busy && (
        <div className="fixed inset-0 grid place-items-center bg-black/55 backdrop-blur-sm" style={{ zIndex: 'calc(var(--qmp-z-panel) + 30)' }} role="status" aria-live="polite">
          <div className="flex w-64 flex-col items-center gap-3 rounded-3xl border border-border bg-card p-6 shadow-2xl">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="text-center text-sm font-black">{busy}</p>
            <p className="text-center text-[11px] text-foreground/50">No internet needed</p>
          </div>
        </div>
      )}
    </div>
    </OverlayLayer>
  );
}

function emptyWhy(kind: ReportKind, hasData: boolean): string {
  if (!hasData) return 'The question details for this quiz are not on this device, so a report cannot be built. Open the quiz once while online to cache it.';
  if (kind === 'wrong') return 'No mistakes match these options. Great work!';
  if (kind === 'skipped') return 'No skipped questions match these options.';
  if (kind === 'correct') return 'No correct answers match these options.';
  return 'No questions match the current level or filters. Try "Level: All".';
}

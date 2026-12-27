import { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, BarChart3, Activity, Trophy, Target, TrendingUp, TrendingDown, CalendarDays, ChevronRight, Sparkles, Clock } from 'lucide-react';
import type { QuizResult } from '../../types/quiz';
import {
  QUIZ_PERIODS,
  buildQuizReport,
  fmtStudyMinutes,
  quizDeltaLabel,
  quizVerdict,
  type QuizPeriodId,
} from '../../utils/quizProgressReport';
import { getLocalDateKey } from '../../utils/statsHelpers';

interface Props {
  history: QuizResult[];
  dailyGoal: number;
  dailyQuestionGoal: number;
  weeklyGoal?: number;
  weeklyQuestionGoal?: number;
  onOpenCalendar?: () => void;
  onStartQuiz?: () => void;
}

const STORE_KEY = 'qmp_progress_shelf_v1';

function loadSaved(): { period: QuizPeriodId; from: string; to: string; graph: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
    if (raw && QUIZ_PERIODS.some(p => p.id === raw.period)) {
      return {
        period: raw.period,
        from: raw.from || '',
        to: raw.to || '',
        graph: typeof raw.graph === 'boolean' ? raw.graph : true,
      };
    }
  } catch { /* ignore */ }
  return { period: 'today', from: '', to: '', graph: true };
}

function HeroRing({ pct, size = 104 }: { pct: number; size?: number }) {
  const stroke = 8.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, pct)) / 100)}
        className="transition-[stroke-dashoffset] duration-700 ease-out"
      />
    </svg>
  );
}

function MiniRing({ pct, size = 34, color }: { pct: number; size?: number; color: string }) {
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--border))" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0, Math.min(100, pct)) / 100)}
        className="transition-[stroke-dashoffset] duration-700 ease-out"
      />
    </svg>
  );
}

function DeltaPill({ now, before, unit }: { now: number; before: number; unit: string }) {
  const d = quizDeltaLabel(now, before);
  if (!d) return null;
  const Icon = d.up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${d.up ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
      <Icon className="w-3 h-3" /> {d.text} vs {unit}
    </span>
  );
}

export default function ProgressGoalsShelf({
  history,
  dailyGoal,
  dailyQuestionGoal,
  weeklyGoal,
  weeklyQuestionGoal,
  onOpenCalendar,
}: Props) {
  const init = useRef(loadSaved()).current;
  const today = getLocalDateKey(new Date());
  const [period, setPeriod] = useState<QuizPeriodId>(init.period);
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to || today);
  const [showGraph, setShowGraph] = useState(init.graph);
  const [graphKind, setGraphKind] = useState<'bar' | 'line'>('bar');
  const [graphMetric, setGraphMetric] = useState<'questions' | 'accuracy' | 'minutes'>('questions');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ period, from, to, graph: showGraph })); } catch { /* ignore */ }
  }, [period, from, to, showGraph]);

  useEffect(() => { setActiveIdx(null); }, [period, from, to, graphMetric, graphKind]);

  const report = useMemo(
    () => buildQuizReport(
      { history, dailyGoal, dailyQuestionGoal, weeklyGoal, weeklyQuestionGoal },
      period,
      period === 'custom' ? { from: from || to, to: to || today } : undefined,
      today,
    ),
    [history, dailyGoal, dailyQuestionGoal, weeklyGoal, weeklyQuestionGoal, period, from, to, today],
  );

  // Live Today strip (always reflects Today regardless of range pill)
  const todayReport = useMemo(
    () => buildQuizReport({ history, dailyGoal, dailyQuestionGoal }, 'today', undefined, today),
    [history, dailyGoal, dailyQuestionGoal, today],
  );
  const todayQuizPct = Math.min(100, Math.round((todayReport.quizzes / Math.max(1, dailyGoal)) * 100));
  const todayQsPct = Math.min(100, Math.round((todayReport.questions / Math.max(1, dailyQuestionGoal)) * 100));
  const allTodayMet = todayQuizPct >= 100 && todayQsPct >= 100;

  const prevUnit = period === 'today' ? 'yesterday' : period === 'yesterday' ? 'day before' : 'previous';
  const subjectTotalQs = report.subjects.reduce((a, s) => a + s.questions, 0) || 1;

  // Graph data adapts seamlessly to single-day (time-of-day OR subject) vs multi-day ranges
  const seriesPts = useMemo(() => {
    if (report.days > 1) return report.series;
    return report.intraday;
  }, [report.days, report.series, report.intraday]);

  const getMetricValue = (p: { questions: number; accuracy: number; minutes: number }) =>
    graphMetric === 'questions' ? p.questions : graphMetric === 'accuracy' ? p.accuracy : p.minutes;

  const maxGraphVal = Math.max(1, ...seriesPts.map(getMetricValue), graphMetric === 'accuracy' ? 100 : 1);
  const activePt = activeIdx !== null && seriesPts[activeIdx] ? seriesPts[activeIdx] : null;

  const svgW = 300;
  const svgH = 88;
  const lineCoords = seriesPts.map((p, i) => {
    const x = seriesPts.length <= 1 ? svgW / 2 : (i / (seriesPts.length - 1)) * (svgW - 18) + 9;
    const y = svgH - 12 - ((getMetricValue(p) / maxGraphVal) * (svgH - 22));
    return { x, y, i, p };
  });
  const polyPath = lineCoords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = lineCoords.length > 0
    ? `${polyPath} L ${lineCoords[lineCoords.length - 1].x.toFixed(1)} ${svgH - 8} L ${lineCoords[0].x.toFixed(1)} ${svgH - 8} Z`
    : '';

  return (
    <section
      aria-label="Progress and Goals Shelf"
      className="rounded-3xl overflow-hidden shadow-lg border border-border/40 bg-card transition-all"
    >
      {/* ─── Theme-adaptive Hero Card matching RJ Tracker Pro's Progress & Goals Shelf ─── */}
      <div
        className="px-5 pt-4 pb-5 text-primary-foreground relative overflow-hidden"
        style={{
          background: 'linear-gradient(135deg, color-mix(in srgb, hsl(var(--primary)) 84%, #000) 0%, hsl(var(--primary)) 55%, color-mix(in srgb, hsl(var(--ag-partner, var(--accent))) 44%, hsl(var(--primary)) 56%) 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full opacity-25"
          style={{ background: 'radial-gradient(circle, hsl(var(--ag-partner, var(--accent))) 0%, transparent 70%)' }}
        />

        {/* Top header row: Label + Title + Graph toggle */}
        <div className="relative flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary-foreground/80">Progress &amp; Goals Shelf</p>
            <p className="text-[16px] font-extrabold leading-tight truncate mt-0.5">{report.title}</p>
            <p className="text-[11px] text-primary-foreground/80 truncate">{report.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowGraph(v => !v)}
            aria-pressed={showGraph}
            className={`h-8 px-3 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 transition-all active:scale-95 shrink-0 ${
              showGraph ? 'bg-primary-foreground text-primary shadow-md' : 'bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>
        </div>

        {/* Range filter pills: Today | Yesterday | 1 week | 30 days | Custom | Complete */}
        <div role="tablist" aria-label="Progress time range" className="relative flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1 mb-3">
          {QUIZ_PERIODS.map(p => {
            const on = p.id === period;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setPeriod(p.id)}
                className={`shrink-0 px-3 h-8 rounded-full text-[11px] font-bold transition-all active:scale-95 ${
                  on ? 'bg-primary-foreground text-primary shadow-md' : 'bg-primary-foreground/15 text-primary-foreground hover:bg-primary-foreground/25'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {period === 'custom' && (
          <div className="relative grid grid-cols-2 gap-2 mb-3 rounded-2xl bg-black/20 p-2 backdrop-blur-sm">
            <label className="text-[10px] text-primary-foreground/85">
              From
              <input
                type="date"
                value={from || report.from}
                max={to || today}
                onChange={e => setFrom(e.target.value)}
                className="mt-0.5 w-full rounded-xl bg-primary-foreground/15 px-2.5 h-8 text-[11px] text-primary-foreground font-semibold outline-none"
              />
            </label>
            <label className="text-[10px] text-primary-foreground/85">
              To
              <input
                type="date"
                value={to || report.to}
                min={from || undefined}
                max={today}
                onChange={e => setTo(e.target.value)}
                className="mt-0.5 w-full rounded-xl bg-white/15 px-2.5 h-8 text-[11px] text-white font-semibold outline-none"
              />
            </label>
          </div>
        )}

        {/* Radial Ring + Headline Questions & Accuracy Summary */}
        <div className="relative flex items-center gap-4 pt-0.5">
          <div className="relative shrink-0">
            <HeroRing pct={report.score} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[22px] font-black leading-none tabular-nums">{report.score}%</span>
              <span className="text-[9px] uppercase tracking-widest text-white/75 mt-1">of goal</span>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[28px] font-black leading-none tracking-tight tabular-nums">
              {report.questions} <span className="text-[15px] font-bold text-white/85">Qs</span>
            </p>
            <p className="text-[12px] text-white/85 mt-1 font-medium">
              {report.quizzes} quiz{report.quizzes === 1 ? '' : 'zes'} · {report.accuracyPct}% acc · {fmtStudyMinutes(report.minutes)}
            </p>
            <p className="text-[11px] text-white/80 mt-2 leading-snug line-clamp-2">{quizVerdict(report)}</p>
          </div>
        </div>
      </div>

      {/* ─── White/Card Body Section ─── */}
      <div className="px-4 py-4 space-y-3">
        {/* Today's Goals Command Strip — redirects straight to Stats Calendar */}
        <button
          type="button"
          onClick={onOpenCalendar}
          className={`w-full text-left rounded-2xl p-3 border transition-all active:scale-[0.99] cursor-pointer ${
            allTodayMet
              ? 'bg-emerald-500/8 border-emerald-500/25 hover:border-emerald-500/45'
              : 'bg-muted/20 border-border/40 hover:bg-muted/35 hover:border-primary/30'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${allTodayMet ? 'bg-emerald-500/20 text-emerald-500' : 'bg-primary/15 text-primary'}`}>
                {allTodayMet ? <Sparkles className="w-3.5 h-3.5" /> : <Target className="w-3.5 h-3.5" />}
              </div>
              <div className="min-w-0">
                <h4 className="text-[11px] font-black text-foreground uppercase tracking-wider leading-none truncate">
                  Today&apos;s Goals Status
                </h4>
                <p className="text-[9px] font-bold text-muted-foreground mt-0.5 truncate">
                  {allTodayMet ? 'All daily targets achieved! 🌟' : 'Tap to open Calendar & Daily Quiz Log'}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[9px] font-bold bg-primary/10 text-primary shrink-0">
              <CalendarDays className="w-3 h-3" /> Calendar <ChevronRight className="w-3 h-3" />
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex items-center gap-2.5 bg-card/85 rounded-xl p-2 border border-border/30">
              <div className="relative flex items-center justify-center shrink-0">
                <MiniRing pct={todayQsPct} color="#10B981" />
                <span className="absolute text-[9px] font-black text-emerald-500 tabular-nums">{todayQsPct}%</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-black text-foreground leading-none tabular-nums">
                  {todayReport.questions}<span className="text-muted-foreground text-[10px]">/{dailyQuestionGoal}</span>
                </p>
                <p className="text-[9px] text-muted-foreground font-semibold mt-0.5">Question Target</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 bg-card/85 rounded-xl p-2 border border-border/30">
              <div className="relative flex items-center justify-center shrink-0">
                <MiniRing pct={todayQuizPct} color="hsl(var(--primary))" />
                <span className="absolute text-[9px] font-black text-primary tabular-nums">{todayQuizPct}%</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-black text-foreground leading-none tabular-nums">
                  {todayReport.quizzes}<span className="text-muted-foreground text-[10px]">/{dailyGoal}</span>
                </p>
                <p className="text-[9px] text-muted-foreground font-semibold mt-0.5">Daily Quizzes</p>
              </div>
            </div>
          </div>
        </button>

        {/* 3-Tile Period Stats Strip */}
        <div className="grid grid-cols-3 gap-2">
          {[
            {
              k: 'Questions',
              v: String(report.questions),
              sub: `goal ${report.goalQuestions}`,
              d: report.prev ? { n: report.questions, b: report.prev.questions } : null,
            },
            {
              k: 'Accuracy',
              v: `${report.accuracyPct}%`,
              sub: `${report.quizzes} quiz${report.quizzes === 1 ? '' : 'zes'}`,
              d: report.prev ? { n: report.quizzes, b: report.prev.quizzes } : null,
            },
            {
              k: 'Active days',
              v: `${report.activeDays}/${report.days}`,
              sub: report.avgPerActiveDay ? `${report.avgPerActiveDay} Qs/day` : fmtStudyMinutes(report.minutes),
              d: null,
            },
          ].map(tile => (
            <div key={tile.k} className="rounded-2xl border border-border/30 bg-muted/20 px-2.5 py-2.5 text-center">
              <p className="text-[9px] font-black uppercase tracking-[0.12em] text-muted-foreground">{tile.k}</p>
              <p className="text-[16px] font-black tabular-nums text-foreground leading-tight mt-0.5">{tile.v}</p>
              <p className="text-[9px] text-muted-foreground min-h-[12px]">{tile.sub}</p>
              {tile.d && <div className="mt-0.5"><DeltaPill now={tile.d.n} before={tile.d.b} unit={prevUnit} /></div>}
            </div>
          ))}
        </div>

        {/* Interactive Graph Panel — supports Today (intraday), Yesterday, 1 week, 30 days, Custom & Complete */}
        {showGraph && (
          <div className="rounded-2xl border border-border/30 bg-muted/15 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground">
                  {report.days === 1 ? `${report.title} Activity Graph` : `${report.title} Trend Graph`}
                </p>
                {activePt ? (
                  <p className="text-[11px] font-bold text-primary mt-0.5">
                    {activePt.label}: {activePt.questions} Qs · {activePt.accuracy}% acc · {fmtStudyMinutes(activePt.minutes)}
                  </p>
                ) : report.best ? (
                  <p className="text-[10px] font-semibold text-muted-foreground inline-flex items-center gap-1 mt-0.5">
                    <Trophy className="w-3 h-3 text-amber-500" /> Best {report.best.questions} Qs ({report.best.quizzes} quizzes)
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-1">
                <div className="inline-flex rounded-xl bg-muted/40 p-0.5 border border-border/25 text-[10px] font-bold">
                  {([
                    ['questions', 'Qs'],
                    ['accuracy', 'Acc%'],
                    ['minutes', 'Time'],
                  ] as const).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setGraphMetric(m)}
                      className={`px-2 py-1 rounded-lg transition-all ${graphMetric === m ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="inline-flex rounded-xl bg-muted/40 p-0.5 border border-border/25">
                  <button
                    type="button"
                    onClick={() => setGraphKind('bar')}
                    aria-label="Bar chart"
                    className={`p-1 rounded-lg transition-all ${graphKind === 'bar' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setGraphKind('line')}
                    aria-label="Line chart"
                    className={`p-1 rounded-lg transition-all ${graphKind === 'line' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {graphKind === 'bar' ? (
              <>
                <div className="flex items-end gap-1 h-24 pt-1" role="img" aria-label="Quiz progress bar graph">
                  {seriesPts.map((p, i) => {
                    const v = getMetricValue(p);
                    const sel = activeIdx === i;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActiveIdx(sel ? null : i)}
                        className="flex-1 min-w-0 flex flex-col items-center justify-end h-full focus:outline-none"
                        title={`${p.label}: ${p.questions} Qs · ${p.accuracy}%`}
                      >
                        <div
                          className={`w-full rounded-t-md transition-all duration-300 ${
                            v > 0
                              ? sel
                                ? 'bg-primary ring-2 ring-primary/40'
                                : 'bg-gradient-to-t from-primary to-primary/60'
                              : 'bg-muted/50'
                          }`}
                          style={{ height: `${Math.max(v > 0 ? 10 : 4, (v / maxGraphVal) * 100)}%` }}
                        />
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-1">
                  {seriesPts.map((p, i) => (
                    <span key={i} className={`flex-1 min-w-0 text-center text-[8px] font-semibold truncate ${activeIdx === i ? 'text-primary font-black' : 'text-muted-foreground'}`}>
                      {seriesPts.length > 16 && i % 3 ? '' : p.label}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="space-y-1">
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-24 overflow-visible" role="img" aria-label="Quiz trend graph">
                  <defs>
                    <linearGradient id="qmp-shelf-area-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  {areaPath && <path d={areaPath} fill="url(#qmp-shelf-area-grad)" />}
                  {polyPath && <path d={polyPath} fill="none" stroke="hsl(var(--primary))" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
                  {lineCoords.map(c => (
                    <g key={c.i} onClick={() => setActiveIdx(activeIdx === c.i ? null : c.i)} className="cursor-pointer">
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={activeIdx === c.i ? 5 : 3.2}
                        fill={activeIdx === c.i ? 'hsl(var(--primary))' : 'hsl(var(--card))'}
                        stroke="hsl(var(--primary))"
                        strokeWidth="2"
                      />
                    </g>
                  ))}
                </svg>
                <div className="flex gap-1">
                  {seriesPts.map((p, i) => (
                    <span key={i} className={`flex-1 min-w-0 text-center text-[8px] font-semibold truncate ${activeIdx === i ? 'text-primary font-black' : 'text-muted-foreground'}`}>
                      {seriesPts.length > 16 && i % 3 ? '' : p.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Subject breakdown bar */}
        {report.subjects.length > 0 && (
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground mb-1.5">Subject Coverage</p>
            <div className="flex h-2.5 rounded-full overflow-hidden bg-muted/40">
              {report.subjects.map(s => (
                <div key={s.name} style={{ width: `${(s.questions / subjectTotalQs) * 100}%`, backgroundColor: s.color }} title={`${s.name}: ${s.questions} Qs`} />
              ))}
            </div>
            <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
              {report.subjects.slice(0, 6).map(s => (
                <li key={s.name} className="flex items-center gap-1.5 min-w-0 text-[11px]">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="font-semibold text-foreground truncate">{s.name}</span>
                  <span className="ml-auto font-bold text-muted-foreground tabular-nums shrink-0">{s.questions} Qs</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Footer Streak + Study Time strip */}
        <div className="flex items-center justify-between rounded-2xl bg-muted/20 border border-border/25 px-3 py-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-foreground">
            <Flame className="w-4 h-4 text-orange-500" /> {report.streak}-day streak
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
            <Clock className="w-3.5 h-3.5" /> {fmtStudyMinutes(report.minutes)} total · {report.quizzes} quizzes
          </span>
        </div>
      </div>
    </section>
  );
}

import { useState, useMemo } from 'react';
import {
  BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  ChevronDown, ChevronRight, Clock, HelpCircle, CalendarDays, Target, TrendingUp,
} from 'lucide-react';
import { QuizResult } from '../../types/quiz';
import { fmtDuration, formatTime, getScoreTextClass } from '../../utils/scoring';
import { formatDateDMY, parseLocalDateInput, parseLocalDateInputEnd } from '../../utils/dateFormat';
import { getLocalDateKey, normalizeTimestampMs, safeAccuracy, safeTimeTaken } from '../../utils/statsHelpers';
import OverflowText from '../shared/OverflowText';
import { DmyDateInput } from '../ui/DmyDateInput';

type HubWindow = 'month' | '7d' | '15d' | '30d' | 'all' | 'custom';

const SUBJECT_PALETTE = [
  'hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))', '#06b6d4', '#f97316', '#ec4899',
];

const DIFF_PALETTE = [
  { key: 'easy', label: 'Easy', color: '#10b981' },
  { key: 'medium', label: 'Medium', color: '#f59e0b' },
  { key: 'hard', label: 'Hard', color: '#ef4444' },
] as const;

const CHART_TOOLTIP_STYLE = {
  background: 'hsl(var(--card))',
  border: '1px solid hsl(var(--border))',
  borderRadius: '12px',
  fontSize: '11px',
  color: 'hsl(var(--foreground))',
};

/** ── Daily Quiz Hub Card (Time-of-day rhythm & period KPIs, mirroring RJ Tracker ChartsView) ── */
export function DailyQuizHubCard({ history, onOpenStudyTime }: { history: QuizResult[]; onOpenStudyTime?: () => void }) {
  const [hubOpen, setHubOpen] = useState<boolean>(() => {
    try { return localStorage.getItem('qmp_daily_hub_open') !== 'false'; } catch { return true; }
  });
  const [win, setWin] = useState<HubWindow>('month');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const toggleHub = () => {
    setHubOpen(prev => {
      const next = !prev;
      try { localStorage.setItem('qmp_daily_hub_open', String(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const scoped = useMemo(() => {
    const now = new Date();
    if (win === 'all') return history;
    if (win === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
      return history.filter(r => normalizeTimestampMs(r.timestamp) >= start);
    }
    if (win === 'custom') {
      const from = fromDate ? parseLocalDateInput(fromDate) : 0;
      const to = toDate ? parseLocalDateInputEnd(toDate) : Infinity;
      return history.filter(r => {
        const ts = normalizeTimestampMs(r.timestamp);
        return ts > 0 && ts >= from && ts <= to;
      });
    }
    const days = win === '7d' ? 7 : win === '15d' ? 15 : 30;
    const start = now.getTime() - days * 86400000;
    return history.filter(r => normalizeTimestampMs(r.timestamp) >= start);
  }, [history, win, fromDate, toDate]);

  const stats = useMemo(() => {
    const totalSec = scoped.reduce((s, r) => s + safeTimeTaken(r), 0);
    const totalQs = scoped.reduce((s, r) => s + (Number(r.totalQuestions) || 0), 0);
    const activeDays = new Set(scoped.map(r => getLocalDateKey(normalizeTimestampMs(r.timestamp))).filter(Boolean)).size;
    const avgAcc = scoped.length
      ? Math.round(scoped.reduce((s, r) => s + safeAccuracy(r), 0) / scoped.length)
      : 0;

    const slots = [
      { id: 'morning', label: 'Morning', icon: '🌅', sec: 0, quizzes: 0 },
      { id: 'afternoon', label: 'Afternoon', icon: '☀️', sec: 0, quizzes: 0 },
      { id: 'evening', label: 'Evening', icon: '🌆', sec: 0, quizzes: 0 },
      { id: 'night', label: 'Night', icon: '🌙', sec: 0, quizzes: 0 },
    ];
    scoped.forEach(r => {
      const h = new Date(normalizeTimestampMs(r.timestamp)).getHours();
      const idx = h >= 6 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 21 ? 2 : 3;
      slots[idx].sec += safeTimeTaken(r);
      slots[idx].quizzes += 1;
    });
    const slotRows = slots.map(s => ({
      ...s,
      share: totalSec > 0 ? Math.round((s.sec / totalSec) * 100) : 0,
    }));

    return { totalSec, totalQs, activeDays, avgAcc, slotRows };
  }, [scoped]);

  return (
    <div className="glass-card p-4 space-y-3.5 animate-fade-in">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={toggleHub}
          aria-expanded={hubOpen}
          data-testid="daily-hub-toggle"
          className="flex items-center gap-2 text-left min-w-0 group"
        >
          <div className="min-w-0">
            <h3 className="text-sm font-black text-foreground flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-primary shrink-0" />
              <span>Daily Quiz Hub</span>
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-foreground/[0.06] border border-border text-foreground/55 group-hover:text-foreground transition-colors ml-0.5">
                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${hubOpen ? 'rotate-180' : ''}`} />
              </span>
            </h3>
            <p className="text-[10px] font-semibold text-foreground/45 mt-0.5 truncate">
              {hubOpen
                ? 'Focus rhythm across Morning, Afternoon, Evening & Night'
                : `${fmtDuration(stats.totalSec)} · ${stats.totalQs} Qs · ${stats.activeDays}d · ${stats.avgAcc}% avg`}
            </p>
          </div>
        </button>

        {hubOpen && (
          <div className="flex items-center gap-1 flex-wrap">
            {([
              { id: 'month', label: 'Month' },
              { id: '7d', label: '7d' },
              { id: '15d', label: '15d' },
              { id: '30d', label: '30d' },
              { id: 'all', label: 'All' },
              { id: 'custom', label: 'Custom' },
            ] as const).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWin(opt.id)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all ${
                  win === opt.id
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-foreground/[0.04] text-foreground/55 border-border hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {hubOpen && (
        <>
      {win === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <DmyDateInput
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
            aria-label="Hub start date"
            className="rounded-xl bg-foreground/[0.04] border border-border px-2.5 py-1.5 text-xs text-foreground"
          />
          <DmyDateInput
            value={toDate}
            onChange={e => setToDate(e.target.value)}
            aria-label="Hub end date"
            className="rounded-xl bg-foreground/[0.04] border border-border px-2.5 py-1.5 text-xs text-foreground"
          />
        </div>
      )}

      {/* 4 Top Hub KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {onOpenStudyTime ? (
          <button
            type="button"
            onClick={onOpenStudyTime}
            className="rounded-xl bg-foreground/[0.03] border border-border p-2.5 text-left hover:border-primary/35 active:scale-[0.98] transition-all cursor-pointer"
          >
            <div className="flex items-center gap-1 text-[10px] font-bold text-foreground/50">
              <Clock className="w-3 h-3 text-primary" /> Study Time
            </div>
            <div className="text-base font-black text-foreground mt-0.5">{fmtDuration(stats.totalSec)}</div>
          </button>
        ) : (
          <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
            <div className="flex items-center gap-1 text-[10px] font-bold text-foreground/50">
              <Clock className="w-3 h-3 text-primary" /> Study Time
            </div>
            <div className="text-base font-black text-foreground mt-0.5">{fmtDuration(stats.totalSec)}</div>
          </div>
        )}
        <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
          <div className="flex items-center gap-1 text-[10px] font-bold text-foreground/50">
            <HelpCircle className="w-3 h-3 text-emerald-500" /> Questions
          </div>
          <div className="text-base font-black text-foreground mt-0.5">{stats.totalQs}</div>
        </div>
        <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
          <div className="flex items-center gap-1 text-[10px] font-bold text-foreground/50">
            <CalendarDays className="w-3 h-3 text-sky-500" /> Active Days
          </div>
          <div className="text-base font-black text-foreground mt-0.5">{stats.activeDays}</div>
        </div>
        <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
          <div className="flex items-center gap-1 text-[10px] font-bold text-foreground/50">
            <Target className="w-3 h-3 text-amber-500" /> Avg Accuracy
          </div>
          <div className="text-base font-black text-emerald-500 mt-0.5">{stats.avgAcc}%</div>
        </div>
      </div>

      {/* 4 Time-of-Day Rhythm Cards (matching top of Screenshot 4) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stats.slotRows.map(slot => (
          <div key={slot.id} className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
            <div className="text-[10px] font-bold text-foreground/55 flex items-center gap-1">
              <span>{slot.icon}</span>
              <span>{slot.label}</span>
            </div>
            <div className="text-sm font-black text-foreground mt-1">
              {slot.sec > 0 ? fmtDuration(slot.sec) : '—'}
            </div>
            <div className="text-[10px] font-semibold text-foreground/45 mt-0.5">
              {slot.quizzes} quiz{slot.quizzes === 1 ? '' : 'zes'} · {slot.share}%
            </div>
          </div>
        ))}
      </div>
        </>
      )}
    </div>
  );
}

/** ── Subjects Progress BarChart + Expandable Per-Subject Quiz Accordion (matches RJ Tracker ChartsView) ── */
export function SubjectReportSection({
  data,
  onViewResult,
}: {
  data: QuizResult[];
  onViewResult?: (r: QuizResult) => void;
}) {
  const [openSubject, setOpenSubject] = useState<string | null>(null);

  const subjectRows = useMemo(() => {
    const map = new Map<string, { subject: string; quizzes: QuizResult[]; totalQs: number; totalSec: number; pctSum: number }>();
    data.forEach(r => {
      const subj = (r.subject || 'General').trim() || 'General';
      const entry = map.get(subj) || { subject: subj, quizzes: [], totalQs: 0, totalSec: 0, pctSum: 0 };
      entry.quizzes.push(r);
      entry.totalQs += r.totalQuestions;
      entry.totalSec += r.timeTaken;
      entry.pctSum += r.percentage;
      map.set(subj, entry);
    });
    return Array.from(map.values())
      .map((s, idx) => ({
        ...s,
        color: SUBJECT_PALETTE[idx % SUBJECT_PALETTE.length],
        avgPct: Math.round(s.pctSum / Math.max(s.quizzes.length, 1)),
        shortName: s.subject.length > 14 ? s.subject.slice(0, 12) + '…' : s.subject,
        timeMins: Math.max(1, Math.round(s.totalSec / 60)),
      }))
      .sort((a, b) => b.quizzes.length - a.quizzes.length || b.avgPct - a.avgPct);
  }, [data]);

  if (subjectRows.length === 0) return null;

  return (
    <div className="glass-card p-4 space-y-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[10px] font-black text-foreground/45 uppercase tracking-widest">📚 Subject Report</p>
          <h3 className="text-sm font-black text-foreground mt-0.5">Subjects Accuracy & Breakdown</h3>
        </div>
        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20">
          {subjectRows.length} subject{subjectRows.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* BarChart matching RJ Study Tracker Subjects Progress */}
      <div className="h-[210px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={subjectRows}
            margin={{ top: 6, right: 8, left: -18, bottom: subjectRows.length > 4 ? 18 : 4 }}
          >
            <XAxis
              dataKey="shortName"
              interval={subjectRows.length <= 8 ? 0 : Math.ceil(subjectRows.length / 6) - 1}
              angle={subjectRows.length > 4 ? -22 : 0}
              textAnchor={subjectRows.length > 4 ? 'end' : 'middle'}
              height={subjectRows.length > 4 ? 46 : 26}
              tick={{ fontSize: 10, fill: 'hsl(var(--foreground) / 0.65)' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: 'hsl(var(--foreground) / 0.45)' }} axisLine={false} tickLine={false} />
            <Tooltip
              contentStyle={CHART_TOOLTIP_STYLE}
              formatter={(value: number) => [`${value}%`, 'Avg Score']}
              labelFormatter={(_label, payload) => payload?.[0]?.payload?.subject || ''}
            />
            <Bar dataKey="avgPct" radius={[6, 6, 0, 0]} maxBarSize={36}>
              {subjectRows.map(s => (
                <Cell key={s.subject} fill={s.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Explicit Color Legend Strip */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 border-t border-border/40">
        {subjectRows.map(s => (
          <span key={`legend-${s.subject}`} className="inline-flex items-center gap-1.5 text-[10px] font-bold text-foreground/75 max-w-full">
            <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} />
            <span className="truncate max-w-[130px]">{s.subject}</span>
            <span className="text-foreground/45 tabular-nums">{s.avgPct}%</span>
          </span>
        ))}
      </div>

      {/* Expandable Detailed Breakdown Accordion */}
      <div className="space-y-2">
        {subjectRows.map(s => {
          const isOpen = openSubject === s.subject;
          return (
            <div key={s.subject} className="rounded-2xl border border-border bg-foreground/[0.025] overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenSubject(isOpen ? null : s.subject)}
                className="w-full p-3 text-left flex items-center gap-3 hover:bg-foreground/[0.03] transition-colors"
              >
                <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <OverflowText as="span" text={s.subject} className="text-xs font-black text-foreground flex-1 min-w-0">{s.subject}</OverflowText>
                    <span className="text-xs font-black" style={{ color: s.color }}>{s.avgPct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-foreground/10 mt-1.5 overflow-hidden">
                    <div className="h-full rounded-full transition-all" style={{ width: `${s.avgPct}%`, backgroundColor: s.color }} />
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-semibold text-foreground/45 mt-1">
                    <span>{s.quizzes.length} quiz{s.quizzes.length === 1 ? '' : 'zes'}</span>
                    <span>·</span>
                    <span>{s.totalQs} Qs</span>
                    <span>·</span>
                    <span>⏱ {fmtDuration(s.totalSec)}</span>
                  </div>
                </div>
                {isOpen
                  ? <ChevronDown className="w-4 h-4 text-foreground/45 flex-shrink-0" />
                  : <ChevronRight className="w-4 h-4 text-foreground/45 flex-shrink-0" />}
              </button>

              {isOpen && (
                <div className="px-3 pb-3 pt-1 border-t border-border/50 space-y-1.5 bg-background/40">
                  {s.quizzes.slice(0, 6).map((q, qi) => (
                    <button
                      key={q.id || `${q.timestamp}-${qi}`}
                      type="button"
                      onClick={() => onViewResult?.(q)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-foreground/[0.03] hover:bg-foreground/[0.06] border border-border/60 text-left transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-bold text-foreground truncate">{q.quizTitle || 'Quiz'}</div>
                        <div className="text-[9px] font-semibold text-foreground/45">
                          {formatDateDMY(q.timestamp)} · {q.correct}/{q.totalQuestions} · {formatTime(q.timeTaken)}
                        </div>
                      </div>
                      <span className={`text-[11px] font-black ${getScoreTextClass(q.percentage)}`}>
                        {q.percentage}%
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** ── 2-Column Donut Pie Distributions: Difficulty & Subject Study Time (matches RJ Tracker ChartsView) ── */
export function DistributionsGrid({
  byDiff,
  data,
}: {
  byDiff: { easy: { c: number; t: number }; medium: { c: number; t: number }; hard: { c: number; t: number } };
  data: QuizResult[];
}) {
  const diffSlices = useMemo(() => {
    const items = DIFF_PALETTE.map(d => ({
      name: d.label,
      value: byDiff[d.key].t,
      acc: byDiff[d.key].t > 0 ? Math.round((byDiff[d.key].c / byDiff[d.key].t) * 100) : 0,
      color: d.color,
    })).filter(i => i.value > 0);
    if (items.length > 0) return items;

    // Fallback for slim cloud-synced summaries before per-question hydration completes
    const fallbackMap = new Map<string, { value: number; accSum: number; count: number }>();
    data.forEach(r => {
      const rawDiff = (r.difficulty || 'mixed').toLowerCase();
      const key = rawDiff === 'easy' ? 'Easy' : rawDiff === 'hard' ? 'Hard' : rawDiff === 'medium' ? 'Medium' : 'Mixed';
      const cur = fallbackMap.get(key) || { value: 0, accSum: 0, count: 0 };
      cur.value += Number(r.totalQuestions) || 1;
      cur.accSum += safeAccuracy(r);
      cur.count += 1;
      fallbackMap.set(key, cur);
    });
    const fallbackColors: Record<string, string> = { Easy: '#10b981', Medium: '#f59e0b', Hard: '#ef4444', Mixed: 'hsl(var(--accent))' };
    return Array.from(fallbackMap.entries()).map(([name, v]) => ({
      name,
      value: v.value,
      acc: v.count > 0 ? Math.round(v.accSum / v.count) : 0,
      color: fallbackColors[name] || 'hsl(var(--accent))',
    }));
  }, [byDiff, data]);

  const timeSlices = useMemo(() => {
    const map = new Map<string, number>();
    data.forEach(r => {
      const subj = (r.subject || 'General').trim() || 'General';
      map.set(subj, (map.get(subj) || 0) + Math.max(safeTimeTaken(r), 1));
    });
    const sorted = Array.from(map.entries())
      .map(([name, value], i) => ({ name, value, color: SUBJECT_PALETTE[i % SUBJECT_PALETTE.length] }))
      .sort((a, b) => b.value - a.value);
    return sorted.slice(0, 6);
  }, [data]);

  const totalTimeSec = useMemo(() => timeSlices.reduce((s, t) => s + t.value, 0), [timeSlices]);

  if (diffSlices.length === 0 && timeSlices.length === 0) return null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 animate-fade-in">
      {diffSlices.length > 0 && (
        <div className="glass-card p-4 space-y-2">
          <h4 className="text-xs font-black text-foreground uppercase tracking-wider">🎯 Difficulty Distribution</h4>
          <div className="h-[160px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={diffSlices} dataKey="value" nameKey="name" innerRadius={42} outerRadius={64} paddingAngle={3}>
                  {diffSlices.map(s => <Cell key={s.name} fill={s.color} />)}
                </Pie>
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 pt-1">
            {diffSlices.map(s => (
              <div key={s.name} className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 font-bold text-foreground/75">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                  {s.name}
                </span>
                <span className="font-black text-foreground">{s.value} Qs · {s.acc}%</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {timeSlices.length > 0 && (
        <div className="glass-card p-4 space-y-2">
          <h4 className="text-xs font-black text-foreground uppercase tracking-wider">⏱ Time by Subject</h4>
          <div className="h-[160px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={timeSlices} dataKey="value" nameKey="name" innerRadius={42} outerRadius={64} paddingAngle={3}>
                  {timeSlices.map(s => <Cell key={s.name} fill={s.color} />)}
                </Pie>
                <Tooltip
                  contentStyle={CHART_TOOLTIP_STYLE}
                  formatter={(v: number) => [fmtDuration(v), 'Time']}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 pt-1">
            {timeSlices.map(s => (
              <div key={s.name} className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 font-bold text-foreground/75 truncate mr-2">
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="truncate">{s.name}</span>
                </span>
                <span className="font-black text-foreground flex-shrink-0">
                  {fmtDuration(s.value)} ({totalTimeSec > 0 ? Math.round((s.value / totalTimeSec) * 100) : 0}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import { useState, useMemo, useCallback, useEffect } from 'react';
import { ChevronLeft, ChevronRight, X, Flame, Save, CalendarRange, Calendar, Link2, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { QuizResult } from '../../types/quiz';
import { formatTime, fmtRoundedHours, getScoreTextClass } from '../../utils/scoring';
import { formatDateDMY } from '../../utils/dateFormat';
import {
  computeMonthCalendarMetrics,
  getLocalDateKey,
  normalizeTimestampMs,
  safeAccuracy,
  safeTimeTaken,
} from '../../utils/statsHelpers';

interface DayEntry { date: Date; key: string; quizzes: QuizResult[]; avgAcc: number; isStreakDay: boolean; totalTime: number; mood?: string; note?: string; }
interface Props {
  history: QuizResult[];
  externalViewDate?: Date;
  synced?: boolean;
  syncedRange?: { from: number; to: number; label: string } | null;
  subjectCountLabel?: string;
  onOpenDailyDate?: (date: Date) => void;
  selectedDateExternal?: Date;
  onSelectDateExternal?: (date: Date) => void;
  hideDayPanel?: boolean;
  moodRefreshToken?: number;
  onViewResult?: (r: QuizResult) => void;
}

const DAYS   = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MOODS = ['😢', '😴', '😐', '😄', '🔥'];
const MOOD_LABELS: Record<string, string> = { '😢': 'Sad', '😴': 'Tired', '😐': 'Neutral', '😄': 'Happy', '🔥': 'Motivated' };

function getMoodData(dateKey: string): { mood?: string; note?: string } {
  const keys = [dateKey];
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    keys.push(new Date(`${dateKey}T12:00:00`).toDateString());
  }
  for (const k of keys) {
    try {
      const raw = localStorage.getItem(`qmp_calendar_mood_${k}`);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
  }
  return {};
}
function saveMoodData(dateKey: string, mood?: string, note?: string) {
  try {
    localStorage.setItem(`qmp_calendar_mood_${dateKey}`, JSON.stringify({ mood, note }));
  } catch { /* */ }
}

function accBadge(acc: number) {
  if (acc >= 80) return 'bg-emerald-500/20 border-emerald-500/40 text-emerald-600 dark:text-emerald-300';
  if (acc >= 60) return 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-300';
  return 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300';
}

function fmtHours(secs: number) {
  if (!Number.isFinite(secs) || secs <= 0) return '0m';
  if (secs < 60) return '<1m';
  const totalMins = Math.round(secs / 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return h > 0 ? `${h}h${m > 0 ? m + 'm' : ''}` : `${m}m`;
}

function isSameDateKey(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/* ── Weekly Summary Row ── */
function WeeklySummaryRow({ weekNum, quizzes, hours, maxHours }: { weekNum: number; quizzes: number; hours: number; maxHours: number }) {
  if (quizzes === 0) return null;
  const pct = Math.min(100, Math.max(12, Math.round((hours / Math.max(maxHours, 1)) * 100)));
  return (
    <div className="col-span-7 flex items-center gap-2.5 px-1.5 py-1 my-0.5">
      <span className="text-[10px] font-black text-foreground/45 w-6 flex-shrink-0">W{weekNum}</span>
      <div className="flex-1 h-1.5 rounded-full bg-foreground/8 overflow-hidden">
        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[10px] font-bold text-foreground/55 flex-shrink-0 tabular-nums">
        {quizzes}q · {fmtHours(hours)}
      </span>
    </div>
  );
}

function MoodSelector({ value, onChange }: { value?: string; onChange: (m: string) => void }) {
  const MOOD_COLORS = ['#ef4444', '#f97316', '#a3a3a3', '#22c55e', '#f59e0b'];
  return (
    <div className="relative">
      {/* Connecting gradient line behind the emojis */}
      <div className="absolute top-5 left-[10%] right-[10%] h-1 rounded-full bg-gradient-to-r from-red-500/40 via-neutral-400/30 to-amber-500/40" />
      <div className="relative flex items-start justify-between">
        {MOODS.map((m, i) => {
          const isActive = value === m;
          return (
            <button key={m} onClick={() => onChange(m)}
              className="flex flex-col items-center gap-1 group relative z-10 transition-all"
              style={{ flex: '1 1 0%' }}>
              <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xl transition-all duration-200 ${
                isActive
                  ? 'scale-125 shadow-lg ring-2 ring-offset-2 ring-offset-card'
                  : 'hover:scale-110'
              }`}
                style={{
                  background: isActive ? `${MOOD_COLORS[i]}20` : 'hsl(var(--foreground) / 0.05)',
                  boxShadow: isActive ? `0 4px 20px ${MOOD_COLORS[i]}30, 0 0 0 2px ${MOOD_COLORS[i]}` : undefined,
                }}
              >
                {m}
              </div>
              <span className={`text-[9px] font-bold transition-colors ${isActive ? 'text-foreground' : 'text-foreground/35'}`}>
                {MOOD_LABELS[m]}
              </span>
              {isActive && (
                <div className="w-1.5 h-1.5 rounded-full mt-0.5" style={{ backgroundColor: MOOD_COLORS[i] }} />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function StudyCalendar({ history, externalViewDate, synced = false, syncedRange = null, subjectCountLabel, onOpenDailyDate, selectedDateExternal, onSelectDateExternal, hideDayPanel = false, moodRefreshToken = 0, onViewResult }: Props) {
  const [viewDate, setViewDate] = useState(() => new Date());

  // Sync with external view date (from analytics filter sync)
  useEffect(() => {
    if (externalViewDate) {
      setViewDate(new Date(externalViewDate.getFullYear(), externalViewDate.getMonth(), 1));
    }
  }, [externalViewDate]);
  const [selectedKey, setSelectedKey] = useState<string | null>(() => getLocalDateKey(new Date()));
  const [editMood, setEditMood] = useState<string | undefined>();
  const [editNote, setEditNote] = useState('');
  const [moodRefreshKey, setMoodRefreshKey] = useState(0);

  // Filter mode — the main calendar becomes the date range picker
  const [filterMode, setFilterMode] = useState(false);
  const [pickStep, setPickStep] = useState<'start' | 'end'>('start');
  const [selectingStart, setSelectingStart] = useState<Date | null>(null);
  const [selectingEnd, setSelectingEnd] = useState<Date | null>(null);
  const [activeFilter, setActiveFilter] = useState<{ from: Date; to: Date } | null>(null);

  const toggleFilterMode = useCallback(() => {
    setFilterMode(prev => {
      if (!prev) {
        // Entering filter mode — reset picking state
        setPickStep('start');
        setSelectingStart(null);
        setSelectingEnd(null);
      }
      return !prev;
    });
  }, []);

  const handleCellTapInFilterMode = useCallback((date: Date) => {
    if (pickStep === 'start') {
      setSelectingStart(date);
      setSelectingEnd(null);
      setPickStep('end');
    } else {
      if (selectingStart && date < selectingStart) {
        setSelectingEnd(selectingStart);
        setSelectingStart(date);
      } else {
        setSelectingEnd(date);
      }
      setPickStep('start');
    }
  }, [pickStep, selectingStart]);

  const applyFilter = useCallback(() => {
    if (selectingStart && selectingEnd) {
      setActiveFilter({ from: selectingStart, to: selectingEnd });
    } else if (selectingStart) {
      setActiveFilter({ from: selectingStart, to: selectingStart });
    }
    setFilterMode(false);
  }, [selectingStart, selectingEnd]);

  const clearFilter = useCallback(() => {
    setActiveFilter(null);
    setSelectingStart(null);
    setSelectingEnd(null);
    setPickStep('start');
    setFilterMode(false);
  }, []);

  const applyPreset = useCallback((days: number | 'thisMonth') => {
    const now = new Date();
    let from: Date, to: Date;
    if (days === 'thisMonth') {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      to = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else {
      to = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      from = new Date(to);
      from.setDate(from.getDate() - days + 1);
    }
    setSelectingStart(from);
    setSelectingEnd(to);
    setActiveFilter({ from, to });
    setPickStep('start');
    setFilterMode(false);
  }, []);

  const filterRange = useMemo(() => {
    if (!activeFilter) return null;
    const from = new Date(activeFilter.from.getFullYear(), activeFilter.from.getMonth(), activeFilter.from.getDate(), 0, 0, 0, 0).getTime();
    const to = new Date(activeFilter.to.getFullYear(), activeFilter.to.getMonth(), activeFilter.to.getDate(), 23, 59, 59, 999).getTime();
    return { from, to };
  }, [activeFilter]);

  const filterBadgeLabel = useMemo(() => {
    if (!activeFilter) return '';
    const s = activeFilter.from;
    const e = activeFilter.to;
    const sd = `${String(s.getDate()).padStart(2, '0')}/${String(s.getMonth() + 1).padStart(2, '0')}`;
    const ed = `${String(e.getDate()).padStart(2, '0')}/${String(e.getMonth() + 1).padStart(2, '0')}/${e.getFullYear()}`;
    if (isSameDateKey(s, e)) return formatDateDMY(s);
    return `${sd}–${ed}`;
  }, [activeFilter]);

  const effectiveRange = useMemo(() => {
    if (filterRange) return { ...filterRange, label: filterBadgeLabel, isManual: true };
    if (synced && syncedRange) return { ...syncedRange, isManual: false };
    return null;
  }, [filterRange, filterBadgeLabel, synced, syncedRange]);

  const filterStats = useMemo(() => {
    if (!effectiveRange) return null;
    const inRange = history.filter(r => {
      const ts = normalizeTimestampMs(r.timestamp);
      return ts > 0 && ts >= effectiveRange.from && ts <= effectiveRange.to;
    });
    if (inRange.length === 0) return { quizzes: 0, hours: 0, avgAcc: 0, best: 0 };
    return {
      quizzes: inRange.length,
      hours: inRange.reduce((s, r) => s + safeTimeTaken(r), 0) / 3600,
      avgAcc: Math.round(inRange.reduce((s, r) => s + safeAccuracy(r), 0) / inRange.length),
      best: Math.max(...inRange.map(r => Number(r.percentage) || 0)),
    };
  }, [history, effectiveRange]);

  // Helper: is a date within the SELECTING range (live preview while picking)
  const isInSelectingRange = useCallback((date: Date) => {
    if (!selectingStart) return false;
    if (!selectingEnd) return isSameDateKey(date, selectingStart);
    const t = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const s = new Date(selectingStart.getFullYear(), selectingStart.getMonth(), selectingStart.getDate()).getTime();
    const e = new Date(selectingEnd.getFullYear(), selectingEnd.getMonth(), selectingEnd.getDate()).getTime();
    return t >= s && t <= e;
  }, [selectingStart, selectingEnd]);

  const isSelectStart = useCallback((date: Date) => selectingStart ? isSameDateKey(date, selectingStart) : false, [selectingStart]);
  const isSelectEnd = useCallback((date: Date) => selectingEnd ? isSameDateKey(date, selectingEnd) : false, [selectingEnd]);

  const quizByDate = useMemo(() => {
    const map = new Map<string, QuizResult[]>();
    history.forEach(r => {
      const ts = normalizeTimestampMs(r.timestamp);
      if (ts <= 0) return;
      const k = getLocalDateKey(ts);
      if (!k) return;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    });
    return map;
  }, [history]);

  const streakDays = useMemo(() => {
    const set = new Set<string>();
    const toKey = (d: Date) => getLocalDateKey(d);
    const daySet = new Set(Array.from(quizByDate.keys()));
    const check = new Date();
    if (!daySet.has(toKey(check))) check.setDate(check.getDate() - 1);
    while (daySet.has(toKey(check))) { set.add(toKey(check)); check.setDate(check.getDate() - 1); }
    return set;
  }, [quizByDate]);

  const metrics = useMemo(
    () => computeMonthCalendarMetrics(history, viewDate.getFullYear(), viewDate.getMonth()),
    [history, viewDate],
  );
  const {
    streak,
    bestStreak,
    weeklyConsistencyPct,
    monthQuizzes: monthTotal,
    monthSeconds: monthHours,
    monthActiveDays,
    monthElapsedDays,
    avgDailySeconds: monthAvgDailySec,
    bestDay: monthBestDay,
  } = metrics;

  const moodMap = useMemo(() => {
    const map = new Map<string, { mood?: string; note?: string }>();
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const key = getLocalDateKey(new Date(year, month, d));
      const data = getMoodData(key);
      if (data.mood || data.note) map.set(key, data);
    }
    return map;
  }, [viewDate, selectedKey, moodRefreshKey, moodRefreshToken]);

  const calendarDays = useMemo((): (DayEntry | null)[] => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const result: (DayEntry | null)[] = [];
    for (let i = 0; i < firstDay; i++) result.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      const key = getLocalDateKey(date);
      const quizzes = quizByDate.get(key) || [];
      const avgAcc = quizzes.length ? Math.round(quizzes.reduce((s, r) => s + safeAccuracy(r), 0) / quizzes.length) : 0;
      const isStreakDay = streakDays.has(key);
      const totalTime = quizzes.reduce((s, r) => s + safeTimeTaken(r), 0);
      const md = moodMap.get(key);
      result.push({ date, key, quizzes, avgAcc, isStreakDay, totalTime, mood: md?.mood, note: md?.note });
    }
    return result;
  }, [viewDate, quizByDate, streakDays, moodMap]);

  const activeSelectedKey = selectedDateExternal ? getLocalDateKey(selectedDateExternal) : selectedKey;
  const selectedQuizzes = useMemo(() => activeSelectedKey ? (quizByDate.get(activeSelectedKey) || []) : [], [activeSelectedKey, quizByDate]);
  const today = getLocalDateKey(new Date());
  const totalDaysWithQuizzes = useMemo(() => quizByDate.size, [quizByDate]);

  const jumpToToday = () => setViewDate(new Date());
  const isCurrentMonth = viewDate.getMonth() === new Date().getMonth() && viewDate.getFullYear() === new Date().getFullYear();

  const handleSelectDay = useCallback((key: string, date: Date, _isSelected: boolean) => {
    if (onSelectDateExternal) {
      onSelectDateExternal(date);
      setSelectedKey(key);
      return;
    }
    setSelectedKey(key);
    const md = getMoodData(key);
    setEditMood(md.mood);
    setEditNote(md.note || '');
  }, [onSelectDateExternal]);

  const handleSaveMood = useCallback(() => {
    if (!selectedKey) return;
    saveMoodData(selectedKey, editMood, editNote);
    setMoodRefreshKey(k => k + 1);
    toast('✓ Mood saved!');
  }, [selectedKey, editMood, editNote]);

  const weeklyRows = useMemo(() => {
    const rows: { afterIdx: number; quizzes: number; hours: number }[] = [];
    let weekQuizzes = 0, weekHours = 0, cellCount = 0;
    for (let i = 0; i < calendarDays.length; i++) {
      cellCount++;
      const d = calendarDays[i];
      if (d) { weekQuizzes += d.quizzes.length; weekHours += d.totalTime; }
      if (cellCount % 7 === 0) {
        rows.push({ afterIdx: i, quizzes: weekQuizzes, hours: weekHours });
        weekQuizzes = 0; weekHours = 0;
      }
    }
    if (cellCount % 7 !== 0 && (weekQuizzes > 0 || weekHours > 0)) {
      rows.push({ afterIdx: calendarDays.length - 1, quizzes: weekQuizzes, hours: weekHours });
    }
    return rows;
  }, [calendarDays]);

  // Format a date for display chips (DD/MM)
  const fmtChip = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

  return (
    <div className="space-y-4">
      {/* Progress Calendar Card (matching RJ Study Tracker) */}
      <div className="glass-card p-4">
        {/* Card title row */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-primary/12 border border-primary/20 flex items-center justify-center flex-shrink-0">
              <Calendar className="w-4 h-4 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-foreground leading-tight">Progress Calendar</h3>
                {synced && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/12 text-emerald-500 border border-emerald-500/25">
                    <Link2 className="w-2.5 h-2.5" /> Filter linked
                  </span>
                )}
              </div>
              <p className="text-[10px] font-bold text-foreground/45 truncate mt-0.5">
                {subjectCountLabel ? `${subjectCountLabel} · ` : ''}{totalDaysWithQuizzes} active day{totalDaysWithQuizzes === 1 ? '' : 's'} all-time
              </p>
            </div>
          </div>

          <div className="relative flex-shrink-0">
            <button
              onClick={toggleFilterMode}
              className={`p-2 rounded-xl border transition-all active:scale-90 ${
                filterMode
                  ? 'bg-primary/25 border-primary/50 text-primary ring-2 ring-primary/30 shadow-md shadow-primary/15'
                  : activeFilter
                    ? 'bg-primary/20 border-primary/40 text-primary shadow-sm shadow-primary/10'
                    : 'bg-foreground/5 border-border text-foreground/55 hover:bg-foreground/10 hover:text-foreground'
              }`}
              title="Filter date range"
              aria-label="Filter calendar date range"
            >
              <CalendarRange className="w-4 h-4" />
            </button>
            {activeFilter && !filterMode && (
              <span className="absolute -top-2 -right-2 text-[7px] font-black bg-primary text-primary-foreground px-1.5 py-0.5 rounded-full leading-none whitespace-nowrap shadow-md pointer-events-none">
                {filterBadgeLabel}
              </span>
            )}
          </div>
        </div>

        {/* Month nav header */}
        <div className="flex items-center justify-between mb-3">
          <button onClick={() => setViewDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
            aria-label="Previous month"
            className="p-2 rounded-xl bg-foreground/5 hover:bg-foreground/10 border border-border transition-colors">
            <ChevronLeft className="w-4 h-4 text-foreground" />
          </button>

          <div className="flex items-center gap-2">
            <h4 className="text-base sm:text-lg font-black text-foreground">
              {MONTHS[viewDate.getMonth()]} <span className="font-semibold text-foreground/45 text-sm">{viewDate.getFullYear()}</span>
            </h4>
            {!isCurrentMonth && !filterMode && (
              <button onClick={jumpToToday} className="text-[9px] font-bold text-primary bg-primary/10 border border-primary/20 px-2 py-1 rounded-lg hover:bg-primary/20 transition-all active:scale-95">
                Today
              </button>
            )}
          </div>

          <button onClick={() => setViewDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
            aria-label="Next month"
            className="p-2 rounded-xl bg-foreground/5 hover:bg-foreground/10 border border-border transition-colors">
            <ChevronRight className="w-4 h-4 text-foreground" />
          </button>
        </div>

        {/* Streak + Best Streak + Weekly consistency pills (RJ Study Tracker parity) */}
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black bg-orange-500/12 text-orange-500 border border-orange-500/20">
              <span>{streak}</span>
              <Flame className="w-3.5 h-3.5" />
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              <Trophy className="w-3 h-3" />
              <span>{bestStreak}d best</span>
            </span>
          </div>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-primary/10 text-primary border border-primary/20">
            {weeklyConsistencyPct}% weekly
          </span>
        </div>

        {/* ── Filter Mode Instruction Strip (inline, above calendar grid) ── */}
        {filterMode && (
          <div className="mb-3 space-y-2 animate-fade-in">
            {/* Instruction + date chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-black text-primary/80">
                📅 {pickStep === 'start' ? 'Tap start date' : 'Tap end date'}
              </span>
              <span className="text-foreground/20">→</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                selectingStart ? 'bg-primary/15 border-primary/30 text-primary' : 'bg-foreground/5 border-border text-foreground/30'
              }`}>
                {selectingStart ? fmtChip(selectingStart) : 'Start'}
              </span>
              <span className="text-foreground/20 text-[10px]">→</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                selectingEnd ? 'bg-primary/15 border-primary/30 text-primary' : 'bg-foreground/5 border-border text-foreground/30'
              }`}>
                {selectingEnd ? fmtChip(selectingEnd) : 'End'}
              </span>
            </div>

            {/* Quick presets + Apply/Clear */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {([
                { label: '7D', val: 7 as number | 'thisMonth' },
                { label: '15D', val: 15 as number | 'thisMonth' },
                { label: '30D', val: 30 as number | 'thisMonth' },
                { label: 'Month', val: 'thisMonth' as number | 'thisMonth' },
              ]).map(p => (
                <button key={p.label} onClick={() => applyPreset(p.val)}
                  className="text-[9px] font-bold px-2 py-1 rounded-lg bg-foreground/5 border border-border text-foreground/50 hover:border-primary/30 hover:bg-primary/10 hover:text-primary transition-all active:scale-95">
                  {p.label}
                </button>
              ))}
              <div className="flex-1" />
              <button
                onClick={applyFilter}
                disabled={!selectingStart}
                className="text-[9px] font-bold px-3 py-1 rounded-lg bg-primary text-primary-foreground disabled:opacity-30 transition-all active:scale-95"
              >
                ✓ Apply
              </button>
              {activeFilter && (
                <button onClick={clearFilter}
                  className="text-[9px] font-bold px-2.5 py-1 rounded-lg border border-destructive/30 text-destructive/60 hover:text-destructive transition-all active:scale-95">
                  Clear
                </button>
              )}
              <button onClick={() => setFilterMode(false)}
                className="text-[9px] font-bold px-2 py-1 rounded-lg border border-border text-foreground/40 hover:text-foreground/70 transition-all active:scale-95">
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Filter summary strip (when manual filter or Analytics Sync range is active) */}
        {effectiveRange && !filterMode && (
          <div className="mb-3 flex items-center gap-2 flex-wrap px-2.5 py-2 rounded-xl bg-primary/8 border border-primary/20 animate-fade-in">
            <CalendarRange className="w-3 h-3 text-primary/60 flex-shrink-0" />
            <span className="text-[10px] font-black text-primary/80">
              {effectiveRange.isManual ? effectiveRange.label : `Linked: ${effectiveRange.label}`}
            </span>
            {filterStats && (
              <>
                <span className="text-foreground/15">|</span>
                <span className="text-[10px] text-foreground/50 font-bold">📝 {filterStats.quizzes}</span>
                <span className="text-[10px] text-foreground/50 font-bold">⏱ {fmtHours(Math.round(filterStats.hours * 3600))}</span>
                <span className="text-[10px] text-foreground/50 font-bold">🎯 {filterStats.avgAcc}%</span>
                <span className="text-[10px] text-foreground/50 font-bold">🏆 {filterStats.best}%</span>
              </>
            )}
            {effectiveRange.isManual && (
              <button onClick={clearFilter} className="ml-auto text-[9px] font-bold text-destructive/60 hover:text-destructive transition-colors flex items-center gap-0.5">
                <X className="w-3 h-3" /> Clear
              </button>
            )}
          </div>
        )}

        {/* Day headers */}
        <div className="grid grid-cols-7 mb-2">
          {DAYS.map(d => <div key={d} className="text-center text-[9px] font-bold text-foreground/30 uppercase tracking-wider py-1">{d}</div>)}
        </div>

        {/* Day grid */}
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {(() => {
            const elements: React.ReactNode[] = [];
            let cellIdx = 0;
            for (let i = 0; i < calendarDays.length; i++) {
              const day = calendarDays[i];
              if (!day) {
                elements.push(<div key={`e-${i}`} className="qmp-cal-day" />);
              } else {
                const isToday = day.key === today;
                const isSelected = activeSelectedKey === day.key;
                const hasQ = day.quizzes.length > 0;
                const hasMood = !!day.mood;
                const dayEndMs = new Date(day.date.getFullYear(), day.date.getMonth(), day.date.getDate(), 23, 59, 59, 999).getTime();
                const isDimmed = effectiveRange && !filterMode ? (dayEndMs < effectiveRange.from || day.date.getTime() > effectiveRange.to) : false;

                // Filter mode: highlight selecting range on main cells
                const inPickRange = filterMode && isInSelectingRange(day.date);
                const isPickStart = filterMode && isSelectStart(day.date);
                const isPickEnd = filterMode && isSelectEnd(day.date);
                const isFuture = day.date > new Date();
                const roundedDur = hasQ ? fmtRoundedHours(day.totalTime) : '';

                const handleClick = () => {
                  if (filterMode) {
                    if (!isFuture) handleCellTapInFilterMode(day.date);
                    return;
                  }
                  handleSelectDay(day.key, day.date, isSelected);
                };

                elements.push(
                  <button
                    key={day.key}
                    type="button"
                    onClick={handleClick}
                    disabled={filterMode && isFuture}
                    aria-current={isSelected ? 'date' : undefined}
                    aria-pressed={isSelected}
                    data-selected={isSelected ? 'true' : undefined}
                    title={`${formatDateDMY(day.date)}${hasQ ? ` · ${day.quizzes.length}q · ${fmtHours(day.totalTime)}` : ''}`}
                    className={`qmp-cal-day flex flex-col items-center justify-between py-1.5 px-0.5 rounded-xl sm:rounded-2xl border text-xs transition-all relative overflow-hidden active:scale-95
                      ${filterMode && isFuture ? 'opacity-20 cursor-not-allowed' : 'cursor-pointer'}
                      ${isDimmed ? 'opacity-45' : ''}
                      ${isPickStart || isPickEnd ? 'bg-primary text-primary-foreground ring-2 ring-primary/50 shadow-lg shadow-primary/20 z-10 border-primary' : ''}
                      ${inPickRange && !isPickStart && !isPickEnd ? 'bg-primary/20 border-primary/30' : ''}
                      ${!isPickStart && !isPickEnd && !inPickRange && isSelected ? 'bg-gradient-to-br from-primary via-primary to-primary/90 text-primary-foreground border-primary shadow-lg shadow-primary/25 ring-[3px] ring-primary/45 ring-offset-2 ring-offset-card scale-[1.03] z-20' : ''}
                      ${!isPickStart && !isPickEnd && !inPickRange && !isSelected && isToday ? 'ring-2 ring-primary bg-primary/12 border-primary/40 shadow-sm z-10' : ''}
                      ${!isPickStart && !isPickEnd && !inPickRange && !isSelected && day.isStreakDay && hasQ ? 'ring-1 ring-orange-500/30' : ''}
                      ${!isPickStart && !isPickEnd && !inPickRange && !isSelected ? (hasQ ? accBadge(day.avgAcc) : (isToday ? '' : 'border-border/35 bg-foreground/[0.02] text-foreground/50 hover:bg-foreground/5')) : ''}
                      ${!isPickStart && !isPickEnd && !inPickRange && !isSelected && hasQ ? 'shadow-sm' : ''}
                    `}>
                    <div className="flex flex-col items-center">
                      <span className={`leading-none ${
                        isPickStart || isPickEnd || isSelected
                          ? 'font-black text-[17px] sm:text-[19px] text-primary-foreground'
                          : isToday
                            ? 'text-primary font-black text-[17px] sm:text-[19px]'
                            : hasQ
                              ? 'font-black text-[15px] sm:text-[17px]'
                              : 'font-bold text-[14px] sm:text-[16px]'
                      }`}>
                        {day.date.getDate()}
                      </span>
                      {isToday && !isPickStart && !isPickEnd && (
                        <span className={`text-[7px] font-black uppercase tracking-wider leading-none mt-0.5 px-1 py-[1px] rounded-sm ${
                          isSelected ? 'bg-primary-foreground/22 text-primary-foreground' : 'bg-primary/15 text-primary'
                        }`}>
                          Today
                        </span>
                      )}
                    </div>
                    {/* Only show mood/activity indicators when NOT in filter picking mode */}
                    {!isPickStart && !isPickEnd && (
                      <>
                        {hasMood && hasQ ? (
                          <div className="flex items-center gap-0.5 mt-0.5">
                            <span className="text-[9px] leading-none">{day.mood}</span>
                            <span className={`text-[8px] font-black leading-none rounded-full w-3.5 h-3.5 flex items-center justify-center ${
                              isSelected ? 'bg-primary-foreground/25 text-primary-foreground' : 'bg-primary/30 text-primary'
                            }`}>{day.quizzes.length}</span>
                          </div>
                        ) : hasMood ? (
                          <span className="text-[9px] leading-none mt-0.5">{day.mood}</span>
                        ) : hasQ ? (
                          <div className="flex gap-0.5 mt-0.5">
                            {day.isStreakDay
                              ? <span className="text-[8px] leading-none">🔥</span>
                              : day.quizzes.slice(0, 3).map((_, qi) => (
                                <span key={qi} className={`w-1.5 h-1.5 rounded-full opacity-85 ${isSelected ? 'bg-primary-foreground' : 'bg-current'}`} />
                              ))
                            }
                          </div>
                        ) : null}
                        {hasQ && (
                          <span className={`text-[8px] sm:text-[9px] font-extrabold leading-none mt-0.5 px-1 py-[1px] rounded whitespace-nowrap ${
                            isSelected ? 'bg-primary-foreground/20 text-primary-foreground' : 'opacity-85'
                          }`}>
                            {day.quizzes.length}q·{roundedDur}
                          </span>
                        )}
                        {isSelected && (
                          <div className="w-4 h-[3px] rounded-full bg-primary-foreground/90 mt-0.5" />
                        )}
                      </>
                    )}
                  </button>
                );
              }
              cellIdx++;
              if (cellIdx % 7 === 0) {
                const wIdx = weeklyRows.findIndex(w => w.afterIdx === i);
                if (wIdx >= 0) {
                  const weekRow = weeklyRows[wIdx];
                  const maxW = Math.max(...weeklyRows.map(w => w.hours), 1);
                  elements.push(<WeeklySummaryRow key={`week-${i}`} weekNum={wIdx + 1} quizzes={weekRow.quizzes} hours={weekRow.hours} maxHours={maxW} />);
                }
              }
            }
            if (cellIdx % 7 !== 0) {
              const wIdx = weeklyRows.findIndex(w => w.afterIdx === calendarDays.length - 1);
              if (wIdx >= 0) {
                const weekRow = weeklyRows[wIdx];
                const maxW = Math.max(...weeklyRows.map(w => w.hours), 1);
                elements.push(<WeeklySummaryRow key="week-last" weekNum={wIdx + 1} quizzes={weekRow.quizzes} hours={weekRow.hours} maxHours={maxW} />);
              }
            }
            return elements;
          })()}
        </div>

        {/* 4 Bottom Calendar Summary Tiles (matching RJ Study Tracker) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
          {effectiveRange && filterStats ? (
            <>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">⏱ Range Time</div>
                <div className="text-sm font-black text-foreground mt-0.5">{fmtHours(Math.round(filterStats.hours * 3600))}</div>
                <div className="text-[10px] text-foreground/45">{effectiveRange.label}</div>
              </div>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">✓ Quizzes</div>
                <div className="text-sm font-black text-foreground mt-0.5">{filterStats.quizzes}</div>
                <div className="text-[10px] text-foreground/45">completed</div>
              </div>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">🎯 Avg Accuracy</div>
                <div className="text-sm font-black text-emerald-500 mt-0.5">{filterStats.avgAcc}%</div>
                <div className="h-1 bg-foreground/10 rounded-full mt-1.5 overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${filterStats.avgAcc}%` }} />
                </div>
              </div>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">🏆 Best Score</div>
                <div className="text-sm font-black text-primary mt-0.5">{filterStats.best}%</div>
                <div className="text-[10px] text-foreground/45">in range</div>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">⏱ Study</div>
                <div className="text-sm font-black text-foreground mt-0.5">{fmtHours(monthHours)}</div>
                <div className="text-[10px] text-foreground/45">~{fmtHours(monthAvgDailySec)}/day</div>
              </div>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">✓ Quizzes</div>
                <div className="text-sm font-black text-foreground mt-0.5">{monthTotal}</div>
                <div className="text-[10px] text-foreground/45">completed</div>
              </div>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">📅 Active</div>
                <div className="text-sm font-black text-foreground mt-0.5">
                  {monthActiveDays}<span className="text-xs font-bold text-foreground/45">/{monthElapsedDays}</span>
                </div>
                <div className="h-1 bg-foreground/10 rounded-full mt-1.5 overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full"
                    style={{ width: `${Math.min(100, monthElapsedDays > 0 ? Math.round((monthActiveDays / monthElapsedDays) * 100) : 0)}%` }}
                  />
                </div>
              </div>
              <div className="rounded-xl bg-foreground/[0.03] border border-border p-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-foreground/45">🏆 Best Day</div>
                <div className="text-sm font-black text-foreground mt-0.5">{monthBestDay ? fmtHours(monthBestDay.timeSec) : '—'}</div>
                <div className="text-[10px] font-mono tabular-nums text-foreground/55 whitespace-nowrap">{monthBestDay ? `${monthBestDay.label} · ${monthBestDay.quizzes}q` : 'No data'}</div>
              </div>
            </>
          )}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 mt-4 pt-3 border-t border-border text-[9px] text-foreground/40">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/20 border border-emerald-500/40 block" />≥80%</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-amber-500/15 border border-amber-500/40 block" />60–79%</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-red-500/10 border border-red-500/30 block" />&lt;60%</span>
          <span className="flex items-center gap-1">🔥 Streak</span>
          <span className="flex items-center gap-1">😄 Mood</span>
        </div>
      </div>

      {/* Day detail panel — only when inline DailyQuizLog below calendar is not already replacing it */}
      {!hideDayPanel && selectedKey && !filterMode && (
        <div className="glass-card p-5 animate-fade-in">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-black text-foreground">
              📅 {new Date(`${selectedKey}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · {formatDateDMY(new Date(`${selectedKey}T12:00:00`))}
            </h3>
            <div className="flex items-center gap-1.5">
              {onOpenDailyDate && (
                <button
                  type="button"
                  onClick={() => onOpenDailyDate(new Date(`${selectedKey}T12:00:00`))}
                  className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-primary/12 text-primary border border-primary/25 hover:bg-primary/20 transition-colors"
                >
                  Daily Log →
                </button>
              )}
              <button onClick={() => setSelectedKey(null)} className="text-foreground/30 hover:text-foreground transition-colors p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {selectedQuizzes.length === 0 ? (
            <p className="text-foreground/30 text-sm text-center py-4">No quizzes on this day.</p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 mb-4">
                <div className="bg-foreground/5 rounded-xl p-2.5 text-center border border-border">
                  <div className="text-primary font-black text-lg">{selectedQuizzes.length}</div>
                  <div className="text-[9px] text-foreground/30 uppercase">Quizzes</div>
                </div>
                <div className="bg-foreground/5 rounded-xl p-2.5 text-center border border-border">
                  <div className="text-emerald-500 font-black text-lg">
                    {Math.round(selectedQuizzes.reduce((s, r) => s + r.accuracy, 0) / selectedQuizzes.length)}%
                  </div>
                  <div className="text-[9px] text-foreground/30 uppercase">Avg Accuracy</div>
                </div>
                <div className="bg-foreground/5 rounded-xl p-2.5 text-center border border-border">
                  <div className="text-violet-500 font-black text-lg">{formatTime(selectedQuizzes.reduce((s, r) => s + r.timeTaken, 0))}</div>
                  <div className="text-[9px] text-foreground/30 uppercase">Time Spent</div>
                </div>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto thin-scrollbar">
                {selectedQuizzes.map((r, i) => (
                  <button
                    key={r.id || `${r.timestamp}-${i}`}
                    type="button"
                    onClick={() => onViewResult?.(r)}
                    className="w-full text-left bg-foreground/5 hover:bg-foreground/10 rounded-xl p-3 border border-border transition-colors"
                  >
                    <div className="flex justify-between items-start gap-2 mb-1">
                      <span className="text-xs font-bold text-foreground line-clamp-1">
                        {r.quizTitle || r.quizData?.[0]?.question?.slice(0, 45) || 'Quiz'}
                      </span>
                      <span className={`text-sm font-black shrink-0 ${getScoreTextClass(r.percentage)}`}>
                        {r.percentage}%
                      </span>
                    </div>
                    <div className="flex gap-3 text-[10px]">
                      <span className="text-emerald-500 font-bold">✓{r.correct}</span>
                      <span className="text-red-500 font-bold">✗{r.wrong}</span>
                      <span className="text-amber-500 font-bold">⏭{r.skipped}</span>
                      {r.subject && <span className="text-primary">🏷 {r.subject}</span>}
                      <span className="text-foreground/40 ml-auto">{formatTime(safeTimeTaken(r))}</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Mood & Notes */}
          <div className="mt-4 pt-4 border-t border-border space-y-3">
            <p className="text-[10px] font-black text-foreground/40 uppercase tracking-widest">💭 Mood & Notes</p>
            <MoodSelector value={editMood} onChange={m => setEditMood(prev => prev === m ? undefined : m)} />
            <textarea
              value={editNote}
              onChange={e => setEditNote(e.target.value)}
              placeholder="How was your study day? Any thoughts..."
              className="w-full bg-foreground/5 border border-border rounded-xl px-3 py-2.5 text-sm text-foreground placeholder:text-foreground/25 resize-none focus:outline-none focus:border-primary/40 transition-colors"
              rows={3}
            />
            <button
              onClick={handleSaveMood}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary/15 border border-primary/25 text-primary text-xs font-bold transition-all active:scale-95 hover:bg-primary/25"
            >
              <Save className="w-3.5 h-3.5" /> Save Mood & Notes
            </button>
            {(editMood || editNote) && getMoodData(selectedKey).mood === editMood && getMoodData(selectedKey).note === editNote && (
              <p className="text-[10px] text-emerald-400 font-bold">✓ Saved</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

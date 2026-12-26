import { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ChevronLeft, ChevronRight, Calendar, BookOpen, Clock, Target,
  SmilePlus, Save, ChevronRight as ArrowRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { QuizResult } from '../../types/quiz';
import { fmtDuration, formatTime, getScoreBadgeClasses } from '../../utils/scoring';
import { formatDateDMY, isSameLocalDay, toLocalDateISO } from '../../utils/dateFormat';
import { getLocalDateKey, normalizeTimestampMs, safeTimeTaken } from '../../utils/statsHelpers';
import OverflowText from '../shared/OverflowText';

interface Props {
  history: QuizResult[];
  selectedDate: Date;
  onDateChange: (d: Date) => void;
  onOpenCalendar: () => void;
  onViewResult?: (r: QuizResult) => void;
  onMoodSaved?: () => void;
}

const MOODS = [
  { emoji: '😢', label: 'Sad' },
  { emoji: '😴', label: 'Tired' },
  { emoji: '😐', label: 'Neutral' },
  { emoji: '😄', label: 'Happy' },
  { emoji: '🔥', label: 'Motivated' },
];

const SUBJ_DOT_COLORS = ['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4', '#f97316'];

function loadDayMood(date: Date): { mood?: string; note: string } {
  const keys = [getLocalDateKey(date) || toLocalDateISO(date), date.toDateString()];
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(`qmp_calendar_mood_${key}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { mood: parsed.mood, note: parsed.note || '' };
      }
    } catch { /* ignore */ }
  }
  return { mood: undefined, note: '' };
}

function saveDayMood(date: Date, mood: string | undefined, note: string) {
  const key = getLocalDateKey(date) || toLocalDateISO(date);
  try {
    localStorage.setItem(`qmp_calendar_mood_${key}`, JSON.stringify({ mood, note }));
  } catch { /* ignore */ }
}

function formatClockTime(ts: number): string {
  const d = new Date(ts);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

export default function DailyQuizLog({ history, selectedDate, onDateChange, onOpenCalendar, onViewResult, onMoodSaved }: Props) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'high' | 'review'>('all');
  const dateKey = getLocalDateKey(selectedDate) || toLocalDateISO(selectedDate);
  const [mood, setMood] = useState<string | undefined>(() => loadDayMood(selectedDate).mood);
  const [note, setNote] = useState<string>(() => loadDayMood(selectedDate).note);

  useEffect(() => {
    const loaded = loadDayMood(selectedDate);
    setMood(loaded.mood);
    setNote(loaded.note);
  }, [dateKey]);

  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isToday = isSameLocalDay(selectedDate.getTime(), now);
  const isYesterday = isSameLocalDay(selectedDate.getTime(), yesterday);

  const headingLabel = isToday
    ? 'Today'
    : isYesterday
      ? 'Yesterday'
      : selectedDate.toLocaleDateString('en-GB', { weekday: 'long' });

  const fullDateLabel = selectedDate.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const dmyLabel = formatDateDMY(selectedDate);

  const monthShort = selectedDate.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase();
  const dayNum = selectedDate.getDate();

  const shiftDay = useCallback((delta: number) => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + delta);
    onDateChange(next);
  }, [selectedDate, onDateChange]);

  const dayQuizzes = useMemo(
    () => history
      .filter(r => {
        const ts = normalizeTimestampMs(r.timestamp);
        return ts > 0 && isSameLocalDay(ts, selectedDate);
      })
      .sort((a, b) => normalizeTimestampMs(b.timestamp) - normalizeTimestampMs(a.timestamp)),
    [history, selectedDate],
  );

  const latestQuizDate = useMemo(() => {
    const valid = history.map(r => normalizeTimestampMs(r.timestamp)).filter(t => t > 0);
    return valid.length > 0 ? new Date(Math.max(...valid)) : null;
  }, [history]);

  const dayTotalSec = useMemo(() => dayQuizzes.reduce((s, r) => s + safeTimeTaken(r), 0), [dayQuizzes]);
  const dayTotalQs = useMemo(() => dayQuizzes.reduce((s, r) => s + (Number(r.totalQuestions) || 0), 0), [dayQuizzes]);
  const dayAvgPct = useMemo(
    () => (dayQuizzes.length ? Math.round(dayQuizzes.reduce((s, r) => s + (Number(r.percentage) || 0), 0) / dayQuizzes.length) : 0),
    [dayQuizzes],
  );
  const dayTotalCorrect = useMemo(() => dayQuizzes.reduce((s, r) => s + (Number(r.correct) || 0), 0), [dayQuizzes]);

  const highQuizzes = useMemo(() => dayQuizzes.filter(r => r.percentage >= 80), [dayQuizzes]);
  const reviewQuizzes = useMemo(() => dayQuizzes.filter(r => r.percentage < 80), [dayQuizzes]);

  const visibleQuizzes = useMemo(() => {
    if (statusFilter === 'high') return highQuizzes;
    if (statusFilter === 'review') return reviewQuizzes;
    return dayQuizzes;
  }, [statusFilter, dayQuizzes, highQuizzes, reviewQuizzes]);

  const groupedBySubject = useMemo(() => {
    const groups = new Map<string, { subject: string; totalSec: number; items: QuizResult[] }>();
    visibleQuizzes.forEach(r => {
      const subj = (r.subject || 'General').trim() || 'General';
      const entry = groups.get(subj) || { subject: subj, totalSec: 0, items: [] };
      entry.totalSec += r.timeTaken;
      entry.items.push(r);
      groups.set(subj, entry);
    });
    return Array.from(groups.values());
  }, [visibleQuizzes]);

  // 4-slot time-of-day breakdown (matches RJ Study Tracker Morning/Afternoon/Evening/Night)
  const timeOfDaySlots = useMemo(() => {
    const slots = [
      { key: 'morning', label: 'Morning', icon: '🌅', sec: 0, count: 0 },
      { key: 'afternoon', label: 'Afternoon', icon: '☀️', sec: 0, count: 0 },
      { key: 'evening', label: 'Evening', icon: '🌆', sec: 0, count: 0 },
      { key: 'night', label: 'Night', icon: '🌙', sec: 0, count: 0 },
    ];
    dayQuizzes.forEach(r => {
      const h = new Date(normalizeTimestampMs(r.timestamp)).getHours();
      const idx = h >= 6 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 21 ? 2 : 3;
      slots[idx].sec += safeTimeTaken(r);
      slots[idx].count += 1;
    });
    return slots.map(s => ({
      ...s,
      pct: dayTotalSec > 0 ? Math.round((s.sec / dayTotalSec) * 100) : 0,
    }));
  }, [dayQuizzes, dayTotalSec]);

  const handleSaveMood = () => {
    saveDayMood(selectedDate, mood, note);
    onMoodSaved?.();
    toast.success('✓ Reflection & mood saved');
  };

  return (
    <div className="space-y-3.5 animate-fade-in">
      {/* ── Top Date Navigation Header (Editorial Day Hero matching RJ Tracker & Landscape Inspector) ── */}
      <div className="glass-card p-3 flex items-center gap-2.5 border-primary/20 bg-gradient-to-r from-primary/10 via-card/70 to-card">
        <button
          type="button"
          onClick={() => shiftDay(-1)}
          aria-label="Previous day"
          className="p-2 rounded-xl bg-foreground/5 hover:bg-foreground/10 border border-border transition-colors active:scale-95 shrink-0"
        >
          <ChevronLeft className="w-4 h-4 text-foreground" />
        </button>

        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className={`flex flex-col items-center justify-center w-13 h-13 min-w-[52px] min-h-[52px] rounded-2xl border overflow-hidden flex-shrink-0 shadow-sm ${
            isToday ? 'bg-primary text-primary-foreground border-primary/50' : 'bg-foreground/5 border-primary/25 text-foreground'
          }`}>
            <span className={`w-full text-center text-[9px] font-black tracking-wider py-0.5 ${
              isToday ? 'bg-black/15 text-primary-foreground' : 'bg-primary/12 text-primary'
            }`}>{monthShort}</span>
            <span className="text-xl font-black leading-none py-1">{dayNum}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-base font-black text-foreground truncate">{headingLabel}</h3>
              <span className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full ${
                isToday ? 'bg-primary text-primary-foreground' : 'bg-primary/15 text-primary border border-primary/25'
              }`}>
                {isToday ? 'Today · Active' : 'Selected'}
              </span>
              {!isToday && (
                <button
                  type="button"
                  onClick={() => onDateChange(new Date())}
                  className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-primary/12 text-primary border border-primary/25 hover:bg-primary/20 transition-colors"
                >
                  Today
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap mt-0.5">
              <span className="text-[11px] font-mono font-bold text-primary/90 tabular-nums">{dmyLabel}</span>
              <span className="text-[10px] font-semibold text-foreground/45 truncate">{fullDateLabel}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => shiftDay(1)}
          disabled={isToday}
          aria-label="Next day"
          className="p-2 rounded-xl bg-foreground/5 hover:bg-foreground/10 border border-border transition-colors active:scale-95 disabled:opacity-30"
        >
          <ChevronRight className="w-4 h-4 text-foreground" />
        </button>

        <button
          type="button"
          onClick={onOpenCalendar}
          aria-label="Jump to Progress Calendar"
          title="Open Progress Calendar"
          className="p-2 rounded-xl bg-primary/12 text-primary border border-primary/25 hover:bg-primary/20 transition-colors active:scale-95"
        >
          <Calendar className="w-4 h-4" />
        </button>
      </div>

      {/* ── 3 Primary Daily KPI Cards (matches Screenshot 3) ── */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="glass-card p-3.5 text-center border-primary/20 bg-gradient-to-br from-primary/10 to-transparent">
          <BookOpen className="w-4 h-4 text-primary mx-auto mb-1" />
          <div className="text-2xl font-black text-foreground leading-none">{dayQuizzes.length}</div>
          <div className="text-[10px] font-bold text-foreground/50 mt-1">Quizzes</div>
        </div>
        <div className="glass-card p-3.5 text-center border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 to-transparent">
          <Clock className="w-4 h-4 text-emerald-500 mx-auto mb-1" />
          <div className="text-lg sm:text-xl font-black text-foreground leading-none mt-0.5">{fmtDuration(dayTotalSec)}</div>
          <div className="text-[10px] font-bold text-foreground/50 mt-1">Study Time</div>
        </div>
        <div className="glass-card p-3.5 text-center border-amber-500/20 bg-gradient-to-br from-amber-500/10 to-transparent">
          <Target className="w-4 h-4 text-amber-500 mx-auto mb-1" />
          <div className="text-2xl font-black text-foreground leading-none">{dayTotalQs}</div>
          <div className="text-[10px] font-bold text-foreground/50 mt-1">
            Questions{dayQuizzes.length > 0 ? ` · ${dayAvgPct}%` : ''}
          </div>
        </div>
      </div>

      {/* ── 4-Slot Time-of-Day Breakdown ── */}
      <div className="grid grid-cols-4 gap-2">
        {timeOfDaySlots.map(slot => (
          <div key={slot.key} className="glass-card p-2.5 text-center">
            <div className="text-[10px] font-bold text-foreground/50 flex items-center justify-center gap-1">
              <span>{slot.icon}</span>
              <span className="truncate">{slot.label}</span>
            </div>
            <div className="text-xs font-black text-foreground mt-1">
              {slot.sec > 0 ? fmtDuration(slot.sec) : '—'}
            </div>
            <div className="text-[9px] font-semibold text-foreground/40 mt-0.5">
              {slot.count}q · {slot.pct}%
            </div>
          </div>
        ))}
      </div>

      {/* ── Quiz Attempts Card (grouped by subject like RJ Tracker Study Time Card) ── */}
      <div className="glass-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-xl bg-primary/12 border border-primary/20 flex items-center justify-center text-sm">
              📖
            </span>
            <h4 className="text-xs font-black uppercase tracking-wider text-foreground">Quiz Attempts</h4>
          </div>
          <span className="text-xs font-black px-2.5 py-1 rounded-full bg-primary/12 text-primary border border-primary/20">
            {fmtDuration(dayTotalSec)}
          </span>
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            { id: 'all', label: `All ${dayQuizzes.length}` },
            { id: 'high', label: `🏆 ≥75% ${highQuizzes.length}` },
            { id: 'review', label: `📝 Review ${reviewQuizzes.length}` },
          ] as const).map(pill => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatusFilter(pill.id)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-all active:scale-95 ${
                statusFilter === pill.id
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-foreground/[0.04] text-foreground/55 border-border hover:text-foreground'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {visibleQuizzes.length === 0 ? (
          <div className="py-6 px-3 text-center rounded-2xl bg-foreground/[0.02] border border-border/50 space-y-2.5">
            <span className="text-2xl block">📭</span>
            <p className="text-xs font-bold text-foreground/45">
              {dayQuizzes.length === 0 ? 'No quiz sessions recorded on this date' : 'No attempts match this filter'}
            </p>
            {dayQuizzes.length === 0 && latestQuizDate && (
              <button
                type="button"
                onClick={() => onDateChange(latestQuizDate)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/12 text-primary border border-primary/25 text-[11px] font-bold hover:bg-primary/20 transition-colors"
              >
                Jump to latest ({formatDateDMY(latestQuizDate)}) →
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            {groupedBySubject.map((grp, gIdx) => {
              const dotColor = SUBJ_DOT_COLORS[gIdx % SUBJ_DOT_COLORS.length];
              return (
                <div key={grp.subject} className="space-y-1.5">
                  <div className="flex items-center justify-between px-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: dotColor }} />
                      <span className="text-[11px] font-black uppercase tracking-wider text-foreground truncate">{grp.subject}</span>
                    </div>
                    <span className="text-[10px] font-bold text-foreground/45">
                      {grp.items.length}q · {fmtDuration(grp.totalSec)}
                    </span>
                  </div>

                  <div className="pl-2.5 border-l-2 space-y-1.5" style={{ borderColor: dotColor }}>
                    {grp.items.map((r, idx) => (
                      <button
                        key={r.id || `${r.timestamp}-${idx}`}
                        type="button"
                        onClick={() => onViewResult?.(r)}
                        className="w-full text-left flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-foreground/[0.03] hover:bg-foreground/[0.06] border border-border/60 transition-colors active:scale-[0.99] group"
                      >
                        <div className="min-w-0 flex-1">
                          <OverflowText as="div" text={r.quizTitle || `Quiz · ${r.totalQuestions} Qs`} className="text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                            {r.quizTitle || `Quiz · ${r.totalQuestions} Qs`}
                          </OverflowText>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] font-semibold text-foreground/45">
                            <span>{r.correct}/{r.totalQuestions} correct</span>
                            <span>·</span>
                            <span>⏱ {formatTime(safeTimeTaken(r))}</span>
                            <span>·</span>
                            <span>{formatClockTime(normalizeTimestampMs(r.timestamp))}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <span className={`text-xs font-black px-2 py-0.5 rounded-lg border ${getScoreBadgeClasses(r.percentage)}`}>
                            {r.percentage}%
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-foreground/25 group-hover:text-foreground/60 transition-colors" />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Total breakdown bar matching Screenshot 3 footer */}
        <div className="pt-2.5 border-t border-border/60 space-y-2">
          <div className="flex items-center justify-between text-xs font-black">
            <span className="text-foreground/70">Total</span>
            <span className="text-primary">{fmtDuration(dayTotalSec)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-foreground/8 overflow-hidden flex">
            {dayQuizzes.length > 0 && (
              <>
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.round((highQuizzes.length / dayQuizzes.length) * 100)}%` }}
                />
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{ width: `${Math.round((reviewQuizzes.length / dayQuizzes.length) * 100)}%` }}
                />
              </>
            )}
          </div>
          <div className="grid grid-cols-3 text-center pt-1 text-[10px]">
            <div>
              <div className="text-foreground/45 font-bold">📖 Quizzes</div>
              <div className="font-black text-foreground mt-0.5">{dayQuizzes.length}</div>
            </div>
            <div>
              <div className="text-foreground/45 font-bold">✅ Correct</div>
              <div className="font-black text-emerald-500 mt-0.5">{dayTotalCorrect}/{dayTotalQs}</div>
            </div>
            <div>
              <div className="text-foreground/45 font-bold">🎯 Avg</div>
              <div className="font-black text-primary mt-0.5">{dayQuizzes.length ? `${dayAvgPct}%` : '—'}</div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Day Mood & Study Reflection Notes (synced with ProgressCalendar) ── */}
      <div className="glass-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <SmilePlus className="w-4 h-4 text-primary" />
          <h4 className="text-xs font-black uppercase tracking-wider text-foreground">Day Mood & Reflection</h4>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {MOODS.map(m => (
            <button
              key={m.emoji}
              type="button"
              onClick={() => setMood(prev => (prev === m.emoji ? undefined : m.emoji))}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                mood === m.emoji
                  ? 'bg-primary/15 border-primary text-primary'
                  : 'bg-foreground/[0.03] border-border text-foreground/60 hover:text-foreground'
              }`}
            >
              {m.emoji} {m.label}
            </button>
          ))}
        </div>
        <textarea
          rows={2}
          value={note}
          onChange={e => setNote(e.target.value)}
          placeholder="Add reflection or revision notes for this date..."
          className="w-full rounded-xl bg-foreground/[0.04] border border-border px-3 py-2 text-xs text-foreground placeholder:text-foreground/35 focus:outline-none focus:border-primary/50"
        />
        <button
          type="button"
          onClick={handleSaveMood}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-sm hover:brightness-110 transition-all active:scale-95"
        >
          <Save className="w-3.5 h-3.5" />
          Save Note
        </button>
      </div>
    </div>
  );
}

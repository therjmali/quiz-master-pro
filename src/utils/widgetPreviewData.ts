import type { ActiveSubjectWidgetData, WidgetStats } from '../platform/widgetSync';
import { darkenIfBright, formatMinutesShort, lightenIfDark, type WidgetCustomizationConfig } from './widgetConfig';
import type { PreviewSubject, WidgetPreviewData } from '../components/widgets/WidgetHtmlPreview';
import { examDaysLabel, examDaysLeft, examTargetPace, formatExamDate, localDayKey } from './widgetLayoutModel';

/** Mirror of SubjectWidgetProvider.collectSubjects: pinned subjects in pinned order, else all, else the active one. */
export function collectWidgetSubjects(stats: WidgetStats, max = 5): ActiveSubjectWidgetData[] {
  const all = Array.isArray(stats.subjects) ? stats.subjects : [];
  const ids = Array.isArray(stats.widgetSubjectIds) ? stats.widgetSubjectIds : [];
  const picked: ActiveSubjectWidgetData[] = [];
  if (ids.length > 0 && all.length > 0) {
    for (const id of ids) {
      if (picked.length >= max) break;
      const hit = all.find(s => s.id === id);
      if (hit) picked.push(hit);
    }
  }
  if (picked.length > 0) return picked;
  if (all.length > 0) return all;
  return stats.activeSubject ? [stats.activeSubject] : [];
}

/** Mirror of WidgetRenderer.stripLeadingDuplicateIcon. */
export function stripLeadingDuplicateIcon(name: string, icon?: string): string {
  const out = (name || '').trim();
  if (icon && !icon.startsWith('http') && !icon.startsWith('data:') && out.startsWith(icon)) {
    const stripped = out.slice(icon.length).trim();
    return stripped || out;
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The numbers and texts a widget shows, derived from the very same payload the phone gets. Includes the
 * "new day" rule: values saved on an earlier day read as zero, so the preview never shows yesterday as today.
 */
export function statsToPreviewData(
  stats: WidgetStats,
  config: WidgetCustomizationConfig,
  light: boolean,
  opts: { now?: Date; locale?: string } = {},
): WidgetPreviewData {
  const now = opts.now ?? new Date();
  const stale = !!stats.dayKey && stats.dayKey !== localDayKey(now);
  const todayQuestions = stale ? 0 : Math.max(0, Math.round(stats.todayQuestions || 0));
  const todayMinutes = stale ? 0 : Math.max(0, Math.round(stats.todayMinutes || 0));
  const totalMinutes = Math.max(0, Math.round(stats.totalMinutes ?? todayMinutes));
  const target = stats.targetQuestions > 0 ? Math.round(stats.targetQuestions) : 25;
  const name = stats.userProfile?.name || '';
  const initials = (name || 'RJ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'RJ';

  const subjects: PreviewSubject[] = collectWidgetSubjects(stats).map(s => {
    const icon = s.icon || '';
    const color = /^#[0-9a-f]{6}$/i.test(s.color || '') ? (s.color as string) : '#38BDF8';
    return {
      id: s.id,
      name: stripLeadingDuplicateIcon(s.name || 'Subject', icon) || 'Subject',
      icon: icon || (s.shortName || 'QUIZ').slice(0, 1),
      logoImage: s.logoImage || undefined,
      color: light ? darkenIfBright(color) : lightenIfDark(color),
      percent: clamp(Math.round(s.percent || 0), 0, 100),
      solvedQuestions: s.solvedQuestions || 0,
      totalQuestions: s.totalQuestions || 0,
      totalMinutes: Math.max(0, Math.round(s.totalMinutes || 0)),
      activeUnitName: s.activeUnitName || '',
      // the breakdown the row shows (✅ ❌ ⏭️); stays undefined for payloads written by an older app version
      correct: Number.isFinite(s.correct) ? Math.max(0, Math.round(s.correct as number)) : undefined,
      wrong: Number.isFinite(s.wrong) ? Math.max(0, Math.round(s.wrong as number)) : undefined,
      skipped: Number.isFinite(s.skipped) ? Math.max(0, Math.round(s.skipped as number)) : undefined,
      scoreNet: Number.isFinite(s.scoreNet) ? (s.scoreNet as number) : undefined,
      scoreMax: Number.isFinite(s.scoreMax) ? (s.scoreMax as number) : undefined,
    };
  });

  const ex = stats.examTarget;
  let exam = { title: 'Upcoming Exam', dateLabel: 'Not set', daysLabel: 'Set Date', pace: '⚡ Tap to schedule your exam' };
  if (ex) {
    let days = Number.isFinite(ex.daysRemaining) ? ex.daysRemaining : 0;
    const live = examDaysLeft(ex.dateISO || '', now);
    const hasLive = !Number.isNaN(live);
    if (hasLive) days = live;
    let pace = ex.targetPace || '';
    if (hasLive) {
      pace = days > 0 ? examTargetPace(days, target) : days === 0 ? '⚡ Exam Day!' : '⚡ Add your next exam date';
    }
    exam = {
      title: ex.title || 'NORCET Exam',
      dateLabel: ex.dateLabel || (ex.dateISO ? formatExamDate(ex.dateISO, opts.locale) : ex.date || 'Upcoming'),
      daysLabel: examDaysLabel(hasLive ? days : days),
      pace: pace || exam.pace,
    };
  }

  const focusStatus = stats.timerStatus
    ? stats.timerStatus
    : config.showTotalTime && totalMinutes > 0 ? `⏱ Total ${formatMinutesShort(totalMinutes)}` : 'Practice Ready';

  return {
    title: config.headerTitle.trim() || 'RJ QUIZ PRO',
    avatarUrl: stats.userProfile?.avatarPhoto || undefined,
    avatarEmoji: stats.userProfile?.avatarEmoji || undefined,
    initials,
    streakDays: Math.max(0, Math.round(stats.streakDays || 0)),
    todayQuestions,
    targetQuestions: target,
    masteryPercent: clamp(Math.round(stats.masteryPercent || 0), 0, 100),
    todayMinutes,
    totalMinutes,
    subjects,
    exam,
    focus: { timer: stats.timerDisplay || '⚡ 20 Qs', status: focusStatus },
  };
}

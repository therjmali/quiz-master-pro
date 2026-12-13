import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Overlay from '../ui/Overlay';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Smartphone, Plus, Check, Clock, LayoutGrid, ChevronRight, HelpCircle, BookOpen,
  Calendar, ArrowRight, Zap, Palette, RotateCcw, Image as ImageIcon, Trash2, Upload, RefreshCw, ShieldCheck, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  requestPinWidget,
  isPinWidgetSupported,
  getLastWidgetStats,
  subscribeWidgetStats,
  isNativeWidgetPreviewAvailable,
  inspectNativeWidgets,
  type NativeWidgetHealth,
  type WidgetStats,
  type WidgetType,
} from '../../platform/widgetSync';
import WidgetPreviewStage from './WidgetPreviewStage';
import { examDaysLeft, formatExamDate, pickNextExam } from '../../utils/widgetLayoutModel';
import type { ExamConfig } from '../../utils/examDates';
import {
  DEFAULT_WIDGET_CONFIG,
  WIDGET_THEME_PRESETS,
  fileToSquareAvatarDataUrl,
  fileToWidgetBgDataUrl,
  formatMinutesShort,
  getDefaultSubjectEmoji,
  prepareWidgetImageDataUrl,
  resolveWidgetThemePreview,
  useSubjectLogos,
  useWidgetConfig,
  useWidgetSubjectIds,
  type WidgetBgMode,
  type WidgetSizePreset,
} from '../../utils/widgetConfig';

export interface SubjectStats {
  id: string;
  name: string;
  shortName: string;
  icon?: string;
  logoImage?: string;
  color?: string;
  solvedQuestions: number;
  totalQuestions: number;
  totalMinutes?: number;
  /** correct / attempted */
  accuracy: number;
  /** Progress-style score % (net of negative marking); what the widget shows as the big number */
  scorePct?: number;
  correct?: number;
  wrong?: number;
  skipped?: number;
  scoreNet?: number;
  scoreMax?: number;
  activeUnitName?: string;
}

export interface WidgetManagerProps {
  open?: boolean;
  /** Render as a page section (Settings -> Integrations -> Android Widgets) instead of a floating sheet. */
  inline?: boolean;
  onClose?: () => void;
  todayQuestions: number;
  targetQuestions: number;
  streakDays: number;
  masteryPercent: number;
  todayMinutes?: number;
  totalMinutes?: number;
  subjects?: SubjectStats[];
  exams?: ExamConfig[];
  onStartSubjectQuiz?: (subjectName: string) => void;
  onStartQuickPractice?: () => void;
  userName?: string;
  userAvatarUrl?: string;
  userAvatarEmoji?: string;
  appTheme?: 'light' | 'dark';
}
type Props = WidgetManagerProps;

const FALLBACK_SUBJECT_STATS: SubjectStats[] = [
  {
    id: 'general',
    name: 'General Practice',
    shortName: 'QUIZ',
    icon: '📚',
    color: '#38BDF8',
    solvedQuestions: 0,
    totalQuestions: 50,
    totalMinutes: 0,
    accuracy: 0,
    activeUnitName: 'Complete a quiz to see your subject mastery',
  },
];

const CUSTOM_COLOR_SWATCHES = ['#1B1F27', '#000000', '#FFFFFF', '#0E223D', '#0E2920', '#21163A', '#2B1618', '#FAF3E6'];
const ACCENT_SWATCHES = ['', '#38BDF8', '#34D399', '#A855F7', '#FB923C', '#EC4899', '#EAB308'];
const SUBJECT_EMOJI_CHOICES = ['🩺', '🏥', '💊', '🤱', '👶', '🧠', '🦠', '🧬', '🦴', '❤️', '🫁', '🧪', '🔬', '🥗', '📊', '📚'];

function QuizSubjectLogoBadge({
  subj,
  logoImg,
  emoji,
  circle,
}: {
  subj: SubjectStats;
  logoImg?: string;
  emoji: string;
  circle: boolean;
}) {
  const col = subj.color || '#38BDF8';
  return (
    <div
      className={`w-9 h-9 ${circle ? 'rounded-full' : 'rounded-xl'} flex items-center justify-center shrink-0 overflow-hidden border`}
      style={{ backgroundColor: `${col}28`, borderColor: `${col}60`, color: col }}
    >
      {logoImg ? (
        <img src={logoImg} alt="" className="w-full h-full object-cover" />
      ) : (
        <span className="text-base leading-none">{emoji}</span>
      )}
    </div>
  );
}

export default function WidgetManagerModal({
  open = true,
  inline = false,
  onClose = () => {},
  todayQuestions,
  targetQuestions = 50,
  streakDays,
  masteryPercent,
  todayMinutes = 0,
  totalMinutes = 0,
  subjects = [],
  exams = [],
  onStartSubjectQuiz,
  onStartQuickPractice,
  userName = 'Scholar',
  userAvatarUrl = '',
  userAvatarEmoji = '🧑‍⚕️',
  appTheme = 'dark',
}: Props) {
  const [activeTab, setActiveTab] = useState<WidgetType>('study');
  const [showManualGuide, setShowManualGuide] = useState(false);
  const [showStudio, setShowStudio] = useState(true);
  const [pinnedWidgets, setPinnedWidgets] = useState<Record<string, boolean>>({});
  const [widgetConfig, updateWidgetConfig] = useWidgetConfig();
  const [subjectLogos, setSubjectLogo] = useSubjectLogos();
  const [selectedSubjectIds, setSelectedSubjectIds] = useWidgetSubjectIds();

  const bgFileRef = useRef<HTMLInputElement>(null);
  const subjFileRef = useRef<HTMLInputElement>(null);

  const displaySubjects = subjects.length > 0 ? subjects : FALLBACK_SUBJECT_STATS;
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(displaySubjects[0]?.id || 'general');

  // ── live preview plumbing: same data the home-screen widgets get + the settings being edited now ──
  const nativeAvailable = isNativeWidgetPreviewAvailable();
  const [statsTick, setStatsTick] = useState(0);
  useEffect(() => subscribeWidgetStats(() => setStatsTick(t => t + 1)), []);

  const [bgData, setBgData] = useState<string | undefined>(undefined);
  const [avatarData, setAvatarData] = useState<string | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (widgetConfig.bgMode === 'image' && widgetConfig.customBgImage) {
      prepareWidgetImageDataUrl(widgetConfig.customBgImage, 340, 0.8).then(d => { if (alive) setBgData(d); });
    } else {
      setBgData(undefined);
    }
    return () => { alive = false; };
  }, [widgetConfig.bgMode, widgetConfig.customBgImage]);
  useEffect(() => {
    let alive = true;
    prepareWidgetImageDataUrl(userAvatarUrl, 96, 0.84).then(d => { if (alive) setAvatarData(d); });
    return () => { alive = false; };
  }, [userAvatarUrl]);

  const previewStats: WidgetStats = useMemo(() => {
    void statsTick;
    const last = getLastWidgetStats();
    const exam = pickNextExam(exams);
    const fallback: WidgetStats = {
      todayQuestions,
      targetQuestions,
      streakDays,
      masteryPercent,
      todayMinutes,
      totalMinutes,
      userProfile: { name: userName, avatarEmoji: userAvatarEmoji, avatarPhoto: avatarData },
      subjects: displaySubjects.map(sub => ({
        id: sub.id,
        name: sub.name,
        shortName: sub.shortName,
        icon: sub.icon,
        logoImage: sub.logoImage,
        color: sub.color,
        percent: sub.scorePct ?? sub.accuracy,
        correct: sub.correct, wrong: sub.wrong, skipped: sub.skipped, scoreNet: sub.scoreNet, scoreMax: sub.scoreMax,
        solvedQuestions: sub.solvedQuestions,
        totalQuestions: sub.totalQuestions,
        totalMinutes: sub.totalMinutes,
        activeUnitName: sub.activeUnitName,
      })),
      examTarget: exam
        ? {
            title: exam.title || exam.label || exam.subject,
            date: exam.date,
            dateISO: exam.date,
            dateLabel: formatExamDate(exam.date),
            daysRemaining: Math.max(0, examDaysLeft(exam.date)),
          }
        : undefined,
    };
    const base = last ?? fallback;
    const known = new Set((base.subjects ?? []).map(sub => sub.id));
    return {
      ...base,
      appTheme,
      userProfile: { ...(base.userProfile || {}), avatarPhoto: base.userProfile?.avatarPhoto || avatarData },
      widgetSubjectIds: selectedSubjectIds.filter(id => known.has(id)).slice(0, 5),
      widgetConfig: { ...widgetConfig, customBgImage: undefined, customBgData: bgData ?? base.widgetConfig?.customBgData },
    };
  }, [statsTick, exams, todayQuestions, targetQuestions, streakDays, masteryPercent, todayMinutes, totalMinutes, userName, userAvatarEmoji, avatarData, displaySubjects, appTheme, selectedSubjectIds, widgetConfig, bgData]);

  const [health, setHealth] = useState<NativeWidgetHealth | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);
  const checkHealth = useCallback(async () => {
    if (!nativeAvailable) return;
    setHealthBusy(true);
    const h = await inspectNativeWidgets();
    setHealth(h);
    setHealthBusy(false);
  }, [nativeAvailable]);
  useEffect(() => { void checkHealth(); }, [checkHealth]);
  const placedFor = (k: WidgetType) => {
    const t = health?.types?.[k];
    return t && t.placed > 0 && t.widthDp && t.heightDp ? { widthDp: t.widthDp, heightDp: t.heightDp } : null;
  };

  if (!open) return null;

  const currentSubject = displaySubjects.find(s => s.id === selectedSubjectId) || displaySubjects[0];
  const themePreview = resolveWidgetThemePreview(widgetConfig, appTheme);

  const handleAddWidget = (type: WidgetType) => {
    const supported = isPinWidgetSupported();
    if (supported) {
      const ok = requestPinWidget(type);
      if (ok) {
        setPinnedWidgets(prev => ({ ...prev, [type]: true }));
        const names: Record<WidgetType, string> = {
          study: 'Daily Practice & Streak',
          subject: 'Subject Mastery & Total Time',
          exam: 'Exam Countdown & Pace',
          focus: 'Quick Quiz Launcher',
        };
        toast.success(`📌 ${names[type]} widget request sent to your home screen!`);
        window.setTimeout(() => { void checkHealth(); }, 2500);
        return;
      }
    }
    setShowManualGuide(true);
    toast.info('To add widget: Long-press home screen → Widgets → RJ QUIZ');
  };

  const handleBgUpload = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await fileToWidgetBgDataUrl(file);
      updateWidgetConfig({ bgMode: 'image', customBgImage: dataUrl });
      toast.success('Widget background image applied!');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not load image');
    }
  };

  const handleSubjectLogoUpload = async (subject: SubjectStats, file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await fileToSquareAvatarDataUrl(file, 160);
      setSubjectLogo(subject.id, { ...(subjectLogos[subject.id] || {}), image: dataUrl });
      toast.success(`Logo updated for ${subject.name}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not load subject logo');
    }
  };

  const toggleFeaturedSubject = (id: string) => {
    if (selectedSubjectIds.includes(id)) {
      setSelectedSubjectIds(selectedSubjectIds.filter(x => x !== id));
    } else if (selectedSubjectIds.length >= 5) {
      toast.error('You can feature up to 5 subjects on the widget');
    } else {
      setSelectedSubjectIds([...selectedSubjectIds, id]);
    }
  };

  const resolvedSubjMeta = (s: SubjectStats) => {
    const custom = subjectLogos[s.id] || subjectLogos[s.name] || {};
    return {
      logoImg: custom.image || s.logoImage,
      emoji: custom.emoji || s.icon || getDefaultSubjectEmoji(s.name),
    };
  };

  const circleLogo = widgetConfig.subjectLogoShape === 'circle';
  const curLogoMeta = resolvedSubjMeta(currentSubject);

  const body = (
    <>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-border/15 px-5 pb-3 pt-5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary shadow-sm">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h2 id="widgets-title" className="text-base sm:text-lg font-black text-foreground tracking-tight flex items-center gap-1.5">
              Android Widget Studio
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/20 text-primary uppercase">PRO</span>
            </h2>
            <p className="text-xs text-muted-foreground font-medium">Custom themes, sizes, backgrounds, profile avatar &amp; total time</p>
          </div>
        </div>
        {!inline && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="qmp-panel-close-inline"
          >
            ✕
          </button>
        )}
      </div>

      {/* .qmp-panel-body is the scroller of a bottom sheet (flex child, overscroll-behavior: contain). Inline, the
          page itself scrolls, so a plain block is used: inside a non-flex parent that class swallowed every swipe. */}
      <div data-testid="widget-body" className={`${inline ? '' : 'qmp-panel-body '}space-y-4 px-5 py-4 sm:px-6`}>
        {/* Does every widget layout load on this phone? (Android app only) */}
        {nativeAvailable && (
          <div
            data-testid="widget-health"
            data-state={!health ? 'checking' : health.ok ? 'ok' : 'bad'}
            className={`rounded-2xl border p-3 ${!health ? 'border-border/20 bg-muted/20' : health.ok ? 'border-emerald-500/25 bg-emerald-500/10' : 'border-destructive/30 bg-destructive/10'}`}
          >
            <div className="flex items-start gap-2.5">
              <div className={`mt-0.5 shrink-0 ${!health ? 'text-muted-foreground' : health.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}`}>
                {!health ? <RefreshCw className="h-4 w-4 animate-spin" /> : health.ok ? <ShieldCheck className="h-4 w-4" /> : <TriangleAlert className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <p data-testid="widget-health-title" className="text-xs font-black text-foreground">
                  {!health ? 'Checking widgets on this phone…' : health.ok ? 'All 4 widgets load correctly on this phone' : 'Some widgets cannot load on this phone'}
                </p>
                {health && (
                  <p data-testid="widget-health-detail" className="mt-0.5 text-[10.5px] font-medium text-muted-foreground">
                    {(() => {
                      const names: Record<WidgetType, string> = { study: 'Daily Practice', subject: 'Subjects', exam: 'Exam', focus: 'Quick Quiz' };
                      const placed = (Object.keys(names) as WidgetType[]).filter(k => (health.types?.[k]?.placed ?? 0) > 0)
                        .map(k => `${names[k]} ×${health.types?.[k]?.placed}`);
                      return placed.length ? `On your home screen: ${placed.join(' · ')}` : 'None on your home screen yet. Pin one below.';
                    })()}
                  </p>
                )}
                {health && !health.ok && (
                  <ul className="mt-1 space-y-0.5 text-[10.5px] font-medium text-destructive">
                    {health.error && <li className="break-words">{health.error}</li>}
                    {(Object.entries(health.types || {}) as [WidgetType, NonNullable<NativeWidgetHealth['types'][WidgetType]>][])
                      .filter(([, t]) => !t.ok)
                      .map(([k, t]) => <li key={k} className="break-words">{k}: {t.error}</li>)}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => { void checkHealth(); }}
                disabled={healthBusy}
                data-testid="widget-health-recheck"
                aria-label="Check widgets again"
                style={{ minHeight: 0, minWidth: 0 }}
                className="shrink-0 rounded-lg bg-muted/40 px-2.5 py-1.5 text-[10px] font-bold text-foreground hover:bg-muted/60 disabled:opacity-50"
              >
                Re-check
              </button>
            </div>
          </div>
        )}

        {/* 4 Widget Category Tabs */}
        <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-muted/25 border border-border/15 text-[11px] font-bold">
          {([
            ['study', LayoutGrid, 'Main'],
            ['subject', BookOpen, 'Subject'],
            ['exam', Calendar, 'Exams'],
            ['focus', Clock, 'Quick Quiz'],
          ] as const).map(([key, Icon, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`py-2 px-1 rounded-xl transition-all flex flex-col items-center gap-1 ${
                activeTab === key ? 'bg-primary text-primary-foreground shadow-md font-black' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {/* Widget 1: Daily Quiz Progress & Goals */}
        {activeTab === 'study' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <LayoutGrid className="w-3.5 h-3.5 text-primary" /> Daily Practice &amp; Goals
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground capitalize">
                {widgetConfig.size} · {themePreview.name}
              </span>
            </div>

            <WidgetPreviewStage
              kind="study"
              config={widgetConfig}
              theme={themePreview}
              stats={previewStats}
              bgImage={bgData}
              placed={placedFor('study')}
              nativeAvailable={nativeAvailable}
            />

            <button
              onClick={() => handleAddWidget('study')}
              className="w-full h-10 rounded-2xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-md"
            >
              {pinnedWidgets['study'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {pinnedWidgets['study'] ? 'Widget Requested — Tap to Request Again' : 'Pin Daily Practice Widget to Home Screen'}
            </button>
          </motion.div>
        )}

        {/* Widget 2: Subject Mastery + Custom Subject Logo + Multi-Subject Selector */}
        {activeTab === 'subject' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-primary" /> Subject Mastery &amp; Logos
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">
                {selectedSubjectIds.length > 0 ? `${selectedSubjectIds.length}/5 pinned` : 'Auto-Top'}
              </span>
            </div>

            <WidgetPreviewStage
              kind="subject"
              config={widgetConfig}
              theme={themePreview}
              stats={previewStats}
              bgImage={bgData}
              placed={placedFor('subject')}
              nativeAvailable={nativeAvailable}
            />

            {/* Subject Selector & Logo Editor */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {displaySubjects.map(s => {
                const lm = resolvedSubjMeta(s);
                const selected = s.id === currentSubject.id;
                const featured = selectedSubjectIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSubjectId(s.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold shrink-0 transition-all inline-flex items-center gap-1.5 border ${
                      selected ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-muted/30 border-border/20 text-foreground hover:bg-muted/50'
                    }`}
                  >
                    <span>{lm.logoImg ? '🖼️' : lm.emoji}</span>
                    <span className="max-w-[110px] truncate">{s.name}</span>
                    {featured && <span className="text-[8px] px-1 rounded bg-white/20">PIN</span>}
                  </button>
                );
              })}
            </div>

            {/* Customize Selected Subject Logo & Pinning */}
            <div className="rounded-2xl bg-muted/15 border border-border/20 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <QuizSubjectLogoBadge subj={currentSubject} logoImg={curLogoMeta.logoImg} emoji={curLogoMeta.emoji} circle={circleLogo} />
                  <div className="min-w-0">
                    <p className="text-[11px] font-black text-foreground truncate">{currentSubject.name}</p>
                    <p className="text-[9.5px] text-muted-foreground">Customize subject logo on home widget</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleFeaturedSubject(currentSubject.id)}
                  className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border shrink-0 transition-all ${
                    selectedSubjectIds.includes(currentSubject.id)
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background/60 border-border/30 text-foreground'
                  }`}
                >
                  {selectedSubjectIds.includes(currentSubject.id) ? '✓ In Widget' : '+ Pin Subject'}
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {SUBJECT_EMOJI_CHOICES.map(em => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setSubjectLogo(currentSubject.id, { emoji: em, image: '' })}
                    className={`w-7 h-7 rounded-lg text-sm flex items-center justify-center border transition ${
                      !curLogoMeta.logoImg && curLogoMeta.emoji === em
                        ? 'bg-primary/15 border-primary ring-1 ring-primary'
                        : 'bg-background/40 border-border/20 hover:bg-background/70'
                    }`}
                  >
                    {em}
                  </button>
                ))}
                <input
                  ref={subjFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => handleSubjectLogoUpload(currentSubject, e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => subjFileRef.current?.click()}
                  className="h-7 px-2.5 rounded-lg bg-primary/15 text-primary text-[10px] font-bold inline-flex items-center gap-1 border border-primary/25"
                >
                  <Upload className="w-3 h-3" /> Photo Logo
                </button>
                {subjectLogos[currentSubject.id] && (
                  <button
                    type="button"
                    onClick={() => setSubjectLogo(currentSubject.id, null)}
                    className="h-7 px-2 rounded-lg bg-destructive/15 text-destructive text-[10px] font-bold"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => handleAddWidget('subject')}
                className="flex-1 h-10 rounded-2xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-md"
              >
                {pinnedWidgets['subject'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {pinnedWidgets['subject'] ? 'Widget Requested — Tap to Request Again' : 'Pin Subject Mastery Widget'}
              </button>
              {onStartSubjectQuiz && (
                <button
                  onClick={() => { onClose(); onStartSubjectQuiz(currentSubject.name); }}
                  className="h-10 px-3.5 rounded-2xl bg-muted/40 hover:bg-muted/60 text-foreground text-xs font-bold flex items-center gap-1 transition-all"
                  title="Practice this subject right now"
                >
                  <span>Practice</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </motion.div>
        )}

        {/* Widget 3: Exam Countdown */}
        {activeTab === 'exam' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-primary" /> Exam Countdown &amp; Pace
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">Target Tracker</span>
            </div>

            <WidgetPreviewStage
              kind="exam"
              config={widgetConfig}
              theme={themePreview}
              stats={previewStats}
              bgImage={bgData}
              placed={placedFor('exam')}
              nativeAvailable={nativeAvailable}
            />

            <button
              onClick={() => handleAddWidget('exam')}
              className="w-full h-10 rounded-2xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-md"
            >
              {pinnedWidgets['exam'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {pinnedWidgets['exam'] ? 'Widget Requested — Tap to Request Again' : 'Pin Exam Countdown Widget to Home Screen'}
            </button>
          </motion.div>
        )}

        {/* Widget 4: Quick Quiz Launcher */}
        {activeTab === 'focus' && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-chart-4" /> Quick Quiz Launcher
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">Compact</span>
            </div>

            <WidgetPreviewStage
              kind="focus"
              config={widgetConfig}
              theme={themePreview}
              stats={previewStats}
              bgImage={bgData}
              placed={placedFor('focus')}
              nativeAvailable={nativeAvailable}
            />

            <button
              onClick={() => handleAddWidget('focus')}
              className="w-full h-10 rounded-2xl bg-primary/15 border border-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-2 hover:bg-primary/20 active:scale-[0.98] transition-all"
            >
              {pinnedWidgets['focus'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {pinnedWidgets['focus'] ? 'Widget Requested — Tap to Request Again' : 'Pin Quick Quiz Widget to Home Screen'}
            </button>
            {onStartQuickPractice && (
              <button
                type="button"
                data-testid="widget-start-quick-quiz"
                onClick={() => { onClose(); onStartQuickPractice(); }}
                className="w-full h-10 rounded-2xl bg-muted/40 hover:bg-muted/60 text-foreground text-xs font-bold flex items-center justify-center gap-2 transition-all"
              >
                ⏱️ Start a Quick Quiz now
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </motion.div>
        )}

        {/* Widget Customization Studio */}
        <div className="pt-2 border-t border-border/15 space-y-2.5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowStudio(v => !v)}
              className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-foreground"
            >
              <Palette className="w-4 h-4 text-primary" />
              Customize Theme, Size &amp; Background
              <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${showStudio ? 'rotate-90' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => { updateWidgetConfig({ ...DEFAULT_WIDGET_CONFIG }); toast.success('Widget customization reset'); }}
              className="text-[10px] font-bold text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>

          {showStudio && (
            <div className="space-y-3 rounded-2xl bg-muted/15 border border-border/15 p-3">
              {/* Theme Swatches */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Theme Skin</p>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {WIDGET_THEME_PRESETS.map(p => {
                    const active = widgetConfig.theme === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => updateWidgetConfig({ theme: p.id, bgMode: widgetConfig.bgMode === 'image' ? 'image' : 'theme' })}
                        className={`rounded-xl p-1.5 border text-left transition-all flex items-center gap-1.5 ${
                          active ? 'border-primary ring-1 ring-primary bg-primary/10' : 'border-border/20 bg-card/40 hover:bg-card/70'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-white/20"
                          style={{ background: `linear-gradient(135deg, ${p.bgStart}, ${p.bgEnd})` }}
                        />
                        <span className="text-[10px] font-bold text-foreground truncate">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Size + Main Icon */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Text &amp; Padding Size</p>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted/30">
                    {(['compact', 'standard', 'large'] as WidgetSizePreset[]).map(sz => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => updateWidgetConfig({ size: sz })}
                        className={`py-1 rounded-lg text-[10px] font-bold capitalize transition-all ${
                          widgetConfig.size === sz ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Main Widget Icon</p>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-muted/30">
                    <button
                      type="button"
                      onClick={() => updateWidgetConfig({ headerIdentity: 'avatar' })}
                      className={`py-1 rounded-lg text-[10px] font-bold transition-all ${
                        widgetConfig.headerIdentity === 'avatar' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Profile Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => updateWidgetConfig({ headerIdentity: 'app-logo' })}
                      className={`py-1 rounded-lg text-[10px] font-bold transition-all ${
                        widgetConfig.headerIdentity === 'app-logo' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      App Logo
                    </button>
                  </div>
                </div>
              </div>

              {/* Background Type */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Background Style</p>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-muted/30 mb-2">
                  {([
                    ['theme', 'Theme'],
                    ['custom-color', 'Solid'],
                    ['gradient', 'Gradient'],
                    ['image', 'Photo'],
                  ] as [WidgetBgMode, string][]).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        if (mode === 'image' && !widgetConfig.customBgImage) {
                          bgFileRef.current?.click();
                        } else {
                          updateWidgetConfig({ bgMode: mode });
                        }
                      }}
                      className={`py-1 rounded-lg text-[10px] font-bold transition-all ${
                        widgetConfig.bgMode === mode ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(widgetConfig.bgMode === 'custom-color' || widgetConfig.bgMode === 'gradient') && (
                  <div className="flex items-center flex-wrap gap-1.5">
                    {CUSTOM_COLOR_SWATCHES.map(hex => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => updateWidgetConfig({ customBgColor: hex })}
                        className={`w-6 h-6 rounded-full border ${widgetConfig.customBgColor.toUpperCase() === hex ? 'ring-2 ring-primary border-white' : 'border-border/40'}`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Color ${hex}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={widgetConfig.customBgColor}
                      onChange={e => updateWidgetConfig({ customBgColor: e.target.value })}
                      className="w-7 h-6 rounded cursor-pointer border border-border/30 bg-transparent"
                      title="Custom start color"
                    />
                    {widgetConfig.bgMode === 'gradient' && (
                      <input
                        type="color"
                        value={widgetConfig.customGradientEnd}
                        onChange={e => updateWidgetConfig({ customGradientEnd: e.target.value })}
                        className="w-7 h-6 rounded cursor-pointer border border-border/30 bg-transparent"
                        title="Gradient end color"
                      />
                    )}
                  </div>
                )}

                <input
                  ref={bgFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => handleBgUpload(e.target.files?.[0])}
                />
                {widgetConfig.bgMode === 'image' && (
                  <div className="flex items-center gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => bgFileRef.current?.click()}
                      className="h-8 px-3 rounded-xl bg-primary/15 text-primary text-[10px] font-bold inline-flex items-center gap-1.5"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      {widgetConfig.customBgImage ? 'Change Photo' : 'Pick Wallpaper Photo'}
                    </button>
                    {widgetConfig.customBgImage && (
                      <button
                        type="button"
                        onClick={() => updateWidgetConfig({ customBgImage: '', bgMode: 'theme' })}
                        className="h-8 px-2.5 rounded-xl bg-destructive/15 text-destructive text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Opacity & Corners */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-[10px] font-bold text-muted-foreground mb-1">
                    <span>Opacity</span><span>{widgetConfig.bgOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    value={widgetConfig.bgOpacity}
                    onChange={e => updateWidgetConfig({ bgOpacity: Number(e.target.value) })}
                    className="w-full accent-primary h-1.5"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] font-bold text-muted-foreground mb-1">
                    <span>Corners</span><span>{widgetConfig.cornerRadius}dp</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={32}
                    value={widgetConfig.cornerRadius}
                    onChange={e => updateWidgetConfig({ cornerRadius: Number(e.target.value) })}
                    className="w-full accent-primary h-1.5"
                  />
                </div>
              </div>

              {/* Accent & Header Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Highlight Accent</p>
                  <div className="flex items-center gap-1.5">
                    {ACCENT_SWATCHES.map((hex, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => updateWidgetConfig({ accentColor: hex })}
                        className={`w-5 h-5 rounded-full border flex items-center justify-center text-[8px] font-bold ${
                          widgetConfig.accentColor === hex ? 'ring-2 ring-primary border-white' : 'border-border/40'
                        }`}
                        style={{ backgroundColor: hex || 'transparent' }}
                        title={hex || 'Theme default'}
                      >
                        {!hex && 'Auto'}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Custom Header Label</p>
                  <input
                    type="text"
                    maxLength={24}
                    value={widgetConfig.headerTitle}
                    onChange={e => updateWidgetConfig({ headerTitle: e.target.value })}
                    placeholder="RJ QUIZ PRO"
                    className="w-full h-7 rounded-xl bg-background/60 border border-border/30 px-2.5 text-[11px] font-semibold text-foreground"
                  />
                </div>
              </div>

              {/* Element Toggles */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {([
                  ['showTotalTime', '⏱ Total Time'],
                  ['showStreak', '🔥 Streak'],
                  ['showProgressBar', 'Progress Bar'],
                  ['showCtaFooter', 'Tap Hint'],
                  ['showBorder', 'Border'],
                ] as const).map(([key, label]) => {
                  const active = Boolean(widgetConfig[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => updateWidgetConfig({ [key]: !active })}
                      className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-all ${
                        active ? 'bg-primary/15 border-primary/40 text-primary' : 'bg-muted/20 border-border/20 text-muted-foreground'
                      }`}
                    >
                      {active ? '✓ ' : ''}{label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => updateWidgetConfig({ subjectLogoShape: widgetConfig.subjectLogoShape === 'circle' ? 'rounded' : 'circle' })}
                  className="px-2.5 py-1 rounded-xl text-[10px] font-bold border bg-muted/20 border-border/20 text-foreground"
                >
                  Logo: {widgetConfig.subjectLogoShape === 'circle' ? 'Circle' : 'Rounded'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Manual launcher guide */}
        <div className="pt-1">
          <button
            onClick={() => setShowManualGuide(!showManualGuide)}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-muted/20 border border-border/15 text-left text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <span className="flex items-center gap-1.5 font-bold">
              <HelpCircle className="w-4 h-4 text-primary" /> How to add widgets manually on Android
            </span>
            <ChevronRight className={`w-4 h-4 transition-transform ${showManualGuide ? 'rotate-90' : ''}`} />
          </button>

          <AnimatePresence>
            {showManualGuide && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden space-y-2 pt-2.5 px-2 text-xs text-muted-foreground font-medium"
              >
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-black flex items-center justify-center shrink-0">1</span>
                  <p>Long-press any empty space on your Android device&apos;s home screen.</p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-black flex items-center justify-center shrink-0">2</span>
                  <p>Tap <strong>Widgets</strong> and find <strong>RJ QUIZ</strong> in the list.</p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-black flex items-center justify-center shrink-0">3</span>
                  <p>Select any of the 4 widgets (Daily Practice, Subject Mastery, Exam Countdown, Quick Quiz) and place it on your screen!</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </>
  );

  // Settings -> Integrations -> Android Widgets renders the same content as a normal page (no floating sheet)
  if (inline) return <div data-testid="widget-manager" className="w-full rounded-3xl border border-border bg-card shadow-sm overflow-hidden">{body}</div>;
  return (
    <Overlay open onClose={onClose} kind="sheet" layer="sheet" className="sm:max-w-xl" labelledBy="widgets-title" hideClose>
      {body}
    </Overlay>
  );
}

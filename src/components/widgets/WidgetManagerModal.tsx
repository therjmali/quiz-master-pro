import React, { useRef, useState } from 'react';
import Overlay from '../ui/Overlay';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Smartphone, Plus, Check, Clock, LayoutGrid, ChevronRight, HelpCircle, BookOpen,
  Calendar, ArrowRight, Zap, Palette, RotateCcw, Image as ImageIcon, Trash2, Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { requestPinWidget, isPinWidgetSupported, WidgetType } from '../../platform/widgetSync';
import type { ExamConfig } from '../../utils/examDates';
import {
  DEFAULT_WIDGET_CONFIG,
  WIDGET_THEME_PRESETS,
  fileToSquareAvatarDataUrl,
  fileToWidgetBgDataUrl,
  formatMinutesShort,
  getDefaultSubjectEmoji,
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
  accuracy: number;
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

  if (!open) return null;

  const currentSubject = displaySubjects.find(s => s.id === selectedSubjectId) || displaySubjects[0];
  const themePreview = resolveWidgetThemePreview(widgetConfig, appTheme);

  const today = new Date().toISOString().split('T')[0];
  const now = new Date(today).getTime();
  const upcomingExam = exams
    .map(x => ({ ...x, time: new Date(x.date).getTime() }))
    .filter(x => !isNaN(x.time) && x.time >= now)
    .sort((a, b) => a.time - b.time)[0] || exams[0] || {
      id: 'upcoming-exam',
      title: 'Add an Exam Date in Dashboard',
      date: new Date(Date.now() + 30 * 86_400_000).toISOString().split('T')[0],
      time: '09:00',
      label: 'Target Exam',
      subject: 'Exam Preparation',
      color: 'from-amber-500 to-rose-600',
    };

  const examDaysLeft = upcomingExam ? Math.max(0, Math.ceil((new Date(upcomingExam.date).getTime() - now) / (1000 * 60 * 60 * 24))) : 0;
  const examTargetPace = examDaysLeft > 0 ? Math.max(20, Math.round(1500 / examDaysLeft)) : 50;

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

  const progressPct = Math.min(100, Math.round((todayQuestions / (targetQuestions || 50)) * 100));
  const useCustomBgImg = widgetConfig.bgMode === 'image' && !!widgetConfig.customBgImage;
  const cardBgStyle = {
    borderRadius: `${widgetConfig.cornerRadius}px`,
    border: widgetConfig.showBorder ? `1px solid ${themePreview.border}` : 'none',
    background: `linear-gradient(135deg, ${themePreview.bgStart}, ${themePreview.bgEnd})`,
    opacity: widgetConfig.bgOpacity / 100,
    boxShadow: '0 14px 30px rgba(0,0,0,0.32)',
  } as const;
  const pillStyle = {
    backgroundColor: themePreview.light ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)',
    border: `1px solid ${themePreview.light ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.12)'}`,
  } as const;

  const isCompact = widgetConfig.size === 'compact';
  const isLarge = widgetConfig.size === 'large';
  const padClass = isCompact ? 'p-3' : isLarge ? 'p-4 sm:p-5' : 'p-4';
  const heroTextSize = isCompact ? 'text-lg' : isLarge ? 'text-2xl' : 'text-xl';
  const goalTextSize = isCompact ? 'text-xs' : isLarge ? 'text-base' : 'text-sm';
  const widgetTitle = widgetConfig.headerTitle.trim() || 'RJ QUIZ PRO';
  const isPhotoAvatar = widgetConfig.headerIdentity === 'avatar' && !!userAvatarUrl;
  const initials = (userName || 'RJ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'RJ';

  const AvatarBadge = ({ sizeCls = 'w-6 h-6' }: { sizeCls?: string }) => (
    <div
      className={`${sizeCls} rounded-full overflow-hidden shrink-0 flex items-center justify-center font-black text-[10px] border-2`}
      style={{
        borderColor: themePreview.primaryStat,
        background: isPhotoAvatar ? undefined : `linear-gradient(135deg, ${themePreview.primaryStat}, ${themePreview.goalStat})`,
        color: '#ffffff',
      }}
    >
      {widgetConfig.headerIdentity === 'app-logo' ? (
        <span className="text-[11px]">🎓</span>
      ) : isPhotoAvatar ? (
        <img src={userAvatarUrl} alt="" className="w-full h-full object-cover" />
      ) : userAvatarEmoji ? (
        <span className="text-xs leading-none">{userAvatarEmoji}</span>
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );

  const resolvedSubjMeta = (s: SubjectStats) => {
    const custom = subjectLogos[s.id] || subjectLogos[s.name] || {};
    return {
      logoImg: custom.image || s.logoImage,
      emoji: custom.emoji || s.icon || getDefaultSubjectEmoji(s.name),
    };
  };

  const featuredList = selectedSubjectIds.length > 0
    ? displaySubjects.filter(s => selectedSubjectIds.includes(s.id))
    : [currentSubject];
  const avgSubjectPct = featuredList.length
    ? Math.round(featuredList.reduce((acc, s) => acc + s.accuracy, 0) / featuredList.length)
    : 0;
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

      <div className="qmp-panel-body space-y-4 px-5 py-4 sm:px-6">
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
                <LayoutGrid className="w-3.5 h-3.5 text-primary" /> Daily Practice &amp; Goals (4×2)
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground capitalize">
                {widgetConfig.size} · {themePreview.name}
              </span>
            </div>

            <div className={`relative overflow-hidden ${padClass}`} style={cardBgStyle}>
              {useCustomBgImg && (
                <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
              )}
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AvatarBadge />
                    <span className="text-[11px] font-black uppercase tracking-wider truncate" style={{ color: themePreview.titleText }}>
                      {widgetTitle}
                    </span>
                  </div>
                  {widgetConfig.showStreak && (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0" style={{ ...pillStyle, color: themePreview.streakText }}>
                      🔥 {streakDays}d
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-0.5">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: themePreview.mutedText }}>QUESTIONS TODAY</p>
                    <p className={`${heroTextSize} font-black font-mono mt-0.5 leading-tight`} style={{ color: themePreview.primaryStat }}>{todayQuestions} Qs</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: themePreview.mutedText }}>DAILY TARGET</p>
                    <p className={`${goalTextSize} font-black font-mono mt-0.5 leading-tight`} style={{ color: themePreview.goalStat }}>{todayQuestions} / {targetQuestions || 50} Target</p>
                  </div>
                </div>

                <div>
                  {widgetConfig.showProgressBar && (
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: themePreview.light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.1)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${progressPct}%`,
                          background: `linear-gradient(90deg, ${themePreview.primaryStat}, ${themePreview.goalStat})`,
                        }}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[9px] mt-1.5 font-bold" style={{ color: themePreview.mutedText }}>
                    <span className="truncate">
                      {widgetConfig.showTotalTime
                        ? `⏱ Total ${formatMinutesShort(totalMinutes)}${todayMinutes > 0 ? ` (${formatMinutesShort(todayMinutes)} today)` : ''} · `
                        : ''}
                      {masteryPercent}% Mastery
                    </span>
                    {widgetConfig.showCtaFooter && (
                      <span className="shrink-0 ml-2" style={{ color: themePreview.ctaText }}>Tap to practice ⚡</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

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
                <BookOpen className="w-3.5 h-3.5 text-primary" /> Subject Mastery &amp; Logos (4×2)
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">
                {selectedSubjectIds.length > 0 ? `${selectedSubjectIds.length}/5 pinned` : 'Auto-Top'}
              </span>
            </div>

            {/* Live Subject Widget Preview */}
            <div className="relative overflow-hidden p-3.5" style={cardBgStyle}>
              {useCustomBgImg && (
                <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
              )}
              <div className="relative z-10">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[9.5px] font-black uppercase tracking-[0.14em]" style={{ color: themePreview.mutedText }}>
                    SUBJECT MASTERY
                  </span>
                  <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ ...pillStyle, color: themePreview.goalStat }}>
                    {widgetConfig.showTotalTime && totalMinutes > 0 ? `⏱ ${formatMinutesShort(totalMinutes)} · ` : ''}{avgSubjectPct}% acc
                  </span>
                </div>

                <div className="space-y-1.5">
                  {featuredList.map(s => {
                    const lm = resolvedSubjMeta(s);
                    const subBarPct = Math.min(100, s.accuracy || Math.round((s.solvedQuestions / Math.max(1, s.totalQuestions)) * 100));
                    return (
                      <div
                        key={s.id}
                        className="rounded-2xl px-2.5 py-2 flex items-center gap-2.5"
                        style={{ backgroundColor: themePreview.light ? 'rgba(15,23,42,0.045)' : 'rgba(255,255,255,0.05)' }}
                      >
                        <QuizSubjectLogoBadge subj={s} logoImg={lm.logoImg} emoji={lm.emoji} circle={circleLogo} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11.5px] font-bold truncate" style={{ color: themePreview.titleText }}>{s.name}</span>
                            <span className="text-[10.5px] font-black shrink-0" style={{ color: themePreview.goalStat }}>{s.accuracy}%</span>
                          </div>
                          <p className="text-[9px] font-medium truncate mt-0.5" style={{ color: themePreview.mutedText }}>
                            {s.solvedQuestions}/{s.totalQuestions} Qs
                            {widgetConfig.showTotalTime && (s.totalMinutes ?? 0) > 0 ? ` · ⏱ ${formatMinutesShort(s.totalMinutes ?? 0)}` : ''}
                            {s.activeUnitName ? ` · ${s.activeUnitName}` : ''}
                          </p>
                          {widgetConfig.showProgressBar && (
                            <div className="w-full h-1 rounded-full overflow-hidden mt-1" style={{ backgroundColor: themePreview.light ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.1)' }}>
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${subBarPct}%`,
                                  background: `linear-gradient(90deg, ${s.color || themePreview.primaryStat}, ${themePreview.goalStat})`,
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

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
                <Calendar className="w-3.5 h-3.5 text-primary" /> Exam Countdown &amp; Pace (4×1)
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">Target Tracker</span>
            </div>

            <div className={`relative overflow-hidden ${padClass}`} style={cardBgStyle}>
              {useCustomBgImg && (
                <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
              )}
              <div className="relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AvatarBadge sizeCls="w-5 h-5" />
                    <span className="text-[10px] font-black uppercase tracking-wider truncate" style={{ color: themePreview.mutedText }}>EXAM COUNTDOWN</span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ ...pillStyle, color: themePreview.mutedText }}>
                    {upcomingExam.date}
                  </span>
                </div>

                <div className="flex items-center justify-between mt-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-black truncate" style={{ color: themePreview.titleText }}>{upcomingExam.title || upcomingExam.label}</p>
                    <p className="text-[10px] font-bold mt-0.5" style={{ color: themePreview.primaryStat }}>
                      {examDaysLeft > 0 ? `⚡ Target: ${examTargetPace} Qs / day` : '⚡ Exam Today!'}
                    </p>
                  </div>
                  <div className="px-3 py-1.5 rounded-2xl text-sm font-black shrink-0 ml-2 border" style={{ ...pillStyle, color: themePreview.streakText, borderColor: themePreview.ctaText }}>
                    {examDaysLeft > 0 ? `${examDaysLeft} Days` : 'TODAY!'}
                  </div>
                </div>

                {widgetConfig.showCtaFooter && (
                  <p className="text-[8.5px] mt-2 font-medium" style={{ color: themePreview.mutedText }}>Tap to view exam schedule &amp; practice tests 🎯</p>
                )}
              </div>
            </div>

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
                <Zap className="w-3.5 h-3.5 text-chart-4" /> Quick Quiz Launcher (2×2)
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground">Compact</span>
            </div>

            <div className="max-w-[210px] mx-auto relative overflow-hidden p-3.5 text-center space-y-2" style={cardBgStyle}>
              {useCustomBgImg && (
                <img src={widgetConfig.customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none" />
              )}
              <div className="relative z-10 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-bold">
                  <span style={{ color: themePreview.ctaText }}>⚡ QUICK QUIZ</span>
                  {widgetConfig.showStreak && <span style={{ color: themePreview.streakText }}>🔥 {streakDays}d</span>}
                </div>
                <div>
                  <p className="text-2xl font-black font-mono tracking-tight" style={{ color: themePreview.titleText }}>⚡ 20 Qs</p>
                  <p className="text-[10px] font-medium" style={{ color: themePreview.mutedText }}>
                    {widgetConfig.showTotalTime && totalMinutes > 0 ? `⏱ Total ${formatMinutesShort(totalMinutes)}` : 'Practice Ready'}
                  </p>
                </div>
                <div
                  onClick={() => { if (onStartQuickPractice) { onClose(); onStartQuickPractice(); } }}
                  className="h-7 rounded-xl bg-[#B4452B] hover:bg-[#c54e33] active:scale-95 transition-all cursor-pointer text-white text-[10px] font-bold flex items-center justify-center gap-1 shadow-sm"
                >
                  ⏱️ Start Quiz
                </div>
              </div>
            </div>

            <button
              onClick={() => handleAddWidget('focus')}
              className="w-full h-10 rounded-2xl bg-primary/15 border border-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-2 hover:bg-primary/20 active:scale-[0.98] transition-all"
            >
              {pinnedWidgets['focus'] ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {pinnedWidgets['focus'] ? 'Widget Requested — Tap to Request Again' : 'Pin Quick Quiz Widget to Home Screen'}
            </button>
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

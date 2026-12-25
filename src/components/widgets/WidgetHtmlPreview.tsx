import { useAppIconArt } from '../../platform/appIcon';
import type { CSSProperties, ReactNode } from 'react';
import { argbToCss, type WidgetCustomizationConfig, type WidgetThemeMeta } from '../../utils/widgetConfig';
import { boundsFixed, subjectRowsFor, SUBJECT_MAX_ROWS, type WidgetKind } from '../../utils/widgetLayoutModel';
import { formatMinutesShort } from '../../utils/widgetConfig';
import { subjectMetaLine } from '../../utils/widgetSubjectMeta';
import { overallScorePct } from '../../utils/subjectStats';

export interface PreviewSubject {
  id: string;
  name: string;
  icon: string;
  logoImage?: string;
  color: string;
  percent: number;
  solvedQuestions: number;
  totalQuestions: number;
  totalMinutes: number;
  activeUnitName?: string;
  correct?: number;
  wrong?: number;
  skipped?: number;
  scoreNet?: number;
  scoreMax?: number;
}

export interface WidgetPreviewData {
  title: string;
  avatarUrl?: string;
  avatarEmoji?: string;
  initials: string;
  streakDays: number;
  todayQuestions: number;
  targetQuestions: number;
  masteryPercent: number;
  todayMinutes: number;
  totalMinutes: number;
  subjects: PreviewSubject[];
  exam: { title: string; dateLabel: string; daysLabel: string; pace: string };
  focus: { timer: string; status: string };
}

interface Props {
  kind: WidgetKind;
  widthDp: number;
  heightDp: number;
  config: WidgetCustomizationConfig;
  theme: WidgetThemeMeta;
  data: WidgetPreviewData;
  /** data URL of the chosen widget wallpaper */
  bgImage?: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function rgba(hex: string, alpha: number): string {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${Math.round(alpha * 1000) / 1000})`;
}

const FONT = 'Roboto, "Noto Sans", system-ui, -apple-system, "Segoe UI", sans-serif';

function Txt({ size, color, bold = true, spacing, align, mt, children }: {
  size: number;
  color: string;
  bold?: boolean;
  spacing?: number;
  align?: 'left' | 'right' | 'center';
  mt?: number;
  children: ReactNode;
}) {
  const style: CSSProperties = {
    display: 'block',
    fontSize: size,
    lineHeight: 1.2,
    color,
    fontWeight: bold ? 700 : 400,
    fontVariantNumeric: 'tabular-nums',
    letterSpacing: spacing ? `${spacing}em` : undefined,
    textAlign: align,
    marginTop: mt,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    minWidth: 0,
  };
  return <span style={style}>{children}</span>;
}

/** Same shapes as drawable/rj_widget_pill*.xml */
function pillStyle(theme: WidgetThemeMeta, accent: boolean): CSSProperties {
  if (accent) {
    return theme.light
      ? { background: 'rgba(224,118,79,0.12)', border: '1px solid rgba(194,82,54,0.5)' }
      : { background: '#241B18', border: '1px solid #E0764F' };
  }
  return theme.light
    ? { background: 'rgba(15,23,42,0.1)', border: '1px solid rgba(15,23,42,0.18)' }
    : { background: '#242B35', border: '1px solid #3B4654' };
}

function Avatar({ size, theme, config, data }: { size: number; theme: WidgetThemeMeta; config: WidgetCustomizationConfig; data: WidgetPreviewData }) {
  const art = useAppIconArt();
  const photo = config.headerIdentity === 'avatar' && data.avatarUrl;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        flexShrink: 0,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
        border: `${Math.max(1, size / 24)}px solid ${theme.primaryStat}`,
        background: photo || (config.headerIdentity === 'app-logo' && art) ? '#fff' : `linear-gradient(135deg, ${theme.primaryStat}, ${theme.goalStat})`,
        color: '#fff',
        fontSize: size * 0.5,
        fontWeight: 800,
        lineHeight: 1,
      }}
    >
      {config.headerIdentity === 'app-logo'
        ? (art ? <img src={art.src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : '🎓')
        : photo
          ? <img src={data.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : data.avatarEmoji ? data.avatarEmoji : data.initials}
    </div>
  );
}

function Bar({ pct, height, track, from, to }: { pct: number; height: number; track: string; from: string; to: string }) {
  return (
    <div style={{ height, borderRadius: height / 2, background: track, overflow: 'hidden' }}>
      <div style={{ width: `${clamp(pct, 0, 100)}%`, minWidth: pct > 0 ? height : 0, height: '100%', borderRadius: height / 2, background: `linear-gradient(90deg, ${from}, ${to})` }} />
    </div>
  );
}

/**
 * Draws a widget with HTML at its real size (1 CSS px = 1 dp). Every number here (paddings, text sizes, which
 * parts show at which height, how many subject rows fit) follows the Android renderer, so what you see here is
 * what the home screen shows. On the phone the Studio shows the real Android drawing instead; this replica is
 * used in the browser and while the phone draws.
 */
export default function WidgetHtmlPreview({ kind, widthDp, heightDp, config, theme, data, bgImage }: Props) {
  const b = boundsFixed(widthDp, heightDp, config.size);
  const s = b.scale;
  const radius = Math.min(Math.min(b.widthDp, b.heightDp) / 2, config.cornerRadius);
  const alpha = clamp(Math.round(config.bgOpacity * 2.55), 50, 255) / 255;
  const useImage = config.bgMode === 'image' && !!bgImage;
  const scrimA = clamp(Math.round((255 - alpha * 255) * 0.45 + (theme.light ? 125 : 135)), 80, 230) / 255;

  const content = (() => {
    if (kind === 'study') {
      const padH = b.tightHeight ? 11 : b.spacious ? 15 : 13;
      const padV = b.tightHeight ? 8 : b.spacious ? 13 : 11;
      const target = data.targetQuestions > 0 ? data.targetQuestions : 25;
      const pct = Math.min(100, Math.round((data.todayQuestions * 100) / target));
      const showBottom = !b.tightHeight || b.heightDp >= 82;
      const showBar = config.showProgressBar && showBottom;
      const showFooter = b.heightDp >= 78 && (config.showCtaFooter || config.showTotalTime);
      const showCta = config.showCtaFooter && b.widthDp >= 200;
      // "(Xm today)" only when there is room for it next to the call-to-action (same rule as the Android widget)
      const roomy = b.widthDp >= (showCta ? 330 : 270);
      const status = config.showTotalTime
        ? `⏱ ${formatMinutesShort(data.totalMinutes)}${roomy && data.todayMinutes > 0 ? ` (${formatMinutesShort(data.todayMinutes)} today)` : ''} · ${data.masteryPercent}% Mastery`
        : `${data.masteryPercent}% Mastery`;
      return (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: `${padV}px ${padH}px`, boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <Avatar size={24} theme={theme} config={config} data={data} />
            <div style={{ flex: 1, minWidth: 0, margin: '0 6px 0 8px' }}>
              <Txt size={Math.max(9.5, 11 * s)} color={theme.titleText} spacing={0.06}>{data.title}</Txt>
            </div>
            {config.showStreak && (
              <span style={{ ...pillStyle(theme, false), borderRadius: 14, padding: '3px 8px', flexShrink: 0, fontSize: Math.max(9, 10.5 * s), fontWeight: 700, color: theme.streakText, whiteSpace: 'nowrap', lineHeight: 1.2 }}>
                {`🔥 ${data.streakDays}d`}
              </span>
            )}
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', alignItems: 'center', marginTop: 4 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Txt size={Math.max(8, 9 * s)} color={theme.mutedText} spacing={0.05}>QUESTIONS TODAY</Txt>
              <span data-testid="widget-today-value"><Txt size={Math.max(16, (b.spacious ? 23 : 21) * s)} color={theme.primaryStat} mt={1}>{`${data.todayQuestions} Qs`}</Txt></span>
            </div>
            <div style={{ flex: 1, minWidth: 0, marginLeft: 8 }}>
              <Txt size={Math.max(8, 9 * s)} color={theme.mutedText} spacing={0.05} align="right">DAILY TARGET</Txt>
              <Txt size={Math.max(12, 14.5 * s)} color={theme.goalStat} mt={1} align="right">{`${data.todayQuestions} / ${target} Target`}</Txt>
            </div>
          </div>
          <div style={{ flex: 1 }} />
          {(showBar || showFooter) && (
            <div style={{ marginTop: 4 }}>
              {showBar && <Bar pct={pct} height={b.spacious ? 7 : 6} track={argbToCss(theme.progressTrack)} from={theme.progressStart} to={theme.progressEnd} />}
              {showFooter && (
                <div style={{ display: 'flex', alignItems: 'center', marginTop: 6 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Txt size={Math.max(8, 9 * s)} color={theme.mutedText}>{status}</Txt>
                  </div>
                  {showCta && (
                    <span style={{ marginLeft: 8, flexShrink: 0 }}>
                      <Txt size={Math.max(8, 9 * s)} color={theme.ctaText}>Tap to practice ⚡</Txt>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    if (kind === 'exam') {
      const padH = b.tightHeight ? 10 : 12;
      const padV = b.tightHeight ? 7 : 10;
      return (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: `${padV}px ${padH}px`, boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <Avatar size={18} theme={theme} config={config} data={data} />
            <div style={{ flex: 1, minWidth: 0, margin: '0 6px' }}>
              <Txt size={9} color={theme.mutedText} spacing={0.06}>EXAM COUNTDOWN</Txt>
            </div>
            <span style={{ ...pillStyle(theme, false), borderRadius: 14, padding: '2px 7px', flexShrink: 0, fontSize: 9.5, fontWeight: 700, color: theme.pillText, whiteSpace: 'nowrap', lineHeight: 1.2 }}>
              {data.exam.dateLabel}
            </span>
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', alignItems: 'center', marginTop: 4 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span data-testid="widget-exam-title"><Txt size={Math.max(11, 13 * s)} color={theme.titleText}>{data.exam.title}</Txt></span>
              <Txt size={Math.max(8.5, 10 * s)} color={theme.primaryStat} mt={1}>{data.exam.pace}</Txt>
            </div>
            <span data-testid="widget-exam-days" style={{ ...pillStyle(theme, true), borderRadius: 14, padding: '4px 10px', marginLeft: 8, flexShrink: 0, fontSize: Math.max(10.5, 12 * s), fontWeight: 700, color: theme.streakText, whiteSpace: 'nowrap', lineHeight: 1.2 }}>
              {data.exam.daysLabel}
            </span>
          </div>
          <div style={{ flex: 1 }} />
          {config.showCtaFooter && b.heightDp >= 86 && (
            <Txt size={8.5} color={theme.mutedText} bold={false} mt={3}>Tap to view exam schedule &amp; practice tests 🎯</Txt>
          )}
        </div>
      );
    }

    if (kind === 'focus') {
      const pad = b.tightHeight ? 8 : b.spacious ? 13 : 11;
      return (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', padding: pad, boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Txt size={10} color={theme.ctaText} spacing={0.06}>⚡ QUICK QUIZ</Txt>
            </div>
            {config.showStreak && <span style={{ fontSize: 10, fontWeight: 700, color: theme.streakText, whiteSpace: 'nowrap' }}>{`🔥 ${data.streakDays}d`}</span>}
          </div>
          <div style={{ flex: 1 }} />
          <Txt size={Math.max(16, 21 * s)} color={theme.titleText} align="center">{data.focus.timer}</Txt>
          <Txt size={Math.max(8, 9.5 * s)} color={theme.mutedText} bold={false} align="center" mt={2}>{data.focus.status}</Txt>
          <div style={{ flex: 1 }} />
          {b.heightDp >= 82 && (
            <div style={{ marginTop: 4, background: '#B4452B', borderRadius: 12, padding: '6px 0', textAlign: 'center', color: '#fff', fontWeight: 700, fontSize: Math.max(9, 10.5 * s), lineHeight: 1.2, whiteSpace: 'nowrap' }}>
              ⏱️ Start Quiz
            </div>
          )}
        </div>
      );
    }

    // subject
    const padH = b.tightHeight ? 10 : b.spacious ? 14 : 12;
    const padV = b.tightHeight ? 8 : b.spacious ? 13 : 10;
    const list = data.subjects;
    const rows = subjectRowsFor(b.heightDp, s);
    const shown = Math.min(list.length, rows, SUBJECT_MAX_ROWS);
    const avg = list.length ? `${overallScorePct(list)}% score` : '—';
    const headerRight = config.showTotalTime && data.totalMinutes > 0 ? `⏱ ${formatMinutesShort(data.totalMinutes)} · ${avg}` : avg;
    const circle = config.subjectLogoShape === 'circle';
    return (
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: `${padV}px ${padH}px`, boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Txt size={Math.max(8.5, 9 * s)} color={theme.mutedText} spacing={0.08}>SUBJECT MASTERY</Txt>
          </div>
          <span style={{ ...pillStyle(theme, false), borderRadius: 14, padding: '2px 8px', marginLeft: 6, flexShrink: 0, fontSize: Math.max(8.5, 9.5 * s), fontWeight: 700, color: theme.goalStat, whiteSpace: 'nowrap', lineHeight: 1.2 }}>
            {headerRight}
          </span>
        </div>
        <div style={{ flex: 1, minHeight: 0, marginTop: 3, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          {list.length === 0 && <div style={{ marginTop: 8 }}><Txt size={11} color={theme.mutedText} bold={false}>Complete a quiz once to load your subjects</Txt></div>}
          {list.slice(0, shown).map(x => {
            const meta = subjectMetaLine(x, { showTime: config.showTotalTime, widthDp: b.widthDp });
            const rowBg = theme.light ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.08)';
            return (
              <div key={x.id} data-testid="widget-subject-row" style={{ display: 'flex', alignItems: 'center', marginTop: 4, borderRadius: 14, background: rowBg, padding: '5px 8px 5px 7px' }}>
                <div style={{ width: 38, height: 38, flexShrink: 0, borderRadius: circle ? '50%' : 10, overflow: 'hidden', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', background: rgba(x.color, 0.16), border: `1px solid ${rgba(x.color, 0.38)}`, fontSize: 17, lineHeight: 1 }}>
                  {x.logoImage ? <img src={x.logoImage} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : x.icon}
                </div>
                <div style={{ flex: 1, minWidth: 0, marginLeft: 9 }}>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <div style={{ flex: 1, minWidth: 0 }}><Txt size={Math.max(10.5, 12 * s)} color={theme.titleText}>{x.name}</Txt></div>
                    <span style={{ marginLeft: 6, flexShrink: 0 }}><Txt size={Math.max(10, 11.5 * s)} color={theme.goalStat}>{`${clamp(x.percent, 0, 100)}%`}</Txt></span>
                  </div>
                  <Txt size={Math.max(8, 9 * s)} color={theme.mutedText} bold={false}>{meta}</Txt>
                  {config.showProgressBar && <div style={{ marginTop: 3 }}><Bar pct={x.percent} height={5} track={argbToCss(theme.progressTrack)} from={x.color} to={theme.goalStat} /></div>}
                </div>
              </div>
            );
          })}
        </div>
        {list.length > shown && shown > 0 && (
          <div data-testid="widget-subject-more" style={{ marginTop: 2 }}><Txt size={9} color={theme.ctaText} align="right">{`+${list.length - shown} more · resize taller`}</Txt></div>
        )}
      </div>
    );
  })();

  return (
    <div
      data-testid="widget-html-preview"
      data-kind={kind}
      style={{ position: 'relative', width: b.widthDp, height: b.heightDp, fontFamily: FONT, borderRadius: radius, overflow: 'hidden', flexShrink: 0 }}
    >
      {/* background: only this layer is translucent, text stays fully opaque (like the Android bitmap) */}
      <div
        data-testid="widget-bg-layer"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: radius,
          background: `linear-gradient(to bottom right, ${rgba(theme.bgStart, alpha)}, ${rgba(theme.bgEnd, alpha)})`,
        }}
      />
      {useImage && (
        <>
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, borderRadius: radius, backgroundImage: `url(${bgImage})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, borderRadius: radius, background: theme.light ? `rgba(255,255,255,${scrimA})` : `rgba(10,14,22,${scrimA})` }} />
        </>
      )}
      {content}
      {config.showBorder && (
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, borderRadius: radius, boxSizing: 'border-box', border: `1px solid ${rgba(theme.border, theme.light ? 150 / 255 : 185 / 255)}`, pointerEvents: 'none' }} />
      )}
    </div>
  );
}

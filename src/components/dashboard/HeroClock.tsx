import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useClock } from '../../hooks/useClock';
import FlipCard from '../shared/FlipCard';

function FlipDigit({ value, color = 'text-foreground' }: { value: string; color?: string }) {
  return (
    <motion.span
      key={value}
      initial={{ opacity: 0, y: 8, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className={`inline-flex items-center justify-center text-[30px] sm:text-[42px] lg:text-[48px] leading-none font-bold tabular-nums ${color}`}
    >
      {value}
    </motion.span>
  );
}

/* ─── Ultra Premium Analog Watch Face ─── */
function AnalogWatch({ now }: { now: Date }) {
  const hourRef = useRef<SVGGElement>(null);
  const minRef = useRef<SVGGElement>(null);
  const secRef = useRef<SVGGElement>(null);

  /**
   * One 1 s interval paints the whole face, paused via IntersectionObserver when off-screen
   * and paused whenever the tab/app is hidden.
   */
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let visible = true;
    let onScreen = false;

    const paint = () => {
      const d = new Date();
      const h = d.getHours(), m = d.getMinutes(), sec = d.getSeconds(), ms = d.getMilliseconds();
      hourRef.current?.setAttribute('transform', `rotate(${(h % 12) * 30 + m * 0.5}, 100, 100)`);
      minRef.current?.setAttribute('transform', `rotate(${m * 6 + sec * 0.1}, 100, 100)`);
      secRef.current?.setAttribute('transform', `rotate(${(sec + ms / 1000) * 6}, 100, 100)`);
    };

    const start = () => {
      if (timer || !visible || !onScreen) return;
      paint();
      timer = setInterval(paint, 1000);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };

    const host = secRef.current?.closest('svg') ?? null;
    let io: IntersectionObserver | null = null;
    if (host && typeof IntersectionObserver !== 'undefined') {
      onScreen = true;
      io = new IntersectionObserver(entries => {
        const next = entries.some(e => e.isIntersecting);
        if (next === onScreen) return;
        onScreen = next;
        if (onScreen) start(); else stop();
      }, { rootMargin: '80px' });
      io.observe(host);
    } else {
      onScreen = true;
    }

    const onVis = () => {
      visible = !document.hidden;
      if (visible) start(); else stop();
    };
    document.addEventListener('visibilitychange', onVis);
    start();
    return () => {
      stop();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const dayNum = now.getDate();
  const dayShort = now.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const romans = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

  return (
    <div className="relative w-full flex items-center justify-center py-2">
      <div className="relative w-[178px] h-[178px] sm:w-[216px] sm:h-[216px]">
        <div className="absolute inset-[4%] rounded-full pointer-events-none" style={{ boxShadow: '0 4px 20px hsl(var(--primary) / 0.15)' }} />
        <svg viewBox="0 0 200 200" className="relative w-full h-full">
          <defs>
            <linearGradient id="bezel" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="hsl(var(--foreground) / 0.12)" />
              <stop offset="30%" stopColor="hsl(var(--foreground) / 0.25)" />
              <stop offset="50%" stopColor="hsl(var(--foreground) / 0.08)" />
              <stop offset="70%" stopColor="hsl(var(--foreground) / 0.22)" />
              <stop offset="100%" stopColor="hsl(var(--foreground) / 0.10)" />
            </linearGradient>
            <radialGradient id="dial" cx="50%" cy="45%" r="50%">
              <stop offset="0%" stopColor="hsl(var(--card) / 1)" />
              <stop offset="85%" stopColor="hsl(var(--card) / 0.95)" />
              <stop offset="100%" stopColor="hsl(var(--muted) / 0.7)" />
            </radialGradient>
            <linearGradient id="glass" x1="0.3" y1="0" x2="0.7" y2="1">
              <stop offset="0%" stopColor="white" stopOpacity="0.12" />
              <stop offset="40%" stopColor="white" stopOpacity="0.03" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </linearGradient>
            <radialGradient id="glow" cx="50%" cy="50%" r="50%">
              <stop offset="60%" stopColor="transparent" />
              <stop offset="100%" stopColor="hsl(var(--primary) / 0.06)" />
            </radialGradient>
          </defs>

          <circle cx="100" cy="100" r="98" fill="url(#glow)" />
          <circle cx="100" cy="100" r="96" fill="none" stroke="url(#bezel)" strokeWidth="4" />
          <circle cx="100" cy="100" r="94" fill="none" stroke="hsl(var(--border) / 0.3)" strokeWidth="0.5" />
          <circle cx="100" cy="100" r="91" fill="url(#dial)" />
          <circle cx="100" cy="100" r="88" fill="none" stroke="hsl(var(--border) / 0.15)" strokeWidth="0.3" />

          {Array.from({ length: 60 }, (_, i) => {
            const angle = (i * 6 - 90) * (Math.PI / 180);
            const isHour = i % 5 === 0;
            const r1 = isHour ? 80 : 84;
            const r2 = 87;
            return (
              <line
                key={`tick-${i}`}
                x1={100 + r1 * Math.cos(angle)}
                y1={100 + r1 * Math.sin(angle)}
                x2={100 + r2 * Math.cos(angle)}
                y2={100 + r2 * Math.sin(angle)}
                stroke={isHour ? 'hsl(var(--foreground) / 0.7)' : 'hsl(var(--foreground) / 0.15)'}
                strokeWidth={isHour ? 1.8 : 0.5}
                strokeLinecap="round"
              />
            );
          })}

          {romans.map((num, i) => {
            const angle = (i * 30 - 90) * (Math.PI / 180);
            const r = 72;
            const x = 100 + r * Math.cos(angle);
            const y = 100 + r * Math.sin(angle);
            return (
              <text
                key={`roman-${i}`}
                x={x}
                y={y}
                textAnchor="middle"
                dominantBaseline="central"
                fill="hsl(var(--foreground) / 0.75)"
                fontSize={i === 0 ? '9' : '7.5'}
                fontWeight={i === 0 || i === 3 || i === 6 || i === 9 ? '700' : '500'}
                fontFamily="Georgia, 'Times New Roman', serif"
                letterSpacing="0.5"
              >
                {num}
              </text>
            );
          })}

          {/* Brand text */}
          <text x="100" y="62" textAnchor="middle" fill="hsl(var(--primary) / 0.75)" fontSize="4.5" fontWeight="800" letterSpacing="2" fontFamily="system-ui, sans-serif">
            RJ QUIZ
          </text>
          <text x="100" y="67" textAnchor="middle" fill="hsl(var(--muted-foreground) / 0.5)" fontSize="3" fontWeight="700" letterSpacing="1.5" fontFamily="system-ui, sans-serif">
            P R O
          </text>

          {/* Complication */}
          <rect x="117" y="95" width="20" height="11" rx="2.5" fill="hsl(var(--card))" stroke="hsl(var(--border) / 0.3)" strokeWidth="0.5" />
          <text x="122" y="99" textAnchor="middle" fill="hsl(var(--primary) / 0.6)" fontSize="3.5" fontWeight="700" fontFamily="system-ui, sans-serif">
            {dayShort}
          </text>
          <line x1="127" y1="95.5" x2="127" y2="105.5" stroke="hsl(var(--border) / 0.2)" strokeWidth="0.3" />
          <text x="132" y="99" textAnchor="middle" fill="hsl(var(--foreground) / 0.8)" fontSize="4.5" fontWeight="800" fontFamily="system-ui, sans-serif">
            {dayNum}
          </text>

          {/* Hands */}
          <g ref={hourRef} transform="rotate(0, 100, 100)">
            <polygon points="98,60 100,42 102,60" fill="hsl(var(--foreground) / 0.85)" />
            <rect x="98.5" y="60" width="3" height="42" rx="1.5" fill="hsl(var(--foreground) / 0.85)" />
          </g>

          <g ref={minRef} transform="rotate(0, 100, 100)">
            <polygon points="98.8,50 100,28 101.2,50" fill="hsl(var(--foreground) / 0.75)" />
            <rect x="99" y="50" width="2" height="52" rx="1" fill="hsl(var(--foreground) / 0.75)" />
          </g>

          <g ref={secRef} transform="rotate(0, 100, 100)">
            <line x1="100" y1="115" x2="100" y2="24" stroke="hsl(var(--primary))" strokeWidth="0.8" strokeLinecap="round" />
            <circle cx="100" cy="115" r="2.5" fill="hsl(var(--primary))" />
          </g>

          <circle cx="100" cy="100" r="4" fill="hsl(var(--foreground) / 0.7)" />
          <circle cx="100" cy="100" r="2" fill="hsl(var(--primary))" />
          <ellipse cx="85" cy="70" rx="45" ry="40" fill="url(#glass)" />
        </svg>
      </div>
    </div>
  );
}

/* ─── Digital Clock Face ─── */
function DigitalClock({ now }: { now: Date }) {
  const h = now.getHours();
  const m = now.getMinutes();
  const s = now.getSeconds();
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  const hStr = String(h12).padStart(2, '0');
  const mStr = String(m).padStart(2, '0');
  const sStr = String(s).padStart(2, '0');

  const dayFull = now.toLocaleDateString('en-US', { weekday: 'long' });
  const dayNum = now.getDate();
  const monthFull = now.toLocaleDateString('en-US', { month: 'long' });
  const year = now.getFullYear();

  return (
    <div className="relative z-10 flex flex-col items-center py-4 sm:py-5 px-2">
      <span className="text-[10px] font-bold tracking-[0.3em] uppercase text-primary mb-1">
        {dayFull}
      </span>
      <div className="flex items-baseline gap-0.5 sm:gap-1">
        <div className="flex items-baseline">
          <FlipDigit value={hStr[0]} color="text-primary" />
          <FlipDigit value={hStr[1]} color="text-primary" />
        </div>
        <span className="text-[26px] sm:text-[36px] lg:text-[42px] font-mono text-muted-foreground/60 mx-0.5 -translate-y-[2px]">
          :
        </span>
        <div className="flex items-baseline">
          <FlipDigit value={mStr[0]} color="text-foreground" />
          <FlipDigit value={mStr[1]} color="text-foreground" />
        </div>
        <span className="text-[26px] sm:text-[36px] lg:text-[42px] font-mono text-muted-foreground/40 mx-0.5 -translate-y-[2px]">
          :
        </span>
        <div className="flex items-baseline">
          <FlipDigit value={sStr[0]} color="text-secondary" />
          <FlipDigit value={sStr[1]} color="text-secondary" />
        </div>
        <span className="text-[10px] sm:text-xs font-black tracking-widest text-muted-foreground ml-1 self-center">
          {ampm}
        </span>
      </div>
      <div className="flex items-center gap-2 mt-1.5">
        <div className="h-px w-5 sm:w-9 bg-gradient-to-r from-transparent to-border/40" />
        <span className="text-[10px] sm:text-[11px] font-semibold text-muted-foreground tracking-wide whitespace-nowrap">
          {dayNum} {monthFull} {year}
        </span>
        <div className="h-px w-5 sm:w-9 bg-gradient-to-l from-transparent to-border/40" />
      </div>
    </div>
  );
}

/* ─── Flip Clock Face (split-flap cards: HH · MM · SS) ─── */
function FlipClock({ now }: { now: Date }) {
  const h = now.getHours();
  const h12 = h % 12 || 12;
  const dayFull = now.toLocaleDateString('en-US', { weekday: 'long' });
  const dateStr = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const pad = (n: number) => String(n).padStart(2, '0');
  const dot = (
    <span className="flex flex-col gap-1.5 self-center pb-5" aria-hidden>
      <i className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
      <i className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
    </span>
  );

  return (
    <div className="relative z-10 flex flex-col items-center py-4 sm:py-5 px-1">
      <span className="text-[10px] font-bold tracking-[0.3em] uppercase text-primary mb-2.5">
        {dayFull}
      </span>
      <div className="flex items-start justify-center gap-1 sm:gap-2">
        <FlipCard value={pad(h12)} label="Hours" size={50} tone="dark" />
        {dot}
        <FlipCard value={pad(now.getMinutes())} label="Minutes" size={50} tone="dark" />
        {dot}
        <FlipCard value={pad(now.getSeconds())} label="Seconds" size={50} tone="dark" />
        <span className="self-center text-[10px] sm:text-[11px] font-black tracking-widest text-muted-foreground ml-0.5 pb-5">
          {h >= 12 ? 'PM' : 'AM'}
        </span>
      </div>
      <span className="text-[10px] sm:text-[11px] font-semibold text-muted-foreground tracking-wide mt-2 whitespace-nowrap">
        {dateStr}
      </span>
    </div>
  );
}

type ClockStyle = 'digital' | 'flip' | 'analog';
const CLOCK_ORDER: ClockStyle[] = ['digital', 'flip', 'analog'];
const CLOCK_MODE_KEY = 'qmp-clock-mode';

export interface HeroClockProps {
  streak?: number;
  todayCount?: number;
  avgScore?: number;
  flashcardTotal?: number;
  flashcardDue?: number;
  flashcardKnown?: number;
  onOpenHistory?: () => void;
  onOpenCalendar?: () => void;
  onOpenFlashcards?: () => void;
  onOpenProgress?: () => void;
}

function HeroStatusTile({
  label,
  value,
  accentClass,
  surfaceClass,
  subtitle,
  onClick,
  ariaLabel,
  extra,
  embers = false,
}: {
  label: string;
  value: React.ReactNode;
  accentClass?: string;
  surfaceClass?: string;
  subtitle?: string;
  onClick?: () => void;
  ariaLabel: string;
  extra?: React.ReactNode;
  embers?: boolean;
}) {
  const inner = (
    <>
      {embers && (
        <div className="absolute inset-0 pointer-events-none streak-embers qmp-hero-embers" aria-hidden="true">
          {[
            { left: '24%', ex: -7, ey: -24, dur: 1.75, delay: 0 },
            { left: '46%', ex: 5, ey: -28, dur: 2.05, delay: 0.35 },
            { left: '66%', ex: -4, ey: -22, dur: 1.85, delay: 0.7 },
            { left: '78%', ex: 7, ey: -26, dur: 2.15, delay: 1.05 },
          ].map((e, i) => (
            <span
              key={i}
              className="streak-ember absolute text-xs"
              style={{
                left: e.left,
                top: '56%',
                ['--ex' as string]: `${e.ex}px`,
                ['--ey' as string]: `${e.ey}px`,
                animationDuration: `${e.dur}s`,
                animationDelay: `${e.delay}s`,
              }}
            >
              🔥
            </span>
          ))}
        </div>
      )}
      <p className="relative z-10 qmp-hero-tile-label font-black uppercase tracking-wider text-foreground/50 leading-none">{label}</p>
      <p className={`relative z-10 qmp-hero-tile-value font-black tabular-nums leading-tight flex items-center justify-center gap-1 ${accentClass || 'text-foreground'}`}>
        {value}
      </p>
      {extra}
      {subtitle && (
        <span className="relative z-10 qmp-hero-tile-sub font-bold text-foreground/45 leading-none truncate max-w-full">
          {subtitle}
        </span>
      )}
    </>
  );
  const tileCls = `relative overflow-hidden qmp-hero-tile border backdrop-blur-sm text-center flex flex-col items-center justify-center transition-all hover:shadow-md active:scale-[0.97] min-w-0 cursor-pointer ${
    surfaceClass || 'border-border/70 bg-background/50 hover:bg-background/70'
  }`;
  return onClick ? (
    <button type="button" onClick={onClick} aria-label={ariaLabel} className={tileCls}>
      {inner}
    </button>
  ) : (
    <div role="group" aria-label={ariaLabel} className={tileCls}>
      {inner}
    </div>
  );
}

export default function HeroClock({
  streak,
  todayCount,
  avgScore,
  flashcardTotal = 0,
  flashcardDue = 0,
  flashcardKnown = 0,
  onOpenHistory,
  onOpenCalendar,
  onOpenFlashcards,
  onOpenProgress,
}: HeroClockProps = {}) {
  const now = useClock();
  const [style, setStyle] = useState<ClockStyle>(() => {
    try {
      const v = localStorage.getItem(CLOCK_MODE_KEY);
      return v === 'analog' || v === 'flip' ? v : 'digital';
    } catch {
      return 'digital';
    }
  });
  const [isFlipping, setIsFlipping] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(CLOCK_MODE_KEY, style);
    } catch {}
  }, [style]);

  /** Tap watch directly to cycle Digital -> Flip -> Analog (no popup). */
  const handleFlip = () => {
    if (isFlipping) return;
    setIsFlipping(true);
    setTimeout(() => {
      setStyle(p => CLOCK_ORDER[(CLOCK_ORDER.indexOf(p) + 1) % CLOCK_ORDER.length]);
      setTimeout(() => setIsFlipping(false), 400);
    }, 300);
  };

  const streakVal = streak ?? 0;
  const todayVal = todayCount ?? 0;
  const avgVal = Math.max(0, Math.min(100, Math.round(avgScore ?? 0)));
  const fcTotal = Math.max(0, flashcardTotal);
  const fcDue = Math.max(0, flashcardDue);
  const fcKnown = Math.max(0, flashcardKnown);
  const fcValue = fcDue > 0 ? `${fcDue} due` : fcTotal > 0 ? `${fcTotal}` : 'Open';
  const fcSub = fcDue > 0
    ? (fcTotal > 0 ? `${fcTotal} cards` : 'Review due')
    : fcTotal > 0
      ? `${fcKnown}/${fcTotal} known`
      : 'Quick deck';

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="relative w-full rounded-2xl overflow-hidden select-none glass-card"
      style={{ perspective: 1000 }}
    >
      <div className="absolute inset-0 bg-gradient-to-br from-primary/18 via-card/55 to-accent/15" />
      <div className="absolute inset-0 border border-border/70 rounded-2xl pointer-events-none" />

      <div
        className="absolute -top-10 -left-10 w-40 h-40 rounded-full pointer-events-none"
        style={{ background: 'radial-gradient(circle, hsl(var(--primary) / 0.12), transparent 70%)' }}
      />
      <div
        className="absolute -bottom-8 -right-8 w-36 h-36 rounded-full pointer-events-none"
        style={{ background: 'radial-gradient(circle, hsl(var(--secondary) / 0.10), transparent 70%)' }}
      />

      <div className="relative z-10 qmp-hero-layout px-2.5 sm:px-5 py-2.5 sm:py-3">
        {/* LEFT SIDE: Interactive Watch Trigger (tap directly to switch Digital / Flip / Analog) */}
        <button
          type="button"
          onClick={handleFlip}
          aria-label={`Clock face (${style})`}
          data-testid="clock-card"
          className="w-full flex-1 min-w-0 flex items-center justify-center cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <motion.div
            animate={{ rotateY: isFlipping ? 90 : 0 }}
            transition={{ duration: 0.3, ease: [0.45, 0, 0.55, 1] }}
            className="w-full flex justify-center"
            style={{ transformStyle: 'preserve-3d' }}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={style}
                initial={{ rotateY: -90, opacity: 0 }}
                animate={{ rotateY: 0, opacity: 1 }}
                exit={{ rotateY: 90, opacity: 0 }}
                transition={{ duration: 0.3, ease: [0.45, 0, 0.55, 1] }}
              >
                {style === 'analog' ? (
                  <AnalogWatch now={now} />
                ) : style === 'flip' ? (
                  <FlipClock now={now} />
                ) : (
                  <DigitalClock now={now} />
                )}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </button>

        {/* RIGHT SIDE: 4 Status Buttons (vertical in portrait, 2x2 in phone landscape/tablet portrait, 4-across on wide landscape) */}
        <div
          data-testid="hero-landscape-telemetry"
          className="qmp-hero-telemetry"
        >
          <HeroStatusTile
            label="Streak"
            ariaLabel={`Streak ${streakVal} days — open History`}
            onClick={onOpenHistory}
            embers={streakVal > 0}
            accentClass="text-orange-500"
            surfaceClass={streakVal > 0
              ? 'border-amber-500/40 bg-gradient-to-br from-amber-500/14 via-background/60 to-orange-500/10 hover:from-amber-500/20 hover:to-orange-500/18'
              : undefined}
            subtitle={streakVal > 0 ? 'View history' : 'History'}
            value={
              <>
                <span
                  style={streakVal >= 1 ? {
                    background: 'linear-gradient(135deg, hsl(40 95% 55%), hsl(25 100% 50%), hsl(40 95% 55%))',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    filter: 'drop-shadow(0 0 6px hsla(35, 100%, 50%, 0.45))',
                  } : undefined}
                >
                  {streakVal}d
                </span>
                <span
                  aria-hidden="true"
                  className={streakVal > 0 ? 'qmp-live-fire qmp-hero-fire' : 'opacity-50'}
                  style={streakVal > 0 ? { filter: 'drop-shadow(0 0 8px hsla(25, 95%, 52%, 0.65))' } : undefined}
                >
                  🔥
                </span>
              </>
            }
          />
          <HeroStatusTile
            label="Today"
            ariaLabel={`Today ${todayVal} ${todayVal === 1 ? 'quiz' : 'quizzes'} — open Calendar`}
            onClick={onOpenCalendar}
            accentClass="text-primary"
            surfaceClass="border-primary/30 bg-gradient-to-br from-primary/10 via-background/60 to-background/45 hover:bg-background/75"
            subtitle="Calendar"
            value={`${todayVal} ${todayVal === 1 ? 'quiz' : 'quizzes'}`}
          />
          <HeroStatusTile
            label="Flashcards"
            ariaLabel={fcDue > 0 ? `Flashcards ${fcDue} due out of ${fcTotal} — open Flashcards` : `Flashcards ${fcTotal} cards — open Flashcards`}
            onClick={onOpenFlashcards}
            accentClass={fcDue > 0 ? 'text-rose-500' : 'text-primary'}
            surfaceClass={fcDue > 0
              ? 'border-rose-500/35 bg-gradient-to-br from-rose-500/12 via-background/60 to-amber-500/8 hover:from-rose-500/18 hover:to-amber-500/14'
              : 'border-primary/25 bg-gradient-to-br from-primary/10 via-background/60 to-accent/10 hover:bg-background/75'}
            subtitle={fcSub}
            value={
              <>
                <span aria-hidden="true" className="text-[0.9em]">🃏</span>
                <span>{fcValue}</span>
              </>
            }
          />
          <HeroStatusTile
            label="Progress"
            ariaLabel={`Progress ${avgVal} percent — open Combined Progress`}
            onClick={onOpenProgress}
            accentClass="text-foreground"
            surfaceClass="border-border/75 bg-gradient-to-br from-secondary/10 via-background/60 to-background/45 hover:bg-background/75"
            subtitle="Progress board"
            value={`${avgVal}%`}
            extra={
              <span className="relative z-10 qmp-hero-tile-bar w-full rounded-full bg-foreground/10 overflow-hidden" aria-hidden="true">
                <span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${avgVal}%` }} />
              </span>
            }
          />
        </div>
      </div>
    </motion.div>
  );
}

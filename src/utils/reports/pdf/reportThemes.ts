/**
 * Pro Max Report Layout Themes (v12.0.0)
 *
 * Six cohesive, high-contrast palettes shared identically by the offline vector PDF engine
 * (`masterTemplate.ts`) and self-contained HTML exporter (`masterHtml.ts`).
 * All colors are normalized 6-digit hex strings so `pdfWriter.ts` preserves true opacity/fills.
 */
import { contrastRatio, lerpHex, parseHex } from '../../antigemThemes';
import { getActiveTheme, getAntiGemState } from '../../theme';
import { computeThemeCssVars } from '../../antigemThemes';
import type { ReportLayoutTheme } from './types';

export interface ReportPalette {
  id: ReportLayoutTheme;
  name: string;
  tagline: string;
  heroBg: string;       // deep hero base
  heroTop: string;      // upper geometric facet / crown
  heroAccent: string;   // left / highlight gradient wash
  brandAccent: string;  // secondary headings, slim header, footer brand
  gold: string;         // trophy / star / telemetry bars
  paperBg: string;      // full page canvas background (#FFFFFF or warm ivory)
  cardSurface: string;  // stat / key / markdown surface background
  ink: string;          // primary body ink
  ink2: string;         // secondary body ink
  mute: string;         // tertiary ink
  faint: string;        // hairline captions
  hair: string;         // neutral rule / border
  rail: string;         // column divider rule
  okBg: string; okBd: string; okInk: string; okBar: string;
  noBg: string; noBd: string; noInk: string; noBar: string;
  skBg: string; skBd: string; skInk: string; skBar: string;
  exBg: string; exBd: string; exInk: string; exText: string; aiInk: string;
}

export interface ReportThemeMeta {
  id: ReportLayoutTheme;
  name: string;
  short: string;
  tagline: string;
  swatches: [string, string, string];
}

export const REPORT_THEME_LIST: readonly ReportThemeMeta[] = [
  { id: 'theme', name: 'Match App', short: 'Theme', tagline: 'Adapts dynamically to your active AntiGem theme', swatches: ['#1E293B', '#3B82F6', '#F59E0B'] },
  { id: 'obsidian', name: 'Executive Obsidian', short: 'Obsidian', tagline: 'Carbon noir masthead with brushed champagne gold', swatches: ['#0F172A', '#334155', '#F59E0B'] },
  { id: 'emerald', name: 'Clinical Emerald', short: 'Emerald', tagline: 'Surgical dark teal with fresh clinical mint', swatches: ['#064E3B', '#047857', '#34D399'] },
  { id: 'sapphire', name: 'Royal Sapphire', short: 'Sapphire', tagline: 'Deep midnight blue with electric azure accents', swatches: ['#0B1F4D', '#1D4ED8', '#38BDF8'] },
  { id: 'ivory', name: 'Editorial Ivory', short: 'Ivory', tagline: 'Warm archival cream sheet with espresso & gold', swatches: ['#3E1F14', '#9A3412', '#D97706'] },
  { id: 'purple', name: 'Classic Purple', short: 'Purple', tagline: 'RJ QUIZ signature amethyst and gold edition', swatches: ['#33205A', '#4B2C7F', '#F2B233'] },
] as const;

const COMMON_LIGHT_TEXT = {
  ink: '#111827',
  ink2: '#374151',
  mute: '#6B7280',
  faint: '#9CA3AF',
  hair: '#E2E8F0',
  rail: '#EEF2F7',
  okBg: '#F0FDF4', okBd: '#BBF7D0', okInk: '#15803D', okBar: '#16A34A',
  noBg: '#FEF2F2', noBd: '#FECACA', noInk: '#B91C1C', noBar: '#DC2626',
  skBg: '#FEFCE8', skBd: '#FEF08A', skInk: '#A16207', skBar: '#CA8A04',
  aiInk: '#0E7490',
} as const;

const STATIC_PALETTES: Record<Exclude<ReportLayoutTheme, 'theme'>, ReportPalette> = {
  obsidian: {
    id: 'obsidian',
    name: 'Executive Obsidian',
    tagline: 'Carbon noir masthead with brushed champagne gold',
    heroBg: '#0F172A',
    heroTop: '#090D16',
    heroAccent: '#1E293B',
    brandAccent: '#1E293B',
    gold: '#F59E0B',
    paperBg: '#FFFFFF',
    cardSurface: '#FFFFFF',
    ...COMMON_LIGHT_TEXT,
    hair: '#CBD5E1',
    rail: '#E2E8F0',
    exBg: '#F8FAFC',
    exBd: '#CBD5E1',
    exInk: '#B45309',
    exText: '#334155',
  },
  emerald: {
    id: 'emerald',
    name: 'Clinical Emerald',
    tagline: 'Surgical dark teal with fresh clinical mint',
    heroBg: '#065F46',
    heroTop: '#043F30',
    heroAccent: '#0D9488',
    brandAccent: '#047857',
    gold: '#34D399',
    paperBg: '#FFFFFF',
    cardSurface: '#FFFFFF',
    ...COMMON_LIGHT_TEXT,
    exBg: '#ECFDF5',
    exBd: '#A7F3D0',
    exInk: '#047857',
    exText: '#374151',
  },
  sapphire: {
    id: 'sapphire',
    name: 'Royal Sapphire',
    tagline: 'Deep midnight blue with electric azure accents',
    heroBg: '#1E3A8A',
    heroTop: '#0F2259',
    heroAccent: '#2563EB',
    brandAccent: '#1D4ED8',
    gold: '#38BDF8',
    paperBg: '#FFFFFF',
    cardSurface: '#FFFFFF',
    ...COMMON_LIGHT_TEXT,
    exBg: '#EFF6FF',
    exBd: '#BFDBFE',
    exInk: '#1D4ED8',
    exText: '#334155',
  },
  ivory: {
    id: 'ivory',
    name: 'Editorial Ivory',
    tagline: 'Warm archival cream sheet with espresso & gold',
    heroBg: '#6B2814',
    heroTop: '#3E170B',
    heroAccent: '#9A3412',
    brandAccent: '#9A3412',
    gold: '#F59E0B',
    paperBg: '#FFFDF8',
    cardSurface: '#FFFBF2',
    ...COMMON_LIGHT_TEXT,
    ink: '#1C140F',
    ink2: '#44352C',
    mute: '#78665A',
    faint: '#9E8B7E',
    hair: '#E7DDD2',
    rail: '#EFE7DC',
    exBg: '#FEF6EB',
    exBd: '#F3D8B6',
    exInk: '#9A3412',
    exText: '#4A392F',
  },
  purple: {
    id: 'purple',
    name: 'Classic Purple',
    tagline: 'RJ QUIZ signature amethyst and gold edition',
    heroBg: '#4B2C7F',
    heroTop: '#33205A',
    heroAccent: '#5B3A93',
    brandAccent: '#4B2C7F',
    gold: '#F2B233',
    paperBg: '#FFFFFF',
    cardSurface: '#FFFFFF',
    ...COMMON_LIGHT_TEXT,
    exBg: '#F5F3FF',
    exBd: '#DDD6FE',
    exInk: '#6D28D9',
    exText: '#4B5563',
  },
};

/** Ensure a dark masthead tone has >= 6.5:1 contrast with pure crisp white ink. */
function deepenForWhiteInk(rawHex: string, mixHex = '#0F172A'): string {
  const base = parseHex(rawHex) ?? '#1D4ED8';
  let candidate = base;
  for (let i = 0; i <= 16; i++) {
    candidate = i === 0 ? base : lerpHex(base, mixHex, Math.min(0.9, i * 0.06));
    if (contrastRatio(candidate, '#FFFFFF') >= 6.5) return candidate;
  }
  return mixHex;
}

/** Ensure an accent ink passes readable contrast against white paper cards. */
function deepenForPaper(rawHex: string): string {
  const base = parseHex(rawHex) ?? '#1D4ED8';
  let candidate = base;
  for (let i = 0; i <= 16; i++) {
    candidate = i === 0 ? base : lerpHex(base, '#111827', Math.min(0.9, i * 0.06));
    if (contrastRatio(candidate, '#FFFFFF') >= 4.8) return candidate;
  }
  return '#1E293B';
}

export function resolveReportPalette(layoutTheme: ReportLayoutTheme = 'theme'): ReportPalette {
  if (layoutTheme !== 'theme' && layoutTheme in STATIC_PALETTES) {
    return STATIC_PALETTES[layoutTheme];
  }
  try {
    const state = getAntiGemState();
    const active = getActiveTheme(state);
    const computed = computeThemeCssVars(active, state.customThemes);
    const pHex = parseHex(computed.primaryHex) ?? '#4B2C7F';
    const sHex = parseHex(computed.cssVars['--ag-secondary-hex']) ?? pHex;
    const bgHex = parseHex(computed.bgHex) ?? (active.dark ? '#111827' : '#F8FAFC');

    const heroBg = active.dark ? deepenForWhiteInk(lerpHex(bgHex, pHex, 0.36), '#090D16') : deepenForWhiteInk(pHex, '#0F172A');
    const heroTop = lerpHex(heroBg, '#050811', 0.38);
    const heroAccent = deepenForWhiteInk(lerpHex(pHex, sHex, 0.45), heroBg);
    const brandAccent = deepenForPaper(pHex);
    const brightPartner = contrastRatio(sHex, heroBg) >= 3.2 ? sHex : (contrastRatio(pHex, heroBg) >= 3.2 ? pHex : '#F59E0B');

    return {
      id: 'theme',
      name: `${active.name} Sync`,
      tagline: 'Synced dynamically to your active app theme',
      heroBg,
      heroTop,
      heroAccent,
      brandAccent,
      gold: brightPartner,
      paperBg: '#FFFFFF',
      cardSurface: '#FFFFFF',
      ...COMMON_LIGHT_TEXT,
      hair: lerpHex('#E2E8F0', pHex, 0.14),
      rail: lerpHex('#F1F5F9', pHex, 0.08),
      exBg: lerpHex('#FFFFFF', pHex, 0.06),
      exBd: lerpHex('#E2E8F0', pHex, 0.25),
      exInk: brandAccent,
      exText: '#475569',
    };
  } catch {
    return {
      ...STATIC_PALETTES.sapphire,
      id: 'theme',
      name: 'Match App',
      tagline: 'Synced dynamically to your active app theme',
    };
  }
}

export function getThemeSwatches(layoutTheme: ReportLayoutTheme): [string, string, string] {
  if (layoutTheme === 'theme') {
    const p = resolveReportPalette('theme');
    return [p.heroBg, p.brandAccent, p.gold];
  }
  const st = STATIC_PALETTES[layoutTheme];
  if (st) return [st.heroBg, st.brandAccent, st.gold];
  return REPORT_THEME_LIST.find(t => t.id === layoutTheme)?.swatches ?? ['#1E293B', '#3B82F6', '#F59E0B'];
}

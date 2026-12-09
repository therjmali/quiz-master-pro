import { useCallback, useEffect, useState } from 'react';

export type WidgetThemeId =
  | 'auto'
  | 'obsidian'
  | 'light'
  | 'amoled'
  | 'ocean'
  | 'forest'
  | 'royal'
  | 'sunset'
  | 'parchment';

export type WidgetSizePreset = 'compact' | 'standard' | 'large';
export type WidgetBgMode = 'theme' | 'custom-color' | 'gradient' | 'image';
export type WidgetHeaderBrand = 'avatar' | 'app-logo';

export interface WidgetCustomizationConfig {
  theme: WidgetThemeId;
  size: WidgetSizePreset;
  bgMode: WidgetBgMode;
  customBgColor: string;
  customGradientEnd: string;
  bgOpacity: number;
  cornerRadius: number;
  showBorder: boolean;
  accentColor: string;
  customBgImage?: string;
  headerIdentity: WidgetHeaderBrand;
  headerTitle: string;
  showStreak: boolean;
  showTotalTime: boolean;
  showProgressBar: boolean;
  showCtaFooter: boolean;
  subjectLogoShape: 'rounded' | 'circle';
}

export const DEFAULT_WIDGET_CONFIG: WidgetCustomizationConfig = {
  theme: 'auto',
  size: 'standard',
  bgMode: 'theme',
  customBgColor: '#1B1F27',
  customGradientEnd: '#12161E',
  bgOpacity: 96,
  cornerRadius: 24,
  showBorder: true,
  accentColor: '',
  customBgImage: '',
  headerIdentity: 'avatar',
  headerTitle: '',
  showStreak: true,
  showTotalTime: true,
  showProgressBar: true,
  showCtaFooter: true,
  subjectLogoShape: 'rounded',
};

export interface WidgetThemeMeta {
  id: WidgetThemeId;
  name: string;
  light: boolean;
  bgStart: string;
  bgEnd: string;
  border: string;
  titleText: string;
  mutedText: string;
  primaryStat: string;
  goalStat: string;
  streakText: string;
  ctaText: string;
}

export const WIDGET_THEME_PRESETS: WidgetThemeMeta[] = [
  {
    id: 'auto', name: 'Auto', light: false,
    bgStart: '#1B1F27', bgEnd: '#12161E', border: '#334155',
    titleText: '#F1F5F9', mutedText: '#94A3B8', primaryStat: '#38BDF8',
    goalStat: '#34D399', streakText: '#FB923C', ctaText: '#E0764F',
  },
  {
    id: 'obsidian', name: 'Obsidian', light: false,
    bgStart: '#1B1F27', bgEnd: '#12161E', border: '#334155',
    titleText: '#F1F5F9', mutedText: '#94A3B8', primaryStat: '#38BDF8',
    goalStat: '#34D399', streakText: '#FB923C', ctaText: '#E0764F',
  },
  {
    id: 'light', name: 'Light', light: true,
    bgStart: '#FFFFFF', bgEnd: '#EEF4FC', border: '#CBD5E1',
    titleText: '#0F172A', mutedText: '#475569', primaryStat: '#0284C7',
    goalStat: '#059669', streakText: '#EA580C', ctaText: '#C2410C',
  },
  {
    id: 'amoled', name: 'AMOLED', light: false,
    bgStart: '#000000', bgEnd: '#090B10', border: '#272B36',
    titleText: '#F8FAFC', mutedText: '#94A3B8', primaryStat: '#38BDF8',
    goalStat: '#34D399', streakText: '#FB923C', ctaText: '#F472B6',
  },
  {
    id: 'ocean', name: 'Ocean', light: false,
    bgStart: '#0E223D', bgEnd: '#0A172B', border: '#294B78',
    titleText: '#F0F9FF', mutedText: '#93C5FD', primaryStat: '#38BDF8',
    goalStat: '#2DD4BF', streakText: '#FBBF24', ctaText: '#60A5FA',
  },
  {
    id: 'forest', name: 'Forest', light: false,
    bgStart: '#0E2920', bgEnd: '#081B14', border: '#245242',
    titleText: '#ECFDF5', mutedText: '#A7F3D0', primaryStat: '#34D399',
    goalStat: '#6EE7B7', streakText: '#FBBF24', ctaText: '#34D399',
  },
  {
    id: 'royal', name: 'Royal', light: false,
    bgStart: '#21163A', bgEnd: '#140D26', border: '#443072',
    titleText: '#F5F3FF', mutedText: '#C4B5FD', primaryStat: '#C084FC',
    goalStat: '#4EDBD4', streakText: '#FBBF24', ctaText: '#E879F9',
  },
  {
    id: 'sunset', name: 'Sunset', light: false,
    bgStart: '#2B1618', bgEnd: '#1B1016', border: '#61302D',
    titleText: '#FFF7ED', mutedText: '#FDBA74', primaryStat: '#FB923C',
    goalStat: '#4ADE80', streakText: '#FBBF24', ctaText: '#F97316',
  },
  {
    id: 'parchment', name: 'Parchment', light: true,
    bgStart: '#FAF3E6', bgEnd: '#EFE2C8', border: '#D5C09D',
    titleText: '#2B2118', mutedText: '#6B5A49', primaryStat: '#9A3412',
    goalStat: '#15803D', streakText: '#C2410C', ctaText: '#B45309',
  },
];

export const WIDGET_CONFIG_KEY = 'qmp_widget_config_v1';
export const SUBJECT_LOGOS_KEY = 'qmp_subject_logos_v1';
export const WIDGET_SUBJECTS_KEY = 'qmp_widget_subjects_v1';
const WIDGET_CONFIG_EVENT = 'qmp:widget-config-changed';
const SUBJECT_LOGOS_EVENT = 'qmp:subject-logos-changed';
const WIDGET_SUBJECTS_EVENT = 'qmp:widget-subjects-changed';

export interface SubjectLogoEntry {
  emoji?: string;
  image?: string;
}

export function loadWidgetConfig(): WidgetCustomizationConfig {
  try {
    const raw = localStorage.getItem(WIDGET_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_WIDGET_CONFIG };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_WIDGET_CONFIG, ...(parsed || {}) };
  } catch {
    return { ...DEFAULT_WIDGET_CONFIG };
  }
}

export function saveWidgetConfig(cfg: WidgetCustomizationConfig): void {
  try {
    localStorage.setItem(WIDGET_CONFIG_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new Event(WIDGET_CONFIG_EVENT));
  } catch {}
}

export function useWidgetConfig(): [WidgetCustomizationConfig, (patch: Partial<WidgetCustomizationConfig> | WidgetCustomizationConfig) => void] {
  const [config, setConfig] = useState<WidgetCustomizationConfig>(() => loadWidgetConfig());

  useEffect(() => {
    const refresh = () => setConfig(loadWidgetConfig());
    window.addEventListener(WIDGET_CONFIG_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(WIDGET_CONFIG_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const update = useCallback((patch: Partial<WidgetCustomizationConfig> | WidgetCustomizationConfig) => {
    setConfig(prev => {
      const next = { ...prev, ...patch };
      saveWidgetConfig(next);
      return next;
    });
  }, []);

  return [config, update];
}

export function loadSubjectLogos(): Record<string, SubjectLogoEntry> {
  try {
    const raw = localStorage.getItem(SUBJECT_LOGOS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveSubjectLogo(subjectKey: string, entry: SubjectLogoEntry | null): void {
  try {
    const map = loadSubjectLogos();
    if (!entry || (!entry.emoji && !entry.image)) delete map[subjectKey];
    else map[subjectKey] = entry;
    localStorage.setItem(SUBJECT_LOGOS_KEY, JSON.stringify(map));
    window.dispatchEvent(new Event(SUBJECT_LOGOS_EVENT));
  } catch {}
}

export function useSubjectLogos(): [Record<string, SubjectLogoEntry>, (subjectKey: string, entry: SubjectLogoEntry | null) => void] {
  const [logos, setLogos] = useState<Record<string, SubjectLogoEntry>>(() => loadSubjectLogos());
  useEffect(() => {
    const refresh = () => setLogos(loadSubjectLogos());
    window.addEventListener(SUBJECT_LOGOS_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(SUBJECT_LOGOS_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const setLogo = useCallback((key: string, entry: SubjectLogoEntry | null) => {
    saveSubjectLogo(key, entry);
  }, []);
  return [logos, setLogo];
}

export function loadWidgetSubjectIds(): string[] {
  try {
    const raw = localStorage.getItem(WIDGET_SUBJECTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWidgetSubjectIds(ids: string[]): void {
  try {
    localStorage.setItem(WIDGET_SUBJECTS_KEY, JSON.stringify(ids.slice(0, 5)));
    window.dispatchEvent(new Event(WIDGET_SUBJECTS_EVENT));
  } catch {}
}

export function useWidgetSubjectIds(): [string[], (ids: string[]) => void] {
  const [ids, setIds] = useState<string[]>(() => loadWidgetSubjectIds());
  useEffect(() => {
    const refresh = () => setIds(loadWidgetSubjectIds());
    window.addEventListener(WIDGET_SUBJECTS_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(WIDGET_SUBJECTS_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const update = useCallback((next: string[]) => {
    saveWidgetSubjectIds(next);
  }, []);
  return [ids, update];
}

const SUBJECT_ICON_RULES: [string, string][] = [
  ['fon', '🩺'], ['fundamental', '🩺'], ['foundation', '🩺'],
  ['medical', '🏥'], ['msn', '🏥'], ['surgical', '✂️'], ['surgery', '⚕️'],
  ['obg', '🤱'], ['obstetric', '🤱'], ['gynaec', '🌸'], ['gynec', '🌸'], ['midwif', '🤰'],
  ['pediatric', '👶'], ['paediatric', '👶'], ['child', '👶'], ['chn', '🌍'],
  ['community', '🏘️'], ['mental', '🧠'], ['psych', '🧠'], ['neuro', '🧠'],
  ['pharma', '💊'], ['anatomy', '🦴'], ['ortho', '🦴'], ['physio', '⚡'],
  ['micro', '🦠'], ['biochem', '🧪'], ['patho', '🔬'], ['bio', '🧬'],
  ['cardio', '❤️'], ['renal', '🫘'], ['respir', '🫁'], ['nutrition', '🥗'],
  ['research', '📊'], ['nursing', '👩‍⚕️'], ['general', '📚'],
];

export function getDefaultSubjectEmoji(subjectName: string): string {
  const lower = (subjectName || '').toLowerCase();
  const hit = SUBJECT_ICON_RULES.find(([k]) => lower.includes(k));
  return hit ? hit[1] : '📚';
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function resolveWidgetThemePreview(cfg: WidgetCustomizationConfig, appTheme: 'light' | 'dark'): WidgetThemeMeta {
  const id = cfg.theme === 'auto' ? (appTheme === 'light' ? 'light' : 'obsidian') : cfg.theme;
  const base = WIDGET_THEME_PRESETS.find(p => p.id === id) || WIDGET_THEME_PRESETS[1];
  let out = { ...base };
  if (cfg.bgMode === 'custom-color' || cfg.bgMode === 'gradient') {
    const c1 = /^#[0-9a-f]{6}$/i.test(cfg.customBgColor) ? cfg.customBgColor : base.bgStart;
    const c2 = cfg.bgMode === 'gradient' && /^#[0-9a-f]{6}$/i.test(cfg.customGradientEnd) ? cfg.customGradientEnd : c1;
    const bright = hexLuminance(c1) >= 0.56;
    const palette = bright ? WIDGET_THEME_PRESETS.find(p => p.id === 'light')! : WIDGET_THEME_PRESETS.find(p => p.id === 'obsidian')!;
    out = { ...palette, id: out.id, name: out.name, bgStart: c1, bgEnd: c2 };
  }
  if (cfg.accentColor && /^#[0-9a-f]{6}$/i.test(cfg.accentColor)) {
    out.primaryStat = cfg.accentColor;
    out.ctaText = cfg.accentColor;
  }
  return out;
}

export function isImageUri(v?: string | null): v is string {
  return !!v && /^(https?:|data:image\/|blob:)/i.test(v);
}

const IMAGE_CACHE = new Map<string, string>();
const MAX_CACHE = 48;

export async function prepareWidgetImageDataUrl(source: string | undefined | null, maxPx = 96, quality = 0.84): Promise<string | undefined> {
  if (!isImageUri(source)) return undefined;
  if (source.startsWith('data:image/') && source.length <= 28_000) return source;
  const cacheKey = `${maxPx}:${source.length}:${source.slice(0, 48)}:${source.slice(-24)}`;
  const cached = IMAGE_CACHE.get(cacheKey);
  if (cached) return cached;
  try {
    const resp = await fetch(source);
    if (!resp.ok) return undefined;
    const blob = await resp.blob();
    const imgSource = typeof createImageBitmap === 'function'
      ? await createImageBitmap(blob)
      : await loadHtmlImage(URL.createObjectURL(blob), true);
    const w = 'naturalWidth' in imgSource ? imgSource.naturalWidth : imgSource.width;
    const h = 'naturalHeight' in imgSource ? imgSource.naturalHeight : imgSource.height;
    if (!w || !h) return undefined;
    const side = Math.min(w, h);
    const sx = maxPx <= 140 ? Math.round((w - side) / 2) : 0;
    const sy = maxPx <= 140 ? Math.round((h - side) / 2) : 0;
    const sw = maxPx <= 140 ? side : w;
    const sh = maxPx <= 140 ? side : h;
    const scale = Math.min(1, maxPx / Math.max(sw, sh));
    const dw = Math.max(24, Math.round(sw * scale));
    const dh = Math.max(24, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imgSource as CanvasImageSource, sx, sy, sw, sh, 0, 0, dw, dh);
    if ('close' in imgSource && typeof imgSource.close === 'function') imgSource.close();
    const out = canvas.toDataURL('image/jpeg', quality);
    if (IMAGE_CACHE.size >= MAX_CACHE) {
      const oldest = IMAGE_CACHE.keys().next().value;
      if (oldest) IMAGE_CACHE.delete(oldest);
    }
    IMAGE_CACHE.set(cacheKey, out);
    return out;
  } catch {
    return undefined;
  }
}

export async function fileToSquareAvatarDataUrl(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Image is too large (max 15 MB).');
  const url = URL.createObjectURL(file);
  const img = await loadHtmlImage(url, true);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('Could not read that image.');
  const side = Math.min(w, h);
  const sx = Math.round((w - side) / 2);
  const sy = Math.round((h - side) / 2);
  const out = Math.min(size, side);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out, out);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
  return canvas.toDataURL('image/jpeg', 0.86);
}

export async function fileToWidgetBgDataUrl(file: File, maxEdge = 360): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Image is too large (max 15 MB).');
  const url = URL.createObjectURL(file);
  const img = await loadHtmlImage(url, true);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('Could not read that image.');
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const dw = Math.max(64, Math.round(w * scale));
  const dh = Math.max(64, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, dw, dh);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function loadHtmlImage(url: string, revokeAfter: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { if (revokeAfter) URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { if (revokeAfter) URL.revokeObjectURL(url); reject(new Error('Failed to load image.')); };
    img.src = url;
  });
}

export function formatMinutesShort(minutes: number): string {
  if (!minutes || minutes <= 0) return '0m';
  const r = Math.round(minutes);
  if (r < 60) return `${r}m`;
  const h = Math.floor(r / 60);
  const m = r % 60;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}m`;
}

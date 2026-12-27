/**
 * AntiGem Theme Registry & Color Derivation Engine.
 * Faithfully ported from AntiGem's AppTheme.kt / ThemeManager.kt / ThemeExtras.kt:
 *   - All 44 built-in themes (15 Light + 29 Dark)
 *   - 18 procedural scenic wallpaper bindings
 *   - Full seed-token derivation, WCAG readability auditing, and AntiGem JSON import/export
 */

export const LIGHT_DEFAULT_ID = 'antigem_light';
export const DARK_DEFAULT_ID = 'discord';
export const WALLPAPER_IMAGE = 'image';
export const WALLPAPER_ART_PREFIX = 'art:';

export const SCENIC_ART_LIST = [
  // Light scenic worlds (7)
  { id: 'mountain_mist', name: 'Mountain Mist', dark: false },
  { id: 'sunny_sky', name: 'Sunny Sky', dark: false },
  { id: 'green_meadow', name: 'Green Meadow', dark: false },
  { id: 'seaside', name: 'Seaside', dark: false },
  { id: 'desert_dawn', name: 'Desert Dawn', dark: false },
  { id: 'lavender_fields', name: 'Lavender Fields', dark: false },
  { id: 'autumn_leaves', name: 'Autumn Leaves', dark: false },
  // Dark scenic worlds (11)
  { id: 'starry_night', name: 'Starry Night', dark: true },
  { id: 'nebula', name: 'Nebula', dark: true },
  { id: 'moonlit_lake', name: 'Moonlit Lake', dark: true },
  { id: 'ocean_dusk', name: 'Ocean Dusk', dark: true },
  { id: 'firefly_forest', name: 'Firefly Forest', dark: true },
  { id: 'dune_night', name: 'Dune Night', dark: true },
  { id: 'neon_skyline', name: 'Neon Skyline', dark: true },
  { id: 'deep_sea', name: 'Deep Sea', dark: true },
  { id: 'ember_peaks', name: 'Ember Peaks', dark: true },
  { id: 'winter_night', name: 'Winter Night', dark: true },
  { id: 'twilight_peaks', name: 'Twilight Peaks', dark: true },
] as const;

export type ScenicArtId = (typeof SCENIC_ART_LIST)[number]['id'];

const SCENIC_SET: ReadonlySet<string> = new Set(SCENIC_ART_LIST.map(a => a.id));

export const SEED_KEYS = [
  'background', 'surface', 'card', 'surface_variant',
  'on_background', 'on_surface_variant',
  'primary', 'secondary', 'tertiary',
  'success', 'warning', 'danger', 'info', 'code_bg',
  'syntax_keyword', 'syntax_type', 'syntax_string', 'syntax_number',
  'syntax_comment', 'syntax_function', 'syntax_annotation', 'syntax_punctuation',
] as const;

export const ALL_TOKEN_KEYS: ReadonlySet<string> = new Set([
  ...SEED_KEYS,
  'on_primary', 'primary_container', 'on_primary_container', 'inverse_primary',
  'on_secondary', 'secondary_container', 'on_secondary_container',
  'on_tertiary', 'tertiary_container', 'on_tertiary_container',
  'on_surface', 'text_secondary', 'outline', 'outline_variant',
  'surface_container_lowest', 'surface_container_low', 'surface_container',
  'surface_container_high', 'surface_container_highest',
  'inverse_surface', 'inverse_on_surface',
  'error', 'on_error', 'error_container', 'on_error_container',
  'user_bubble', 'thinking_bg', 'code_text', 'accent_alt',
  'syntax_control', 'syntax_tag', 'syntax_attribute',
  'border', 'fill',
  'success_container', 'warning_container', 'danger_container', 'info_container',
  'accent_indigo', 'accent_teal', 'accent_pink',
]);

export interface AntiGemTheme {
  id: string;
  name: string;
  dark: boolean;
  about: string;
  builtIn: boolean;
  base?: string;
  colors: Record<string, string>;
  /** Built-in scenic id via `art:<id>`, or `image` for custom theme picture. */
  wallpaper?: string;
  wallpaperFade?: number;
  hasArt?: boolean;
  recommendedRank?: number;
}

/* ── Color math & WCAG 2.1 helpers ── */

export function parseHex(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/^(#|0x)/i, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return '#' + clean.toUpperCase();
  if (/^[0-9a-fA-F]{8}$/.test(clean)) return '#' + clean.slice(2).toUpperCase();
  return null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const norm = parseHex(hex) ?? '#000000';
  const n = parseInt(norm.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: readonly [number, number, number]): string {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function rgbToHsl([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
      case gn: h = (bn - rn) / d + 2; break;
      case bn: h = (rn - gn) / d + 4; break;
    }
    h *= 60;
  }
  return [h, s * 100, l * 100];
}

export function hslToRgb([h, s, l]: readonly [number, number, number]): [number, number, number] {
  const sn = s / 100, ln = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => ln - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export function hexToHslTriplet(hex: string): string {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return `${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%`;
}

export function lerpHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex([r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t]);
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a) + 0.05;
  const lb = luminance(b) + 0.05;
  return la > lb ? la / lb : lb / la;
}

export function bestOnHex(bgHex: string): string {
  return contrastRatio(bgHex, '#111111') >= contrastRatio(bgHex, '#FFFFFF') ? '#111111' : '#FFFFFF';
}

/**
 * Gently adjusts color lightness in the appropriate direction until every contrast check passes.
 * Preserves hue and aesthetic character while guaranteeing WCAG AA readability.
 */
export function tuneHexForContrast(hex: string, targets: Array<{ bg: string; min: number }>, preferLighten: boolean): string {
  const rgb = hexToRgb(hex);
  const passes = (cand: string) => targets.every(t => contrastRatio(cand, t.bg) >= t.min);
  if (passes(hex)) return hex;
  const [h, s, l] = rgbToHsl(rgb);
  for (let step = 1; step <= 85; step++) {
    const nextL = preferLighten ? Math.min(98, l + step) : Math.max(8, l - step);
    const cand = rgbToHex(hslToRgb([h, s, nextL]));
    if (passes(cand)) return cand;
  }
  return preferLighten ? '#F3F4F6' : '#111111';
}

export function tuneAccentAndOn(hex: string, surfaceTargets: string[], minOnSurface = 4.5, minOnButton = 4.5, dark = false): { hex: string; onHex: string } {
  const ok = (cand: string) => {
    const on = bestOnHex(cand);
    return contrastRatio(cand, on) >= minOnButton && surfaceTargets.every(s => contrastRatio(cand, s) >= minOnSurface);
  };
  if (ok(hex)) return { hex, onHex: bestOnHex(hex) };
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  for (let step = 1; step <= 70; step++) {
    const nextL = dark ? Math.min(92, l + step) : Math.max(16, l - step);
    const cand = rgbToHex(hslToRgb([h, s, nextL]));
    if (ok(cand)) return { hex: cand, onHex: bestOnHex(cand) };
  }
  return { hex, onHex: bestOnHex(hex) };
}

/* ── AntiGem Token Derivation (ThemeTokens.derive) ── */

type DeriveRule = { key: string; sources: string[]; compute: (m: Record<string, string>, dark: boolean) => string };

const DERIVE_RULES: DeriveRule[] = [
  { key: 'on_primary', sources: ['primary'], compute: m => bestOnHex(m.primary) },
  { key: 'primary_container', sources: ['primary', 'surface'], compute: (m, d) => lerpHex(m.surface, m.primary, d ? 0.30 : 0.18) },
  { key: 'on_primary_container', sources: ['primary'], compute: (m, d) => lerpHex(m.primary, d ? '#FFFFFF' : '#111111', d ? 0.35 : 0.45) },
  { key: 'inverse_primary', sources: ['primary'], compute: m => m.primary },
  { key: 'on_secondary', sources: ['secondary'], compute: m => bestOnHex(m.secondary) },
  { key: 'secondary_container', sources: ['secondary', 'surface'], compute: (m, d) => lerpHex(m.surface, m.secondary, d ? 0.30 : 0.18) },
  { key: 'on_secondary_container', sources: ['secondary'], compute: (m, d) => lerpHex(m.secondary, d ? '#FFFFFF' : '#111111', d ? 0.35 : 0.45) },
  { key: 'on_tertiary', sources: ['tertiary'], compute: m => bestOnHex(m.tertiary) },
  { key: 'tertiary_container', sources: ['tertiary', 'surface'], compute: (m, d) => lerpHex(m.surface, m.tertiary, d ? 0.30 : 0.18) },
  { key: 'on_tertiary_container', sources: ['tertiary'], compute: (m, d) => lerpHex(m.tertiary, d ? '#FFFFFF' : '#111111', d ? 0.35 : 0.45) },
  { key: 'on_surface', sources: ['on_background'], compute: m => m.on_background },
  { key: 'text_secondary', sources: ['on_surface_variant'], compute: m => m.on_surface_variant },
  { key: 'outline', sources: ['on_surface_variant', 'background'], compute: m => lerpHex(m.on_surface_variant, m.background, 0.25) },
  { key: 'outline_variant', sources: ['on_background', 'background'], compute: (m, d) => lerpHex(m.background, m.on_background, d ? 0.18 : 0.14) },
  { key: 'surface_container_lowest', sources: ['background'], compute: (m, d) => lerpHex(m.background, d ? '#000000' : '#FFFFFF', d ? 0.3 : 0.6) },
  { key: 'surface_container_low', sources: ['background', 'card'], compute: m => lerpHex(m.background, m.card, 0.5) },
  { key: 'surface_container', sources: ['card'], compute: m => m.card },
  { key: 'surface_container_high', sources: ['card', 'on_background'], compute: (m, d) => lerpHex(m.card, m.on_background, d ? 0.06 : 0.04) },
  { key: 'surface_container_highest', sources: ['card', 'on_background'], compute: (m, d) => lerpHex(m.card, m.on_background, d ? 0.10 : 0.07) },
  { key: 'inverse_surface', sources: ['on_background'], compute: m => m.on_background },
  { key: 'inverse_on_surface', sources: ['background'], compute: m => m.background },
  { key: 'error', sources: ['danger'], compute: m => m.danger },
  { key: 'on_error', sources: ['danger'], compute: m => bestOnHex(m.danger) },
  { key: 'error_container', sources: ['danger', 'surface'], compute: (m, d) => lerpHex(m.surface, m.danger, d ? 0.28 : 0.15) },
  { key: 'on_error_container', sources: ['danger'], compute: (m, d) => lerpHex(m.danger, d ? '#FFFFFF' : '#111111', d ? 0.3 : 0.4) },
  { key: 'user_bubble', sources: ['surface_variant'], compute: m => m.surface_variant },
  { key: 'thinking_bg', sources: ['surface_variant', 'background'], compute: m => lerpHex(m.surface_variant, m.background, 0.45) },
  { key: 'code_text', sources: ['code_bg'], compute: m => luminance(m.code_bg) < 0.5 ? '#E6E6E6' : '#1F2328' },
  { key: 'accent_alt', sources: ['tertiary'], compute: m => m.tertiary },
  { key: 'syntax_control', sources: ['syntax_keyword'], compute: m => m.syntax_keyword },
  { key: 'syntax_tag', sources: ['syntax_function'], compute: m => m.syntax_function },
  { key: 'syntax_attribute', sources: ['syntax_type'], compute: m => m.syntax_type },
  { key: 'border', sources: ['card', 'on_background'], compute: (m, d) => lerpHex(m.card, m.on_background, d ? 0.14 : 0.11) },
  { key: 'fill', sources: ['card', 'on_background'], compute: (m, d) => lerpHex(m.card, m.on_background, d ? 0.07 : 0.05) },
  { key: 'success_container', sources: ['success', 'surface'], compute: (m, d) => lerpHex(m.surface, m.success, d ? 0.18 : 0.12) },
  { key: 'warning_container', sources: ['warning', 'surface'], compute: (m, d) => lerpHex(m.surface, m.warning, d ? 0.18 : 0.12) },
  { key: 'danger_container', sources: ['danger', 'surface'], compute: (m, d) => lerpHex(m.surface, m.danger, d ? 0.18 : 0.12) },
  { key: 'info_container', sources: ['info', 'surface'], compute: (m, d) => lerpHex(m.surface, m.info, d ? 0.18 : 0.12) },
  { key: 'accent_indigo', sources: ['info', 'accent_alt'], compute: m => lerpHex(m.info, m.accent_alt, 0.5) },
  { key: 'accent_teal', sources: ['info', 'success'], compute: m => lerpHex(m.info, m.success, 0.45) },
  { key: 'accent_pink', sources: ['danger', 'accent_alt'], compute: m => lerpHex(m.danger, m.accent_alt, 0.4) },
];

export function deriveThemeTokens(map: Record<string, string>, changedKeys: Set<string>, dark: boolean): void {
  const touched = new Set(changedKeys);
  for (const r of DERIVE_RULES) {
    if (changedKeys.has(r.key)) continue;
    if (!r.sources.some(s => touched.has(s))) continue;
    if (r.sources.some(s => !(s in map))) continue;
    map[r.key] = r.compute(map, dark);
    touched.add(r.key);
  }
}

export function checkThemeReadability(colors: Record<string, string>): string[] {
  const pairs: Array<[string, string, number]> = [
    ['on_background', 'background', 4.5],
    ['on_surface', 'surface', 4.5],
    ['on_surface', 'card', 4.5],
    ['on_surface_variant', 'surface', 3.0],
    ['text_secondary', 'background', 3.0],
    ['on_primary', 'primary', 3.0],
    ['primary', 'background', 2.5],
    ['on_surface', 'user_bubble', 4.5],
    ['code_text', 'code_bg', 4.5],
    ['danger', 'background', 2.5],
    ['success', 'background', 2.5],
  ];
  const warnings: string[] = [];
  for (const [fg, bg, min] of pairs) {
    if (!colors[fg] || !colors[bg]) continue;
    const r = contrastRatio(colors[fg], colors[bg]);
    if (r < min) warnings.push(`${fg} on ${bg} has contrast ${r.toFixed(1)}:1 (needs >= ${min}:1)`);
  }
  return warnings;
}

/* ── Built-in 44 AntiGem Themes (15 Light + 29 Dark) ── */

function mk(
  id: string,
  name: string,
  about: string,
  dark: boolean,
  arr: readonly string[],
  opts?: { hasArt?: boolean; recommendedRank?: number; extra?: Record<string, string> },
): AntiGemTheme {
  const map: Record<string, string> = {};
  SEED_KEYS.forEach((k, i) => { map[k] = arr[i]; });
  deriveThemeTokens(map, new Set(SEED_KEYS), dark);
  if (opts?.extra) Object.assign(map, opts.extra);
  return {
    id,
    name,
    about,
    dark,
    builtIn: true,
    colors: map,
    hasArt: opts?.hasArt,
    recommendedRank: opts?.recommendedRank,
    wallpaper: opts?.hasArt ? `${WALLPAPER_ART_PREFIX}${id}` : undefined,
  };
}

export const ANTIGEM_BUILT_IN_THEMES: readonly AntiGemTheme[] = Object.freeze([
  mk("antigem_light", "Porcelain", "AntiGem's original clean light look with the amber accent", false, ["#F9F9FB","#F9F9FB","#FFFFFF","#E8EAED","#1C1917","#78716C","#D97706","#B45309","#8B5CF6","#16A34A","#D97706","#DC2626","#3B82F6","#1E1E1C","#C678DD","#E5C07B","#98C379","#D19A66","#7F848E","#61AFEF","#E5C07B","#ABB2BF"], {recommendedRank: 0, extra: {"on_primary":"#FFFFFF","text_secondary":"#78716C","user_bubble":"#E8EAED","thinking_bg":"#F1F3F5","code_text":"#F5F5F4","accent_alt":"#8B5CF6","border":"#E5E7EB","fill":"#F3F4F6","success_container":"#E8F5E9","warning_container":"#FFF3E0","danger_container":"#FEF2F2","info_container":"#E3F2FD"}}),
  mk("lavender", "Lavender", "Soft lilac with a violet accent", false, ["#F8F6FD","#F8F6FD","#FFFFFF","#ECE7F8","#241B3A","#655B7F","#7C3AED","#A855F7","#DB2777","#15803D","#B45309","#DC2626","#2563EB","#1E1830","#D8B4FE","#FDE68A","#A7F3D0","#FDBA74","#7E7396","#93C5FD","#FDE68A","#E4DDF5"]),
  mk("mountain_mist", "Mountain Mist", "Misty mountain ridges under a pale sun, slate blue", false, ["#EEF2F6","#EEF2F6","#FFFFFF","#E0E7EE","#1E2A36","#556677","#3B6E8F","#5B8C7A","#8A6FB0","#2F7D4F","#B7791F","#C62828","#2F6FB5","#1B2733","#C4A7E7","#8EC5E8","#B5D49A","#F4B183","#7C8B99","#9CC3E6","#F2D58A","#DCE3EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("sunny_sky", "Sunny Sky", "A soft blue sky with a warm sun and white clouds", false, ["#F2F7FC","#F2F7FC","#FFFFFF","#E3ECF6","#1C2733","#566576","#2F7DD1","#E58E2A","#7C6FD6","#2F8A4C","#B7791F","#C62828","#2F6FB5","#1B2430","#C4A7E7","#8EC5E8","#B5D49A","#F4B183","#7C8B99","#9CC3E6","#F2D58A","#DCE3EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("green_meadow", "Green Meadow", "Rolling green hills with tiny flowers and a lone tree", false, ["#F4F8F1","#F4F8F1","#FFFFFF","#E3EDDC","#1E2A1F","#59685A","#3F8F4F","#D08A1E","#8E6FC9","#2F8A4C","#B7791F","#C62828","#2F6FB5","#1B261D","#C4A7E7","#8EC5E8","#B5D49A","#F4B183","#7C8B99","#9CC3E6","#F2D58A","#DCE3EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("seaside", "Seaside", "A sandy shore, soft waves and seagulls", false, ["#F3F8FA","#F3F8FA","#FFFFFF","#E0ECF1","#17262E","#536873","#1C8FB0","#E0784A","#7C6FD6","#2F8A4C","#B7791F","#C62828","#2F6FB5","#15232B","#C4A7E7","#8EC5E8","#B5D49A","#F4B183","#7C8B99","#9CC3E6","#F2D58A","#DCE3EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("desert_dawn", "Desert Dawn", "A big soft sun rising over sand dunes", false, ["#FBF5EE","#FBF5EE","#FFFFFF","#F1E6D8","#2B2118","#6E5E4E","#C2652A","#B8862A","#8E6FC9","#2F8A4C","#B7791F","#C62828","#2F6FB5","#2B2118","#C4A7E7","#8EC5E8","#B5D49A","#F4B183","#7C8B99","#9CC3E6","#F2D58A","#DCE3EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("lavender_fields", "Lavender Fields", "Rows of lavender running to the horizon", false, ["#F8F5FC","#F8F5FC","#FFFFFF","#ECE6F6","#241D33","#625A75","#7C5CC4","#C2588F","#3F8F7F","#2F8A4C","#B7791F","#C62828","#2F6FB5","#211B2E","#C4A7E7","#8EC5E8","#B5D49A","#F4B183","#7C8B99","#9CC3E6","#F2D58A","#DCE3EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("autumn_leaves", "Autumn Leaves", "A leafy branch, falling leaves and warm hills", false, ["#FBF6F0","#FBF6F0","#FFFFFF","#F2E8DC","#2A1F17","#6E5D4F","#C0562B","#B57A1F","#8A6E3C","#2F8A4C","#B7791F","#C62828","#2F6FB5","#2A1F17","#C4A7E7","#8EC5E8","#B5D49A","#F4B183","#7C8B99","#9CC3E6","#F2D58A","#DCE3EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("sky", "Sky", "Crisp, airy light blue", false, ["#F5F8FC","#F5F8FC","#FFFFFF","#E3EBF5","#0F1B2D","#52637A","#2563EB","#0EA5E9","#7C3AED","#16A34A","#B45309","#DC2626","#0284C7","#0F172A","#C792EA","#FFCB6B","#A3E4A1","#F9A87A","#64748B","#82AAFF","#FFCB6B","#CBD5E1"]),
  mk("sakura", "Sakura", "Soft cherry-blossom pink with a magenta accent", false, ["#FFF7F9","#FFF7F9","#FFFFFF","#FBE4EA","#3B1F2B","#7F5A68","#DB2777","#C026D3","#7C3AED","#15803D","#B45309","#DC2626","#2563EB","#2A1520","#F472B6","#FCD34D","#86EFAC","#FDBA74","#9C7B88","#93C5FD","#FCD34D","#F3E8EE"]),
  mk("mint", "Mint", "Fresh, clean light green", false, ["#F4FBF8","#F4FBF8","#FFFFFF","#DDF2EA","#10231B","#4B6858","#059669","#0D9488","#7C3AED","#15803D","#B45309","#DC2626","#0369A1","#0F1E19","#C4B5FD","#FDE68A","#A7F3D0","#FDBA74","#6B8A7A","#7DD3FC","#FDE68A","#D1E7DD"]),
  mk("linen", "Linen", "Warm minimal off-white with a burnt-orange accent", false, ["#FBF8F3","#FBF8F3","#FFFFFF","#F0EBE3","#26211C","#6F6861","#C2410C","#EA580C","#7C3AED","#15803D","#B45309","#DC2626","#1D4ED8","#1F1B18","#E4A7F0","#F2CC8F","#B7D99A","#F5A97F","#8A8078","#8FC2F0","#F2CC8F","#E6DED5"]),
  mk("paper", "Paper", "Warm sepia paper with a rust accent, easy on the eyes", false, ["#F7F1E3","#F7F1E3","#FFFAEF","#ECE3CE","#2B2418","#6E6250","#9A3412","#B45309","#4D7C0F","#4D7C0F","#B45309","#B91C1C","#1D4ED8","#2B2418","#F0A6CA","#F2D58A","#B5D49A","#F4B183","#8C7F67","#9CC3E6","#F2D58A","#E8DFCC"]),
  mk("solarized_light", "Solarized Light", "The classic low-glare cream palette", false, ["#FDF6E3","#FDF6E3","#FFFBEF","#EEE8D5","#073642","#586E75","#268BD2","#2AA198","#6C71C4","#859900","#B58900","#DC322F","#268BD2","#002B36","#859900","#B58900","#2AA198","#D33682","#657B83","#268BD2","#CB4B16","#93A1A1"]),
  mk("discord", "Discord", "Discord's dark look: deep greys, a blurple accent and yellow mentions", true, ["#121214","#1A1A1E","#222327","#26272C","#FFFFFF","#B5B6BC","#5865F2","#4752C4","#1ABC9C","#23A55A","#F0B232","#F23F43","#00A8FC","#0F0F11","#94A8FF","#1ABC9C","#57F287","#F0B232","#80848E","#00A8FC","#EB459E","#C5C6CA"], {recommendedRank: 0, extra: {"on_primary":"#FFFFFF","primary_container":"#2D305E","on_primary_container":"#E0E3FF","on_secondary":"#FFFFFF","accent_alt":"#94A8FF","inverse_primary":"#94A8FF","error":"#DA373C","on_error":"#FFFFFF","border":"#2E2F35","fill":"#2A2B30","user_bubble":"#2E2F35","thinking_bg":"#121214","warning_container":"#2F2A22","code_text":"#F3F3F4"}}),
  mk("obsidian", "Obsidian", "Refined deep black with layered surfaces and a soft periwinkle glow", true, ["#0D0E12","#0D0E12","#16181D","#1F2229","#ECEDF0","#9297A3","#8B9CFF","#6E7FF3","#C4A1FF","#4ADE80","#F5B454","#F87171","#60A5FA","#111318","#C4A1FF","#7DD3FC","#9FE2B0","#F9B98A","#5E6573","#8BB4FF","#F5D08A","#B8BDC8"]),
  mk("starry_night", "Starry Night", "A navy sky full of stars, the Milky Way and a crescent moon", true, ["#0B1026","#0B1026","#141B38","#1C2547","#EEF1FF","#A3ABD1","#8EA8FF","#B69CFF","#FFD580","#5EE0A0","#FFD166","#FF6B81","#7CC4FF","#080C1D","#B69CFF","#8EC5FF","#A7F3D0","#FFD580","#6F78A3","#8EA8FF","#FFD580","#D5DAF5"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("nebula", "Nebula", "Violet and magenta clouds of gas, stars and a ringed planet", true, ["#0E0A1F","#0E0A1F","#181331","#221B42","#F1ECFF","#A9A1C9","#C084FC","#F472B6","#67E8F9","#4ADE80","#FBBF24","#FB7185","#7DD3FC","#0A0717","#F472B6","#67E8F9","#A7F3D0","#FDBA74","#7C7399","#C084FC","#FDE68A","#DDD6F3"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("moonlit_lake", "Moonlit Lake", "A full moon shimmering on a still lake below dark hills", true, ["#0A1424","#0A1424","#122036","#1A2A44","#EAF0FA","#9AA9C0","#93C5FD","#C4B5FD","#FDE68A","#4ADE80","#FBBF24","#FB7185","#7DD3FC","#07101D","#C4B5FD","#7DD3FC","#A7F3D0","#FDE68A","#6B7A93","#93C5FD","#FDE68A","#D5DEEB"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("ocean_dusk", "Ocean Dusk", "A sunset glow over calm, layered waves", true, ["#0D1726","#0D1726","#14213A","#1B2C47","#E8F1FF","#9DB0C8","#4FC3F7","#FF9E7A","#C4A1FF","#4ADE80","#FBBF24","#FB7185","#67E8F9","#0A111D","#C4A1FF","#7DD3FC","#A7F3D0","#FFB38A","#6B7F99","#4FC3F7","#FDE68A","#D3DEEC"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("firefly_forest", "Firefly Forest", "Tall trees and fireflies glowing in the dark", true, ["#0B1610","#0B1610","#13221A","#1B2E23","#E7F3EA","#9BB3A2","#A3E635","#4ADE80","#FDE047","#4ADE80","#FBBF24","#F87171","#7DD3FC","#08110C","#C4B5FD","#FDE047","#A3E635","#FDBA74","#6B8474","#86EFAC","#FDE68A","#D3E4D8"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("dune_night", "Dune Night", "Desert dunes under warm stars and a crescent moon", true, ["#140F1F","#140F1F","#1E1730","#2A2040","#F5EEE6","#B3A69C","#F5B971","#E88B5A","#A78BFA","#86EFAC","#FCD34D","#FB7185","#93C5FD","#0E0A17","#E88B5A","#A78BFA","#A7F3D0","#F5B971","#857A8C","#93C5FD","#FCD34D","#E6DCD3"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("neon_skyline", "Neon Skyline", "A synthwave sun behind a city of lit windows", true, ["#0F0B1E","#0F0B1E","#19132E","#241B40","#F1EDFF","#A7A0C8","#F472B6","#22D3EE","#A78BFA","#4ADE80","#FACC15","#FB7185","#22D3EE","#0A0715","#F472B6","#22D3EE","#A7F3D0","#FACC15","#7A7399","#A78BFA","#FDBA74","#DCD6F2"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("deep_sea", "Deep Sea", "Light rays, bubbles and kelp in the deep blue", true, ["#04161F","#04161F","#0A2230","#102D3D","#E2F5F8","#8FB3BC","#22D3EE","#2DD4BF","#A5B4FC","#4ADE80","#FBBF24","#FB7185","#67E8F9","#03111A","#A5B4FC","#67E8F9","#86EFAC","#FDBA74","#5E8590","#22D3EE","#FDE68A","#CDE5EA"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("ember_peaks", "Ember Peaks", "Volcanic peaks, a glowing horizon and drifting embers", true, ["#140C0A","#140C0A","#1E1412","#2A1C18","#F6EAE4","#B59E94","#FB923C","#F43F5E","#FBBF24","#4ADE80","#FBBF24","#F87171","#7DD3FC","#0E0807","#F43F5E","#FBBF24","#BEF264","#FB923C","#8A766E","#FDBA74","#FDE68A","#EADBD4"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("winter_night", "Winter Night", "Snow falling over pines and a little cabin with a warm window", true, ["#0B1220","#0B1220","#131C2E","#1B263B","#EEF3FA","#9DAAC0","#93C5FD","#C7D2FE","#E0F2FE","#6EE7B7","#FDE68A","#FB7185","#7DD3FC","#080E1A","#C7D2FE","#7DD3FC","#6EE7B7","#FDE68A","#6C7A90","#93C5FD","#FDBA74","#DCE3EE"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("twilight_peaks", "Twilight Peaks", "The last pink light behind purple mountains, the first stars", true, ["#120F24","#120F24","#1C1834","#262145","#F2EEFF","#A8A2C8","#C4B5FD","#F9A8D4","#FDBA74","#6EE7B7","#FCD34D","#FB7185","#93C5FD","#0C0A1A","#F9A8D4","#93C5FD","#6EE7B7","#FDBA74","#7B7599","#C4B5FD","#FCD34D","#DDD8F0"], {hasArt: true, extra: {"error":"#DA373C","on_error":"#FFFFFF"}}),
  mk("midnight_aurora", "Midnight Aurora", "Deep ink-blue midnight with luminous violet, aurora teal and rose accents", true, ["#0A0B14","#0F111C","#151826","#1C2033","#E8EAF6","#9AA1BF","#A78BFA","#7C6AE6","#5EEAD4","#4ADE80","#FBBF24","#FB7185","#60A5FA","#0C0E19","#C4A7FF","#5EEAD4","#9AE6B4","#FFB86B","#5B6285","#7DB5FF","#F4A9D8","#8991B3"], {extra: {"on_primary":"#14102B","primary_container":"#373256","on_primary_container":"#C4B5FE","user_bubble":"#252A47","thinking_bg":"#12152A","code_text":"#D6DBF5","border":"#2D313F","fill":"#212432","error":"#FB7185","on_error":"#111111"}}),
  mk("graphite", "Graphite", "Warm charcoal with a glowing amber accent: AntiGem's look, refined", true, ["#121212","#121212","#1B1B1C","#262628","#EDEBE8","#A29E98","#F0A04B","#D9822B","#B794F4","#5BD18A","#F4C152","#EF6B6B","#6CB4F2","#161616","#C678DD","#E5C07B","#98C379","#D19A66","#6B717D","#61AFEF","#E5C07B","#ABB2BF"]),
  mk("midnight", "Midnight", "Pure black for OLED screens, with an electric cyan accent", true, ["#000000","#000000","#0F1115","#1A1D24","#ECEFF4","#9AA3B2","#22D3EE","#0891B2","#A78BFA","#22C55E","#F59E0B","#F43F5E","#60A5FA","#0A0C10","#C792EA","#FFCB6B","#C3E88D","#F78C6C","#5C6370","#82AAFF","#FFCB6B","#A6ACCD"]),
  mk("high_contrast", "High Contrast", "Maximum readability: white on black with bold yellow", true, ["#000000","#000000","#0D0D0D","#1F1F1F","#FFFFFF","#D4D4D4","#FFD60A","#00E5FF","#FF6EFF","#00E676","#FFC400","#FF5252","#40C4FF","#000000","#FF6EFF","#FFD60A","#00E676","#FF9E40","#BDBDBD","#40C4FF","#FFD60A","#FFFFFF"]),
  mk("antigem_dark", "Amber Night", "AntiGem's original warm dark look with the amber accent", true, ["#181816","#181816","#232320","#32312D","#F5F5F4","#A8A29E","#D97706","#B45309","#8B5CF6","#16A34A","#D97706","#DC2626","#3B82F6","#1E1E1C","#C678DD","#E5C07B","#98C379","#D19A66","#7F848E","#61AFEF","#E5C07B","#ABB2BF"], {extra: {"on_primary":"#FFFFFF","text_secondary":"#A8A29E","user_bubble":"#32312D","thinking_bg":"#282724","code_text":"#F5F5F4","accent_alt":"#8B5CF6","border":"#34332F","fill":"#2C2C2A","success_container":"#143324","warning_container":"#451A03","danger_container":"#381919","info_container":"#1E2A44"}}),
  mk("mocha", "Mocha", "Cozy pastel dark: lavender, pink and sky on deep cocoa-blue", true, ["#1E1E2E","#1E1E2E","#252536","#313244","#CDD6F4","#A6ADC8","#CBA6F7","#F5C2E7","#89B4FA","#A6E3A1","#F9E2AF","#F38BA8","#89DCEB","#181825","#CBA6F7","#F9E2AF","#A6E3A1","#FAB387","#7F849C","#89B4FA","#F5C2E7","#BAC2DE"]),
  mk("neon_city", "Neon City", "Night-time city blues with electric violet", true, ["#1A1B26","#1A1B26","#1F2335","#292E42","#C0CAF5","#8B93B8","#7AA2F7","#BB9AF7","#7DCFFF","#9ECE6A","#E0AF68","#F7768E","#7DCFFF","#16161E","#BB9AF7","#2AC3DE","#9ECE6A","#FF9E64","#6A72A0","#7AA2F7","#E0AF68","#A9B1D6"]),
  mk("aurora", "Aurora", "Northern-lights teal and violet over a deep night sky", true, ["#0B1118","#0B1118","#121A23","#1A2530","#E3ECF2","#8DA2B3","#2DD4BF","#34D399","#A78BFA","#4ADE80","#FBBF24","#FB7185","#67E8F9","#0A1016","#A78BFA","#FDE68A","#86EFAC","#FDBA74","#5B6F80","#67E8F9","#FDE68A","#CBD9E3"]),
  mk("nord", "Nord", "Calm arctic blue-grey", true, ["#2E3440","#2E3440","#3B4252","#434C5E","#ECEFF4","#A3ADC2","#88C0D0","#81A1C1","#B48EAD","#A3BE8C","#EBCB8B","#BF616A","#5E81AC","#272C36","#81A1C1","#8FBCBB","#A3BE8C","#B48EAD","#6E7A94","#88C0D0","#D08770","#ECEFF4"]),
  mk("dracula", "Dracula", "Dark purple with vivid pink, green and cyan", true, ["#282A36","#282A36","#303241","#44475A","#F8F8F2","#A9ADCB","#BD93F9","#FF79C6","#8BE9FD","#50FA7B","#FFB86C","#FF5555","#8BE9FD","#21222C","#FF79C6","#8BE9FD","#F1FA8C","#BD93F9","#7282B5","#50FA7B","#FFB86C","#F8F8F2"]),
  mk("velvet", "Velvet", "Dusky rose and soft violet on deep plum", true, ["#191724","#191724","#1F1D2E","#26233A","#E0DEF4","#9A96B5","#EBBCBA","#C4A7E7","#9CCFD8","#95D5A7","#F6C177","#EB6F92","#9CCFD8","#16141F","#C4A7E7","#9CCFD8","#F6C177","#EBBCBA","#6E6A86","#EA9A97","#F6C177","#BDB9D6"]),
  mk("ocean", "Deep Ocean", "Deep navy with a sky-blue accent", true, ["#0B1426","#0B1426","#111D33","#1A2942","#E2E8F0","#94A3B8","#38BDF8","#6366F1","#F472B6","#34D399","#FBBF24","#FB7185","#38BDF8","#070E1C","#C084FC","#FCD34D","#86EFAC","#FDBA74","#64748B","#7DD3FC","#FCD34D","#CBD5E1"]),
  mk("ember", "Ember", "Retro warm dark: toasted browns with orange and gold", true, ["#1D2021","#1D2021","#282828","#32302F","#EBDBB2","#A89984","#FE8019","#FABD2F","#D3869B","#B8BB26","#FABD2F","#FB4934","#83A598","#1A1C1D","#FB4934","#FABD2F","#B8BB26","#D3869B","#928374","#8EC07C","#FE8019","#EBDBB2"]),
  mk("forest", "Forest", "Dark pine green with a fresh leaf accent", true, ["#0F1A14","#0F1A14","#16241C","#1E3127","#E6F0E9","#9DB5A6","#4ADE80","#2DD4BF","#FACC15","#4ADE80","#FBBF24","#F87171","#60A5FA","#0A120E","#C4B5FD","#FDE68A","#A7F3D0","#FDBA74","#6A8777","#7DD3FC","#FDE68A","#CBD5D1"]),
  mk("sunset", "Sunset", "Warm plum dusk with an orange glow", true, ["#1C1020","#1C1020","#26162B","#342036","#F6E7EF","#C2A3B4","#FB923C","#F472B6","#C084FC","#4ADE80","#FBBF24","#F43F5E","#818CF8","#140A17","#F472B6","#FDE047","#BEF264","#FB923C","#8A7083","#93C5FD","#FDE047","#E5D4DE"]),
  mk("solarized_dark", "Solarized Dark", "The classic low-glare teal-black palette", true, ["#002B36","#002B36","#073642","#0B4452","#EEE8D5","#93A1A1","#268BD2","#2AA198","#6C71C4","#859900","#B58900","#DC322F","#2AA198","#00212B","#859900","#B58900","#2AA198","#D33682","#6C8288","#268BD2","#CB4B16","#93A1A1"])
]);

export function themeHasArt(id: string): boolean {
  return SCENIC_SET.has(id);
}

export function getThemeScenicArtId(theme: AntiGemTheme): ScenicArtId | null {
  if (theme.wallpaper && theme.wallpaper.startsWith(WALLPAPER_ART_PREFIX)) {
    const id = theme.wallpaper.slice(WALLPAPER_ART_PREFIX.length);
    return SCENIC_SET.has(id) ? (id as ScenicArtId) : null;
  }
  if (theme.builtIn && SCENIC_SET.has(theme.id)) return theme.id as ScenicArtId;
  return null;
}

export function themeHasWallpaper(theme: AntiGemTheme): boolean {
  return getThemeScenicArtId(theme) !== null || theme.wallpaper === WALLPAPER_IMAGE;
}

export function getAllThemes(customThemes: readonly AntiGemTheme[] = []): AntiGemTheme[] {
  return [...ANTIGEM_BUILT_IN_THEMES, ...customThemes];
}

export function findTheme(idOrName: string | null | undefined, customThemes: readonly AntiGemTheme[] = []): AntiGemTheme | undefined {
  const q = (idOrName ?? '').trim();
  if (!q) return undefined;
  const all = getAllThemes(customThemes);
  const norm = q.toLowerCase().replace(/\s+/g, '_');
  return (
    all.find(t => t.id === q) ||
    all.find(t => t.id === norm) ||
    all.find(t => t.name.toLowerCase() === q.toLowerCase())
  );
}

export function defaultThemeForSide(dark: boolean): AntiGemTheme {
  const targetId = dark ? DARK_DEFAULT_ID : LIGHT_DEFAULT_ID;
  return ANTIGEM_BUILT_IN_THEMES.find(t => t.id === targetId) ?? ANTIGEM_BUILT_IN_THEMES[0];
}

export function resolveThemeColors(theme: AntiGemTheme, customThemes: readonly AntiGemTheme[] = [], depth = 0): Record<string, string> {
  if (theme.builtIn || depth > 5) return { ...theme.colors };
  const base = (theme.base ? findTheme(theme.base, customThemes) : undefined) ?? defaultThemeForSide(theme.dark);
  const resolved = base.id === theme.id ? { ...defaultThemeForSide(theme.dark).colors } : resolveThemeColors(base, customThemes, depth + 1);
  const changed = new Set<string>();
  for (const [k, v] of Object.entries(theme.colors)) {
    const parsed = parseHex(v);
    if (parsed && ALL_TOKEN_KEYS.has(k)) {
      resolved[k] = parsed;
      changed.add(k);
    }
  }
  deriveThemeTokens(resolved, changed, theme.dark);
  return resolved;
}

export interface ComputedThemeVars {
  cssVars: Record<string, string>;
  bgHex: string;
  cardHex: string;
  fgHex: string;
  primaryHex: string;
  dark: boolean;
  resolved: Record<string, string>;
}

export function computeThemeCssVars(theme: AntiGemTheme, customThemes: readonly AntiGemTheme[] = []): ComputedThemeVars {
  const resolved = resolveThemeColors(theme, customThemes);
  const dark = theme.dark;
  const bg = resolved.background;
  const card = resolved.card || resolved.surface || bg;
  const muted = resolved.surface_variant || card;
  const popover = resolved.surface_container_high || card;

  const fg = tuneHexForContrast(resolved.on_background, [{ bg, min: 7 }, { bg: card, min: 7 }, { bg: muted, min: 7 }], dark);
  const mutedFg = tuneHexForContrast(resolved.on_surface_variant || resolved.text_secondary || fg, [{ bg, min: 4.5 }, { bg: card, min: 4.5 }, { bg: muted, min: 4.5 }], dark);

  const prim = tuneAccentAndOn(resolved.primary, [card, bg], 4.5, 4.5, dark);
  const sec = tuneAccentAndOn(resolved.secondary || resolved.primary, [card, bg], 3.5, 4.5, dark);
  const acc = tuneAccentAndOn(resolved.tertiary || resolved.info || resolved.primary, [card, bg], 3.5, 4.5, dark);
  const dest = tuneAccentAndOn(resolved.error || resolved.danger || '#DC2626', [card, bg], 3.5, 4.5, dark);

  const c1 = prim.hex;
  const c2 = tuneHexForContrast(resolved.info || sec.hex, [{ bg: card, min: 3.5 }], dark);
  const c3 = tuneHexForContrast(resolved.success || '#16A34A', [{ bg: card, min: 3.5 }], dark);
  const c4 = tuneHexForContrast(resolved.accent_alt || resolved.tertiary || '#8B5CF6', [{ bg: card, min: 3.5 }], dark);
  const c5 = tuneHexForContrast(resolved.warning || '#D97706', [{ bg: card, min: 3.5 }], dark);

  const accentInk = tuneHexForContrast(acc.hex, [{ bg: card, min: 4.5 }, { bg, min: 4.5 }], dark);
  const diffEasy = tuneHexForContrast(resolved.success || '#16A34A', [{ bg: card, min: 4.5 }], dark);
  const diffMed = tuneHexForContrast(resolved.warning || '#D97706', [{ bg: card, min: 4.5 }], dark);
  const diffHard = tuneHexForContrast(resolved.danger || '#DC2626', [{ bg: card, min: 4.5 }], dark);

  const border = resolved.border || resolved.outline_variant || lerpHex(card, fg, dark ? 0.14 : 0.12);
  const sidebarBg = resolved.surface || bg;
  const sidebarFg = tuneHexForContrast(fg, [{ bg: sidebarBg, min: 7 }], dark);

  const cssVars: Record<string, string> = {
    '--background': hexToHslTriplet(bg),
    '--foreground': hexToHslTriplet(fg),
    '--card': hexToHslTriplet(card),
    '--card-foreground': hexToHslTriplet(fg),
    '--popover': hexToHslTriplet(popover),
    '--popover-foreground': hexToHslTriplet(fg),
    '--muted': hexToHslTriplet(muted),
    '--muted-foreground': hexToHslTriplet(mutedFg),
    '--border': hexToHslTriplet(border),
    '--input': hexToHslTriplet(muted),
    '--primary': hexToHslTriplet(prim.hex),
    '--primary-foreground': hexToHslTriplet(prim.onHex),
    '--secondary': hexToHslTriplet(sec.hex),
    '--secondary-foreground': hexToHslTriplet(sec.onHex),
    '--accent': hexToHslTriplet(acc.hex),
    '--accent-foreground': hexToHslTriplet(acc.onHex),
    '--destructive': hexToHslTriplet(dest.hex),
    '--destructive-foreground': hexToHslTriplet(dest.onHex),
    '--ring': hexToHslTriplet(prim.hex),
    '--chart-1': hexToHslTriplet(c1),
    '--chart-2': hexToHslTriplet(c2),
    '--chart-3': hexToHslTriplet(c3),
    '--chart-4': hexToHslTriplet(c4),
    '--chart-5': hexToHslTriplet(c5),
    '--sidebar-background': hexToHslTriplet(sidebarBg),
    '--sidebar-foreground': hexToHslTriplet(sidebarFg),
    '--sidebar-primary': hexToHslTriplet(prim.hex),
    '--sidebar-primary-foreground': hexToHslTriplet(prim.onHex),
    '--sidebar-accent': hexToHslTriplet(acc.hex),
    '--sidebar-accent-foreground': hexToHslTriplet(acc.onHex),
    '--sidebar-border': hexToHslTriplet(border),
    '--sidebar-ring': hexToHslTriplet(prim.hex),
    '--accent-ink': hexToHslTriplet(accentInk),
    '--diff-easy': hexToHslTriplet(diffEasy),
    '--diff-medium': hexToHslTriplet(diffMed),
    '--diff-hard': hexToHslTriplet(diffHard),
    '--ag-bg-hex': bg,
    '--ag-surface-hex': resolved.surface || bg,
    '--ag-card-hex': card,
    '--ag-fg-hex': fg,
    '--ag-muted-hex': mutedFg,
    '--ag-primary-hex': prim.hex,
    '--ag-secondary-hex': sec.hex,
    '--ag-partner': hexToHslTriplet(sec.hex),
    '--ag-accent-hex': acc.hex,
    '--ag-accent-ink-hex': accentInk,
    '--ag-border-hex': border,
  };

  return { cssVars, bgHex: bg, cardHex: card, fgHex: fg, primaryHex: prim.hex, dark, resolved };
}

export function exportThemeJson(theme: AntiGemTheme, customThemes: readonly AntiGemTheme[] = []): string {
  const resolved = resolveThemeColors(theme, customThemes);
  const art = getThemeScenicArtId(theme);
  const out: Record<string, unknown> = {
    id: theme.id,
    name: theme.name,
    dark: theme.dark,
    about: theme.about,
    colors: Object.fromEntries(
      Object.entries(resolved).filter(([k]) => ALL_TOKEN_KEYS.has(k)),
    ),
  };
  if (art) out.wallpaper = `${WALLPAPER_ART_PREFIX}${art}`;
  if (typeof theme.wallpaperFade === 'number') out.wallpaper_fade = theme.wallpaperFade;
  return JSON.stringify(out, null, 2);
}

export function importThemeJson(raw: string): { theme?: AntiGemTheme; error?: string } {
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { error: 'Invalid JSON syntax.' };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { error: 'Theme JSON must be an object.' };
  }
  const rec = obj as Record<string, unknown>;
  const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 40) : '';
  if (!name) return { error: 'Theme JSON requires a "name" string.' };
  const dark = Boolean(rec.dark);
  const colorsIn = rec.colors && typeof rec.colors === 'object' && !Array.isArray(rec.colors)
    ? (rec.colors as Record<string, unknown>)
    : null;
  if (!colorsIn) return { error: 'Theme JSON requires a "colors" object.' };
  const colors: Record<string, string> = {};
  for (const [k, v] of Object.entries(colorsIn)) {
    const key = k.trim().toLowerCase();
    if (!ALL_TOKEN_KEYS.has(key)) continue;
    const hex = parseHex(v);
    if (hex) colors[key] = hex;
  }
  if (Object.keys(colors).length === 0) {
    return { error: 'No valid hex colors found in "colors".' };
  }
  const rawWp = typeof rec.wallpaper === 'string' ? rec.wallpaper.trim() : '';
  let wallpaper: string | undefined;
  if (rawWp.startsWith(WALLPAPER_ART_PREFIX) && SCENIC_SET.has(rawWp.slice(WALLPAPER_ART_PREFIX.length))) {
    wallpaper = rawWp;
  } else if (SCENIC_SET.has(rawWp)) {
    wallpaper = `${WALLPAPER_ART_PREFIX}${rawWp}`;
  }
  const fadeRaw = Number(rec.wallpaper_fade);
  const wallpaperFade = Number.isFinite(fadeRaw) ? Math.max(0, Math.min(0.95, fadeRaw)) : undefined;
  const base = typeof rec.base === 'string' && rec.base.trim() ? rec.base.trim() : undefined;
  const about = typeof rec.about === 'string' ? rec.about.trim().slice(0, 200) : '';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'theme';
  const id = `custom_${slug}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    theme: {
      id,
      name,
      dark,
      about: about || 'Custom imported theme',
      builtIn: false,
      base,
      colors,
      wallpaper,
      wallpaperFade,
      hasArt: !!wallpaper?.startsWith(WALLPAPER_ART_PREFIX),
    },
  };
}

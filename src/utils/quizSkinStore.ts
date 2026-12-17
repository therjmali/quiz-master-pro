/**
 * Compatibility & bridge layer over AntiGem's unified theme system (`utils/theme.ts`).
 * Keeps existing quiz-skin hooks & legacy callers working cleanly while powering
 * the full 44+ AntiGem Theme Gallery and auto-rotate on launch.
 */
import { useSyncExternalStore } from 'react';
import {
  ANTIGEM_EVENT,
  getActiveTheme,
  getAntiGemState,
  rotateThemeOnOpen,
  selectTheme,
  setThemeAutoRotate,
  useAntiGemTheme,
} from './theme';
import { getAllThemes, type AntiGemTheme } from './antigemThemes';

export const SKIN_KEY = 'qmp_quiz_skin_v2';
export const SKIN_AUTO_ROTATE_KEY = 'qmp_skin_auto_rotate_v1';
export const SKIN_EVENT = ANTIGEM_EVENT;

export type QuizSkinId = string;
export const DEFAULT_SKIN: QuizSkinId = 'antigem_light';

export interface SkinTone { primary: string; fg: string; card: string; glowA: string; glowB: string }

export interface QuizSkinDef {
  id: QuizSkinId;
  name: string;
  emoji: string;
  desc: string;
  serif?: boolean;
  light?: SkinTone;
  dark?: SkinTone;
}

function toSkinDef(t: AntiGemTheme): QuizSkinDef {
  return {
    id: t.id,
    name: t.name,
    emoji: t.hasArt ? '🖼️' : t.dark ? '🌙' : '☀️',
    desc: t.about,
  };
}

export const QUIZ_SKIN_DEFS: readonly QuizSkinDef[] = [];

export const VIBRANT_SKINS: readonly string[] = Object.freeze([
  'starry_night', 'nebula', 'ocean_dusk', 'firefly_forest', 'neon_skyline', 'deep_sea',
  'mountain_mist', 'sunny_sky', 'green_meadow', 'seaside', 'lavender_fields', 'autumn_leaves',
]);

export function isSkinId(v: unknown): v is QuizSkinId {
  if (typeof v !== 'string') return false;
  return getAllThemes(getAntiGemState().customThemes).some(t => t.id === v);
}

export function skinDef(id: unknown): QuizSkinDef {
  const s = getAntiGemState();
  const all = getAllThemes(s.customThemes);
  const found = all.find(t => t.id === id) ?? getActiveTheme(s);
  return toSkinDef(found);
}

export function normalizeSkin(v: unknown): QuizSkinId {
  if (typeof v === 'string' && isSkinId(v)) return v;
  return getActiveTheme().id;
}

export function skinVars(_id?: QuizSkinId): Record<string, string> {
  // CSS variables are applied globally onto <html> by AntiGem ThemeManager (`utils/theme.ts`).
  return {};
}

export function applySkinToDocument(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.removeAttribute?.('data-qskin');
  document.documentElement.classList?.remove?.('qs-serif');
}

export function getQuizSkin(): QuizSkinId {
  return getActiveTheme().id;
}

export function setQuizSkin(id: QuizSkinId): void {
  selectTheme(id);
}

export function getSkinAutoRotate(): boolean {
  return getAntiGemState().autoRotate;
}

export function setSkinAutoRotate(on: boolean): void {
  setThemeAutoRotate(on);
}

export function rotateSkinOnOpen(randomFn: () => number = Math.random, force = false): QuizSkinId {
  return rotateThemeOnOpen(randomFn, force);
}

function subscribe(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(ANTIGEM_EVENT, cb);
  return () => window.removeEventListener(ANTIGEM_EVENT, cb);
}

export function useQuizSkin(): QuizSkinId {
  const { activeTheme } = useAntiGemTheme();
  return activeTheme.id;
}

export function useSkinAutoRotate(): boolean {
  return useSyncExternalStore(subscribe, getSkinAutoRotate, () => false);
}

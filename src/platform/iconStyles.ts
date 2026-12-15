/**
 * The built-in icon styles. ONE source of truth: src/platform/iconStyles.json.
 * It also drives scripts/generate-icons.py (the artwork), scripts/android-icon-aliases.py (one launcher alias
 * per style) and the native style list (res/values/ic_launcher_styles.xml), so they can never drift apart.
 */
import data from './iconStyles.json';

export interface IconStyle { key: string; label: string }

export const DEFAULT_ICON_STYLE: string = data.default;
export const ICON_STYLES: IconStyle[] = data.styles.map(s => ({ key: s.key, label: s.label }));

export type IconArtSize = '192' | '512' | '180' | 'maskable-512';

export function isIconStyleKey(key: unknown): key is string {
  return typeof key === 'string' && ICON_STYLES.some(s => s.key === key);
}

export function iconStyleLabel(key: string): string {
  return ICON_STYLES.find(s => s.key === key)?.label ?? key;
}

/** Path of a style's artwork inside the app (public/icons/launcher). `base` is Vite's BASE_URL. */
export function iconStyleArt(key: string, size: IconArtSize, base = '/'): string {
  return `${base}icons/launcher/${key}-${size}.png`;
}

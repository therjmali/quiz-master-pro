import { memo, useMemo } from 'react';
import { Check, Download, Mountain, Paintbrush, Pencil, Star, Trash2 } from 'lucide-react';
import {
  DARK_DEFAULT_ID,
  LIGHT_DEFAULT_ID,
  getThemeScenicArtId,
  resolveThemeColors,
  type AntiGemTheme,
} from '../../utils/antigemThemes';
import { renderScenicCardDataUrl } from '../../utils/scenicArt';

interface ThemeCardProps {
  theme: AntiGemTheme;
  selected: boolean;
  customThemes?: readonly AntiGemTheme[];
  onSelect: () => void;
  onEdit?: () => void;
  onExport?: () => void;
  onDelete?: () => void;
  compact?: boolean;
}

/**
 * Miniature AntiGem live preview card:
 * - Scenic artwork thumbnail (when the theme defines `art:...`) or solid theme canvas
 * - Mini response card with text bars + primary CTA pill
 * - Code pill with syntax bar & 4 semantic dots
 * - Star (recommended default), Landscape (scenic art), or Brush (custom) badge
 * - Non-nested sibling actions for custom themes (a11y compliant)
 */
const ThemeCard = memo(function ThemeCard({
  theme,
  selected,
  customThemes = [],
  onSelect,
  onEdit,
  onExport,
  onDelete,
  compact = false,
}: ThemeCardProps) {
  const c = useMemo(() => resolveThemeColors(theme, customThemes), [theme, customThemes]);
  const artId = getThemeScenicArtId(theme);
  const recommended = theme.id === LIGHT_DEFAULT_ID || theme.id === DARK_DEFAULT_ID;

  const scenicUrl = useMemo(() => {
    if (!artId) return '';
    return renderScenicCardDataUrl(artId, c.background, 320, 168);
  }, [artId, c.background]);

  const cardBg = c.card;
  const fg = c.on_background;
  const muted = c.on_surface_variant;
  const primary = c.primary;
  const userBubble = c.user_bubble || c.primary_container;
  const codeBg = c.code_bg || c.surface_variant;
  const outline = c.border || c.outline;
  const isCustom = !theme.builtIn;

  return (
    <div
      className={`group relative flex flex-col overflow-hidden rounded-2xl transition-all duration-150 ${
        compact ? 'w-[148px] shrink-0' : 'w-full'
      } ${selected ? 'ring-2 ring-primary shadow-md' : 'border border-border hover:border-primary/45'}`}
      style={{ backgroundColor: c.surface_container || c.card }}
      data-testid={`theme-card-${theme.id}`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`${theme.name} (${theme.dark ? 'Dark' : 'Light'} theme)${artId ? ' with scenic wallpaper' : ''}${selected ? ', selected' : ''}`}
        className="flex flex-col w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        {/* Top preview canvas */}
        <div
          className={`relative w-full overflow-hidden ${compact ? 'h-[68px]' : 'h-[82px]'}`}
          style={{ backgroundColor: c.background }}
        >
          {scenicUrl && (
            <img
              src={scenicUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
              loading="lazy"
            />
          )}

          {/* Top-right user bubble hint */}
          <div
            className="absolute top-2 right-2 w-7 h-3 rounded-full pointer-events-none"
            style={{ backgroundColor: userBubble, opacity: 0.9 }}
            aria-hidden="true"
          />

          {/* Mini content card */}
          <div
            className="relative z-10 mt-2 ml-2 mr-10 rounded-lg px-2 py-1.5 shadow-sm"
            style={{
              backgroundColor: cardBg,
              border: `1px solid ${outline}55`,
            }}
          >
            <div className="h-[3.5px] w-4/5 rounded-full" style={{ backgroundColor: fg, opacity: 0.85 }} />
            <div className="h-[3px] w-3/5 rounded-full mt-1" style={{ backgroundColor: muted, opacity: 0.65 }} />
            <div className="h-[6px] w-6 rounded-full mt-1.5" style={{ backgroundColor: primary }} />
          </div>

          {/* Code strip + semantic dots */}
          <div className="relative z-10 flex items-center justify-between px-2 mt-1.5">
            <div className="flex items-center gap-1.5">
              <div
                className="flex items-center gap-1 rounded-md px-1.5 py-0.5"
                style={{
                  backgroundColor: codeBg,
                  border: `1px solid ${outline}66`,
                }}
              >
                <span className="h-[2.5px] w-2 rounded-full" style={{ backgroundColor: primary }} />
                <span className="h-[2.5px] w-2.5 rounded-full" style={{ backgroundColor: c.secondary }} />
                <span className="h-[2.5px] w-1.5 rounded-full" style={{ backgroundColor: fg, opacity: 0.7 }} />
              </div>
              <div className="flex items-center gap-0.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.success }} />
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.warning }} />
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.danger }} />
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.info }} />
              </div>
            </div>
          </div>

          {/* Top-right kind badge: Recommended / Scenic / Custom */}
          {(recommended || artId || isCustom) && (
            <span
              className="absolute top-1.5 right-1.5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full shadow-sm"
              style={{
                backgroundColor: recommended ? `${primary}28` : `${cardBg}D8`,
                color: recommended ? primary : fg,
                border: `1px solid ${outline}44`,
              }}
              aria-hidden="true"
            >
              {isCustom ? (
                <Paintbrush className="h-2.5 w-2.5" />
              ) : artId ? (
                <Mountain className="h-2.5 w-2.5" />
              ) : (
                <Star className="h-2.5 w-2.5 fill-current" />
              )}
            </span>
          )}

          {/* Selected checkmark */}
          {selected && (
            <span
              className="absolute bottom-1.5 right-1.5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full shadow-md"
              style={{ backgroundColor: primary, color: c.on_primary }}
              aria-hidden="true"
            >
              <Check className="h-3 w-3 stroke-[3]" />
            </span>
          )}
        </div>

        {/* Footer title band */}
        <div
          className="flex items-center justify-between gap-1 px-2.5 py-2"
          style={{
            backgroundColor: theme.dark ? '#1E212B' : '#313744',
            color: '#F8FAFC',
          }}
        >
          <span className="truncate text-[11.5px] font-bold leading-tight">{theme.name}</span>
          {artId && !compact && (
            <span className="shrink-0 text-[10px] font-semibold opacity-70">Scenic</span>
          )}
        </div>
      </button>

      {/* Sibling action bar for custom themes (never nested inside card button) */}
      {isCustom && (onEdit || onExport || onDelete) && !compact && (
        <div className="flex items-center justify-end gap-1 px-2 py-1 border-t border-border/60 bg-card/90">
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${theme.name}`}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-foreground/75 hover:bg-foreground/10"
            >
              <Pencil className="h-3 w-3" /> Edit
            </button>
          )}
          {onExport && (
            <button
              type="button"
              onClick={onExport}
              aria-label={`Export ${theme.name} JSON`}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-foreground/75 hover:bg-foreground/10"
            >
              <Download className="h-3 w-3" /> JSON
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Delete ${theme.name}`}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="h-3 w-3" /> Delete
            </button>
          )}
        </div>
      )}
    </div>
  );
});

export default ThemeCard;

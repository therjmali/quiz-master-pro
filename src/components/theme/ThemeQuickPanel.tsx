import { useMemo } from 'react';
import { MonitorSmartphone, Moon, Palette, Shuffle, Sparkles, Sun } from 'lucide-react';
import { toast } from 'sonner';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import { getAllThemes, getThemeScenicArtId } from '../../utils/antigemThemes';
import {
  rotateThemeOnOpen,
  selectTheme,
  setAutoRotateScope,
  setColorMode,
  setThemeAutoRotate,
  setWallpaperMode,
  useAntiGemTheme,
  type AutoRotateScope,
  type ColorMode,
  type WallpaperMode,
} from '../../utils/theme';
import ThemeCard from './ThemeCard';

export interface ThemeQuickPanelProps {
  open: boolean;
  onClose: () => void;
  onOpenAllThemes?: () => void;
  testId?: string;
}

/**
 * Floating AntiGem ThemeQuickPanel (`<Overlay kind="sheet">`) for instant
 * Mode, Wallpaper, and horizontal live-card theme switching anywhere in the app.
 */
export default function ThemeQuickPanel({
  open,
  onClose,
  onOpenAllThemes,
  testId = 'popup-theme',
}: ThemeQuickPanelProps) {
  const {
    mode,
    lightId,
    darkId,
    wallpaperMode,
    autoRotate,
    autoRotateScope,
    customThemes,
    activeTheme,
    effectiveDark,
  } = useAntiGemTheme();

  const sideThemes = useMemo(() => {
    const all = getAllThemes(customThemes).filter(t => t.dark === effectiveDark);
    const activeIdx = all.findIndex(t => t.id === activeTheme.id);
    if (activeIdx <= 0) return all;
    return [all[activeIdx], ...all.slice(0, activeIdx), ...all.slice(activeIdx + 1)];
  }, [customThemes, effectiveDark, activeTheme.id]);

  const shuffle = () => {
    if (autoRotate && autoRotateScope === 'all') {
      const pickedId = rotateThemeOnOpen(Math.random, true);
      const pickedTheme = getAllThemes(customThemes).find(t => t.id === pickedId);
      if (pickedTheme) toast.success(`Switched to ${pickedTheme.name}`);
      return;
    }
    const pool = sideThemes.filter(t => t.id !== activeTheme.id);
    if (pool.length === 0) return;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    selectTheme(picked, { switchMode: false });
    toast.success(`Switched to ${picked.name}`);
  };

  return (
    <Overlay
      open={open}
      onClose={onClose}
      kind="sheet"
      layer="sheet"
      className="max-w-lg"
      labelledBy="quick-theme-title"
      hideClose
    >
      <OverlayHeader
        title="Theme & Wallpaper"
        subtitle={`${activeTheme.name} · ${effectiveDark ? 'Dark' : 'Light'}`}
        icon={<Palette className="h-4 w-4" />}
        onClose={onClose}
        titleId="quick-theme-title"
      />
      <OverlayBody>
        <div data-testid={testId} className="space-y-4">
          {/* Mode selector */}
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Color Mode">
            {([
              { id: 'system' as ColorMode, label: 'Auto', icon: MonitorSmartphone },
              { id: 'light' as ColorMode, label: 'Light', icon: Sun },
              { id: 'dark' as ColorMode, label: 'Dark', icon: Moon },
            ]).map(m => {
              const active = mode === m.id;
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setColorMode(m.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2 text-xs font-bold border transition-all ${
                    active
                      ? 'border-2 border-primary bg-primary/12 text-foreground shadow-sm'
                      : 'border-border bg-card/70 text-foreground/65 hover:text-foreground'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-primary' : ''}`} />
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* Wallpaper quick pills */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-black uppercase tracking-[0.12em] text-foreground/50">Wallpaper</span>
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Quick Wallpaper Mode">
              {([
                { id: 'theme' as WallpaperMode, label: getThemeScenicArtId(activeTheme) ? 'Scenic' : "Theme's" },
                { id: 'none' as WallpaperMode, label: 'Off' },
                { id: 'picture' as WallpaperMode, label: 'My photo' },
              ]).map(wp => (
                <button
                  key={wp.id}
                  type="button"
                  role="radio"
                  aria-checked={wallpaperMode === wp.id}
                  onClick={() => setWallpaperMode(wp.id)}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold border transition-all ${
                    wallpaperMode === wp.id
                      ? 'border-primary bg-primary/12 text-foreground'
                      : 'border-border bg-card/60 text-foreground/60'
                  }`}
                >
                  {wp.label}
                </button>
              ))}
            </div>
          </div>

          {/* Auto-rotate on fresh launch (never swaps while resuming from background) */}
          <div className="rounded-xl border border-border bg-card/70 px-3 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-black text-foreground">Change theme on every fresh launch</p>
                <p className="text-[10px] text-foreground/55">
                  {autoRotate
                    ? autoRotateScope === 'all'
                      ? 'Switches Light & Dark worlds on fresh open (locked in background)'
                      : autoRotateScope === 'light'
                        ? 'Locked to Light themes (changes on fresh launch)'
                        : autoRotateScope === 'dark'
                          ? 'Locked to Dark themes (changes on fresh launch)'
                          : 'Matching OS Light / Dark mode on fresh launch'
                    : 'Fixed theme until you change it'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoRotate}
                onClick={() => setThemeAutoRotate(!autoRotate)}
                className={`qmp-pill-btn relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  autoRotate ? 'border-primary bg-primary' : 'border-border bg-foreground/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    autoRotate ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            {autoRotate && (
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Auto-rotate theme range">
                {([
                  { id: 'all' as AutoRotateScope, label: 'All (Light & Dark)' },
                  { id: 'light' as AutoRotateScope, label: 'Light only' },
                  { id: 'dark' as AutoRotateScope, label: 'Dark only' },
                  { id: 'side' as AutoRotateScope, label: 'Follow OS' },
                ]).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={autoRotateScope === opt.id}
                    onClick={() => setAutoRotateScope(opt.id)}
                    className={`qmp-pill-btn rounded-full px-2.5 py-1 text-[10px] font-bold border transition-all ${
                      autoRotateScope === opt.id
                        ? 'border-primary bg-primary/14 text-foreground'
                        : 'border-border bg-background/60 text-foreground/60 hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Horizontal scrollable live ThemeCard strip */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black text-foreground">
                {effectiveDark ? `Dark themes (${sideThemes.length})` : `Light themes (${sideThemes.length})`}
              </p>
              <button
                type="button"
                onClick={shuffle}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
              >
                <Shuffle className="h-3 w-3" /> Shuffle
              </button>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1.5 snap-x">
              {sideThemes.map(t => (
                <div key={t.id} className="snap-start">
                  <ThemeCard
                    theme={t}
                    selected={(effectiveDark ? darkId : lightId) === t.id}
                    customThemes={customThemes}
                    onSelect={() => {
                      selectTheme(t, { switchMode: false });
                      toast.success(`Applied ${t.name}`);
                    }}
                    compact
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </OverlayBody>
      <OverlayFooter>
        <div className="flex items-center gap-2 w-full">
          {onOpenAllThemes && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAllThemes();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-3 text-xs font-black text-foreground hover:border-primary/50"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" /> All 44+ &amp; Studio
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            data-testid={testId === 'skin-sheet' ? 'skin-done' : `${testId}-done`}
            className="flex-1 rounded-xl bg-primary px-4 py-3 text-xs font-black text-primary-foreground transition-all active:scale-[0.98]"
          >
            Done
          </button>
        </div>
      </OverlayFooter>
    </Overlay>
  );
}

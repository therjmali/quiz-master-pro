import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Copy,
  Download,
  FileUp,
  Image as ImageIcon,
  MonitorSmartphone,
  Moon,
  Mountain,
  Paintbrush,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ANTIGEM_BUILT_IN_THEMES,
  SCENIC_ART_LIST,
  WALLPAPER_ART_PREFIX,
  checkThemeReadability,
  exportThemeJson,
  getAllThemes,
  getThemeScenicArtId,
  resolveThemeColors,
  type AntiGemTheme,
} from '../../utils/antigemThemes';
import {
  deleteCustomTheme,
  importCustomThemeFromJson,
  rotateThemeOnOpen,
  saveCustomTheme,
  selectTheme,
  setAutoRotateScope,
  setColorMode,
  setThemeAutoRotate,
  setWallpaperFade,
  setWallpaperMode,
  setWallpaperMotion,
  setWallpaperSoften,
  useAntiGemTheme,
  type AutoRotateScope,
  type ColorMode,
  type WallpaperMode,
} from '../../utils/theme';
import {
  clearUserWallpaper,
  computeMinFade,
  getCachedUserWallpaper,
  loadUserWallpaper,
  saveUserWallpaperFile,
  subscribeUserWallpaper,
  type StoredWallpaperPicture,
} from '../../utils/wallpaperStore';
import { Toggle } from '../profile/settings/controls';
import ThemeCard from './ThemeCard';

type GalleryFilter = 'all' | 'scenic' | 'custom';

interface DraftTheme {
  id: string;
  name: string;
  about: string;
  dark: boolean;
  background: string;
  card: string;
  on_background: string;
  primary: string;
  secondary: string;
  code_bg: string;
  scenicId: string;
}

function draftFromTheme(t: AntiGemTheme, customThemes: readonly AntiGemTheme[]): DraftTheme {
  const r = resolveThemeColors(t, customThemes);
  return {
    id: t.builtIn ? '' : t.id,
    name: t.builtIn ? `${t.name} Remix` : t.name,
    about: t.about || 'Custom AntiGem theme',
    dark: t.dark,
    background: r.background,
    card: r.card,
    on_background: r.on_background,
    primary: r.primary,
    secondary: r.secondary,
    code_bg: r.code_bg,
    scenicId: getThemeScenicArtId(t) || '',
  };
}

function buildThemeFromDraft(d: DraftTheme): AntiGemTheme {
  return {
    id: d.id,
    name: d.name.trim() || 'My Theme',
    dark: d.dark,
    about: d.about.trim() || 'Custom theme',
    builtIn: false,
    colors: {
      background: d.background,
      surface: d.background,
      card: d.card,
      on_background: d.on_background,
      primary: d.primary,
      secondary: d.secondary,
      code_bg: d.code_bg,
    },
    wallpaper: d.scenicId ? `${WALLPAPER_ART_PREFIX}${d.scenicId}` : undefined,
    hasArt: Boolean(d.scenicId),
  };
}

export interface ThemeGalleryProps {
  compactWallpaper?: boolean;
  onThemePicked?: () => void;
}

/**
 * Full AntiGem Theme Gallery, Wallpaper Studio, and Custom Theme JSON Creator.
 * Faithful to AntiGem's ThemeGallery.kt + ChatWallpaperCard.kt while tuned for RJ QUIZ.
 */
export default function ThemeGallery({ compactWallpaper = false, onThemePicked }: ThemeGalleryProps) {
  const state = useAntiGemTheme();
  const {
    mode,
    lightId,
    darkId,
    wallpaperMode,
    wallpaperFade,
    wallpaperSoften,
    wallpaperMotion,
    autoRotate,
    autoRotateScope,
    customThemes,
    activeTheme,
    effectiveDark,
  } = state;

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [userPic, setUserPic] = useState<StoredWallpaperPicture | null>(() => getCachedUserWallpaper());
  const [studioOpen, setStudioOpen] = useState(false);
  const [jsonBoxOpen, setJsonBoxOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [draft, setDraft] = useState<DraftTheme>(() => draftFromTheme(activeTheme, customThemes));

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let alive = true;
    void loadUserWallpaper().then(pic => {
      if (alive) setUserPic(pic);
    });
    const unsub = subscribeUserWallpaper(() => {
      if (alive) setUserPic(getCachedUserWallpaper());
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const allThemes = useMemo(() => getAllThemes(customThemes), [customThemes]);
  const needle = query.trim().toLowerCase();

  const matchesFilter = (t: AntiGemTheme) => {
    if (filter === 'scenic' && !getThemeScenicArtId(t)) return false;
    if (filter === 'custom' && t.builtIn) return false;
    if (!needle) return true;
    return (
      t.name.toLowerCase().includes(needle) ||
      t.about.toLowerCase().includes(needle) ||
      t.id.toLowerCase().includes(needle)
    );
  };

  const lightThemes = useMemo(
    () => allThemes.filter(t => !t.dark && matchesFilter(t)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allThemes, filter, needle],
  );
  const darkThemes = useMemo(
    () => allThemes.filter(t => t.dark && matchesFilter(t)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allThemes, filter, needle],
  );

  const activeColors = useMemo(() => resolveThemeColors(activeTheme, customThemes), [activeTheme, customThemes]);
  const activeScenic = getThemeScenicArtId(activeTheme);
  const scenicCount = useMemo(() => allThemes.filter(t => !!getThemeScenicArtId(t)).length, [allThemes]);

  const minSafeFade = useMemo(
    () => computeMinFade(userPic?.averageHex, activeColors.background, activeColors.on_background, 7, wallpaperSoften),
    [userPic?.averageHex, activeColors.background, activeColors.on_background, wallpaperSoften],
  );
  const effectiveFade = Math.max(wallpaperFade, minSafeFade);

  const draftPreviewTheme = useMemo(() => buildThemeFromDraft(draft), [draft]);
  const draftCheck = useMemo(
    () => checkThemeReadability(resolveThemeColors(draftPreviewTheme, customThemes)),
    [draftPreviewTheme, customThemes],
  );

  const handleSelectTheme = (t: AntiGemTheme) => {
    const res = selectTheme(t, { switchMode: true });
    if (res.switchedMode) {
      toast.success(`Switched to ${res.switchedMode === 'dark' ? 'Dark' : 'Light'} mode · ${t.name}`);
    } else {
      toast.success(`Applied ${t.name}`);
    }
    onThemePicked?.();
  };

  const handleUploadPicture = async (file?: File | null) => {
    if (!file) return;
    const res = await saveUserWallpaperFile(file);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setWallpaperMode('picture');
    toast.success('Wallpaper photo updated');
  };

  const handleExportTheme = async (t: AntiGemTheme) => {
    const json = exportThemeJson(t, customThemes);
    try {
      await navigator.clipboard?.writeText(json);
      toast.success(`Copied ${t.name} JSON to clipboard`);
    } catch {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${t.id}.antigem-theme.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${t.name} JSON`);
    }
  };

  const handleImportJson = () => {
    if (!jsonInput.trim()) {
      toast.error('Paste AntiGem theme JSON first.');
      return;
    }
    const res = importCustomThemeFromJson(jsonInput, true);
    if (!res.theme) {
      toast.error(res.error || 'Could not import theme.');
      return;
    }
    setJsonInput('');
    setJsonBoxOpen(false);
    toast.success(`Imported & applied "${res.theme.name}"`);
    onThemePicked?.();
  };

  const handleSaveDraft = () => {
    if (!draft.name.trim()) {
      toast.error('Give your theme a name first.');
      return;
    }
    const built = buildThemeFromDraft(draft);
    const saved = saveCustomTheme(built, true);
    setStudioOpen(false);
    toast.success(`Saved & applied "${saved.name}"`);
    onThemePicked?.();
  };

  return (
    <div className="space-y-4" data-testid="antigem-theme-gallery">
      {/* ── Color Mode (Auto / Light / Dark) ── */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[11px] font-black uppercase tracking-[0.12em] text-foreground/50">Color Theme</p>
          <span className="text-[11px] font-bold text-primary truncate max-w-[60%]">
            Active: {activeTheme.name} ({effectiveDark ? 'Dark' : 'Light'})
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Color Theme Mode">
          {([
            { id: 'system' as ColorMode, label: 'Auto (System)', icon: MonitorSmartphone },
            { id: 'light' as ColorMode, label: 'Light', icon: Sun },
            { id: 'dark' as ColorMode, label: 'Dark', icon: Moon },
          ]).map(item => {
            const active = mode === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`theme-mode-${item.id}`}
                onClick={() => setColorMode(item.id)}
                className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 px-2 border transition-all ${
                  active
                    ? 'border-2 border-primary bg-primary/10 text-foreground shadow-sm'
                    : 'border-border bg-card/70 text-foreground/70 hover:text-foreground hover:border-primary/40'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-primary' : 'text-foreground/55'}`} />
                <span className="text-[11px] font-bold leading-tight text-center">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Wallpaper Card (matching AntiGem's ChatWallpaperCard.kt) ── */}
      <div className="rounded-2xl border border-border bg-card/85 p-3.5 space-y-3" data-testid="wallpaper-studio-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-black text-foreground leading-tight">App Wallpaper</p>
            <p className="text-[11px] text-foreground/55 mt-0.5 leading-snug">
              Behind screens and cards. Text automatically stays readable on any picture.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-black text-primary uppercase">
            {wallpaperMode === 'theme' ? (activeScenic ? 'Scenic' : 'Solid') : wallpaperMode === 'picture' ? 'Photo' : 'Off'}
          </span>
        </div>

        {/* 3 Mode Pills */}
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Wallpaper Mode">
          {([
            { id: 'theme' as WallpaperMode, label: "Theme's", icon: Mountain },
            { id: 'none' as WallpaperMode, label: 'None', icon: Ban },
            { id: 'picture' as WallpaperMode, label: 'My picture', icon: ImageIcon },
          ]).map(opt => {
            const active = wallpaperMode === opt.id;
            const Icon = opt.icon;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`wallpaper-mode-${opt.id}`}
                onClick={() => setWallpaperMode(opt.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border transition-all ${
                  active
                    ? 'border-primary bg-primary/12 text-foreground shadow-sm'
                    : 'border-border bg-background/50 text-foreground/65 hover:text-foreground'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-primary' : ''}`} />
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Mode details */}
        {wallpaperMode === 'theme' && (
          activeScenic ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-foreground/[0.04] px-3 py-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground truncate">
                  {SCENIC_ART_LIST.find(a => a.id === activeScenic)?.name || activeTheme.name}
                </p>
                <p className="text-[10.5px] text-foreground/50">
                  Interactive motion · Auto-pauses while scrolling or in Smooth mode
                </p>
              </div>
              <Toggle
                checked={wallpaperMotion}
                onChange={setWallpaperMotion}
                label="Interactive scenic motion"
              />
            </div>
          ) : (
            <p className="text-[11px] text-foreground/55 leading-relaxed">
              <strong>{activeTheme.name}</strong> has no wallpaper of its own: themes with one show a mountain badge on their card.
            </p>
          )
        )}

        {wallpaperMode === 'none' && (
          <p className="text-[11px] text-foreground/55">Solid theme colors only.</p>
        )}

        {wallpaperMode === 'picture' && (
          <div className="space-y-3 rounded-xl bg-foreground/[0.04] p-3">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => {
                void handleUploadPicture(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <div className="flex items-center gap-2.5 flex-wrap">
              {userPic?.dataUrl && (
                <img
                  src={userPic.dataUrl}
                  alt="Selected custom wallpaper"
                  className="h-12 w-16 rounded-lg object-cover border border-border shrink-0"
                />
              )}
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-black text-primary-foreground shadow-sm active:scale-[0.98]"
              >
                <Upload className="h-3.5 w-3.5" />
                {userPic ? 'Change picture' : 'Choose picture'}
              </button>
              {userPic && (
                <button
                  type="button"
                  onClick={() => void clearUserWallpaper().then(() => toast.success('Picture removed'))}
                  className="inline-flex items-center gap-1 rounded-xl border border-border px-2.5 py-2 text-xs font-bold text-foreground/70 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              )}
            </div>

            {userPic ? (
              <>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-foreground/80">Fade for readability</span>
                    <span className="text-primary tabular-nums">{Math.round(effectiveFade * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={minSafeFade}
                    max={0.95}
                    step={0.05}
                    value={effectiveFade}
                    onChange={e => setWallpaperFade(Number(e.target.value))}
                    aria-label="Wallpaper fade"
                    className="w-full accent-primary cursor-pointer"
                  />
                  {minSafeFade > 0.05 && (
                    <p className="text-[10px] text-foreground/50">
                      Minimum {Math.round(minSafeFade * 100)}% fade locked to preserve 7:1 contrast against this photo.
                    </p>
                  )}
                </div>

                {!compactWallpaper && (
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div>
                      <p className="text-xs font-bold text-foreground">Soften picture</p>
                      <p className="text-[10.5px] text-foreground/50">Blurs busy photo details behind quiz cards</p>
                    </div>
                    <Toggle checked={wallpaperSoften} onChange={setWallpaperSoften} label="Soften wallpaper picture" />
                  </div>
                )}
              </>
            ) : (
              <p className="text-[11px] text-foreground/55">
                Pick any image from your phone — processed privately offline &amp; saved on device.
              </p>
            )}
          </div>
        )}
      </div>

      {/* ── Search & Filter Bar ── */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-foreground/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={`Search all ${allThemes.length} themes by name or style...`}
            aria-label="Search themes"
            className="w-full rounded-xl border border-border bg-card/85 pl-9 pr-8 py-2 text-xs font-semibold text-foreground placeholder:text-foreground/40 focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear theme search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground/45 hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            { id: 'all' as GalleryFilter, label: `All (${allThemes.length})` },
            { id: 'scenic' as GalleryFilter, label: `Scenic (${scenicCount})` },
            { id: 'custom' as GalleryFilter, label: `Custom (${customThemes.length})` },
          ]).map(chip => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold border transition-all ${
                filter === chip.id
                  ? 'border-primary bg-primary/12 text-foreground'
                  : 'border-border bg-card/60 text-foreground/60 hover:text-foreground'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Theme & Skin Galleries ── */}
      <div id="setting-quizSkin" data-setting-id="quizSkin" className="space-y-4 scroll-mt-24">
        {/* ── Light Theme Gallery ── */}
        {lightThemes.length > 0 && (
        <div className="space-y-2">
          <div>
            <p className="text-xs font-black text-foreground">Light theme</p>
            <p className="text-[11px] text-foreground/50">Used in Light mode, and by Auto when the system is light.</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {lightThemes.map(t => (
              <ThemeCard
                key={t.id}
                theme={t}
                selected={lightId === t.id}
                customThemes={customThemes}
                onSelect={() => handleSelectTheme(t)}
                onEdit={!t.builtIn ? () => { setDraft(draftFromTheme(t, customThemes)); setStudioOpen(true); } : undefined}
                onExport={!t.builtIn ? () => void handleExportTheme(t) : undefined}
                onDelete={!t.builtIn ? () => { deleteCustomTheme(t.id); toast.success(`Deleted ${t.name}`); } : undefined}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Dark Theme Gallery ── */}
      {darkThemes.length > 0 && (
        <div className="space-y-2 pt-1">
          <div>
            <p className="text-xs font-black text-foreground">Dark theme</p>
            <p className="text-[11px] text-foreground/50">Used in Dark mode, and by Auto when the system is dark.</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {darkThemes.map(t => (
              <ThemeCard
                key={t.id}
                theme={t}
                selected={darkId === t.id}
                customThemes={customThemes}
                onSelect={() => handleSelectTheme(t)}
                onEdit={!t.builtIn ? () => { setDraft(draftFromTheme(t, customThemes)); setStudioOpen(true); } : undefined}
                onExport={!t.builtIn ? () => void handleExportTheme(t) : undefined}
                onDelete={!t.builtIn ? () => { deleteCustomTheme(t.id); toast.success(`Deleted ${t.name}`); } : undefined}
              />
            ))}
          </div>
        </div>
      )}

      {lightThemes.length === 0 && darkThemes.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border p-5 text-center space-y-1.5">
          <p className="text-xs font-bold text-foreground/70">No matching themes found</p>
          <p className="text-[11px] text-foreground/45">
            {filter === 'custom'
              ? 'Create your own custom theme or import an AntiGem JSON file below.'
              : 'Try clearing your search or switching back to All.'}
          </p>
        </div>
      )}
      </div>

      {/* ── Auto-Rotate on Launch & App Reopen ── */}
      <div id="setting-skinAutoRotate" data-setting-id="skinAutoRotate" className="rounded-2xl border border-border bg-card/80 px-3.5 py-2.5 space-y-2.5 scroll-mt-24">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-black text-foreground flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              Complete change on every open
            </p>
            <p className="text-[11px] text-foreground/55 mt-0.5">
              {autoRotate
                ? autoRotateScope === 'all'
                  ? 'Switches across all 44+ Light & Dark themes on every fresh launch (stays locked while in background)'
                  : autoRotateScope === 'light'
                    ? 'Rotates across Light themes on every fresh launch (stays locked in background)'
                    : autoRotateScope === 'dark'
                      ? 'Rotates across Dark themes on every fresh launch (stays locked in background)'
                      : 'Rotates within your OS Light/Dark mode on every fresh launch'
                : 'Keeps the same theme until you pick another'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                rotateThemeOnOpen(Math.random, true);
                toast.success('Switched to a fresh theme');
              }}
              className="qmp-pill-btn inline-flex items-center gap-1 rounded-xl border border-border bg-background/70 px-2.5 py-1.5 text-[11px] font-bold text-primary hover:border-primary/40 active:scale-95 transition-all"
              title="Switch to a random theme right now"
            >
              <Shuffle className="h-3 w-3" /> Change
            </button>
            <Toggle
              checked={autoRotate}
              onChange={v => {
                setThemeAutoRotate(v);
                toast.success(v ? 'Fresh theme enabled on every new app launch' : 'Auto-rotate disabled');
              }}
              label="Complete change on every open"
            />
          </div>
        </div>
        {autoRotate && (
          <div className="flex flex-wrap gap-1.5 pt-0.5" role="radiogroup" aria-label="Auto-rotate theme range">
            {([
              { id: 'all' as AutoRotateScope, label: 'All (Light & Dark)' },
              { id: 'light' as AutoRotateScope, label: 'Light only' },
              { id: 'dark' as AutoRotateScope, label: 'Dark only' },
              { id: 'side' as AutoRotateScope, label: 'Match OS' },
            ]).map(opt => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={autoRotateScope === opt.id}
                onClick={() => {
                  setAutoRotateScope(opt.id);
                  toast.success(`Rotation set to ${opt.label}`);
                }}
                className={`qmp-pill-btn rounded-full px-2.5 py-1 text-[10.5px] font-bold border transition-all ${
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

      {/* ── Custom Theme Studio & AntiGem JSON Import/Export ── */}
      <div className="rounded-2xl border border-border bg-card/85 p-3.5 space-y-3" data-testid="custom-theme-studio">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="text-xs font-black text-foreground flex items-center gap-1.5">
              <Paintbrush className="h-3.5 w-3.5 text-primary" />
              Custom Theme Studio &amp; JSON
            </p>
            <p className="text-[10.5px] text-foreground/50 mt-0.5">
              Build your own AntiGem-compatible theme with contrast checking, or import/share JSON.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(draftFromTheme(activeTheme, customThemes));
              setStudioOpen(o => !o);
              setJsonBoxOpen(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-black text-primary-foreground shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            {studioOpen ? 'Hide Studio' : 'Create / Remix Theme'}
          </button>

          <button
            type="button"
            onClick={() => {
              setJsonBoxOpen(o => !o);
              setStudioOpen(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background/60 px-3 py-1.5 text-xs font-bold text-foreground"
          >
            <FileUp className="h-3.5 w-3.5 text-primary" />
            Import JSON
          </button>

          <button
            type="button"
            onClick={() => void handleExportTheme(activeTheme)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background/60 px-3 py-1.5 text-xs font-bold text-foreground"
          >
            <Copy className="h-3.5 w-3.5 text-primary" />
            Export Current
          </button>
        </div>

        {jsonBoxOpen && (
          <div className="space-y-2.5 rounded-xl bg-foreground/[0.04] p-3 border border-border/60">
            <input
              ref={jsonFileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const txt = await file.text();
                setJsonInput(txt);
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-foreground/75">Paste AntiGem theme JSON</span>
              <button
                type="button"
                onClick={() => jsonFileInputRef.current?.click()}
                className="text-[11px] font-bold text-primary hover:underline inline-flex items-center gap-1"
              >
                <Download className="h-3 w-3" /> Load .json file
              </button>
            </div>
            <textarea
              value={jsonInput}
              onChange={e => setJsonInput(e.target.value)}
              rows={5}
              placeholder='{"name":"Neon Cyber","dark":true,"wallpaper":"art:neon_skyline","colors":{"background":"#0A0E17","primary":"#FF2A85"}}'
              className="w-full rounded-xl border border-border bg-background p-2.5 text-[11px] font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setJsonBoxOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-bold text-foreground/60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportJson}
                className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground"
              >
                Import &amp; Apply
              </button>
            </div>
          </div>
        )}

        {studioOpen && (
          <div className="space-y-3 rounded-xl bg-foreground/[0.04] p-3 border border-border/60">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-bold text-foreground/60 mb-1">Theme Name</label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.name}
                  onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-foreground/60 mb-1">Base Mode</label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDraft(d => ({ ...d, dark: false }))}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-bold border ${!draft.dark ? 'border-primary bg-primary/12 text-foreground' : 'border-border text-foreground/60'}`}
                  >
                    ☀️ Light
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft(d => ({ ...d, dark: true }))}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-bold border ${draft.dark ? 'border-primary bg-primary/12 text-foreground' : 'border-border text-foreground/60'}`}
                  >
                    🌙 Dark
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {([
                { key: 'background', label: 'Background' },
                { key: 'card', label: 'Card' },
                { key: 'on_background', label: 'Text' },
                { key: 'primary', label: 'Accent' },
                { key: 'secondary', label: 'Secondary' },
                { key: 'code_bg', label: 'Code / Pill' },
              ] as const).map(item => (
                <label
                  key={item.key}
                  className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5 cursor-pointer"
                >
                  <input
                    type="color"
                    value={draft[item.key]}
                    onChange={e => setDraft(d => ({ ...d, [item.key]: e.target.value.toUpperCase() }))}
                    className="h-5 w-6 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-[10px] font-bold text-foreground/75 truncate">{item.label}</span>
                    <span className="block text-[10px] font-mono text-foreground/45 truncate">{draft[item.key]}</span>
                  </span>
                </label>
              ))}
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-foreground/60 mb-1">Scenic Wallpaper (Optional)</label>
              <select
                value={draft.scenicId}
                onChange={e => setDraft(d => ({ ...d, scenicId: e.target.value }))}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-foreground"
              >
                <option value="">None (Solid theme palette)</option>
                {SCENIC_ART_LIST.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.dark ? 'Dark' : 'Light'})
                  </option>
                ))}
              </select>
            </div>

            {/* Live card preview + readability audit */}
            <div className="flex items-center gap-3 flex-wrap">
              <div className="w-[156px]">
                <ThemeCard theme={draftPreviewTheme} selected={false} customThemes={customThemes} onSelect={() => {}} compact />
              </div>
              <div className="flex-1 min-w-[160px] space-y-1">
                {draftCheck.length === 0 ? (
                  <p className="text-[11px] font-bold text-emerald-500 flex items-center gap-1">
                    <Check className="h-3.5 w-3.5 shrink-0" />
                    WCAG contrast verified cleanly
                  </p>
                ) : (
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold text-amber-500 flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Readability notes:
                    </p>
                    {draftCheck.map((w, i) => (
                      <p key={i} className="text-[10.5px] text-foreground/60">{w}</p>
                    ))}
                  </div>
                )}
                <p className="text-[10px] text-foreground/45">
                  Powered by AntiGem's {ANTIGEM_BUILT_IN_THEMES.length}-theme derivation engine.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStudioOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-bold text-foreground/60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveDraft}
                className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground"
              >
                Save &amp; Apply
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

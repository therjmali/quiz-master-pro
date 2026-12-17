import './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANTIGEM_BUILT_IN_THEMES,
  DARK_DEFAULT_ID,
  LIGHT_DEFAULT_ID,
  SCENIC_ART_LIST,
  checkThemeReadability,
  computeThemeCssVars,
  contrastRatio,
  deriveThemeTokens,
  exportThemeJson,
  getThemeScenicArtId,
  importThemeJson,
} from '../src/utils/antigemThemes';
import {
  applyThemeToDocument,
  deleteCustomTheme,
  getActiveTheme,
  getAntiGemState,
  importCustomThemeFromJson,
  resetAppearanceToDefault,
  selectTheme,
  setColorMode,
  setWallpaperFade,
  setWallpaperMode,
  setWallpaperSoften,
} from '../src/utils/theme';
import { computeMinFade } from '../src/utils/wallpaperStore';

function installRichDomStub() {
  const attrs = new Map<string, string>();
  const classes = new Set<string>();
  const vars = new Map<string, string>();
  const root = {
    style: {
      colorScheme: 'light',
      setProperty(k: string, v: string) { vars.set(k, v); },
      removeProperty(k: string) { vars.delete(k); },
    },
    classList: {
      toggle(c: string, force?: boolean) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return force;
      },
      contains(c: string) { return classes.has(c); },
      remove(c: string) { classes.delete(c); },
    },
    setAttribute(k: string, v: string) { attrs.set(k, String(v)); },
    getAttribute(k: string) { return attrs.get(k) ?? null; },
    removeAttribute(k: string) { attrs.delete(k); },
  };
  (globalThis as Record<string, unknown>).document = {
    ...(globalThis.document as object),
    documentElement: root,
    querySelector: () => null,
  };
  return { root, attrs, classes, vars };
}

beforeEach(() => {
  localStorage.clear();
});

test('AntiGem ships all 44 built-in themes (15 Light + 29 Dark) and 18 scenic wallpapers', () => {
  const lights = ANTIGEM_BUILT_IN_THEMES.filter(t => !t.dark);
  const darks = ANTIGEM_BUILT_IN_THEMES.filter(t => t.dark);
  const scenics = ANTIGEM_BUILT_IN_THEMES.filter(t => !!getThemeScenicArtId(t));

  assert.equal(ANTIGEM_BUILT_IN_THEMES.length, 44);
  assert.equal(lights.length, 15);
  assert.equal(darks.length, 29);
  assert.equal(SCENIC_ART_LIST.length, 18);
  assert.equal(scenics.length, 18);
});

test('All 44 built-in themes pass WCAG contrast checks and CSS derivation', () => {
  for (const theme of ANTIGEM_BUILT_IN_THEMES) {
    const warnings = checkThemeReadability(theme.colors);
    assert.deepEqual(warnings, [], `contrast warning on ${theme.id}: ${warnings.join('; ')}`);

    const { cssVars, bgHex, resolved, fgHex, cardHex, primaryHex } = computeThemeCssVars(theme);
    assert.ok(contrastRatio(fgHex, bgHex) >= 7, `fg contrast low on ${theme.id}`);
    assert.ok(contrastRatio(primaryHex, cardHex) >= 4.5, `primary/card contrast low on ${theme.id}`);
    assert.ok(resolved.background);
    assert.match(bgHex, /^#[0-9A-F]{6}$/);
    assert.ok(cssVars['--primary']);
    assert.ok(cssVars['--background']);
    assert.ok(cssVars['--card']);
  }

  const customDerived: Record<string, string> = {
    background: '#10141E',
    surface: '#10141E',
    card: '#192030',
    on_background: '#F0F4FF',
    primary: '#60A5FA',
    secondary: '#A78BFA',
    code_bg: '#0A0D14',
  };
  deriveThemeTokens(customDerived, new Set(['background', 'surface', 'card', 'on_background', 'primary']), true);
  assert.ok(customDerived.on_primary);
});

test('JSON theme export/import round-trips and validates cleanly', () => {
  const nord = ANTIGEM_BUILT_IN_THEMES.find(t => t.id === 'nord')!;
  const raw = exportThemeJson(nord);
  const res = importThemeJson(raw);
  assert.equal(res.error, undefined);
  assert.equal(res.theme?.name, 'Nord');
  assert.equal(res.theme?.dark, true);
  assert.ok(res.theme?.colors.background);

  assert.ok(importThemeJson('{bad').error);
  assert.ok(importThemeJson('{"name":"X"}').error);

  const ok = importCustomThemeFromJson(JSON.stringify({
    name: 'Cyber Indigo',
    dark: true,
    wallpaper: 'art:neon_skyline',
    colors: { background: '#0B1020', primary: '#7C5CFF' },
  }), true);
  assert.equal(ok.error, undefined);
  assert.ok(ok.theme);
  assert.equal(getThemeScenicArtId(ok.theme!), 'neon_skyline');
  assert.equal(getActiveTheme(undefined, true).id, ok.theme!.id);

  deleteCustomTheme(ok.theme!.id);
  assert.equal(getAntiGemState().darkId, DARK_DEFAULT_ID);
});

test('3-way mode, independent light/dark picks, DOM CSS vars & wallpaper safety floor work', () => {
  const dom = installRichDomStub();

  // useSyncExternalStore referential identity invariant across repeated unpersisted reads
  assert.strictEqual(getAntiGemState(), getAntiGemState());

  setColorMode('light');
  assert.strictEqual(getAntiGemState(), getAntiGemState());
  selectTheme('sakura', { switchMode: false });
  assert.equal(getActiveTheme(undefined, false).id, 'sakura');

  setColorMode('dark');
  selectTheme('dracula', { switchMode: false });
  assert.equal(getActiveTheme(undefined, true).id, 'dracula');

  setColorMode('light');
  assert.equal(getActiveTheme().id, 'sakura');

  applyThemeToDocument();
  assert.equal(dom.attrs.get('data-ag-theme'), 'sakura');
  assert.equal(dom.classes.has('dark'), false);

  selectTheme('starry_night', { switchMode: true });
  assert.equal(getAntiGemState().mode, 'dark');
  assert.equal(dom.attrs.get('data-ag-theme'), 'starry_night');
  assert.equal(dom.attrs.get('data-ag-wallpaper'), 'on');
  assert.equal(dom.classes.has('dark'), true);
  assert.ok(dom.vars.get('--primary'));

  setWallpaperMode('none');
  assert.equal(dom.attrs.get('data-ag-wallpaper'), 'off');

  setWallpaperSoften(false);
  setWallpaperFade(0.8);
  assert.equal(getAntiGemState().wallpaperFade, 0.8);
  assert.equal(getAntiGemState().wallpaperSoften, false);

  resetAppearanceToDefault();
  assert.equal(getAntiGemState().lightId, LIGHT_DEFAULT_ID);
  assert.equal(getAntiGemState().darkId, DARK_DEFAULT_ID);

  const blurFade = computeMinFade('#FFFFFF', '#121214', '#F5F5F7', 7, true);
  const sharpFade = computeMinFade('#FFFFFF', '#121214', '#F5F5F7', 7, false);
  assert.ok(blurFade >= 0.5);
  assert.ok(sharpFade >= blurFade);
});

import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { freshLocalStorage } from './setup';
import { findTheme } from '../src/utils/antigemThemes';
import {
  ANTIGEM_THEME_KEY,
  DEFAULT_ANTIGEM_STATE,
  __resetThemeBootForTests,
  applyThemeToDocument,
  getActiveTheme,
  getAntiGemState,
  resolveEffectiveDark,
  rotateThemeOnOpen,
  rotateThemeOnResume,
  selectTheme,
  setAutoRotateScope,
  setColorMode,
  setThemeAutoRotate,
  setWallpaperMode,
} from '../src/utils/theme';

function installVarTrackingDom() {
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
      add(c: string) { classes.add(c); },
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
  return { attrs, classes, vars };
}

test('v10.1.0 defaults enable full-spectrum theme rotation on every open & resume', () => {
  freshLocalStorage();
  assert.equal(DEFAULT_ANTIGEM_STATE.autoRotate, true);
  assert.equal(DEFAULT_ANTIGEM_STATE.autoRotateScope, 'all');
  const initial = getAntiGemState();
  assert.equal(initial.autoRotate, true);
  assert.equal(initial.autoRotateScope, 'all');
});

test('pre-v10.1.0 unconfigured autoRotate:false auto-upgrades once, while explicit opt-out persists', () => {
  freshLocalStorage();
  localStorage.setItem(ANTIGEM_THEME_KEY, JSON.stringify({ mode: 'light', autoRotate: false }));
  assert.equal(getAntiGemState().mode, 'system', 'legacy light fallback upgrades to system Auto');
  assert.equal(getAntiGemState().autoRotate, true, 'legacy default false auto-upgrades to complete change');
  assert.equal(getAntiGemState().autoRotateScope, 'all');

  setThemeAutoRotate(false);
  const storedAfterOff = JSON.parse(localStorage.getItem(ANTIGEM_THEME_KEY)!);
  assert.equal(storedAfterOff.autoRotate, false);
  assert.equal(storedAfterOff.v, 2);
  assert.equal(getAntiGemState().autoRotate, false, 'explicit user toggle stays off');
});

test('v17.0.0: full-spectrum rotation alternates Light/Dark across fresh launches, never writes sync storage, and stays locked in background/soft-reload', () => {
  freshLocalStorage();
  setAutoRotateScope('all');
  setThemeAutoRotate(true);
  const stored = localStorage.getItem(ANTIGEM_THEME_KEY);

  const seen = new Set<string>();
  const darknessSequence: boolean[] = [];
  for (let i = 0; i < 6; i++) {
    // Simulate closing the previous session & launching fresh (cleared RAM + cleared sessionStorage)
    __resetThemeBootForTests();
    sessionStorage.clear();
    const id = rotateThemeOnOpen(() => ((i * 37) % 100) / 100);
    const theme = findTheme(id);
    assert.ok(theme, `picked theme ${id} exists`);
    seen.add(id);
    darknessSequence.push(theme.dark);
    assert.equal(getAntiGemState().mode, 'system', 'Auto mode stays honest during rotationOverride');
    assert.equal(resolveEffectiveDark(getAntiGemState()), theme.dark);
    assert.equal(getActiveTheme(getAntiGemState()).id, id);
    assert.equal(localStorage.getItem(ANTIGEM_THEME_KEY), stored, 'fresh launch rotation never dirties cloud sync');

    // Simulate Home button background/resume or soft WebView reload without closing previous session
    assert.equal(rotateThemeOnResume(() => 0.99, true), id, 'background resume never switches theme');
    __resetThemeBootForTests();
    assert.equal(rotateThemeOnOpen(() => 0.88), id, 'soft reload inside open session preserves exact boot theme');
  }

  assert.equal(seen.size, 6, 'every closed-then-opened launch delivers a unique appearance');
  for (let i = 1; i < darknessSequence.length; i++) {
    assert.notEqual(darknessSequence[i], darknessSequence[i - 1], 'alternates Light <-> Dark for dramatic contrast');
  }
});

test('Light-only and Dark-only scope locks strictly constrain fresh-launch auto-rotation', () => {
  freshLocalStorage();
  setAutoRotateScope('light');
  for (let i = 0; i < 4; i++) {
    __resetThemeBootForTests();
    sessionStorage.clear();
    const picked = rotateThemeOnOpen(() => i * 0.22);
    assert.equal(findTheme(picked)?.dark, false, `light lock picked ${picked}`);
    assert.equal(resolveEffectiveDark(getAntiGemState()), false);
  }

  setAutoRotateScope('dark');
  for (let i = 0; i < 4; i++) {
    __resetThemeBootForTests();
    sessionStorage.clear();
    const picked = rotateThemeOnOpen(() => i * 0.22);
    assert.equal(findTheme(picked)?.dark, true, `dark lock picked ${picked}`);
    assert.equal(resolveEffectiveDark(getAntiGemState()), true);
  }

  setColorMode('light');
  assert.equal(getAntiGemState().autoRotateScope, 'light');
  setColorMode('system');
  assert.equal(getAntiGemState().autoRotateScope, 'all');
});

test('selecting a Dark theme while in system Light mode immediately switches effective appearance', () => {
  freshLocalStorage();
  assert.equal(getAntiGemState().mode, 'system');
  const res = selectTheme('nebula');
  assert.equal(res.switchedMode, 'dark');
  assert.equal(getActiveTheme(getAntiGemState()).id, 'nebula');
});

test('Deep Ocean & Amber Night apply exact primary/partner CSS vars & ambient attribute without crimson clobber', () => {
  freshLocalStorage();
  const dom = installVarTrackingDom();

  selectTheme('ocean');
  applyThemeToDocument();
  assert.equal(dom.attrs.get('data-ag-theme'), 'ocean');
  assert.equal(dom.attrs.get('data-ag-wallpaper'), 'off');
  assert.equal(dom.attrs.get('data-ag-ambient'), 'on');
  assert.equal(dom.vars.get('--primary'), '198 93% 60%');
  assert.ok(dom.vars.get('--ag-partner'));
  assert.notEqual(dom.vars.get('--primary'), '351 81% 49%');

  selectTheme('antigem_dark');
  applyThemeToDocument();
  assert.equal(dom.attrs.get('data-ag-theme'), 'antigem_dark');
  assert.equal(dom.attrs.get('data-ag-ambient'), 'on');
  assert.equal(dom.vars.get('--primary'), '32 95% 44%');

  setWallpaperMode('none');
  applyThemeToDocument();
  assert.equal(dom.attrs.get('data-ag-wallpaper'), 'off');
  assert.equal(dom.attrs.get('data-ag-ambient'), 'off');
});

test('useProfileStore never overwrites --primary with ACCENT_HSL & ambient glass/navbar rules are present', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const profileStore = fs.readFileSync(path.join(root, 'src/hooks/useProfileStore.ts'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  const navbar = fs.readFileSync(path.join(root, 'src/components/Navbar.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const backdrop = fs.readFileSync(path.join(root, 'src/components/theme/WallpaperBackdrop.tsx'), 'utf8');

  assert.doesNotMatch(profileStore, /--primary/);
  assert.doesNotMatch(profileStore, /ACCENT_HSL/);
  assert.match(css, /button:not\(\.quiz-screen-card button\):not\(\.qmp-navbar button\)/);
  assert.match(css, /\.qmp-navbar button,\s*\.qmp-navbar \[role="button"\]\s*\{[\s\S]*min-width:\s*0;/);
  assert.match(css, /html\[data-ag-theme\]\[data-ag-wallpaper="on"\]\s+\.glass-card:not\(\.quiz-screen-card\)[\s\S]*0\.72/);
  assert.match(css, /html\[data-ag-theme\]\[data-ag-ambient="on"\]\s+\.glass-card:not\(\.quiz-screen-card\)/);
  assert.match(css, /var\(--ag-partner, var\(--accent\)\)/);
  assert.match(navbar, /flex items-center gap-1\.5 sm:gap-2 min-w-0 flex-1 overflow-hidden/);
  assert.match(navbar, /truncate min-w-0 text-left/);
  assert.doesNotMatch(app, /rotateThemeOnResume\(/, 'App never rotates theme on Home/background resume');
  assert.match(backdrop, /data-ag-backdrop="ambient"/);
});

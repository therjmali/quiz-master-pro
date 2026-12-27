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
  getActiveTheme,
  getAntiGemState,
  resolveEffectiveDark,
  rotateThemeOnOpen,
  rotateThemeOnResume,
  selectTheme,
  setAutoRotateScope,
  setThemeAutoRotate,
} from '../src/utils/theme';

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
  assert.equal(getAntiGemState().autoRotate, true, 'legacy default false auto-upgrades to complete change');
  assert.equal(getAntiGemState().autoRotateScope, 'all');

  setThemeAutoRotate(false);
  const storedAfterOff = JSON.parse(localStorage.getItem(ANTIGEM_THEME_KEY)!);
  assert.equal(storedAfterOff.autoRotate, false);
  assert.equal(storedAfterOff.v, 2);
  assert.equal(getAntiGemState().autoRotate, false, 'explicit user toggle stays off');
});

test('full-spectrum resume rotation alternates Light and Dark worlds without writing synced storage', () => {
  freshLocalStorage();
  setAutoRotateScope('all');
  setThemeAutoRotate(true);
  const stored = localStorage.getItem(ANTIGEM_THEME_KEY);

  const seen = new Set<string>();
  const darknessSequence: boolean[] = [];
  for (let i = 0; i < 6; i++) {
    const id = rotateThemeOnResume(() => ((i * 37) % 100) / 100, true);
    const theme = findTheme(id);
    assert.ok(theme, `picked theme ${id} exists`);
    seen.add(id);
    darknessSequence.push(theme.dark);
    assert.equal(getActiveTheme(getAntiGemState()).id, id);
    assert.equal(localStorage.getItem(ANTIGEM_THEME_KEY), stored, 'resume rotation never dirties cloud sync');
  }

  assert.equal(seen.size, 6, 'every open/resume delivers a unique appearance');
  for (let i = 1; i < darknessSequence.length; i++) {
    assert.notEqual(darknessSequence[i], darknessSequence[i - 1], 'alternates Light <-> Dark for dramatic contrast');
  }
});

test('rotateThemeOnResume coalesces rapid duplicate focus/visibility callbacks unless cooldown bypassed', () => {
  freshLocalStorage();
  setAutoRotateScope('all');
  setThemeAutoRotate(true);

  const first = rotateThemeOnResume(() => 0.1, true);
  const duplicate = rotateThemeOnResume(() => 0.9, false);
  assert.equal(duplicate, first, 'duplicate visibilitychange + appStateChange within 1200ms coalesces');
});

test('Light-only and Dark-only scope locks strictly constrain auto-rotation', () => {
  freshLocalStorage();
  setAutoRotateScope('light');
  for (let i = 0; i < 4; i++) {
    const picked = rotateThemeOnResume(() => i * 0.22, true);
    assert.equal(findTheme(picked)?.dark, false, `light lock picked ${picked}`);
    assert.equal(resolveEffectiveDark(getAntiGemState()), false);
  }

  setAutoRotateScope('dark');
  for (let i = 0; i < 4; i++) {
    const picked = rotateThemeOnResume(() => i * 0.22, true);
    assert.equal(findTheme(picked)?.dark, true, `dark lock picked ${picked}`);
    assert.equal(resolveEffectiveDark(getAntiGemState()), true);
  }
});

test('selecting a Dark theme while in system Light mode immediately switches effective appearance', () => {
  freshLocalStorage();
  assert.equal(getAntiGemState().mode, 'system');
  const res = selectTheme('nebula');
  assert.equal(res.switchedMode, 'dark');
  assert.equal(getActiveTheme(getAntiGemState()).id, 'nebula');
});

test('Navbar & wallpaper frosted glass CSS prevent SyncBadge/PRO overlap and keep backdrops vivid', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  const navbar = fs.readFileSync(path.join(root, 'src/components/Navbar.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');

  assert.match(css, /button:not\(\.quiz-screen-card button\):not\(\.qmp-navbar button\)/);
  assert.match(css, /\.qmp-navbar button,\s*\.qmp-navbar \[role="button"\]\s*\{[\s\S]*min-width:\s*0;/);
  assert.match(css, /html\[data-ag-theme\]\[data-ag-wallpaper="on"\]\s+\.glass-card:not\(\.quiz-screen-card\)[\s\S]*0\.72/);
  assert.match(navbar, /flex items-center gap-1\.5 sm:gap-2 min-w-0 flex-1 overflow-hidden/);
  assert.match(navbar, /truncate min-w-0 text-left/);
  assert.match(app, /rotateThemeOnResume\(\)/);
});

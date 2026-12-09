import { test } from 'node:test';
import assert from 'node:assert/strict';
import './setup';
import {
  DEFAULT_WIDGET_CONFIG,
  WIDGET_THEME_PRESETS,
  loadWidgetConfig,
  saveWidgetConfig,
  resolveWidgetThemePreview,
  getDefaultSubjectEmoji,
  formatMinutesShort,
  loadSubjectLogos,
  saveSubjectLogo,
  loadWidgetSubjectIds,
  saveWidgetSubjectIds,
} from '../src/utils/widgetConfig';

test('widgetConfig: persists theme, size, background, and opacity cleanly', () => {
  localStorage.clear();
  const def = loadWidgetConfig();
  assert.equal(def.theme, 'auto');
  assert.equal(def.size, 'standard');
  assert.equal(def.headerIdentity, 'avatar');
  assert.equal(def.showTotalTime, true);

  saveWidgetConfig({
    ...def,
    theme: 'ocean',
    size: 'compact',
    bgMode: 'gradient',
    customBgColor: '#FFFFFF',
    customGradientEnd: '#CBD5E1',
    bgOpacity: 75,
    headerIdentity: 'app-logo',
  });
  const loaded = loadWidgetConfig();
  assert.equal(loaded.theme, 'ocean');
  assert.equal(loaded.size, 'compact');
  assert.equal(loaded.bgMode, 'gradient');
  assert.equal(loaded.bgOpacity, 75);
  assert.equal(loaded.headerIdentity, 'app-logo');
});

test('widgetConfig: theme preview auto-adapts ink to light or dark backgrounds', () => {
  assert.equal(WIDGET_THEME_PRESETS.length, 9);
  const autoLight = resolveWidgetThemePreview({ ...DEFAULT_WIDGET_CONFIG, theme: 'auto' }, 'light');
  assert.equal(autoLight.light, true);
  const autoDark = resolveWidgetThemePreview({ ...DEFAULT_WIDGET_CONFIG, theme: 'auto' }, 'dark');
  assert.equal(autoDark.light, false);

  const brightCustom = resolveWidgetThemePreview(
    { ...DEFAULT_WIDGET_CONFIG, bgMode: 'custom-color', customBgColor: '#F8FAFC' },
    'dark',
  );
  assert.equal(brightCustom.light, true);
});

test('widgetConfig: default subject logos map nursing topics without raw text short-names', () => {
  assert.equal(getDefaultSubjectEmoji('Medical-Surgical Nursing'), '🏥');
  assert.equal(getDefaultSubjectEmoji('Pharmacology'), '💊');
  assert.equal(getDefaultSubjectEmoji('Obstetrics & Gynaecological Nursing'), '🤱');
  assert.equal(getDefaultSubjectEmoji('Fundamentals of Nursing (FON)'), '🩺');
  assert.equal(getDefaultSubjectEmoji('Random Topic'), '📚');

  saveSubjectLogo('msn', { emoji: '❤️' });
  assert.equal(loadSubjectLogos().msn.emoji, '❤️');
  saveSubjectLogo('msn', null);
  assert.equal(loadSubjectLogos().msn, undefined);

  saveWidgetSubjectIds(['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(loadWidgetSubjectIds(), ['a', 'b', 'c', 'd', 'e']);
});

test('widgetConfig: formatMinutesShort formats spend time cleanly', () => {
  assert.equal(formatMinutesShort(0), '0m');
  assert.equal(formatMinutesShort(42), '42m');
  assert.equal(formatMinutesShort(60), '1h');
  assert.equal(formatMinutesShort(95), '1h 35m');
});

import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ANTIGEM_BUILT_IN_THEMES, computeThemeCssVars } from '../src/utils/antigemThemes';

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

test('v10.0.0: every AntiGem theme exports full CSS tokens including secondary/accent hex & chart palette', () => {
  for (const theme of ANTIGEM_BUILT_IN_THEMES) {
    const { cssVars } = computeThemeCssVars(theme);
    assert.ok(cssVars['--primary']);
    assert.ok(cssVars['--secondary']);
    assert.ok(cssVars['--accent']);
    assert.ok(cssVars['--chart-1'] && cssVars['--chart-2'] && cssVars['--chart-3'] && cssVars['--chart-4'] && cssVars['--chart-5']);
    assert.match(cssVars['--ag-primary-hex'] || '', /^#[0-9A-F]{6}$/);
    assert.match(cssVars['--ag-secondary-hex'] || '', /^#[0-9A-F]{6}$/);
    assert.match(cssVars['--ag-accent-hex'] || '', /^#[0-9A-F]{6}$/);
  }
});

test('v10.0.0: liquid-glass and index.css do not hardcode blocking skins, buttons, or static auroras', () => {
  const glass = read('src/liquid-glass.css');
  assert.match(glass, /hsl\(var\(--primary\)/);
  assert.match(glass, /hsl\(var\(--accent\)/);
  assert.doesNotMatch(glass, /rgba\(250,\s*45,\s*72/, 'liquid-glass aurora must not hardcode crimson stop');

  const css = read('src/index.css');
  assert.doesNotMatch(css, /\.skin-exam-hall\.quiz-screen-card\s*\{\s*background:\s*#f5f5f0/, 'exam-hall skin must not block theme card background');
  assert.doesNotMatch(css, /\.skin-night-owl\.quiz-screen-card\s*\{\s*background:\s*#030308/, 'night-owl skin must not block theme card background');
  assert.doesNotMatch(css, /border-color:\s*#3b82f6\s*!important/, 'option skins must not hardcode blue !important');
  assert.doesNotMatch(css, /\.prem-paper-item\s*\{[^}]*background:\s*#ffffff/, 'paper cards must use theme --card surface');
  assert.doesNotMatch(css, /\.app-dark \.prem-paper-item\s*\{[^}]*background:\s*#141417/, 'dark paper cards must use theme --card surface');
  assert.doesNotMatch(css, /\.app-light \.quiz-screen-card \.prem-option-btn:not\([^)]+\)\s*\{\s*background:\s*#ffffff;/, 'light quiz options must not force white over themed cards');
});

test('v10.0.0: calendar, heatmaps, charts, buttons, and timer follow active theme tokens', () => {
  const cal = read('src/components/calendar/StudyCalendar.tsx');
  assert.doesNotMatch(cal, /from-indigo-600/);
  assert.match(cal, /from-primary/);

  const dayLog = read('src/components/stats/DailyQuizLog.tsx');
  assert.doesNotMatch(dayLog, /from-indigo-600/);
  assert.match(dayLog, /from-primary/);

  const heatmap = read('src/components/profile/StreakHeatmap.tsx');
  assert.match(heatmap, /bg-primary\/25/);
  assert.doesNotMatch(heatmap, /bg-emerald-600\/30/);

  const chartFiles = [
    'src/components/profile/OverviewTab.tsx',
    'src/components/profile/AnalyticsTab.tsx',
    'src/components/stats/RadarSubjectChart.tsx',
    'src/components/results/ResultsCharts.tsx',
    'src/components/practice/PracticeProgressChart.tsx',
    'src/components/stats/TimeOfDayChart.tsx',
  ];
  for (const file of chartFiles) {
    const src = read(file);
    assert.doesNotMatch(src, /#6366[Ff]1/, `${file} must not hardcode #6366F1`);
    assert.match(src, /hsl\(var\(--(?:primary|chart-)/, `${file} must derive chart colors from CSS vars`);
  }

  const timeChart = read('src/components/stats/TimeOfDayChart.tsx');
  assert.doesNotMatch(timeChart, /\$\{PERIOD_COLORS\[entry\.period\]\}40/, 'TimeOfDayChart must never concatenate hex alpha onto CSS hsl() vars');

  const stats = read('src/components/stats/StatsScreen.tsx');
  assert.doesNotMatch(stats, /#a855f7/, 'StatsScreen must use theme chart tokens');

  const countdown = read('src/components/quiz/CountdownCircle.tsx');
  assert.match(countdown, /hsl\(var\(--primary\)\)/);
  assert.doesNotMatch(countdown, /'#3b82f6'/);

  const controls = [
    'src/components/RationaleControlsButton.tsx',
    'src/components/ShuffleControlsButton.tsx',
    'src/components/ReportOrderControls.tsx',
    'src/components/shared/StatusFilterBar.tsx',
    'src/components/setup/SettingsPanel.tsx',
  ];
  for (const file of controls) {
    const src = read(file);
    assert.doesNotMatch(src, /bg-blue-600|bg-violet-600|bg-purple-600/, `${file} buttons must follow active theme`);
  }
});

test('v10.0.0: StatusStrip renders theme-adaptive telemetry UI and preserves all 4 sections', () => {
  const src = read('src/components/profile/StatusStrip.tsx');
  assert.match(src, /data-testid="status-strip"/);
  assert.match(src, /data-testid=\{`status-tile-\$\{tile\.id\}`\}/);
  assert.match(src, /glass-prismatic/);
  assert.doesNotMatch(src, /border-white\/10/, 'StatusStrip must not hardcode dark-only border-white/10');
  for (const sec of ["'cloud'", "'autobackup'", "'data'", "'updates'"]) {
    assert.ok(src.includes(sec), `StatusStrip missing section ${sec}`);
  }
});

test('v19.0.0: package version, changelog, and Titanium Hex default icon pack match release', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '19.0.0');

  const changelog = read('CHANGELOG.md');
  assert.match(changelog, /^## \[19\.0\.0\]/m);
  assert.match(changelog, /^## \[17\.0\.0\]/m);
  assert.match(changelog, /^## \[16\.0\.0\]/m);
  assert.match(changelog, /^## \[15\.0\.0\]/m);
  assert.match(changelog, /^## \[13\.1\.0\]/m);
  assert.match(changelog, /^## \[13\.0\.0\]/m);
  assert.match(changelog, /^## \[12\.2\.0\]/m);
  assert.match(changelog, /^## \[12\.1\.0\]/m);
  assert.match(changelog, /^## \[12\.0\.0\]/m);
  assert.match(changelog, /^## \[11\.0\.0\]/m);
  assert.match(changelog, /^## \[10\.1\.0\]/m);
  assert.match(changelog, /^## \[10\.0\.0\]/m);

  const icons = JSON.parse(read('src/platform/iconStyles.json'));
  assert.equal(icons.styles[0]?.art, 'chrome');
  assert.equal(icons.styles.length, 11);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import './setup';
import {
  DEFAULT_WIDGET_CONFIG,
  WIDGET_CONFIG_KEY,
  WIDGET_THEME_PRESETS,
  darkenIfBright,
  hexLuminance,
  lightenIfDark,
  loadWidgetConfig,
  normalizeWidgetConfig,
  resolveWidgetThemePreview,
  argbToCss,
} from '../src/utils/widgetConfig';
import {
  WIDGET_SIZE_OPTIONS,
  boundsFixed,
  calendarDaysUntil,
  examDaysLabel,
  examDaysLeft,
  examTargetPace,
  localDayKey,
  pickNextExam,
  subjectRowsFor,
  widgetSizeOption,
} from '../src/utils/widgetLayoutModel';
import { collectWidgetSubjects, statsToPreviewData, stripLeadingDuplicateIcon } from '../src/utils/widgetPreviewData';
import {
  buildWidgetPayload,
  getLastWidgetStats,
  inspectNativeWidgets,
  isNativeWidgetPreviewAvailable,
  renderNativeWidgetPreview,
  subscribeWidgetStats,
  updateNativeWidgets,
  type WidgetStats,
} from '../src/platform/widgetSync';

const read = (p: string) => readFileSync(p, 'utf8');
const JAVA_DIR = 'android-res/java';
const LAYOUT_DIR = 'android-res/layout';
const widgetLayouts = readdirSync(LAYOUT_DIR).filter(f => /^rj_widget_.*\.xml$/.test(f));
const renderer = read(`${JAVA_DIR}/WidgetRenderer.java`);

// ───────────────────────── RemoteViews: the white-widget regression ─────────────────────────

/** Classes a RemoteViews layout may use (android.widget.RemoteViews docs). Anything else fails to inflate. */
const REMOTE_VIEWS_ALLOWED = new Set([
  'FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout',
  'AnalogClock', 'Button', 'Chronometer', 'ImageButton', 'ImageView', 'ProgressBar', 'TextClock', 'TextView',
  'ViewFlipper', 'ListView', 'GridView', 'StackView', 'AdapterViewFlipper', 'ViewStub',
  'CheckBox', 'RadioButton', 'RadioGroup', 'Switch',
]);

test('widget layouts: every view class can be inflated by RemoteViews (a <Space> made the Main widget a blank white card)', () => {
  assert.ok(widgetLayouts.length >= 5, 'the four widget layouts and the fallback exist');
  for (const f of widgetLayouts) {
    const xml = read(`${LAYOUT_DIR}/${f}`).replace(/<!--[\s\S]*?-->/g, '');
    const tags = [...xml.matchAll(/<([A-Za-z][\w.]*)[\s/>]/g)].map(m => m[1]);
    assert.ok(tags.length > 3, `${f} has views`);
    for (const t of tags) {
      assert.ok(REMOTE_VIEWS_ALLOWED.has(t), `${f}: <${t}> is not allowed in a RemoteViews layout (the widget would not load)`);
    }
    assert.ok(!/\?(android:)?attr\//.test(xml), `${f}: theme attributes (?attr/) do not resolve inside a widget`);
    assert.ok(!/<(Space|View|include|merge|ScrollView|ConstraintLayout)\b/.test(xml), `${f}: banned tag`);
  }
});

test('widget layouts: the root of every widget fills the widget and is a FrameLayout', () => {
  for (const f of widgetLayouts) {
    const xml = read(`${LAYOUT_DIR}/${f}`).replace(/<\?xml[^>]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '').trim();
    assert.match(xml, /^<FrameLayout\b/, `${f} root`);
  }
});

test('android resources: every R.id / R.layout / R.drawable / R.string the widget Java uses exists (no Android SDK needed)', () => {
  const ids = new Set<string>();
  for (const f of widgetLayouts) for (const m of read(`${LAYOUT_DIR}/${f}`).matchAll(/@\+id\/(\w+)/g)) ids.add(m[1]);
  const layouts = new Set(readdirSync(LAYOUT_DIR).map(f => f.replace(/\.xml$/, '')));
  const drawables = new Set(readdirSync('android-res/drawable').map(f => f.replace(/\.xml$/, '')));
  const strings = new Set([...read('android-res/values/strings.xml').matchAll(/<string name="(\w+)"/g)].map(m => m[1]));
  const files = readdirSync(JAVA_DIR).filter(f => /Widget/.test(f));
  assert.ok(files.length >= 6, 'WidgetRenderer, WidgetPreview and the four providers');
  for (const f of files) {
    const src = read(`${JAVA_DIR}/${f}`);
    for (const m of src.matchAll(/\bR\.id\.(\w+)/g)) assert.ok(ids.has(m[1]), `${f}: R.id.${m[1]} is not defined in any widget layout`);
    for (const m of src.matchAll(/\bR\.layout\.(\w+)/g)) assert.ok(layouts.has(m[1]), `${f}: R.layout.${m[1]} is missing`);
    for (const m of src.matchAll(/\bR\.drawable\.(\w+)/g)) assert.ok(drawables.has(m[1]), `${f}: R.drawable.${m[1]} is missing`);
    for (const m of src.matchAll(/\bR\.string\.(\w+)/g)) assert.ok(strings.has(m[1]), `${f}: R.string.${m[1]} is missing`);
  }
});

test('android resources: ids are unique across the widget layouts that share a launcher process', () => {
  for (const f of widgetLayouts) {
    const own = [...read(`${LAYOUT_DIR}/${f}`).matchAll(/@\+id\/(\w+)/g)].map(m => m[1]);
    assert.equal(new Set(own).size, own.length, `${f} repeats an id`);
  }
});

test('widget providers: manifest receivers carry a picker label and the date-change actions; every info xml has a preview', () => {
  const prep = read('scripts/android-prepare.sh');
  for (const [cls, key] of [['Study', 'study'], ['Focus', 'focus'], ['Subject', 'subject'], ['Exam', 'exam']] as const) {
    assert.ok(prep.includes(`"${cls}:${key}"`), `${cls} receiver is injected`);
    const info = read(`android-res/xml/rj_${key}_widget_info.xml`);
    assert.match(info, new RegExp(`android:initialLayout="@layout/rj_widget_${key}"`));
    assert.match(info, new RegExp(`android:previewLayout="@layout/rj_widget_${key}"`), `${key} has a picker preview`);
    assert.ok(existsSync(`${LAYOUT_DIR}/rj_widget_${key}.xml`));
    assert.match(read('android-res/values/strings.xml'), new RegExp(`name="rj_widget_${key}_name"`));
  }
  assert.ok(prep.includes('android:label="@string/rj_widget_${key}_name"'), 'receivers are labelled');
  for (const a of ['DATE_CHANGED', 'TIME_SET', 'TIMEZONE_CHANGED']) assert.ok(prep.includes(`android.intent.action.${a}`), a);
  assert.ok(prep.includes('APPWIDGET_UPDATE'));
  for (const key of ['Study', 'Focus', 'Subject', 'Exam']) {
    const src = read(`${JAVA_DIR}/${key}WidgetProvider.java`);
    assert.match(src, /onSystemBroadcast\(context, intent, this\)/, `${key} refreshes on date change`);
    assert.match(src, /WidgetRenderer\.pushUpdate\(/, `${key} goes through the safe push`);
    assert.match(src, /static RemoteViews build\(/, `${key} exposes build() for the preview`);
  }
});

// ───────────────────────── Java <-> TypeScript parity ─────────────────────────

function javaThemes(): Record<string, Record<string, string>> {
  const a = renderer.indexOf('Theme t = new Theme();');
  const b = renderer.indexOf('if ("custom-color".equalsIgnoreCase(cfg.bgMode)', a);
  const body = renderer.slice(a, b);
  const starts = [...body.matchAll(/if \("(\w+)"\.equalsIgnoreCase\(key\)\) \{/g)].map(m => ({ name: m[1], at: (m.index ?? 0) + m[0].length }));
  const elseAt = body.slice(starts[starts.length - 1].at).search(/\}\s*else\s*\{\s*\n\s*t\.light = false;/) + starts[starts.length - 1].at;
  const out: Record<string, Record<string, string>> = {};
  const parse = (text: string) => {
    const d: Record<string, string> = {};
    for (const m of text.matchAll(/t\.(\w+) = Color\.parseColor\("(#[0-9A-Fa-f]{6,8})"\);/g)) d[m[1]] = m[2].toUpperCase();
    d.light = /t\.light = (true|false);/.exec(text)![1];
    return d;
  };
  starts.forEach((s, i) => { out[s.name] = parse(body.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : elseAt)); });
  out.obsidian = parse(body.slice(elseAt));
  return out;
}

test('parity: the theme palettes in the Studio preview are exactly the ones the Android renderer paints', () => {
  const java = javaThemes();
  assert.equal(Object.keys(java).length, 8);
  const fields = ['bgStart', 'bgEnd', 'border', 'titleText', 'mutedText', 'primaryStat', 'goalStat', 'streakText', 'ctaText', 'progressTrack', 'progressStart', 'progressEnd', 'pillText'] as const;
  for (const preset of WIDGET_THEME_PRESETS) {
    const j = java[preset.id === 'auto' ? 'obsidian' : preset.id];
    assert.ok(j, `java has theme ${preset.id}`);
    assert.equal(String(preset.light), j.light, `${preset.id}.light`);
    for (const f of fields) assert.equal(preset[f].toUpperCase(), j[f], `${preset.id}.${f}`);
  }
});

test('parity: config defaults and clamps match the Android reader', () => {
  const cfgBlock = renderer.slice(renderer.indexOf('static final class Config'), renderer.indexOf('static final class Theme'));
  const defaults: Array<[string, unknown]> = [
    ['theme', DEFAULT_WIDGET_CONFIG.theme], ['size', DEFAULT_WIDGET_CONFIG.size], ['bgMode', DEFAULT_WIDGET_CONFIG.bgMode],
    ['bgOpacity', DEFAULT_WIDGET_CONFIG.bgOpacity], ['cornerRadius', DEFAULT_WIDGET_CONFIG.cornerRadius],
  ];
  for (const [k, v] of defaults) {
    const m = new RegExp(`${k}\\s*=\\s*("?)([\\w-]+)\\1;`).exec(cfgBlock);
    assert.ok(m, `Config.${k} default exists`);
    assert.equal(m![2], String(v), `Config.${k} default`);
  }
  assert.match(renderer, /clamp\(o\.optInt\("bgOpacity", c\.bgOpacity\), 25, 100\)/);
  assert.match(renderer, /clamp\(o\.optInt\("cornerRadius", c\.cornerRadius\), 10, 32\)/);
  const n = normalizeWidgetConfig({ bgOpacity: 3, cornerRadius: 99 });
  assert.equal(n.bgOpacity, 25);
  assert.equal(n.cornerRadius, 32);
});

test('parity: size flags, text scale and subject rows follow the Android formulas', () => {
  assert.ok(renderer.includes('b.tightHeight = b.heightDp < 100 || (userCompact && b.heightDp < 130);'));
  assert.ok(renderer.includes('b.spacious = !userCompact && (b.heightDp >= 150 || (userLarge && b.heightDp >= 115));'));
  assert.ok(renderer.includes('b.scale = userCompact ? 0.88f : (userLarge && b.heightDp >= 108 ? 1.10f : 1.0f);'));
  assert.ok(renderer.includes('if (b.heightDp < 92) b.scale = Math.min(b.scale, 0.84f);'));
  const subject = read(`${JAVA_DIR}/SubjectWidgetProvider.java`);
  assert.match(subject, /MAX_ROWS = 5/);
  assert.match(subject, /Math\.round\(48 \* Math\.max\(0\.9f, scale\)\)/);
  assert.match(subject, /\(heightDp - 52\) \/ Math\.max\(38, perRow\)/);

  const std = boundsFixed(250, 110, 'standard');
  assert.deepEqual({ t: std.tightHeight, s: std.spacious, sc: std.scale }, { t: false, s: false, sc: 1 });
  assert.equal(boundsFixed(250, 90, 'standard').tightHeight, true);
  assert.equal(boundsFixed(250, 90, 'standard').scale, 0.84);
  assert.equal(boundsFixed(250, 120, 'compact').tightHeight, true);
  assert.equal(boundsFixed(250, 120, 'compact').scale, 0.88);
  assert.equal(boundsFixed(250, 120, 'large').scale, 1.1);
  assert.equal(boundsFixed(250, 150, 'standard').spacious, true);
  assert.equal(boundsFixed(250, 200, 'compact').spacious, false);
  assert.equal(subjectRowsFor(110, 1), 1);
  assert.equal(subjectRowsFor(180, 1), 2);
  assert.equal(subjectRowsFor(250, 1), 4);
  assert.equal(subjectRowsFor(320, 1), 5);
  assert.equal(subjectRowsFor(900, 1.1), 5);
  assert.equal(subjectRowsFor(60, 0.84), 1);
});

test('parity: the Android renderer uses the real widget size (orientation aware) and exact corner radius', () => {
  assert.match(renderer, /orientation == Configuration\.ORIENTATION_LANDSCAPE/);
  assert.match(renderer, /land \? \(maxW > 0 \? maxW : minW\) : \(minW > 0 \? minW : maxW\)/);
  assert.match(renderer, /land \? \(minH > 0 \? minH : maxH\) : \(maxH > 0 \? maxH : minH\)/);
  assert.match(renderer, /float radiusPx = Math\.min\(Math\.min\(w, h\) \* 0\.5f, cfg\.cornerRadius \* k\);/);
  assert.ok(!/cfg\.cornerRadius \* \(w \/ 280f\)/.test(renderer), 'the old "assume 280 dp" radius is gone');
  assert.match(renderer, /views\.setInt\(rootViewId, "setBackgroundColor", Color\.TRANSPARENT\)/, 'the XML dark fill must not show through');
  for (const k of ['Study', 'Focus', 'Subject', 'Exam']) {
    assert.match(read(`${JAVA_DIR}/${k}WidgetProvider.java`), /applyBackgroundBitmap\(context, views, R\.id\.rj_widget_bg_img, R\.id\.rj_widget_\w+_root,/, `${k} passes its root`);
  }
});

test('parity: custom colours lighten / darken like Android and keep the theme palette unless the brightness class flips', () => {
  assert.equal(lightenIfDark('#102030'), '#878F97');
  assert.equal(lightenIfDark('#FFFFFF'), '#FFFFFF');
  assert.equal(darkenIfBright('#FFFFFF'), '#9E9E9E');
  assert.equal(darkenIfBright('#102030'), '#102030');
  assert.ok(hexLuminance('#FFFFFF') > 0.99 && hexLuminance('#000000') === 0);

  // dark theme + dark custom colour keeps the OCEAN ink (the old preview swapped to Obsidian ink)
  const ocean = WIDGET_THEME_PRESETS.find(p => p.id === 'ocean')!;
  const t = resolveWidgetThemePreview({ ...DEFAULT_WIDGET_CONFIG, theme: 'ocean', bgMode: 'custom-color', customBgColor: '#102030' }, 'dark');
  assert.equal(t.titleText, ocean.titleText);
  assert.equal(t.bgStart, '#102030');
  // bright custom colour on a dark theme flips to the Light ink
  const flip = resolveWidgetThemePreview({ ...DEFAULT_WIDGET_CONFIG, theme: 'ocean', bgMode: 'custom-color', customBgColor: '#F8FAFC' }, 'dark');
  assert.equal(flip.light, true);
  assert.equal(flip.titleText, WIDGET_THEME_PRESETS.find(p => p.id === 'light')!.titleText);
  // accent: lightened on dark themes, darkened on light ones, always the bar start colour
  const acc = resolveWidgetThemePreview({ ...DEFAULT_WIDGET_CONFIG, theme: 'obsidian', accentColor: '#102030' }, 'dark');
  assert.equal(acc.primaryStat, '#878F97');
  assert.equal(acc.progressStart, '#102030');
  assert.equal(acc.ctaText, acc.primaryStat);
  assert.equal(argbToCss('#40343C4A'), 'rgba(52,60,74,0.251)');
  assert.equal(argbToCss('#38BDF8'), '#38BDF8');
});

// ───────────────────────── config normalisation ─────────────────────────

test('config: garbage in storage can never break the preview or the widget', () => {
  localStorage.clear();
  localStorage.setItem(WIDGET_CONFIG_KEY, JSON.stringify({
    theme: 'neon', size: 'huge', bgMode: 'plaid', customBgColor: 'red', customGradientEnd: '#12', bgOpacity: 'abc', cornerRadius: -5,
    showBorder: 'yes', accentColor: 'blue', headerIdentity: 'x', headerTitle: 'A'.repeat(60), subjectLogoShape: 'star', showStreak: 0,
  }));
  const c = loadWidgetConfig();
  // unreadable values fall back to the defaults; a number that is only out of range is clamped (-5 -> 10, like Android)
  assert.deepEqual({ ...c, headerTitle: c.headerTitle.length }, { ...DEFAULT_WIDGET_CONFIG, cornerRadius: 10, headerTitle: 24 });
  localStorage.setItem(WIDGET_CONFIG_KEY, '{not json');
  assert.deepEqual(loadWidgetConfig(), DEFAULT_WIDGET_CONFIG);
  const ok = normalizeWidgetConfig({ theme: 'royal', cornerRadius: 17.6, bgOpacity: '60', accentColor: ' #abcdef ', showStreak: false });
  assert.equal(ok.theme, 'royal');
  assert.equal(ok.cornerRadius, 18);
  assert.equal(ok.bgOpacity, 60);
  assert.equal(ok.accentColor, '#ABCDEF');
  assert.equal(ok.showStreak, false);
});

// ───────────────────────── dates and exam counting ─────────────────────────

test('dates: the local day key does not use the UTC day', () => {
  assert.equal(localDayKey(new Date(2026, 11, 10, 0, 30)), '2026-12-10');
  assert.equal(localDayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('exam days: today, tomorrow, later and finished exams read correctly and match the Dashboard number', () => {
  const now = new Date(2026, 11, 10, 10, 0, 0); // Thu 10 Dec 2026, 10:00 local
  assert.equal(calendarDaysUntil('2026-12-10', now), 0);
  assert.equal(calendarDaysUntil('2026-12-11', now), 1);
  assert.equal(calendarDaysUntil('2026-12-09', now), -1);
  assert.ok(Number.isNaN(calendarDaysUntil('soon', now)));
  assert.equal(examDaysLeft('2026-12-09', now), -1);
  assert.equal(examDaysLeft('2026-12-10', now), 0);
  // same rule as getDaysRemaining (counted to the end of the exam day): tomorrow reads 2, in a week reads 8
  assert.equal(examDaysLeft('2026-12-11', now), 2);
  assert.equal(examDaysLeft('2026-12-17', now), 8);
  assert.equal(examDaysLabel(-1), 'Exam Done');
  assert.equal(examDaysLabel(0), 'TODAY!');
  assert.equal(examDaysLabel(1), '1 Day Left');
  assert.equal(examDaysLabel(5), '5 Days Left');
  assert.equal(examDaysLabel(Number.NaN), 'Set Date');
  assert.equal(examTargetPace(5, 50), '⚡ Target: 300 Qs / day');
  assert.equal(examTargetPace(100, 50), '⚡ Target: 20 Qs / day');
  assert.equal(examTargetPace(0, 50), '⚡ Exam Day!');
  // the Java side uses the same rule
  assert.match(renderer, /static int examDaysLeft\(String iso\)/);
  assert.match(renderer, /if \(cal < 0\) return -1;/);
  assert.match(renderer, /end\.set\([^;]*23, 59, 59\);/);
  assert.match(renderer, /Math\.max\(1, \(int\) Math\.ceil\(diff \/ 86400000\.0\)\)/);
  assert.match(renderer, /return days == 1 \? "1 Day Left" : days \+ " Days Left";/);
});

test('exam widget: a finished exam never stays on the widget; the nearest exam from today on wins', () => {
  const now = new Date(2026, 11, 10, 10, 0, 0);
  const exams = [
    { id: 'old', date: '2026-11-30', time: '09:00' },
    { id: 'later', date: '2027-01-15', time: '09:00' },
    { id: 'today-pm', date: '2026-12-10', time: '14:00' },
    { id: 'soon', date: '2026-12-20', time: '09:00' },
  ];
  assert.equal(pickNextExam(exams, now)?.id, 'today-pm');
  assert.equal(pickNextExam(exams.filter(e => e.id !== 'today-pm'), now)?.id, 'soon');
  assert.equal(pickNextExam([{ id: 'old', date: '2026-11-30' }], now), null);
  assert.equal(pickNextExam([], now), null);
});

// ───────────────────────── preview data mirrors the Android providers ─────────────────────────

const baseStats = (over: Partial<WidgetStats> = {}): WidgetStats => ({
  todayQuestions: 36, targetQuestions: 50, streakDays: 4, masteryPercent: 62, todayMinutes: 25, totalMinutes: 540,
  subjects: [
    { id: 'a', name: '💊 Pharmacology', icon: '💊', color: '#102030', percent: 71, solvedQuestions: 40, totalQuestions: 80, totalMinutes: 90 },
    { id: 'b', name: 'Anatomy', icon: '🦴', color: '#F5E6A8', percent: 55, solvedQuestions: 10, totalQuestions: 60, totalMinutes: 30 },
    { id: 'c', name: 'OBG', icon: '🤰', color: '#38BDF8', percent: 80, solvedQuestions: 5, totalQuestions: 20, totalMinutes: 12 },
  ],
  appTheme: 'dark',
  widgetConfig: { ...DEFAULT_WIDGET_CONFIG },
  ...over,
});

test('preview data: pinned subjects come first in pinned order, otherwise all, otherwise the active one', () => {
  const s = baseStats({ widgetSubjectIds: ['c', 'zzz', 'a'] });
  assert.deepEqual(collectWidgetSubjects(s).map(x => x.id), ['c', 'a']);
  assert.deepEqual(collectWidgetSubjects(baseStats()).map(x => x.id), ['a', 'b', 'c']);
  assert.deepEqual(collectWidgetSubjects(baseStats({ subjects: [], activeSubject: { id: 'z', name: 'Z', percent: 1 } })).map(x => x.id), ['z']);
  assert.deepEqual(collectWidgetSubjects(baseStats({ subjects: [] })), []);
  assert.equal(stripLeadingDuplicateIcon('💊 Pharmacology', '💊'), 'Pharmacology');
  assert.equal(stripLeadingDuplicateIcon('Pharmacology', '💊'), 'Pharmacology');
});

test('preview data: numbers saved on an earlier day read as zero today (the widget must not show yesterday as today)', () => {
  const now = new Date(2026, 11, 10, 9, 0, 0);
  const same = statsToPreviewData(baseStats({ dayKey: '2026-12-10' }), DEFAULT_WIDGET_CONFIG, false, { now });
  assert.equal(same.todayQuestions, 36);
  const old = statsToPreviewData(baseStats({ dayKey: '2026-12-09' }), DEFAULT_WIDGET_CONFIG, false, { now });
  assert.equal(old.todayQuestions, 0);
  assert.equal(old.todayMinutes, 0);
  assert.equal(old.totalMinutes, 540, 'lifetime numbers are untouched');
  assert.equal(old.streakDays, 4);
  assert.equal(statsToPreviewData(baseStats(), DEFAULT_WIDGET_CONFIG, false, { now }).todayQuestions, 36, 'no dayKey: nothing is zeroed');
  // Android does the same
  assert.match(renderer, /static boolean isStaleDay\(JSONObject root\)/);
  assert.match(read(`${JAVA_DIR}/StudyWidgetProvider.java`), /staleDay \? 0 : Math\.max\(0, obj\.optInt\("todayQuestions"/);
  assert.match(read(`${JAVA_DIR}/StudyWidgetProvider.java`), /todayMins = staleDay \? 0/);
});

test('preview data: subject colours are made readable on the widget background like Android does', () => {
  const dark = statsToPreviewData(baseStats(), DEFAULT_WIDGET_CONFIG, false).subjects;
  assert.equal(dark[0].color, lightenIfDark('#102030'));
  assert.equal(dark[0].name, 'Pharmacology');
  const light = statsToPreviewData(baseStats(), DEFAULT_WIDGET_CONFIG, true).subjects;
  assert.equal(light[1].color, darkenIfBright('#F5E6A8'));
});

test('preview data: with no exam the widget invites you to set one; with an exam it recounts the days itself', () => {
  const none = statsToPreviewData(baseStats(), DEFAULT_WIDGET_CONFIG, false);
  assert.deepEqual(none.exam, { title: 'Upcoming Exam', dateLabel: 'Not set', daysLabel: 'Set Date', pace: '⚡ Tap to schedule your exam' });
  const now = new Date(2026, 11, 10, 10, 0, 0);
  const withExam = statsToPreviewData(baseStats({ examTarget: { title: 'NORCET 11', date: '2026-12-17', dateISO: '2026-12-17', dateLabel: '17 Dec 2026', daysRemaining: 99, targetPace: 'old text' } }), DEFAULT_WIDGET_CONFIG, false, { now });
  assert.equal(withExam.exam.daysLabel, '8 Days Left', 'the saved 99 is replaced by today\'s count');
  assert.equal(withExam.exam.dateLabel, '17 Dec 2026');
  assert.equal(withExam.exam.pace, '⚡ Target: 188 Qs / day');
  const over = statsToPreviewData(baseStats({ examTarget: { title: 'Old', date: '2026-12-01', dateISO: '2026-12-01', daysRemaining: 0 } }), DEFAULT_WIDGET_CONFIG, false, { now });
  assert.equal(over.exam.daysLabel, 'Exam Done');
  assert.equal(over.exam.pace, '⚡ Add your next exam date');
  const noIso = statsToPreviewData(baseStats({ examTarget: { title: 'X', date: '5 Jan', daysRemaining: 4, targetPace: '⚡ Target: 50 Qs / day' } }), DEFAULT_WIDGET_CONFIG, false, { now });
  assert.equal(noIso.exam.daysLabel, '4 Days Left');
  assert.equal(noIso.exam.pace, '⚡ Target: 50 Qs / day');
});

test('preview data: quick quiz status follows the total-time switch', () => {
  assert.equal(statsToPreviewData(baseStats(), DEFAULT_WIDGET_CONFIG, false).focus.status, '⏱ Total 9h');
  assert.equal(statsToPreviewData(baseStats(), { ...DEFAULT_WIDGET_CONFIG, showTotalTime: false }, false).focus.status, 'Practice Ready');
  assert.equal(statsToPreviewData(baseStats({ timerStatus: 'Ready!', timerDisplay: '⚡ 10 Qs' }), DEFAULT_WIDGET_CONFIG, false).focus.timer, '⚡ 10 Qs');
});

// ───────────────────────── size presets ─────────────────────────

test('size presets: never below what the provider declares, and the default is one of the options', () => {
  const min: Record<string, [number, number]> = { study: [180, 110], subject: [180, 110], exam: [180, 80], focus: [140, 110] };
  for (const kind of ['study', 'subject', 'exam', 'focus'] as const) {
    const info = read(`android-res/xml/rj_${kind}_widget_info.xml`);
    const minH = Number(/android:minHeight="(\d+)dp"/.exec(info)![1]);
    const minResizeW = Number(/android:minResizeWidth="(\d+)dp"/.exec(info)![1]);
    for (const o of WIDGET_SIZE_OPTIONS[kind]) {
      assert.ok(o.heightDp >= Math.min(minH, min[kind][1]), `${kind} ${o.id} height`);
      assert.ok(o.widthDp >= Math.min(minResizeW, min[kind][0]) - 1, `${kind} ${o.id} width`);
    }
    assert.ok(WIDGET_SIZE_OPTIONS[kind].some(o => o.id === widgetSizeOption(kind).id));
  }
  assert.equal(widgetSizeOption('subject', '4x4').heightDp, 250);
  assert.equal(widgetSizeOption('study', 'nope').id, '4x2');
});

// ───────────────────────── sync layer ─────────────────────────

test('sync: the payload carries the local day, and the Studio can read the last numbers that were pushed', () => {
  const seen: number[] = [];
  const off = subscribeWidgetStats(() => seen.push(1));
  const stats = baseStats();
  updateNativeWidgets(stats);
  assert.equal(getLastWidgetStats(), stats);
  assert.equal(seen.length, 1);
  off();
  updateNativeWidgets({ ...stats });
  assert.equal(seen.length, 1, 'unsubscribed');

  const payload = JSON.parse(buildWidgetPayload(stats, new Date(2026, 11, 10, 3, 0, 0).getTime()));
  assert.equal(payload.dayKey, '2026-12-10');
  assert.equal(payload.todayTopics, 36);
  assert.equal(payload.syllabusPercent, 62);
  assert.equal(payload.widgetConfig.theme, 'auto');
  assert.equal(JSON.parse(buildWidgetPayload({ ...stats, dayKey: '2026-01-01' })).dayKey, '2026-01-01');
});

test('sync: outside the Android app the native preview says so instead of throwing', async () => {
  assert.equal(isNativeWidgetPreviewAvailable(), false);
  const r = await renderNativeWidgetPreview('study', baseStats());
  assert.equal(r.ok, false);
  assert.match(r.error || '', /Android app/);
  assert.equal(await inspectNativeWidgets(), null);
});

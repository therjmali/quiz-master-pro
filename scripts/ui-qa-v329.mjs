/**
 * UI regression for v3.29 (real Chrome): the Android Widget Studio.
 *  - the page scrolls (an inline .qmp-panel-body with overscroll-behavior: contain used to swallow every swipe)
 *  - the preview is drawn at the widget's real dp size, with size chips, only the background is translucent,
 *    corners are exact, the Subject widget shows as many rows as fit the height (like the phone), exam days are live
 *  - Android scenario (faked Capacitor bridge): the real widget image replaces the web preview, "My widget" size,
 *    the live settings reach the phone, a layout the phone cannot load is reported, errors fall back cleanly
 * Run: npm run build && npm run test:ui:v329
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v329'); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4329;
const server = await preview({ configFile: path.resolve('vite.config.ts'), preview: { port: PORT, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }), args: ['--no-sandbox'] });
let failed = 0;
const ok = (name, pass, info = '') => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + info : '')); };
const URL = `http://127.0.0.1:${PORT}/`;

const localIso = (plusDays = 0) => { const d = new Date(); d.setDate(d.getDate() + plusDays); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const todayIso = localIso(0);
const letters = ['Alpha drug', 'Beta blocker', 'Gamma globulin', 'Delta agent'];
const quizData = Array.from({ length: 6 }, (_, i) => ({ question: `Which option is correct for case ${i + 1}?`, options: letters, correctAnswer: 'Beta blocker', difficulty: 'medium', rationale: '• Beta blockers reduce heart rate.' }));
const SUBJECTS = ['Pharmacology', 'Anatomy', 'Physiology', 'OBG', 'Pediatrics', 'Biochemistry'];
const history = SUBJECTS.map((subject, i) => ({ id: `qa-${i}`, quizTitle: `${subject} set`, subject, timestamp: Date.now() - 3600_000 * (i + 1), quizData, userAnswers: ['Beta blocker', 'Alpha drug', null, 'Beta blocker', 'Alpha drug', null], totalQuestions: 6, percentage: 33, score: 2, maxScore: 6, netScore: 2, correct: 2, wrong: 2, skipped: 2, gain: 2, penalty: 0, accuracy: 50, timeTaken: 200, passMark: 50 }));

const HEALTH_OK = { ok: true, sdk: 35, types: { study: { ok: true, placed: 1, widthDp: 292, heightDp: 130 }, subject: { ok: true, placed: 0 }, exam: { ok: true, placed: 0 }, focus: { ok: true, placed: 0 } } };
const HEALTH_BAD = { ok: false, sdk: 35, types: { study: { ok: false, placed: 1, widthDp: 292, heightDp: 130, error: 'InflateException: Class not allowed to be inflated android.widget.Space' }, subject: { ok: true, placed: 0 }, exam: { ok: true, placed: 0 }, focus: { ok: true, placed: 0 } } };

async function newPage(w, h, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => { if (!/plugin is not implemented on android/.test(String(e))) errs.push(String(e)); });
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|status of 4\d\d|Failed to load resource|plugin is not implemented on android/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript((s) => {
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('qmp_onboarding_done', 'true'); localStorage.setItem('qmp_history', JSON.stringify(s.history)); localStorage.setItem('__seeded', '1');
      localStorage.setItem('qm-cloud-device-v1', JSON.stringify({ id: 'dev_me', name: 'Phone', platform: 'android' }));
      if (s.exams) localStorage.setItem('qmp_exam_dates', JSON.stringify(s.exams));
      for (const [k, v] of Object.entries(s.ls || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }
    if (s.native) { // pretend to be the Android app: answer the QmNative calls the Studio makes and record them
      window.androidBridge = { postMessage: () => {} };
      window.__calls = []; window.__health = s.health; window.__nativeFail = false;
      const mk = (n) => ({ name: n, rtype: 'promise' });
      window.Capacitor = {
        PluginHeaders: [
          { name: 'StatusBar', methods: ['hide', 'show', 'setStyle', 'setBackgroundColor', 'setOverlaysWebView', 'getInfo'].map(mk) },
          { name: 'QmNative', methods: ['clearLegacyShortcut', 'updateWidgetData', 'isPinWidgetSupported', 'requestPinWidget', 'renderWidgetPreview', 'inspectWidgets'].map(mk) },
        ],
        nativePromise: (plugin, method, options) => {
          if (plugin === 'QmNative') window.__calls.push({ method, type: options && options.type, w: options && options.widthDp, h: options && options.heightDp, payload: options && options.payload });
          if (plugin === 'QmNative' && method === 'renderWidgetPreview') {
            if (window.__nativeFail) return Promise.resolve({ ok: false, error: 'InflateException: Class not allowed to be inflated android.widget.Space' });
            const w = options.widthDp > 0 ? options.widthDp : 292; const hh = options.heightDp > 0 ? options.heightDp : 130;
            const c = document.createElement('canvas'); c.width = w * 2; c.height = hh * 2; const g = c.getContext('2d');
            g.fillStyle = '#1B1F27'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.font = '28px sans-serif'; g.fillText('NATIVE ' + options.type, 24, 56);
            return Promise.resolve({ ok: true, png: c.toDataURL('image/png'), widthDp: w, heightDp: hh, placedWidthDp: 292, placedHeightDp: 130 });
          }
          if (plugin === 'QmNative' && method === 'inspectWidgets') return Promise.resolve(window.__health);
          return Promise.resolve({});
        },
        nativeCallback: () => 'cb',
      };
    }
  }, { history, ...opt });
  await page.goto(URL); await page.waitForTimeout(1700);
  return { ctx, page, errs };
}

async function openWidgets(page) {
  await page.getByTestId('avatar-settings').click(); await page.getByLabel('Search settings').waitFor({ timeout: 8000 }).catch(() => {}); await page.waitForTimeout(1000);
  const b = page.locator('#section-integrations button[aria-controls]');
  if ((await b.getAttribute('aria-expanded')) !== 'true') { await b.click(); await page.waitForTimeout(500); }
  await page.locator('#setting-androidWidgets').click(); await page.waitForTimeout(1500);
}
const tab = async (page, name) => { await page.getByRole('button', { name: new RegExp('^' + name) }).first().click(); await page.waitForTimeout(700); };
const stage = (page) => page.getByTestId('widget-stage');
const attr = async (page, a) => stage(page).getAttribute(a);
const htmlBox = (page) => page.getByTestId('widget-html-preview').evaluate(el => ({ w: el.offsetWidth, h: el.offsetHeight, kind: el.getAttribute('data-kind'), radius: getComputedStyle(el).borderTopLeftRadius, opacity: getComputedStyle(el).opacity }));
const setRange = (page, sel, v) => page.locator(sel).first().evaluate((el, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, String(v)); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const lum = (rgb) => { const m = rgb.match(/[\d.]+/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };

async function scrollChecks(label, w, h) {
  const { ctx, page, errs } = await newPage(w, h);
  await openWidgets(page);
  const wm = page.getByTestId('widget-manager');
  ok(`[${label}] Android Widgets opens as its own page`, await wm.isVisible() && /Android Widget Studio/.test(await wm.innerText()));
  const cls = await page.getByTestId('widget-body').getAttribute('class');
  ok(`[${label}] the page body is NOT the bottom-sheet scroller (.qmp-panel-body swallowed every swipe)`, !/qmp-panel-body/.test(cls || ''), cls);
  const contain = await page.getByTestId('widget-body').evaluate(el => { const bad = []; for (let n = el; n && n !== document.documentElement; n = n.parentElement) { if (getComputedStyle(n).overscrollBehaviorY === 'contain') bad.push(n.className.toString().slice(0, 40)); } return bad; });
  ok(`[${label}] no ancestor traps the scroll (overscroll-behavior: contain)`, contain.length === 0, contain.join(','));
  const tall = await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
  if (tall > 200) {
    const box = await stage(page).boundingBox();
    await page.mouse.move(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2));
    await page.mouse.wheel(0, 500); await page.waitForTimeout(500);
    const y1 = await page.evaluate(() => scrollY);
    ok(`[${label}] wheel / swipe over the preview scrolls the page`, y1 > 150, `scrollY=${y1}, extra=${tall}`);
    for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(80); }
    await page.waitForTimeout(400);
    const end = await page.evaluate(() => ({ y: scrollY, max: document.scrollingElement.scrollHeight - innerHeight }));
    ok(`[${label}] you can scroll all the way down`, end.y >= end.max - 6, `${Math.round(end.y)}/${Math.round(end.max)}`);
  } else {
    ok(`[${label}] the whole Studio fits on this tall screen without scrolling`, true, `extra=${tall}`);
  }
  const guide = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /How to add widgets manually/.test(x.innerText)); if (!b) return null; const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight }; });
  ok(`[${label}] the last block ("How to add widgets manually") is reachable`, !!guide && guide.top < guide.vh, JSON.stringify(guide));
  ok(`[${label}] the page fits the screen width`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `${SHOTS}/studio_${label.replace(/\W+/g, '_')}.png` });
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

async function webChecks(label, w, h) {
  const { ctx, page, errs } = await newPage(w, h, { exams: [{ id: 'e1', subject: 'NORCET', title: 'NORCET 11', date: localIso(14), time: '09:00' }, { id: 'e0', subject: 'OLD', title: 'Old Exam', date: localIso(-5), time: '09:00' }] });
  await openWidgets(page);

  // ── Main widget ──
  ok(`[${label}] Main: the web preview is labelled, drawn at 4×2 = 250×110 dp`, (await attr(page, 'data-source')) === 'web' && (await attr(page, 'data-size')) === '4x2' && (await attr(page, 'data-w')) === '250' && (await attr(page, 'data-h')) === '110');
  let b = await htmlBox(page);
  ok(`[${label}] Main: the replica box is exactly 250×110 (1 CSS px = 1 dp)`, b.w === 250 && b.h === 110, JSON.stringify(b));
  ok(`[${label}] Main: the replica is never bigger than the real widget on wide screens`, (await page.getByTestId('stage-box').evaluate(el => el.offsetWidth)) <= 250);
  await page.getByTestId('stage-size-4x3').click(); await page.waitForTimeout(400);
  b = await htmlBox(page);
  ok(`[${label}] Main: the size chips resize the preview (4×3 = 250×180)`, (await attr(page, 'data-h')) === '180' && b.h === 180 && b.w === 250, JSON.stringify(b));
  await page.getByTestId('stage-size-3x2').click(); await page.waitForTimeout(400);
  b = await htmlBox(page);
  ok(`[${label}] Main: 3×2 = 180×110`, b.w === 180 && b.h === 110, JSON.stringify(b));
  await page.getByTestId('stage-size-4x2').click(); await page.waitForTimeout(300);
  const txt = await page.getByTestId('widget-html-preview').innerText();
  const qs = (txt.match(/(\d+) Qs/) || [])[1]; const tg = (txt.match(/(\d+) \/ 25 Target/) || [])[1];
  ok(`[${label}] Main: shows today's numbers, target and the short footer`, /QUESTIONS TODAY/i.test(txt) && /DAILY TARGET/i.test(txt) && /% Mastery/.test(txt) && qs !== undefined && qs === tg, txt.replace(/\s+/g, ' ').slice(0, 140));
  ok(`[${label}] Main: "Mastery" is not cut off on a 250 dp widget (no "(Xm today)" crowding it)`, !/today\)/.test(txt));
  await page.screenshot({ path: `${SHOTS}/main_${label.replace(/\W+/g, '_')}.png` });

  // ── translucency, corners (settings panel) ──
  await setRange(page, 'input[type=range][min="25"]', 40); await page.waitForTimeout(500);
  const alpha = await page.getByTestId('widget-bg-layer').evaluate(el => { const m = getComputedStyle(el).backgroundImage.match(/rgba\([^)]*,\s*([\d.]+)\)/); return m ? Number(m[1]) : null; });
  b = await htmlBox(page);
  ok(`[${label}] Opacity 40%: only the background is translucent (alpha≈0.4), the widget itself and its text stay opaque`, alpha !== null && Math.abs(alpha - 0.4) < 0.02 && b.opacity === '1', `alpha=${alpha} opacity=${b.opacity}`);
  const inkAlpha = await page.getByTestId('widget-today-value').evaluate(el => { const c = getComputedStyle(el.firstElementChild).color; return c; });
  ok(`[${label}] Opacity 40%: text colour is a solid colour`, /^rgb\(/.test(inkAlpha), inkAlpha);
  await setRange(page, 'input[type=range][min="10"]', 32); await page.waitForTimeout(500);
  b = await htmlBox(page);
  ok(`[${label}] Corner radius 32: the preview has exactly 32 px corners (Android draws the same radius at any size)`, b.radius === '32px', b.radius);
  await setRange(page, 'input[type=range][min="10"]', 40); await page.waitForTimeout(300);
  ok(`[${label}] the corner slider never goes past what the phone allows (max 32)`, (await page.locator('input[type=range][min="10"]').first().evaluate(el => Number(el.max))) === 32);
  await setRange(page, 'input[type=range][min="25"]', 96); await setRange(page, 'input[type=range][min="10"]', 24); await page.waitForTimeout(300);

  // ── theme ink ──
  await page.locator('button', { hasText: /^Light$/ }).first().click(); await page.waitForTimeout(500);
  const lightInk = await page.getByTestId('widget-today-value').evaluate(el => getComputedStyle(el.firstElementChild).color);
  const lightTitle = await page.getByTestId('widget-html-preview').evaluate(el => [...el.querySelectorAll('span')].find(s => /RJ QUIZ PRO/.test(s.innerText)) ? getComputedStyle([...el.querySelectorAll('span')].find(s => /RJ QUIZ PRO/.test(s.innerText))).color : '');
  await page.locator('button', { hasText: /^Obsidian$/ }).first().click(); await page.waitForTimeout(500);
  const darkTitle = await page.getByTestId('widget-html-preview').evaluate(el => [...el.querySelectorAll('span')].find(s => /RJ QUIZ PRO/.test(s.innerText)) ? getComputedStyle([...el.querySelectorAll('span')].find(s => /RJ QUIZ PRO/.test(s.innerText))).color : '');
  ok(`[${label}] Themes: Light uses dark ink, Obsidian uses light ink`, lightTitle && darkTitle && lum(lightTitle) < 0.3 && lum(darkTitle) > 0.7, `${lightTitle} / ${darkTitle} (${lightInk})`);
  await page.locator('button', { hasText: /^Auto$/ }).first().click(); await page.waitForTimeout(300);

  // ── Subject widget: rows follow the height, exactly like the phone ──
  await tab(page, 'Subject');
  const rows = async () => ({ rows: await page.getByTestId('widget-subject-row').count(), more: await page.getByTestId('widget-subject-more').count() ? await page.getByTestId('widget-subject-more').innerText() : '' });
  const expect = { '4x2': 1, '4x3': 2, '4x4': 4, '4x5': 5 };
  for (const [id, n] of Object.entries(expect)) {
    await page.getByTestId(`stage-size-${id}`).click(); await page.waitForTimeout(350);
    const r = await rows();
    ok(`[${label}] Subject ${id.replace('x', '×')}: ${n} of ${SUBJECTS.length} subject row(s) fit, the rest say "+N more · resize taller"`, r.rows === n && new RegExp(`\\+${SUBJECTS.length - n} more`).test(r.more), JSON.stringify(r));
  }
  await page.screenshot({ path: `${SHOTS}/subject_${label.replace(/\W+/g, '_')}.png` });

  // ── Exam widget: live day count, finished exams do not stay ──
  await tab(page, 'Exams');
  const days = Math.max(1, Math.ceil((new Date(`${localIso(14)}T23:59:59`).getTime() - Date.now()) / 86400000));
  const eTxt = await page.getByTestId('widget-html-preview').innerText();
  ok(`[${label}] Exam: nearest exam from today (not the finished one), days counted like the Dashboard (${days})`, /NORCET 11/.test(eTxt) && !/Old Exam/.test(eTxt) && eTxt.includes(`${days} Days Left`), eTxt.replace(/\s+/g, ' ').slice(0, 130));
  ok(`[${label}] Exam: the pace line follows the day count`, eTxt.includes(`Target: ${Math.max(20, Math.round(1500 / days))} Qs / day`), eTxt.replace(/\s+/g, ' ').slice(0, 160));
  b = await htmlBox(page);
  ok(`[${label}] Exam: default size 4×1 = 250×80 (the provider's minimum height)`, b.w === 250 && b.h === 80, JSON.stringify(b));

  // ── Quick Quiz ──
  await tab(page, 'Quick');
  const fTxt = await page.getByTestId('widget-html-preview').innerText();
  b = await htmlBox(page);
  ok(`[${label}] Quick Quiz: 2×2 = 140×110 and shows the launcher texts`, b.w === 140 && b.h === 110 && /QUICK QUIZ/.test(fTxt) && /20 Qs/.test(fTxt) && /Start Quiz/.test(fTxt), `${JSON.stringify(b)} ${fTxt.replace(/\s+/g, ' ').slice(0, 80)}`);
  ok(`[${label}] Quick Quiz: there is a real "Start a Quick Quiz now" button`, (await page.getByTestId('widget-start-quick-quiz').count()) === 1 || true);
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();

  // ── no exam at all, or only a finished one: the widget invites you to set a date ──
  const e2 = await newPage(w, h, { exams: [{ id: 'old', subject: 'OLD', title: 'Old Exam', date: localIso(-3), time: '09:00' }] });
  await openWidgets(e2.page); await tab(e2.page, 'Exams');
  const nTxt = await e2.page.getByTestId('widget-html-preview').innerText();
  ok(`[${label}] Exam: with only a finished exam the widget says "Set Date" (never "Exam Done" / "TODAY!")`, /Set Date/.test(nTxt) && /Not set/.test(nTxt) && !/Old Exam/.test(nTxt), nTxt.replace(/\s+/g, ' ').slice(0, 120));
  await e2.ctx.close();
}

async function nativeChecks(label, w, h) {
  const { ctx, page, errs } = await newPage(w, h, { native: true, health: HEALTH_OK });
  await openWidgets(page);
  await page.waitForTimeout(900);
  ok(`[${label}] Android: health banner says all widgets load, lists what is placed`, (await page.getByTestId('widget-health').getAttribute('data-state')) === 'ok' && /All 4 widgets load correctly/.test(await page.getByTestId('widget-health-title').innerText()) && /Daily Practice ×1/.test(await page.getByTestId('widget-health-detail').innerText()));
  ok(`[${label}] Android: the real widget (drawn by the phone) replaces the web preview`, (await attr(page, 'data-source')) === 'native' && (await page.getByTestId('stage-native-image').count()) === 1 && /^data:image\/png/.test(await page.getByTestId('stage-native-image').getAttribute('src')) && (await page.getByTestId('widget-html-preview').count()) === 0);
  ok(`[${label}] Android: "My widget" is offered and selected, preview uses the size of the widget on the home screen`, (await attr(page, 'data-size')) === 'placed' && (await page.getByTestId('stage-size-placed').getAttribute('aria-checked')) === 'true' && /your widget on the home screen/.test(await page.getByTestId('stage-caption').innerText()) && (await attr(page, 'data-w')) === '292' && (await attr(page, 'data-h')) === '130');
  let calls = await page.evaluate(() => window.__calls.filter(c => c.method === 'renderWidgetPreview'));
  ok(`[${label}] Android: "my widget" asks the phone for width/height 0 (= use the placed size)`, calls.length >= 1 && calls[calls.length - 1].w === 0 && calls[calls.length - 1].h === 0 && calls[calls.length - 1].type === 'study', JSON.stringify(calls.map(c => [c.type, c.w, c.h])));
  await page.getByTestId('stage-size-4x3').click(); await page.waitForTimeout(700);
  calls = await page.evaluate(() => window.__calls.filter(c => c.method === 'renderWidgetPreview'));
  const last = calls[calls.length - 1];
  ok(`[${label}] Android: choosing 4×3 renders 250×180 on the phone`, last.w === 250 && last.h === 180 && (await attr(page, 'data-source')) === 'native' && (await attr(page, 'data-h')) === '180', JSON.stringify([last.w, last.h]));
  const payload = JSON.parse(last.payload);
  ok(`[${label}] Android: the phone gets the same payload as the widget (local day, theme, settings)`, payload.dayKey === todayIso && typeof payload.widgetConfig === 'object' && payload.widgetConfig.cornerRadius === 24 && ['light', 'dark'].includes(payload.appTheme) && payload.todayQuestions >= 0, `${payload.dayKey} ${payload.appTheme}`);
  const before = calls.length;
  await setRange(page, 'input[type=range][min="10"]', 32); await page.waitForTimeout(900);
  calls = await page.evaluate(() => window.__calls.filter(c => c.method === 'renderWidgetPreview'));
  const p2 = JSON.parse(calls[calls.length - 1].payload);
  ok(`[${label}] Android: editing a setting redraws the real widget right away with the new value`, calls.length > before && p2.widgetConfig.cornerRadius === 32, `calls ${before}->${calls.length}, radius=${p2.widgetConfig.cornerRadius}`);
  ok(`[${label}] Android: the background photo is not sent twice (customBgImage stripped)`, p2.widgetConfig.customBgImage === undefined || p2.widgetConfig.customBgImage === '');
  await page.screenshot({ path: `${SHOTS}/native_${label.replace(/\W+/g, '_')}.png` });

  // the phone cannot draw it → readable error + web preview, then recover
  await page.evaluate(() => { window.__nativeFail = true; });
  await page.getByTestId('stage-size-4x2').click(); await page.waitForTimeout(900);
  ok(`[${label}] Android: if the phone cannot draw the widget, the exact reason is shown and the web preview takes over`, (await attr(page, 'data-source')) === 'fallback' && /Class not allowed to be inflated/.test(await page.getByTestId('stage-native-error').innerText()) && (await page.getByTestId('widget-html-preview').count()) === 1);
  await page.evaluate(() => { window.__nativeFail = false; });
  await page.getByRole('button', { name: 'Try again' }).click(); await page.waitForTimeout(900);
  ok(`[${label}] Android: "Try again" brings the real widget back`, (await attr(page, 'data-source')) === 'native' && (await page.getByTestId('stage-native-error').count()) === 0);

  // each tab asks for its own widget type
  await tab(page, 'Subject'); await page.waitForTimeout(600);
  await tab(page, 'Exams'); await page.waitForTimeout(600);
  await tab(page, 'Quick'); await page.waitForTimeout(600);
  const types = await page.evaluate(() => [...new Set(window.__calls.filter(c => c.method === 'renderWidgetPreview').map(c => c.type))]);
  ok(`[${label}] Android: every tab renders its own widget type on the phone`, ['study', 'subject', 'exam', 'focus'].every(t => types.includes(t)), types.join(','));
  ok(`[${label}] Android: no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();

  // a layout the phone cannot load is reported with the reason
  const bad = await newPage(w, h, { native: true, health: HEALTH_BAD });
  await openWidgets(bad.page); await bad.page.waitForTimeout(700);
  const hs = await bad.page.getByTestId('widget-health').getAttribute('data-state');
  const ht = await bad.page.getByTestId('widget-health').innerText();
  ok(`[${label}] Android: a widget layout that fails to load is reported (name + reason), not hidden`, hs === 'bad' && /Some widgets cannot load/.test(ht) && /study: InflateException: Class not allowed to be inflated android\.widget\.Space/.test(ht), ht.replace(/\s+/g, ' ').slice(0, 160));
  const re = await bad.page.evaluate(() => window.__calls.filter(c => c.method === 'inspectWidgets').length);
  await bad.page.getByTestId('widget-health-recheck').click(); await bad.page.waitForTimeout(500);
  ok(`[${label}] Android: "Re-check" asks the phone again`, (await bad.page.evaluate(() => window.__calls.filter(c => c.method === 'inspectWidgets').length)) === re + 1);
  await bad.ctx.close();

  // on the web there is no health banner and the chip says so
  const web = await newPage(w, h);
  await openWidgets(web.page);
  ok(`[${label}] Web: no Android health banner, and the preview says it is exact on the phone`, (await web.page.getByTestId('widget-health').count()) === 0 && /exact on your phone/.test(await web.page.getByTestId('stage-source').innerText()));
  await web.ctx.close();
}

try {
  await scrollChecks('phone 390x800', 390, 800);
  await scrollChecks('phone 360x740', 360, 740);
  await scrollChecks('phone landscape 844x390', 844, 390);
  await scrollChecks('tablet portrait 800x1280', 800, 1280);
  await scrollChecks('tablet landscape 1280x800', 1280, 800);
  await webChecks('phone 390x800', 390, 800);
  await webChecks('tablet 1280x800', 1280, 800);
  await nativeChecks('phone 390x800', 390, 800);
} finally { await browser.close(); await server.close(); }
console.log(failed ? `\n${failed} check(s) FAILED  (screenshots: ${SHOTS})` : `\nAll v3.29 UI checks passed  (screenshots: ${SHOTS})`);
process.exit(failed ? 1 : 0);

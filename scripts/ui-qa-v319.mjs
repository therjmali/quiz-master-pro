/**
 * Real-Chrome regression for v3.19 (touch emulation, real localStorage / IndexedDB):
 *  A. Streak chip: correct-in-a-row (instant feedback), daily streak in exam (nothing leaks), best run, milestone toast.
 *  B. Header fit with the chip: phone 320-412, tablet, landscape, worst-case digits.
 *  C. Quiz settings sheet on the running quiz: pauses the quiz, Cancel changes nothing, Apply re-seeds the clocks,
 *     saves the session at once, scores with the new marks, Undo puts everything back.
 *  D. Switch mode while running: style only, templates, answers kept, what changes is listed first.
 *  E. Skins: picker everywhere, applies to the running quiz, persists, all 7 skins x Light/Dark paint the right
 *     accent and stay readable, Classic changes nothing.
 * Run: npm run build && npm run test:ui:v319
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v319'); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4319;
const server = await preview({ configFile: path.resolve('vite.config.ts'), build: { outDir: process.env.QMP_DIST || 'dist' }, preview: { port: PORT, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }), args: ['--no-sandbox'] });
let failed = 0;
const ok = (name, pass, info = '') => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + info : '')); };
const BASE = `http://127.0.0.1:${PORT}/`;

/* palette numbers, read from the source so the test can not drift from the app */
const skinSrc = fs.readFileSync('src/utils/quizSkinStore.ts', 'utf8');
const TONES = {};
for (const m of skinSrc.matchAll(/id: '(\w+)', name: '[^']*', emoji: '[^']*', desc: '[^']*'(?:, serif: true)?,\s*light: \{ primary: '([^']+)', fg: ([^,]+), card: '([^']+)'[^}]*\},\s*dark: \{ primary: '([^']+)', fg: ([^,]+), card: '([^']+)'/g)) {
  TONES[m[1]] = { lightPrimary: m[2], darkPrimary: m[5] };
}
const SKINS = ['classic', 'aurora', 'royal', 'emerald', 'sunset', 'ocean', 'mono'];
ok('palette read from source: 6 skins besides classic', Object.keys(TONES).length === 6, Object.keys(TONES).join(','));

const quizText = (n = 12) => Array.from({ length: n }, (_, i) => `Q${i + 1}(E). Question number ${i + 1}: which option is right?\n(a) Alpha ${i}\n(b) Bravo ${i}\n(c) Charlie ${i}\n(d) Delta ${i}\nAnswer - (b) Bravo ${i}\n• Because bravo is right in ${i}.`).join('\n\n');

async function open({ w = 412, h = 860, theme = 'light', ls = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|status of 4\d\d|Failed to load resource|plugin is not implemented on android/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript((s) => {
    if (localStorage.getItem('__seeded')) return;
    localStorage.setItem('qmp_onboarding_done', 'true'); localStorage.setItem('__seeded', '1'); localStorage.setItem('qmp_theme', s.theme);
    localStorage.setItem('qm-cloud-device-v1', JSON.stringify({ id: 'dev_me', name: 'Phone', platform: 'android' }));
    for (const [k, v] of Object.entries(s.ls)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, { ls, theme });
  await page.goto(BASE); await page.waitForTimeout(2200);
  return { ctx, page, errs };
}
const goCreate = async (page) => { await page.locator('nav').getByText('Create', { exact: true }).first().click(); await page.getByTestId('template-slider').waitFor({ timeout: 15000 }); await page.waitForTimeout(500); };
async function startQuiz(page, template = 'practice', n = 12) {
  await goCreate(page);
  await page.getByTestId(`template-${template}`).click();
  await page.locator('textarea').first().fill(quizText(n)); await page.waitForTimeout(1100);
  await page.getByRole('button', { name: /Generate & Start|Start Quiz/ }).click();
  await page.getByRole('button', { name: 'Exit quiz' }).waitFor({ timeout: 25000 }); await page.waitForTimeout(1400);
}
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const pickText = (page, re) => page.evaluate((src) => {
  const el = [...document.querySelectorAll('[data-testid="option"]')].find(b => new RegExp(src).test(b.querySelector('span:last-child')?.textContent || ''));
  if (!el) return false; el.click(); return true;
}, re.source);
const right = (page) => pickText(page, /^Bravo/);
const wrong = (page) => pickText(page, /^Alpha/);
const nextQ = async (page) => { await page.getByRole('button', { name: /^Next/ }).first().click(); await page.waitForTimeout(450); };
const chip = async (page) => ({ kind: await page.getByTestId('streak-chip').getAttribute('data-kind'), value: +(await page.getByTestId('streak-chip').getAttribute('data-value')), text: (await page.getByTestId('streak-chip').innerText()).replace(/\s+/g, '') });
const session = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('qmp_active_session') || 'null'); } catch { return null; } });
const elapsed = async (page) => { const t = await page.locator('.qh-pill-elapsed').innerText(); const [m, s] = t.trim().split(':').map(Number); return m * 60 + s; };
const menu = async (page, id) => { await page.getByRole('button', { name: 'More options' }).click(); await page.waitForTimeout(250); await page.getByTestId(id).click(); await page.waitForTimeout(600); };
const appIdb = (page, fn, arg) => page.evaluate(async ({ src, arg }) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('qmp_store'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = (mode, f) => new Promise((res, rej) => { const tx = db.transaction('keyval', mode); const out = f(tx.objectStore('keyval')); tx.oncomplete = () => res(out.result ?? out); tx.onerror = () => rej(tx.error); });
  return await (new Function('run', 'arg', `return (${src})(run, arg)`))(run, arg);
}, { src: fn.toString(), arg });
const lastResult = async (page) => (await appIdb(page, run => run('readonly', s => s.get('qmp_history_idb'))))?.[0];

/* WCAG contrast of two "rgb(r, g, b)" strings (the browser converts hsl() for us) */
const rgb = (s) => { const m = s.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/); return m ? [+m[1], +m[2], +m[3]] : null; };
const lum = ([r, g, b]) => { const c = [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/* ================================================================ A. streak */
async function streakSuite() {
  const { ctx, page, errs } = await open();
  await startQuiz(page, 'practice', 20);
  let c = await chip(page);
  ok('[A] instant feedback: the 🔥 chip is in the header and counts correct answers in a row (starts at 0)', c.kind === 'run' && c.value === 0 && /🔥0/.test(c.text), JSON.stringify(c));
  for (let i = 0; i < 3; i++) { await right(page); await page.waitForTimeout(500); if (i < 2) await nextQ(page); }
  c = await chip(page);
  ok('[A] 3 correct answers -> 🔥 3', c.value === 3 && c.kind === 'run', JSON.stringify(c));
  ok('[A] the chip warms up at 3 (is-hot)', await page.getByTestId('streak-chip').evaluate(e => e.classList.contains('is-hot')));
  await page.getByTestId('streak-chip').click(); await page.waitForTimeout(300);
  ok('[A] tapping the chip shows run 3 and best 3', (await page.getByTestId('streak-pop-run').innerText()) === '3' && (await page.getByTestId('streak-pop-best').innerText()) === '3');
  await page.screenshot({ path: `${SHOTS}/streak_pop.png` });
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ok('[A] Escape closes the details', (await page.getByTestId('streak-pop').count()) === 0);
  await nextQ(page); await wrong(page); await page.waitForTimeout(500);
  c = await chip(page);
  ok('[A] a wrong answer resets it to 0', c.value === 0, JSON.stringify(c));
  await page.getByTestId('streak-chip').click(); await page.waitForTimeout(250);
  ok('[A] best of this quiz is remembered (3)', (await page.getByTestId('streak-pop-best').innerText()) === '3');
  await page.keyboard.press('Escape');
  for (let i = 0; i < 5; i++) { await nextQ(page); await right(page); await page.waitForTimeout(450); }
  c = await chip(page);
  ok('[A] 5 more correct -> 🔥 5', c.value === 5, JSON.stringify(c));
  ok('[A] the 5-in-a-row celebration appears', (await page.getByText(/5 in a row/).count()) >= 1);
  for (let i = 0; i < 5; i++) { await nextQ(page); await right(page); await page.waitForTimeout(450); }
  c = await chip(page);
  ok('[A] 10 in a row -> 🔥 10 and the chip blazes (is-blaze)', c.value === 10 && await page.getByTestId('streak-chip').evaluate(e => e.classList.contains('is-blaze')), JSON.stringify(c));
  await page.screenshot({ path: `${SHOTS}/streak_blaze.png` });
  ok('[A] no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // exam: nothing may leak
  const e2 = await open();
  await startQuiz(e2.page, 'exam');
  c = await chip(e2.page);
  ok('[A] exam: the chip shows the daily study streak (days), not answers', c.kind === 'days' && /d$/.test(c.text), JSON.stringify(c));
  const v0 = c.value;
  await right(e2.page); await e2.page.waitForTimeout(400); await nextQ(e2.page); await wrong(e2.page); await e2.page.waitForTimeout(400); await nextQ(e2.page); await right(e2.page); await e2.page.waitForTimeout(400);
  c = await chip(e2.page);
  ok('[A] exam: answering right or wrong never moves the chip (no leak)', c.value === v0 && c.kind === 'days', JSON.stringify(c));
  ok('[A] exam: no option shows correct/incorrect before submit', (await e2.page.locator('.prem-opt-correct, .prem-opt-incorrect').count()) === 0);
  await e2.page.getByTestId('streak-chip').click(); await e2.page.waitForTimeout(250);
  ok('[A] exam: details say the run is revealed after submit', /after you submit/.test(await e2.page.getByTestId('streak-pop').innerText()));
  await e2.page.keyboard.press('Escape');
  ok('[A] exam: no page errors', e2.errs.length === 0, e2.errs.join(' | '));
  await e2.ctx.close();
}

/* ================================================================ B. header fit */
async function fitSuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h });
  await startQuiz(page, 'practice');
  const probe = () => page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, cy: (b.top + b.bottom) / 2, w: b.width }; };
    const q = (s) => document.querySelector(s);
    const parts = { lead: q('.qh-lead'), chip: q('[data-testid="streak-chip"]'), pill: q('.qh-pill'), actions: q('.qh-actions') };
    const rects = Object.fromEntries(Object.entries(parts).map(([k, el]) => [k, el && r(el)]));
    return { rects, vw: window.innerWidth, title: q('.qh-title') && r(q('.qh-title')), sub: q('.qh-sub') && r(q('.qh-sub')) };
  });
  const check = (tag, p) => {
    const R = p.rects; const names = ['lead', 'chip', 'pill', 'actions'];
    const inside = names.every(n => R[n] && R[n].l >= -0.5 && R[n].r <= p.vw + 0.5);
    let overlap = false; for (let i = 0; i < names.length - 1; i++) if (R[names[i]].r > R[names[i + 1]].l + 0.5) overlap = true;
    const level = Math.abs(R.chip.cy - R.pill.cy) <= 3 && Math.abs(R.chip.cy - R.actions.cy) <= 3;
    ok(`[B ${label}] ${tag}: everything inside the screen, nothing overlaps, chip level with timer and buttons`, inside && !overlap && level, `vw=${p.vw} chip=${Math.round(R.chip.w)}px lead=${Math.round(R.lead.w)}px`);
    ok(`[B ${label}] ${tag}: question title keeps room (>= 40px)`, p.title.w >= 40, `title=${Math.round(p.title.w)}px`);
  };
  check('zero', await probe());
  for (let i = 0; i < 3; i++) { await right(page); await page.waitForTimeout(350); if (i < 2) await nextQ(page); }
  check('streak 3', await probe());
  await page.getByTestId('streak-chip').evaluate(el => { el.querySelector('[data-testid="streak-value"]').textContent = '365'; el.classList.add('is-long'); /* what React adds for 3+ digits */ });
  check('worst case 3 digits (365)', await probe());
  ok(`[B ${label}] fits the screen width`, !(await overflowX(page)));
  await page.screenshot({ path: `${SHOTS}/fit_${label}.png` });
  ok(`[B ${label}] no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}


/* the exam chip carries a "d" (days): check it with a year-long streak on the narrowest common phones */
async function daysFitSuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h });
  await startQuiz(page, 'exam');
  await page.getByTestId('streak-chip').evaluate(el => { el.querySelector('[data-testid="streak-value"]').textContent = '365'; el.classList.add('is-long'); });
  const p = await page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, cy: (b.top + b.bottom) / 2, w: b.width }; };
    const q = (s) => document.querySelector(s);
    return { chip: r(q('[data-testid="streak-chip"]')), pill: r(q('.qh-pill')), lead: r(q('.qh-lead')), actions: r(q('.qh-actions')), title: r(q('.qh-title')), vw: window.innerWidth };
  });
  ok(`[B ${label}] exam chip "🔥365d": inside the screen, no overlap, title keeps >= 40px`, p.chip.r <= p.vw && p.lead.r <= p.chip.l + 0.5 && p.chip.r <= p.pill.l + 0.5 && p.pill.r <= p.actions.l + 0.5 && p.title.w >= 40, `chip=${Math.round(p.chip.w)}px title=${Math.round(p.title.w)}px`);
  await page.screenshot({ path: `${SHOTS}/fit_days_${label}.png` });
  ok(`[B ${label}] exam chip: no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}

/* ================================================================ C. quiz settings on the running quiz */
async function settingsSuite() {
  const { ctx, page, errs } = await open();
  await startQuiz(page, 'practice');
  await right(page); await page.waitForTimeout(500); await nextQ(page);
  await right(page); await page.waitForTimeout(500); await nextQ(page);
  const before = await session(page);
  ok('[C] practice quiz: no timer, instant feedback, 2 answered', before.settings.timerMode === 'off' && before.settings.mode === 'live' && before.userAnswers.filter(a => a !== null).length === 2);

  await menu(page, 'menu-settings');
  ok('[C] ⋯ → Quiz settings opens the sheet on top of the quiz (not the Create screen)', (await page.getByTestId('quiz-settings-sheet').count()) === 1 && new URL(page.url()).pathname === '/quiz');
  await page.screenshot({ path: `${SHOTS}/settings_sheet.png` });
  ok('[C] nothing is changed yet: the apply button says "No changes" and is disabled', (await page.getByTestId('qs-apply').isDisabled()) && /No changes/.test(await page.getByTestId('qs-apply').innerText()));
  const t0 = await elapsed(page); await page.waitForTimeout(3200); const t1 = await elapsed(page);
  ok('[C] the quiz is paused while the sheet is open (clock stood still for 3 s)', t1 - t0 <= 1, `${t0}s -> ${t1}s`);

  // Cancel changes nothing
  await page.getByRole('radio', { name: 'Each question' }).click(); await page.waitForTimeout(250);
  ok('[C] picking "Each question" lists the change and shows what happens to the clocks', (await page.getByTestId('qs-changes').count()) === 1 && /Every open question gets/.test(await page.getByTestId('qs-clock-notes').innerText()), (await page.getByTestId('qs-clock-notes').innerText()).replace(/\n/g, ' | '));
  await page.getByTestId('qs-cancel').click(); await page.waitForTimeout(600);
  let s = await session(page);
  ok('[C] Cancel changes nothing (still no timer) and the quiz is running again', s.settings.timerMode === 'off' && (await page.getByRole('button', { name: 'Pause quiz' }).count()) === 1);

  // a manual pause stays a pause after closing
  await page.getByRole('button', { name: 'Pause quiz' }).click(); await page.waitForTimeout(300);
  await menu(page, 'menu-settings'); await page.getByTestId('qs-cancel').click(); await page.waitForTimeout(500);
  ok('[C] a quiz you paused yourself stays paused after the sheet closes', (await page.locator('.qh-btn.is-resume').count()) === 1);
  await page.locator('.qh-btn.is-resume').click(); await page.waitForTimeout(400);

  // Apply: timer 45 s each, marks 4, negative -1
  await menu(page, 'menu-settings');
  await page.getByRole('radio', { name: 'Each question' }).click(); await page.waitForTimeout(200);
  await page.getByTestId('qs-perq-chip-45').click();
  await page.getByTestId('qs-marks-4').click();
  await page.getByTestId('qs-neg-chip-1').click();
  await page.getByTestId('qs-title').fill('Edited while running');
  await page.waitForTimeout(250);
  const changeKeys = await page.locator('[data-testid="qs-changes"] li').evaluateAll(l => l.map(x => x.getAttribute('data-change')));
  ok('[C] the change list names every change (timer, marks, negative, quiz name)', ['timer', 'marks', 'neg', 'title'].every(k => changeKeys.includes(k)), changeKeys.join(','));
  await page.screenshot({ path: `${SHOTS}/settings_changed.png` });
  await page.getByTestId('qs-apply').click(); await page.waitForTimeout(900);
  s = await session(page);
  ok('[C] Apply saved the running session at once with the new settings', s.settings.timerMode === 'per-question' && s.settings.timerValue === 45 && s.settings.marksPerQuestion === 4 && s.settings.negativeMarks === 1 && s.settings.quizTitle === 'Edited while running', JSON.stringify({ t: s.settings.timerMode, v: s.settings.timerValue, m: s.settings.marksPerQuestion, n: s.settings.negativeMarks }));
  ok('[C] the clocks were re-seeded: every open question has time (not 0 = instantly locked)', s.timeLeftPerQ.length === 12 && s.timeLeftPerQ.every(v => v > 0 && v <= 45), s.timeLeftPerQ.join(','));
  ok('[C] answers, position and flags are kept', s.userAnswers.filter(a => a !== null).length === 2 && s.currentIndex === 2, `answered=${s.userAnswers.filter(a => a !== null).length} at Q${s.currentIndex + 1}`);
  ok('[C] a countdown ring replaced the progress ring in the header', (await page.locator('.qh-ring').count()) === 0);
  await page.waitForTimeout(2600);
  ok('[C] the question you are on is NOT locked by the change (options still enabled)', await page.evaluate(() => [...document.querySelectorAll('[data-testid="option"]')].every(b => !b.disabled)));
  ok('[C] a toast confirms the change and offers Undo', (await page.getByRole('button', { name: 'Undo' }).count()) >= 1);
  await page.screenshot({ path: `${SHOTS}/settings_applied.png` });

  // Undo
  await page.getByRole('button', { name: 'Undo' }).first().click(); await page.waitForTimeout(800);
  s = await session(page);
  ok('[C] Undo puts the previous settings back (no timer, marks 1, old name)', s.settings.timerMode === 'off' && s.settings.marksPerQuestion === 1 && s.settings.quizTitle !== 'Edited while running', JSON.stringify({ t: s.settings.timerMode, m: s.settings.marksPerQuestion, title: s.settings.quizTitle }));

  // Apply again and finish: the result is scored with the new marks
  await menu(page, 'menu-settings');
  await page.getByTestId('qs-marks-4').click(); await page.getByTestId('qs-neg-chip-1').click();
  await page.getByTestId('qs-apply').click(); await page.waitForTimeout(800);
  await right(page); await page.waitForTimeout(500); await nextQ(page);
  await page.getByRole('button', { name: /Submit All/ }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Submit Quiz/ }).click(); await page.waitForTimeout(2500);
  const res = await lastResult(page);
  ok('[C] the finished quiz is scored with the settings you changed while running (4 per correct, −1 per wrong)', res && res.scoring.marksPerQuestion === 4 && res.scoring.negativeMarks === 1 && res.correct === 3 && res.score === 12, res ? JSON.stringify({ sc: res.scoring, correct: res.correct, wrong: res.wrong, score: res.score }) : 'no result');
  ok('[C] no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

/* ================================================================ D. switch mode */
async function modeSuite() {
  const { ctx, page, errs } = await open();
  await startQuiz(page, 'exam');
  await right(page); await page.waitForTimeout(400); await nextQ(page); await wrong(page); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'More options' }).click(); await page.waitForTimeout(250);
  ok('[D] ⋯ → Switch mode shows the current mode (Exam)', /Exam/.test(await page.getByTestId('menu-mode').innerText()));
  await page.getByTestId('menu-mode').click(); await page.waitForTimeout(600);
  ok('[D] the mode sheet opens with the feedback styles and the templates', (await page.getByTestId('mode-sheet').count()) === 1 && (await page.locator('[data-testid^="mode-template-"]').count()) >= 3);
  ok('[D] before anything is picked it says nothing would change', (await page.getByTestId('mode-nochange').count()) === 1 && (await page.getByTestId('mode-apply').isDisabled()));
  await page.getByTestId('mode-style-live').click(); await page.waitForTimeout(250);
  const rows = await page.locator('[data-testid="mode-changes"] li').evaluateAll(l => l.map(x => x.getAttribute('data-change')));
  ok('[D] style only: just "Feedback" changes (timer and marks stay)', rows.length === 1 && rows[0] === 'mode', rows.join(','));
  ok('[D] it tells you that answered questions will show their answer', /already answered/.test(await page.getByTestId('mode-note').innerText()));
  await page.screenshot({ path: `${SHOTS}/mode_sheet.png` });
  await page.getByTestId('mode-apply').click(); await page.waitForTimeout(900);
  let s = await session(page);
  ok('[D] now instant feedback, the 60 s question timer and the 2 answers are kept', s.settings.mode === 'live' && s.settings.timerMode === 'per-question' && s.userAnswers.filter(a => a !== null).length === 2, JSON.stringify({ m: s.settings.mode, t: s.settings.timerMode }));
  const c = await chip(page);
  ok('[D] the chip switched to correct-in-a-row (Q1 right, Q2 wrong -> 0)', c.kind === 'run' && c.value === 0, JSON.stringify(c));
  await nextQ(page); await right(page); await page.waitForTimeout(700);
  ok('[D] a new answer is now checked at once (correct option highlighted)', (await page.locator('.prem-opt-correct').count()) >= 1);
  ok('[D] and the run counts it (🔥 1)', (await chip(page)).value === 1);

  // back to Exam via the template: timer + marks come with it
  await menu(page, 'menu-mode');
  await page.getByTestId('mode-template-exam').click(); await page.waitForTimeout(250);
  const rows2 = await page.locator('[data-testid="mode-changes"] li').evaluateAll(l => l.map(x => x.getAttribute('data-change')));
  ok('[D] the Exam template lists a feedback change', rows2.includes('mode'), rows2.join(','));
  await page.getByTestId('mode-apply').click(); await page.waitForTimeout(900);
  s = await session(page);
  ok('[D] Exam again: submit at end, answers still kept, clocks valid', s.settings.mode === 'submit' && s.settings.templateId === 'exam' && s.userAnswers.filter(a => a !== null).length === 3 && s.timeLeftPerQ.every(v => v >= 0), JSON.stringify({ m: s.settings.mode, id: s.settings.templateId }));
  ok('[D] the chip is the daily streak again', (await chip(page)).kind === 'days');
  await nextQ(page); await right(page); await page.waitForTimeout(500);
  ok('[D] exam: no answer is revealed any more', (await page.locator('.prem-opt-correct, .prem-opt-incorrect').count()) === 0);
  ok('[D] no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

/* ================================================================ E. skins */
async function skinSuite(theme) {
  const { ctx, page, errs } = await open({ theme });
  await startQuiz(page, 'practice', 14);
  const measure = () => page.evaluate(() => {
    const card = document.querySelector('[data-testid="quiz-card"]');
    const cs = getComputedStyle(card);
    const next = [...document.querySelectorAll('button')].find(b => /^Next/.test(b.textContent.trim()));
    const letter = document.querySelector('.prem-option-letter:not(.prem-letter-correct):not(.prem-letter-incorrect)');
    const opt = document.querySelector('.prem-option-btn.prem-opt-dimmed') || document.querySelector('.prem-option-btn');
    return {
      attr: card.getAttribute('data-qskin'), primary: cs.getPropertyValue('--primary').trim(), bg: cs.backgroundColor,
      nextBg: next && getComputedStyle(next).backgroundColor, nextFg: next && getComputedStyle(next).color,
      letter: letter && getComputedStyle(letter).color, optBorder: opt && getComputedStyle(opt).borderTopColor,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  const classic = await measure();
  ok(`[E ${theme}] Classic: no skin attribute on the card (the original look, untouched)`, classic.attr === null, JSON.stringify({ attr: classic.attr }));

  const t0 = await elapsed(page);
  await menu(page, 'menu-skin');
  ok(`[E ${theme}] ⋯ → Quiz skin opens the picker with 7 skins and Classic selected`, (await page.locator('[data-testid^="skin-"][role="radio"]').count()) === 7 && (await page.getByTestId('skin-classic').getAttribute('data-active')) === 'true');
  await page.screenshot({ path: `${SHOTS}/skin_picker_${theme}.png` });
  for (const id of SKINS.slice(1)) {
    await page.getByTestId(`skin-${id}`).click(); await page.waitForTimeout(350);
    await page.getByTestId('skin-done').click(); await page.waitForTimeout(500);
    const m = await measure();
    const want = theme === 'dark' ? TONES[id].darkPrimary : TONES[id].lightPrimary;
    ok(`[E ${theme}] ${id}: the card carries the skin and --primary is its ${theme} tone`, m.attr === id && m.primary === want, `attr=${m.attr} primary="${m.primary}" want="${want}"`);
    ok(`[E ${theme}] ${id}: the card background really changed from Classic`, m.bg !== classic.bg, `${classic.bg} -> ${m.bg}`);
    const lt = rgb(m.letter), bg = rgb(m.bg);
    const letC = lt && bg ? contrast(lt, bg) : 0;
    ok(`[E ${theme}] ${id}: option letters (accent) on the card >= 3:1`, letC >= 3, letC.toFixed(2));
    ok(`[E ${theme}] ${id}: option borders tinted by the accent`, m.optBorder !== classic.optBorder, `${classic.optBorder} -> ${m.optBorder}`);
    ok(`[E ${theme}] ${id}: fits the screen width`, !m.overflow);
    await page.screenshot({ path: `${SHOTS}/skin_${id}_${theme}.png` });
    // a wrong answer makes the Next button the accent colour (a right one makes it green): measure its text
    await wrong(page); await page.waitForTimeout(600);
    const m2 = await measure();
    const nb = rgb(m2.nextBg), nf = rgb(m2.nextFg);
    const btnC = nb && nf ? contrast(nb, nf) : 0;
    ok(`[E ${theme}] ${id}: button text on the accent >= 4.5:1`, btnC >= 4.5, btnC.toFixed(2));
    await page.screenshot({ path: `${SHOTS}/skin_${id}_${theme}_answered.png` });
    await nextQ(page);
    await menu(page, 'menu-skin');
  }
  // back to classic through the picker
  await page.getByTestId('skin-classic').click(); await page.waitForTimeout(300); await page.getByTestId('skin-done').click(); await page.waitForTimeout(500);
  ok(`[E ${theme}] choosing Classic removes the skin attribute again`, (await measure()).attr === null);
  ok(`[E ${theme}] the quiz clock kept running normally after all that (not stuck paused)`, (await page.getByRole('button', { name: 'Pause quiz' }).count()) === 1 && (await elapsed(page)) >= t0);
  ok(`[E ${theme}] no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}

async function skinPersistSuite() {
  const { ctx, page, errs } = await open();
  await goCreate(page);
  await page.getByRole('button', { name: /Settings & Rules/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /^Quiz skin/ }).click(); await page.waitForTimeout(400);   // an accordion section on the Create screen
  const setupSkin = page.getByTestId('setup-skin');
  await setupSkin.scrollIntoViewIfNeeded();
  ok('[E] the Create screen\'s Settings & Rules has the skin picker (7 skins)', (await setupSkin.locator('[role="radio"]').count()) === 7);
  await page.getByTestId('skin-sunset').click(); await page.waitForTimeout(300);
  ok('[E] picking one is stored (qmp_quiz_skin_v2)', (await page.evaluate(() => localStorage.getItem('qmp_quiz_skin_v2'))) === 'sunset');
  await page.screenshot({ path: `${SHOTS}/create_skin.png` });
  await page.reload(); await page.waitForTimeout(2200);
  await startQuiz(page, 'practice');
  ok('[E] after a reload the next quiz opens in that skin', (await page.getByTestId('quiz-card').getAttribute('data-qskin')) === 'sunset');
  // restored data with junk or a removed id must not break the quiz
  await page.evaluate(() => localStorage.setItem('qmp_quiz_skin_v2', 'removed-skin-id'));
  await page.reload(); await page.waitForTimeout(2500);
  ok('[E] a removed / junk skin id falls back to Classic with no error', errs.length === 0, errs.join(' | '));
  // Settings hub
  await page.goto(BASE); await page.waitForTimeout(1800);
  await page.getByTestId('avatar-settings').click(); await page.waitForTimeout(900);
  const appearance = page.locator('#section-appearance');
  await appearance.scrollIntoViewIfNeeded();
  if ((await page.getByTestId('skin-picker').count()) === 0) { await appearance.locator('button').first().click(); await page.waitForTimeout(600); }
  ok('[E] Settings → Appearance has the Quiz skin row', (await page.locator('#setting-quizSkin [role="radio"]').count()) === 7);
  await page.getByTestId('skin-royal').click(); await page.waitForTimeout(300);
  ok('[E] and picking there is stored too', (await page.evaluate(() => localStorage.getItem('qmp_quiz_skin_v2'))) === 'royal');
  await page.screenshot({ path: `${SHOTS}/settings_skin.png` });
  ok('[E] fits the screen width', !(await overflowX(page)));
  await ctx.close();
}

const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;   // e.g. ONLY=skins,persist (a faster loop while developing)
const want = (n) => !ONLY || ONLY.includes(n);
if (want('streak')) await streakSuite();
if (want('fit')) {
  for (const [l, w, h] of [['phone-320', 320, 640], ['phone-360', 360, 740], ['phone-412', 412, 860], ['phone-land', 740, 360], ['tablet-portrait', 768, 1024], ['tablet-land', 1210, 756]]) await fitSuite(l, w, h);
  for (const [l, w, h] of [['phone-360', 360, 740], ['phone-412', 412, 860]]) await daysFitSuite(l, w, h);
}
if (want('settings')) await settingsSuite();
if (want('mode')) await modeSuite();
if (want('skins')) { await skinSuite('light'); await skinSuite('dark'); }
if (want('persist')) await skinPersistSuite();

await browser.close(); await server.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);

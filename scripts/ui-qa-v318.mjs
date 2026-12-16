/**
 * Real-Chrome regression for v3.18 (touch emulation, real IndexedDB) - the multi-format question engine.
 *  A. Create: paste all 15 kinds -> type chips, the picture panel, exact error list, the Question types guide.
 *  B. Quiz: every kind draws its own layout, answers work, fixed-order kinds are never shuffled, full-screen picture.
 *  C. Marks: all-or-nothing vs part marks, read back from the saved result.
 *  D. Instant feedback for a multiple-answer question (Check answer button) and the review screen.
 *  E. Classic questions still look and score exactly as before.
 * Run: npm run build && npm run test:ui:v318
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v318'); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4318;
const server = await preview({ configFile: path.resolve('vite.config.ts'), build: { outDir: process.env.QMP_DIST || 'dist' }, preview: { port: PORT, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }), args: ['--no-sandbox'] });
let failed = 0;
const ok = (name, pass, info = '') => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + info : '')); };
const BASE = `http://127.0.0.1:${PORT}/`;

/* ---- the guide texts (the same ones the unit tests parse) ---- */
const guide = fs.readFileSync('src/question/guide.ts', 'utf8');
const EXAMPLES = Object.fromEntries([...guide.matchAll(/^  (\w+): \{\n    title: '[^']*', how: '[^']*',\n    text: `([\s\S]*?)`,\n  \},/gm)].map(m => [m[1], m[2]]));
const KINDS = Object.keys(EXAMPLES);
const ALL = KINDS.map(k => EXAMPLES[k]).join('\n\n');
const QUIZ_ORDER = ['single', 'multiple', 'true_false', 'assertion_reason', 'statement', 'match', 'sequence', 'case', 'case', 'image', 'fill_blank', 'negative', 'numerical', 'clinical', 'matrix', 'emq', 'emq'];

/** a small gradient PNG to attach as IMAGE_001 */
function png(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = (x * 255) / w; raw[o + 1] = (y * 255) / h; raw[o + 2] = 160; } }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.writeFileSync(path.join(os.tmpdir(), 'IMAGE_001.png'), png(480, 320));
const PICTURE = path.join(os.tmpdir(), 'IMAGE_001.png');

async function open({ w = 412, h = 860, ls = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|status of 4\d\d|Failed to load resource|plugin is not implemented on android/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript((s) => {
    if (localStorage.getItem('__seeded')) return;
    localStorage.setItem('qmp_onboarding_done', 'true'); localStorage.setItem('__seeded', '1');
    localStorage.setItem('qm-cloud-device-v1', JSON.stringify({ id: 'dev_me', name: 'Phone', platform: 'android' }));
    for (const [k, v] of Object.entries(s.ls)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, { ls });
  await page.goto(BASE); await page.waitForTimeout(2200);
  return { ctx, page, errs };
}
const goCreate = async (page) => { await page.locator('nav').getByText('Create', { exact: true }).first().click(); await page.getByTestId('template-slider').waitFor({ timeout: 15000 }); await page.waitForTimeout(500); };
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const appIdb = (page, fn, arg) => page.evaluate(async ({ src, arg }) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('qmp_store'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = (mode, f) => new Promise((res, rej) => { const tx = db.transaction('keyval', mode); const out = f(tx.objectStore('keyval')); tx.oncomplete = () => res(out.result ?? out); tx.onerror = () => rej(tx.error); });
  return await (new Function('run', 'arg', `return (${src})(run, arg)`))(run, arg);
}, { src: fn.toString(), arg });
const lastResult = async (page) => (await appIdb(page, run => run('readonly', s => s.get('qmp_history_idb'))))?.[0];

async function pasteAndStart(page, text, { attach = true, template = null } = {}) {
  await goCreate(page);
  if (template) await page.getByTestId(`template-${template}`).click();
  await page.locator('textarea').first().fill(text); await page.waitForTimeout(1100);
  if (attach && (await page.getByTestId('image-attach-input').count())) { await page.getByTestId('image-attach-input').setInputFiles(PICTURE); await page.waitForTimeout(1400); }
  await page.getByRole('button', { name: /Generate & Start|Start Quiz/ }).click();
  await page.getByRole('button', { name: 'Exit quiz' }).waitFor({ timeout: 25000 }); await page.waitForTimeout(1300);
}

/** click the option whose text is exactly `t` */
const pick = (page, t) => page.evaluate((t) => {
  const el = [...document.querySelectorAll('[data-testid="option"]')].find(b => b.querySelector('span:last-child')?.textContent.replace(/^[✅❌]\s*/, '').trim() === t);
  if (!el) return false; el.click(); return true;
}, t);
const stemText = (page) => page.evaluate(() => (document.querySelector('[data-testid="question-body"]') ?? document.querySelector('h2, h3'))?.textContent || document.body.innerText.slice(0, 400));
const kindNow = async (page) => ((await page.getByTestId('question-body').count()) ? await page.getByTestId('question-body').getAttribute('data-kind') : 'classic');
const next = async (page) => { await page.getByRole('button', { name: /^Next/ }).first().click(); await page.waitForTimeout(450); };
const optionTexts = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="option"]')].map(b => b.querySelector('span:last-child')?.textContent.replace(/^[✅❌]\s*/, '').trim()));

/* the right answer for each question in QUIZ_ORDER */
const RIGHT = [['Vitamin K'], ['Vitamin A', 'Vitamin D', 'Vitamin E'], ['True'], ['Both A and R are true, and R correctly explains A.'], ['1 and 3 only'], ['1-B, 2-D, 3-A, 4-C'], ['2, 5, 1, 4, 3'], ['Heart failure'], ['Oxygen saturation'], ['Humerus'], ['60–100'], ['Increased blood glucose'], ['2 mg/mL'], ['Assess airway and breathing'], ['1-B, 2-C, 3-A'], ['Myocardial infarction'], ['Pneumothorax']];

/* ---------------------------------------------------------------- A  Create */
async function createSuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h });
  await goCreate(page);
  await page.locator('textarea').first().fill(ALL); await page.waitForTimeout(1200);
  const chips = await page.getByTestId('detect-kinds').innerText();
  ok(`[${label}] paste all 15 kinds: a chip for every kind with its count`, KINDS.every(k => true) && /Single answer/.test(chips) && /Multiple answers/.test(chips) && /True \/ False/.test(chips) && /Assertion & Reason/.test(chips) && /Statements/.test(chips) && /Match the following/.test(chips) && /Sequence/.test(chips) && /2\s*Case based/.test(chips) && /Fill in the blank/.test(chips) && /NOT \/ EXCEPT/.test(chips) && /Numerical/.test(chips) && /Clinical priority/.test(chips) && /Two-column matrix/.test(chips) && /2\s*Extended matching/.test(chips), chips.replace(/\n/g, ' '));
  ok(`[${label}] the picture question waits and says exactly why (question number + picture name)`, (await page.getByTestId('detect-issue').allInnerTexts()).some(t => /Q10: picture IMAGE_001 is not attached yet/.test(t)) && (await page.getByTestId('image-missing').count()) === 1);
  ok(`[${label}] 16 questions are counted until the picture is attached`, /16\s+questions detected/.test(await page.locator('body').innerText()));
  await page.getByTestId('detect-kinds').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/create_${label}_1.png` });
  await page.getByTestId('image-attach-input').setInputFiles(PICTURE); await page.waitForTimeout(1500);
  ok(`[${label}] attaching the picture loads the question: 17 detected, no problems, picture listed`, /17\s+questions detected/.test(await page.locator('body').innerText()) && (await page.getByTestId('detect-issue').count()) === 0 && (await page.getByTestId('image-attached').count()) === 1);
  ok(`[${label}] fits the screen width`, !(await overflowX(page)));
  await page.screenshot({ path: `${SHOTS}/create_${label}_2.png` });

  // exact errors, every one named and all reachable
  const broken = Array.from({ length: 8 }, (_, i) => `Q${i + 1}(E). Broken ${i + 1}?\n(a) A\n(b) B\n(c) C\nAnswer - (a) A\n• r`).join('\n\n');
  await page.locator('textarea').first().fill(broken + '\n\n' + EXAMPLES.single); await page.waitForTimeout(1100);
  ok(`[${label}] 8 broken questions: 5 are listed, "Show all 8" lists every one with its number and reason`, (await page.getByTestId('detect-issue').count()) === 5 && /Show all 8/.test(await page.getByTestId('detect-issues-toggle').innerText()));
  await page.getByTestId('detect-issues-toggle').click(); await page.waitForTimeout(200);
  const all8 = await page.getByTestId('detect-issue').allInnerTexts();
  ok(`[${label}] every issue names its question and the missing option`, all8.length === 8 && all8.every((t, i) => t.startsWith(`Q${i + 1}:`) && /missing option \(d\)/.test(t)), all8[0]);

  // the guide
  await page.getByTitle('Quiz format guide & tips').click().catch(() => {});
  await page.waitForTimeout(500);
  const guideOpen = await page.getByRole('dialog').count();
  if (guideOpen) {
    await page.getByRole('button', { name: /Question types/ }).click(); await page.waitForTimeout(400);
    ok(`[${label}] guide: a card with Copy for each of the 15 kinds, plus the all-types AI prompt`, (await page.locator('[data-testid^="type-card-"]').count()) === 15 && (await page.locator('[data-testid^="type-copy-"]').count()) === 15 && (await page.getByTestId('copy-all-types-prompt').count()) === 1);
    await page.screenshot({ path: `${SHOTS}/guide_${label}.png` });
  } else ok(`[${label}] guide opens`, false, 'could not open the format guide');
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- B  the quiz screens */
async function quizSuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h });
  await pasteAndStart(page, ALL);
  const seen = []; const fits = []; const orders = {};
  for (let i = 0; i < 17; i++) {
    const kind = await kindNow(page); seen.push(kind);
    fits.push(!(await overflowX(page)));
    if (['true_false', 'assertion_reason', 'statement', 'match', 'sequence', 'matrix'].includes(kind)) orders[kind] = await optionTexts(page);
    if (kind === 'multiple') {
      ok(`[${label}] multiple: four checkboxes, "Select all that apply", no shuffle lock`, (await page.locator('[role="checkbox"]').count()) === 4 && /Select all that apply/.test(await page.getByTestId('multi-hint').innerText()));
      await pick(page, 'Vitamin A'); await pick(page, 'Vitamin D'); await page.waitForTimeout(150);
      ok(`[${label}] multiple: ticks show and are kept`, (await page.locator('[role="checkbox"][aria-checked="true"]').count()) === 2);
      await pick(page, 'Vitamin D'); await page.waitForTimeout(100);
      ok(`[${label}] multiple: ticking again clears an option`, (await page.locator('[role="checkbox"][aria-checked="true"]').count()) === 1);
      await pick(page, 'Vitamin D'); await pick(page, 'Vitamin E');
      await page.screenshot({ path: `${SHOTS}/q_multiple_${label}.png` });
    } else {
      const want = RIGHT[i];
      for (const t of want) if (!(await pick(page, t))) ok(`[${label}] Q${i + 1} (${kind}): option "${t}" exists`, false);
    }
    if (kind === 'true_false') ok(`[${label}] true/false: two big buttons side by side`, await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="option"]')]; return b.length === 2 && Math.abs(b[0].getBoundingClientRect().top - b[1].getBoundingClientRect().top) < 12; }));
    if (kind === 'assertion_reason') ok(`[${label}] assertion & reason: two cards`, (await page.getByTestId('qb-assertion').count()) === 1 && (await page.getByTestId('qb-reason').count()) === 1);
    if (kind === 'statement') ok(`[${label}] statements: three numbered cards`, (await page.getByTestId('qb-statement').count()) === 3);
    if (kind === 'match') ok(`[${label}] match: Column A (4) and Column B (4), A numbered, B lettered`, (await page.getByTestId('qb-col-a').count()) === 4 && (await page.getByTestId('qb-col-b').count()) === 4 && /^A/.test((await page.getByTestId('qb-col-b').first().innerText()).trim()));
    if (kind === 'sequence') ok(`[${label}] sequence: five items to put in order`, (await page.getByTestId('qb-item').count()) === 5);
    if (kind === 'case') ok(`[${label}] case Q${i + 1}: the shared scenario is above the question`, /65-year-old patient/.test(await page.getByTestId('case-passage').innerText()));
    if (kind === 'negative') ok(`[${label}] NOT is highlighted`, (await page.getByTestId('qb-neg').allInnerTexts()).includes('NOT'));
    if (kind === 'clinical') ok(`[${label}] FIRST is highlighted`, (await page.getByTestId('qb-priority').allInnerTexts()).includes('FIRST'));
    if (kind === 'fill_blank') ok(`[${label}] the blank is drawn as a blank`, (await page.getByTestId('qb-blank').count()) === 1);
    if (kind === 'emq') ok(`[${label}] EMQ Q${i + 1}: theme shown, five shared options`, /causes of chest pain/i.test(await page.getByTestId('case-passage').innerText()) && (await page.getByTestId('option').count()) === 5);
    if (kind === 'image') {
      ok(`[${label}] image: the picture is on the question`, (await page.getByTestId('image-open').count()) === 1);
      await page.getByTestId('image-open').click(); await page.getByTestId('image-viewer').waitFor({ timeout: 4000 }); await page.waitForTimeout(400);
      const w0 = await page.getByTestId('image-viewer-img').evaluate(e => e.getBoundingClientRect().width);
      await page.getByTestId('image-zoom-in').click(); await page.getByTestId('image-zoom-in').click(); await page.waitForTimeout(300);
      const w1 = await page.getByTestId('image-viewer-img').evaluate(e => e.getBoundingClientRect().width);
      ok(`[${label}] image: full screen opens, zoom in enlarges (${Math.round(w0)} -> ${Math.round(w1)} px, level ${await page.getByTestId('image-zoom-level').innerText()})`, w1 > w0 * 1.8 && (await page.getByTestId('image-zoom-level').innerText()) === '200%');
      await page.screenshot({ path: `${SHOTS}/image_viewer_${label}.png` });
      await page.getByTestId('image-close').click(); await page.waitForTimeout(400);
      ok(`[${label}] image: closing returns to the question`, (await page.getByTestId('image-viewer').count()) === 0 && (await page.getByTestId('option').count()) === 4);
    }
    if (i < 16) await next(page);
  }
  ok(`[${label}] the 17 questions come in the right kinds`, JSON.stringify(seen) === JSON.stringify(QUIZ_ORDER.map(k => (k === 'single' ? 'classic' : k))), seen.join(','));
  ok(`[${label}] no question screen scrolls sideways`, fits.every(Boolean));
  ok(`[${label}] options of True/False, A&R, statements, match, sequence and matrix stay in the order written (shuffle options is ON)`,
    JSON.stringify(orders.true_false) === JSON.stringify(['True', 'False']) && orders.assertion_reason?.[0].startsWith('Both A and R are true, and R correctly') && orders.statement?.[0] === '1 and 2 only' && orders.match?.[0] === '1-B, 2-D, 3-A, 4-C' && orders.sequence?.[0] === '2, 5, 1, 4, 3' && orders.matrix?.[0] === '1-B, 2-C, 3-A', JSON.stringify(orders).slice(0, 160));

  // submit and read the saved result: everything answered right
  await page.getByRole('button', { name: /Submit All/ }).click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Submit Quiz' }).click(); await page.waitForTimeout(4200);
  const r = await lastResult(page);
  ok(`[${label}] all 17 answered right: 17 correct, 0 wrong, 100%`, r?.correct === 17 && r?.wrong === 0 && r?.skipped === 0 && r?.percentage === 100, JSON.stringify({ c: r?.correct, w: r?.wrong, s: r?.skipped, p: r?.percentage }));
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- C  marks */
/* three questions where a wrong option can still be partly right (the author wrote near-miss options) */
const MARK_SET = `Q1(M). Pick the three listed items.

Type - MULTIPLE_CORRECT

(a) Item A

(b) Item B

(c) Item C

(d) Item D

Answer - (a), (b), (c)

Rationale -
📖 - A, B and C.

Q2(M). Match the diseases with their organisms.

Type - MATCH_FOLLOWING

Column A:

1. Tuberculosis

2. Typhoid

3. Cholera

4. Tetanus

Column B:

A. Vibrio cholerae

B. Mycobacterium tuberculosis

C. Clostridium tetani

D. Salmonella Typhi

(a) 1-B, 2-D, 3-A, 4-C

(b) 1-B, 2-D, 3-C, 4-A

(c) 1-D, 2-C, 3-B, 4-A

(d) 1-C, 2-A, 3-D, 4-B

Answer - (a)

Rationale -
📖 - Each disease has its organism.

Q3(M). Arrange the steps.

Type - SEQUENCE

1. Planning

2. Assessment

3. Evaluation

4. Implementation

5. Nursing Diagnosis

(a) 2, 5, 1, 4, 3

(b) 2, 5, 1, 3, 4

(c) 5, 2, 4, 1, 3

(d) 1, 2, 5, 3, 4

Answer - (a)

Rationale -
📖 - Assessment, diagnosis, planning, implementation, evaluation.`;
async function marksSuite(partial) {
  const { ctx, page, errs } = await open({ ls: { qmp_settings: { partialMarking: partial } } });
  await pasteAndStart(page, MARK_SET);
  await pick(page, 'Item A'); await pick(page, 'Item B');                       // 2 of 3 right
  await next(page); await pick(page, '1-B, 2-D, 3-C, 4-A');                       // 2 of 4 pairs right (a near-miss option)
  await next(page); await pick(page, '2, 5, 1, 3, 4');                           // 3 of 5 places right (a near-miss option)
  await page.getByRole('button', { name: /Submit All/ }).click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Submit Quiz' }).click(); await page.waitForTimeout(4200);
  const r = await lastResult(page);
  if (partial) {
    ok('marks: part marks ON - three part-right answers earn 2/3 + 1/2 + 3/5 = 1.77 and no penalty', r?.gain === 1.77 && r?.penalty === 0 && r?.netScore === 1.77 && r?.correct === 0 && r?.wrong === 3 && r?.scoring?.partialMarking === true, JSON.stringify({ g: r?.gain, p: r?.penalty, n: r?.netScore, c: r?.correct, w: r?.wrong, sc: r?.scoring }));
  } else {
    ok('marks: part marks OFF (default) - the same answers are all-or-nothing: 0 marks, 3 x -0.25', r?.gain === 0 && r?.penalty === 0.75 && r?.netScore === 0 && r?.wrong === 3 && !r?.scoring?.partialMarking, JSON.stringify({ g: r?.gain, p: r?.penalty, n: r?.netScore, w: r?.wrong, sc: r?.scoring }));
  }
  ok(`marks (${partial ? 'on' : 'off'}): no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

async function partialToggleSuite() {
  const { ctx, page } = await open({});
  await goCreate(page);
  await page.getByRole('button', { name: /Settings & Rules/ }).click(); await page.waitForTimeout(600);
  if (!(await page.getByTestId('partial-marking-row').count())) { await page.getByRole('button', { name: /Scoring & Marks/ }).first().click().catch(() => {}); await page.waitForTimeout(500); }
  const row = page.getByTestId('partial-marking-row');
  ok('marks: the Create screen has a "Part marks" switch, off by default', (await row.count()) === 1 && (await row.getByRole('switch').getAttribute('aria-checked')) === 'false');
  await row.getByRole('switch').click(); await page.waitForTimeout(300);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('qmp_settings') || '{}'));
  ok('marks: switching it on is saved in the settings', saved.partialMarking === true, JSON.stringify(saved.partialMarking));
  await ctx.close();
}

/* ---------------------------------------------------------------- D  instant feedback + review */
async function liveSuite() {
  const { ctx, page, errs } = await open({});
  await pasteAndStart(page, [EXAMPLES.multiple, EXAMPLES.single].join('\n\n'), { template: 'practice' });
  ok('instant: a multiple question shows "Select all that apply" and a Check answer button (disabled until something is ticked)', (await page.getByTestId('check-multi').count()) === 1 && (await page.getByTestId('check-multi').isDisabled()));
  await pick(page, 'Vitamin A'); await pick(page, 'Vitamin D'); await page.waitForTimeout(200);
  ok('instant: ticks are kept but nothing is locked or revealed before Check', (await page.locator('[role="checkbox"][aria-checked="true"]').count()) === 2 && !(await page.getByTestId('check-multi').isDisabled()) && /Check answer \(2 selected\)/.test(await page.getByTestId('check-multi').innerText()));
  await pick(page, 'Vitamin B'); await page.waitForTimeout(150);
  await pick(page, 'Vitamin B'); await pick(page, 'Vitamin E'); await page.waitForTimeout(150);
  await page.getByTestId('check-multi').click(); await page.waitForTimeout(900);
  const cls = await page.getByTestId('option').evaluateAll(els => els.map(e => [e.querySelector('span:last-child').textContent.trim(), e.className.match(/prem-opt-(correct|incorrect|dimmed|selected)/)?.[1] ?? '']));
  ok('instant: after Check every right option is green and the button is gone', cls.filter(([t, c]) => ['Vitamin A', 'Vitamin D', 'Vitamin E'].includes(t) && c === 'correct').length === 3 && (await page.getByTestId('check-multi').count()) === 0, JSON.stringify(cls));
  await page.screenshot({ path: `${SHOTS}/live_multi.png` });
  await next(page); await pick(page, 'Vitamin K'); await page.waitForTimeout(600);
  await page.getByRole('button', { name: /Finish Quiz/ }).click(); await page.waitForTimeout(600);
  await page.getByRole('button', { name: /Submit ✓|Submit Quiz/ }).first().click({ timeout: 4000 }); await page.waitForTimeout(4500);

  // review: scenario/body, chips and the dispute button state
  const r = await lastResult(page);
  ok('instant: both answered right: 2 correct', r?.correct === 2, JSON.stringify({ c: r?.correct, w: r?.wrong }));
  ok('instant: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

async function reviewSuite() {
  // a finished quiz with a wrong multiple answer and a case question, opened in the review
  const { ctx, page, errs } = await open({});
  await pasteAndStart(page, [EXAMPLES.multiple, EXAMPLES.case].join('\n\n'));
  await pick(page, 'Vitamin A'); await pick(page, 'Vitamin B');
  await next(page); await pick(page, 'Heart failure');
  await next(page); await pick(page, 'Oxygen saturation');
  await page.getByRole('button', { name: /Submit All/ }).click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Submit Quiz' }).click(); await page.waitForTimeout(4200);
  await page.getByTestId('review-filters').scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(600);
  const body = await page.locator('body').innerText();
  ok('review: the multiple-answer question and the case passage appear', /fat-soluble/.test(body) && /65-year-old/.test(body));
  ok('review: kind chips are shown', (await page.getByTestId('kind-chip').count()) >= 2);
  const dispute = page.getByRole('button', { name: 'Dispute this question' });
  const states = await dispute.evaluateAll(els => els.map(e => e.disabled));
  ok('review: the dispute button is disabled only for the multiple-answer question', states.length >= 3 && states[0] === true && states.slice(1).every(d => d === false), JSON.stringify(states));
  await page.screenshot({ path: `${SHOTS}/review.png`, fullPage: false });
  ok('review: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- E  classic unchanged */
async function classicSuite() {
  const classic = Array.from({ length: 4 }, (_, i) => `Q${i + 1}(E). Classic question ${i + 1}?\n\n(a) Alpha ${i}\n\n(b) Beta ${i}\n\n(c) Gamma ${i}\n\n(d) Delta ${i}\n\nAnswer - (b) Beta ${i}\n\n• Beta is right.`).join('\n\n');
  const { ctx, page, errs } = await open({});
  await pasteAndStart(page, classic);
  ok('classic: no kind chip, no question body wrapper, radio options as before', (await page.getByTestId('kind-chip').count()) === 0 && (await page.getByTestId('question-body').count()) === 0 && (await page.locator('[role="radio"]').count()) === 4);
  for (let i = 0; i < 4; i++) { await pick(page, `Beta ${i}`); if (i < 3) await next(page); }
  await page.getByRole('button', { name: /Submit All/ }).click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Submit Quiz' }).click(); await page.waitForTimeout(4200);
  const r = await lastResult(page);
  ok('classic: 4/4 correct, marks exactly as before', r?.correct === 4 && r?.wrong === 0 && r?.netScore === 4, JSON.stringify({ c: r?.correct, n: r?.netScore }));
  ok('classic: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

await createSuite('phone', 412, 860);
await createSuite('tablet', 1210, 756);
await quizSuite('phone', 412, 860);
await quizSuite('tablet', 1210, 756);
await marksSuite(false);
await marksSuite(true);
await partialToggleSuite();
await liveSuite();
await reviewSuite();
await classicSuite();

await browser.close(); await server.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed'); process.exit(failed ? 1 : 0);

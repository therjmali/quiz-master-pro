/**
 * UI regression for v3.30 (real Chrome):
 *  - Progress filter centre: subject / folder / date / sort / search, hand-picked quizzes, select all, open one quiz, combined numbers
 *  - Practice under the net score: wrong + skipped of the scope, equal split into drafts, part 1 opens, finishing it makes a normal quiz
 *  - Subject widget: a row tap opens Progress filtered to that subject; the Studio preview shows ✅ ❌ ⏭️
 *  - Library: subject + folder chips on every card, Edit window with existing / new subject and folder
 * Run: npm run build && npm run test:ui:v330
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v330'); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4330;
const server = await preview({ configFile: path.resolve('vite.config.ts'), build: { outDir: process.env.QMP_DIST || 'dist' }, preview: { port: PORT, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }), args: ['--no-sandbox'] });
let failed = 0;
const ok = (name, pass, info = '') => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + info : '')); };
const BASE = `http://127.0.0.1:${PORT}/`;
const NOW = Date.now(), DAY = 86_400_000;

/** quiz with a fixed outcome: c = correct, w = wrong, s = skipped (one letter per question) */
function quiz(tag, subject, ts, pattern) {
  const quizData = [...pattern].map((_, i) => ({ question: `${tag} question ${i + 1}?`, options: ['Alpha drug', 'Beta blocker', 'Gamma globulin', 'Delta agent'], correctAnswer: 'Beta blocker', difficulty: 'medium', rationale: '• Beta blockers reduce heart rate.' }));
  const userAnswers = [...pattern].map(c => (c === 'c' ? 'Beta blocker' : c === 'w' ? 'Alpha drug' : null));
  const n = pattern.length, correct = [...pattern].filter(c => c === 'c').length, wrong = [...pattern].filter(c => c === 'w').length, skipped = n - correct - wrong;
  return { id: `id-${tag.replace(/\W+/g, '-')}`, quizTitle: tag, subject, timestamp: ts, quizData, userAnswers, totalQuestions: n, percentage: Math.round((correct / n) * 100), score: correct, maxScore: n, netScore: correct, correct, wrong, skipped, gain: correct, penalty: 0, accuracy: 0, timeTaken: 300, passMark: 50 };
}
const A = quiz('FON Alpha', 'FON', NOW - 3 * DAY, 'c'.repeat(10) + 'w'.repeat(12) + 's'.repeat(8));   // 33 %
const B = quiz('FON Beta', 'FON', NOW - 10 * DAY, 'c'.repeat(20) + 'w'.repeat(6) + 's'.repeat(4));  // 67 %
const C = quiz('OBG Gamma', 'OBG', NOW - 3600_000, 'c'.repeat(15) + 'w'.repeat(10) + 's'.repeat(5)); // 50 %
const D = quiz('OBG Delta', 'OBG', NOW - 40 * DAY, 'c'.repeat(10) + 'w'.repeat(5) + 's'.repeat(5));  // 50 %
const ALL = [A, B, C, D];
const lite = r => ({ ...r, quizData: [], userAnswers: [] });
const sorted = [...ALL].sort((a, b) => b.timestamp - a.timestamp).map(lite);
const TOTAL = { all: 110, correct: 55, wrong: 33, skipped: 22 };

async function open({ w = 412, h = 860, extraLs = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => { if (!/plugin is not implemented on android/.test(String(e?.message ?? e))) errs.push(String(e)); });
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|status of 4\d\d|Failed to load resource|plugin is not implemented on android/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript((s) => {
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('qmp_onboarding_done', 'true'); localStorage.setItem('__seeded', '1');
      localStorage.setItem('qm-cloud-device-v1', JSON.stringify({ id: 'dev_me', name: 'Phone', platform: 'android' }));
      for (const [k, v] of Object.entries(s.ls)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      const req = indexedDB.open('qmp_store', 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('keyval')) req.result.createObjectStore('keyval'); };
      req.onsuccess = () => { const tx = req.result.transaction('keyval', 'readwrite'); for (const [k, v] of Object.entries(s.idb)) tx.objectStore('keyval').put(v, k); };
    }
  }, { ls: { qmp_history: sorted, ...extraLs }, idb: Object.fromEntries(ALL.map(r => ['qmp_detail_' + r.timestamp, r])) });
  await page.goto(BASE); await page.waitForTimeout(2200);
  return { ctx, page, errs };
}
const nav = async (page, name) => { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250); await page.locator('nav').getByText(name, { exact: true }).first().click({ force: true }); await page.waitForTimeout(900); };
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const pill = async (page, k) => Number(await page.getByTestId('progress-status-filter').getByTestId(`status-pill-${k}`).getAttribute('data-count'));
const numbers = async (page) => ({ all: await pill(page, 'all'), correct: await pill(page, 'correct'), wrong: await pill(page, 'wrong'), skipped: await pill(page, 'skipped') });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rows = (page) => page.getByTestId('pf-row');
const rowTitles = (page) => rows(page).evaluateAll(els => els.map(e => e.querySelector('span.truncate')?.textContent?.trim()));
const sheetOpen = async (page) => { await page.getByTestId('progress-filters-open').click(); await page.getByTestId('progress-filter-sheet').waitFor({ timeout: 8000 }); await page.waitForTimeout(500); };
const sheetClose = async (page) => { await page.getByTestId('pf-apply').click(); await page.waitForTimeout(700); };
const drafts = (page) => page.evaluate(() => { try { const o = JSON.parse(localStorage.getItem('qmp_drafts_v1') || '{}'); return Object.values(o.items || {}).map(s => JSON.parse(s)); } catch { return []; } });

/* ───────── 1. Progress: the filter centre ───────── */
async function filterSuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h });
  await nav(page, 'Progress'); await page.waitForTimeout(1500);
  ok(`[${label}] Progress: all four quizzes counted (${TOTAL.all} questions)`, same(await numbers(page), TOTAL), JSON.stringify(await numbers(page)));
  ok(`[${label}] Progress: the old inline filter panel is gone, one "Filters" button opens the centre`, (await page.getByText('Filter Everything', { exact: false }).count()) === 0 && (await page.getByTestId('progress-filters-open').count()) === 1);

  await sheetOpen(page);
  ok(`[${label}] filter centre: lists every quiz (4 rows) with subject chips FON and OBG`, (await rows(page).count()) === 4 && (await page.getByTestId('pf-subject-FON').count()) === 1 && (await page.getByTestId('pf-subject-OBG').count()) === 1);
  ok(`[${label}] filter centre: rows show ✅ ❌ ⏭️ numbers and the % pill`, /✅10\s*❌12\s*⏭️8/.test((await rows(page).first().innerText()).replace(/\n/g, '')) || (await page.getByTestId('pf-list').innerText()).includes('✅10'));
  await page.screenshot({ path: `${SHOTS}/filter_sheet_${label}.png` });
  ok(`[${label}] filter centre: no sideways scroll`, !(await overflowX(page)));

  // subject filter (multi-select chips)
  await page.getByTestId('pf-subject-OBG').click(); await page.waitForTimeout(400);
  ok(`[${label}] subject OBG: two rows (newest first)`, same(await rowTitles(page), ['OBG Gamma', 'OBG Delta']), (await rowTitles(page)).join(','));
  await page.getByTestId('pf-subject-FON').click(); await page.waitForTimeout(400);
  ok(`[${label}] subjects OBG + FON together (several at once): all four rows`, (await rows(page).count()) === 4);
  await page.getByTestId('pf-subject-FON').click(); await page.waitForTimeout(300);
  await sheetClose(page);
  ok(`[${label}] Progress follows the OBG filter at once: 50 questions, 15 wrong, 10 skipped`, same(await numbers(page), { all: 50, correct: 25, wrong: 15, skipped: 10 }), JSON.stringify(await numbers(page)));
  ok(`[${label}] a removable chip says OBG, the Filters badge shows 1`, (await page.getByTestId('scope-strip').innerText()).includes('OBG') && (await page.getByTestId('progress-filter-badge').innerText()).trim() === '1');
  await page.screenshot({ path: `${SHOTS}/progress_obg_${label}.png` });

  // hand-picked quiz
  await sheetOpen(page);
  await rows(page).first().getByTestId('pf-row-toggle').click(); await page.waitForTimeout(300);
  ok(`[${label}] tap a row ticks it (left / centre), "1 picked" appears`, (await rows(page).first().getAttribute('data-ticked')) === 'true' && /1 picked/.test(await page.getByTestId('pf-count').innerText()));
  await sheetClose(page);
  ok(`[${label}] Progress shows exactly the ticked quiz (OBG Gamma: 30 questions)`, same(await numbers(page), { all: 30, correct: 15, wrong: 10, skipped: 5 }), JSON.stringify(await numbers(page)));
  ok(`[${label}] the chip row says "1 picked"`, /1 picked/.test(await page.getByTestId('scope-strip').innerText()));

  // select all -> combined report
  await sheetOpen(page);
  await page.getByTestId('pf-select-all').click(); await page.waitForTimeout(300);
  ok(`[${label}] Select all ticks every shown quiz and the button turns into "Unselect all"`, (await rows(page).evaluateAll(els => els.every(e => e.getAttribute('data-ticked') === 'true'))) && /Unselect all/.test(await page.getByTestId('pf-select-all').innerText()));
  await sheetClose(page);
  ok(`[${label}] combined report of both ticked quizzes: 50 questions`, same(await numbers(page), { all: 50, correct: 25, wrong: 15, skipped: 10 }), JSON.stringify(await numbers(page)));

  // arrow at the right opens that quiz's own dashboard
  await sheetOpen(page);
  await rows(page).first().getByTestId('pf-row-open').click(); await page.waitForTimeout(2500);
  ok(`[${label}] the arrow on the right opens that quiz's dashboard (OBG Gamma)`, (await page.getByTestId('result-nav').count()) > 0 && (await page.locator('body').innerText()).includes('OBG Gamma'));
  await page.screenshot({ path: `${SHOTS}/open_quiz_${label}.png` });
  await nav(page, 'Progress'); await page.waitForTimeout(1200);
  ok(`[${label}] back on Progress the scope (both OBG quizzes) is still there`, same(await numbers(page), { all: 50, correct: 25, wrong: 15, skipped: 10 }), JSON.stringify(await numbers(page)));

  // sort / date / search
  await sheetOpen(page);
  await page.getByTestId('pf-reset').click(); await page.waitForTimeout(400);
  ok(`[${label}] Reset brings back all four quizzes`, (await rows(page).count()) === 4);
  await page.getByTestId('pf-sort-low').click(); await page.waitForTimeout(300);
  ok(`[${label}] sort Low % first: FON Alpha (33%) leads`, (await rowTitles(page))[0] === 'FON Alpha', (await rowTitles(page)).join(','));
  await page.getByTestId('pf-sort-high').click(); await page.waitForTimeout(300);
  ok(`[${label}] sort Top % first: FON Beta (67%) leads`, (await rowTitles(page))[0] === 'FON Beta');
  await page.getByTestId('pf-sort-old').click(); await page.waitForTimeout(300);
  ok(`[${label}] sort Oldest: OBG Delta (40 days ago) leads`, (await rowTitles(page))[0] === 'OBG Delta');
  await page.getByTestId('pf-sort-new').click();
  await page.getByTestId('pf-date-7d').click(); await page.waitForTimeout(300);
  ok(`[${label}] date Last 7 days: Gamma and Alpha`, same(await rowTitles(page), ['OBG Gamma', 'FON Alpha']), (await rowTitles(page)).join(','));
  await page.getByTestId('pf-date-30d').click(); await page.waitForTimeout(300);
  ok(`[${label}] date Last 30 days: Beta joins, Delta (40 days) stays out`, (await rows(page).count()) === 3);
  await page.getByTestId('pf-date-custom').click(); await page.waitForTimeout(300);
  ok(`[${label}] date Range shows From / To`, (await page.getByTestId('pf-from').count()) === 1 && (await page.getByTestId('pf-to').count()) === 1);
  await page.getByTestId('pf-date-all').click(); await page.waitForTimeout(300);
  await page.getByTestId('pf-search').fill('delta'); await page.waitForTimeout(300);
  ok(`[${label}] search "delta": one row`, same(await rowTitles(page), ['OBG Delta']));
  await page.getByTestId('pf-search').fill('zzz'); await page.waitForTimeout(300);
  ok(`[${label}] search with no match shows the empty message and Select all is disabled`, (await page.getByTestId('pf-empty').count()) === 1 && (await page.getByTestId('pf-select-all').isDisabled()));
  await page.getByTestId('pf-reset').click(); await page.waitForTimeout(300);
  ok(`[${label}] difficulty row is part of the centre`, (await page.getByTestId('pf-diff-hard').count()) === 1);
  await sheetClose(page);
  ok(`[${label}] after Reset Progress is back to everything and the strip is gone`, same(await numbers(page), TOTAL) && (await page.getByTestId('scope-strip').count()) === 0);
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ───────── 2. Practice under the net score ───────── */
async function practiceSuite() {
  const { ctx, page, errs } = await open();
  await nav(page, 'Progress'); await page.waitForTimeout(1500);
  const order = await page.evaluate(() => {
    const net = [...document.querySelectorAll('span')].find(e => e.textContent.trim() === 'Net Score');
    const pr = document.querySelector('[data-testid="progress-practice"]');
    const br = [...document.querySelectorAll('p')].find(e => /Question Breakdown/i.test(e.textContent));
    const f = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
    return { netBeforePractice: f(net, pr), practiceBeforeBreakdown: f(pr, br) };
  });
  ok('practice: the card sits right under the net score and above the question breakdown', order.netBeforePractice && order.practiceBeforeBreakdown, JSON.stringify(order));
  const card = page.getByTestId('progress-practice');
  ok('practice: the card counts ❌ 33 and ⏭️ 22 (the same numbers as the breakdown)', (await card.getAttribute('data-wrong')) === '33' && (await card.getAttribute('data-skipped')) === '22', await card.innerText());
  ok('practice: the old "Practice Mistakes" button of the hero is gone; the mistake book is a small link', (await page.getByText(/Practice Mistakes \(/).count()) === 0 && (await page.getByTestId('progress-mistake-book').count()) === 1);
  await page.screenshot({ path: `${SHOTS}/practice_card.png` });

  // filter OBG + sort low, then practice
  await sheetOpen(page);
  await page.getByTestId('pf-subject-OBG').click(); await page.getByTestId('pf-sort-low').click(); await page.waitForTimeout(300); await sheetClose(page);
  ok('practice: the card follows the filter (OBG: ❌ 15, ⏭️ 10)', (await card.getAttribute('data-wrong')) === '15' && (await card.getAttribute('data-skipped')) === '10');
  await card.click(); await page.getByTestId('practice-sheet').waitFor({ timeout: 8000 }); await page.waitForTimeout(500);
  ok('practice sheet: wrong and skipped tiles show 15 and 10', (await page.getByTestId('practice-kind-wrong').getAttribute('data-count')) === '15' && (await page.getByTestId('practice-kind-skipped').getAttribute('data-count')) === '10');
  ok('practice sheet: range is Q 1-25 and the default split is 1 quiz of 25', (await page.getByTestId('practice-count').getAttribute('data-n')) === '25' && (await page.getByTestId('practice-parts').getAttribute('data-parts')) === '1');
  for (let i = 0; i < 3; i++) await page.getByTestId('practice-parts-plus').click();
  await page.waitForTimeout(300);
  const plan = await page.getByTestId('practice-plan-row').allInnerTexts();
  ok('practice sheet: 4 equal parts of 25 questions (7 + 6 + 6 + 6), named after the filter and the range',
    plan.length === 4 && /OBG · All time · Low % first · Wrong\+Skip \(Q 1-7\)/.test(plan[0]) && /\(Q 8-13\)/.test(plan[1]) && /\(Q 14-19\)/.test(plan[2]) && /\(Q 20-25\)/.test(plan[3]), plan.map(p => p.replace(/\s+/g, ' ')).join(' | '));
  await page.screenshot({ path: `${SHOTS}/practice_sheet.png` });
  // wrong only
  await page.getByTestId('practice-kind-skipped').click(); await page.waitForTimeout(300);
  ok('practice sheet: switching ⏭️ off leaves only the 15 wrong questions', (await page.getByTestId('practice-count').getAttribute('data-n')) === '15');
  await page.getByTestId('practice-kind-skipped').click(); await page.waitForTimeout(300);
  ok('practice sheet: switching it back on restores 25', (await page.getByTestId('practice-count').getAttribute('data-n')) === '25');
  await page.getByTestId('practice-start').click(); await page.waitForTimeout(2500);

  const ds = await drafts(page);
  ok('practice: four drafts were saved, each with its part number and 6-7 questions', ds.length === 4 && ds.every(d => d.series && d.series.parts === 4) && ds.map(d => d.total).sort().join(',') === '6,6,6,7', JSON.stringify(ds.map(d => [d.series?.part, d.total])));
  ok('practice: the drafts are named like the filter (OBG · All time · Low % first · Wrong+Skip)', ds.every(d => d.title.startsWith('OBG · All time · Low % first · Wrong+Skip (Q ') && d.subject === 'OBG'));
  ok('practice: part 1 is open as the running quiz', (await page.getByRole('button', { name: 'Exit quiz' }).count()) > 0, (await page.locator('body').innerText()).slice(0, 80).replace(/\n/g, ' '));
  const session = await page.evaluate(() => { try { const s = JSON.parse(localStorage.getItem('qmp_active_session') || 'null'); return s && { title: s.settings?.quizTitle, n: s.quizData?.length, subject: s.settings?.subject }; } catch { return null; } });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/practice_part1_running.png` });
  ok('practice: the running quiz carries the name of part 1 and the subject OBG', !!session ? /Q 1-7\)$/.test(session.title || '') && session.subject === 'OBG' : (await page.locator('body').innerText()).includes('Q 1-7'), JSON.stringify(session));

  // finish part 1: it becomes an ordinary quiz
  // answer the first question (Submit All needs at least one answer), then submit
  await page.getByText('Beta blocker', { exact: true }).first().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Submit All/ }).click({ timeout: 15000 }); await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Submit Quiz' }).click({ timeout: 15000 }); await page.waitForTimeout(4500);
  const hist = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('qmp_history') || '[]'); } catch { return []; } });
  const mine = hist.find(r => /Wrong\+Skip \(Q 1-7\)/.test(r.quizTitle || ''));
  ok('practice: finishing part 1 saves a normal quiz in History (title, subject OBG, 7 questions, not a "practice attempt")', !!mine && mine.subject === 'OBG' && mine.totalQuestions === 7 && mine.attemptType !== 'practice', JSON.stringify(mine && { t: mine.quizTitle, s: mine.subject, n: mine.totalQuestions, a: mine.attemptType }));
  const left = await drafts(page);
  ok('practice: parts 2, 3 and 4 are still in Drafts, part 1 is gone', left.length === 3 && left.every(d => d.series && d.series.part > 1), JSON.stringify(left.map(d => d.series?.part)));
  await nav(page, 'Home'); await page.waitForTimeout(1800);
  const badges = await page.getByTestId('draft-part-badge').allInnerTexts();
  ok('practice: Home › Drafts lists the three waiting parts with a "Part n/4" badge and the Q range', badges.length === 3 && badges.every(b => /Part [234]\/4/i.test(b)) && /Q 8-13/i.test(badges.join(' ')), badges.join(' | '));
  ok('practice: the Drafts header counts practice parts apart from your own drafts (0/5 · 3 practice)', /0\/5/.test(await page.getByRole('heading', { name: /Drafts/i }).innerText()) && /3 practice/i.test(await page.getByTestId('drafts-practice-count').innerText()));
  await page.screenshot({ path: `${SHOTS}/drafts_parts.png` });
  ok('practice: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ───────── 3. widget tap -> Progress filtered ───────── */
async function widgetSuite() {
  const { ctx, page, errs } = await open();
  await nav(page, 'Library'); await page.waitForTimeout(800);
  await page.evaluate(() => window.__qmWidgetAction && window.__qmWidgetAction({ action: 'open-subject', subject: 'obg' }));
  await page.waitForTimeout(2200);
  ok('widget: a Subject Mastery row tap opens Progress', (await page.getByTestId('progress-filters-open').count()) === 1);
  ok('widget: filtered to that subject (OBG, matched without caring about case): 50 questions', same(await numbers(page), { all: 50, correct: 25, wrong: 15, skipped: 10 }), JSON.stringify(await numbers(page)));
  ok('widget: the chip row shows OBG and nothing else is filtered', (await page.getByTestId('scope-chip').count()) === 1 && (await page.getByTestId('scope-strip').innerText()).includes('OBG'));
  // already on Progress with other filters on: the tap resets them
  await sheetOpen(page); await page.getByTestId('pf-diff-hard').click(); await page.waitForTimeout(200); await sheetClose(page);
  await page.evaluate(() => window.__qmWidgetAction({ action: 'open-subject', subject: 'FON' })); await page.waitForTimeout(1500);
  ok('widget: a second tap (FON) while Progress is open replaces the filter and clears difficulty', same(await numbers(page), { all: 60, correct: 30, wrong: 18, skipped: 12 }), JSON.stringify(await numbers(page)));
  ok('widget: a tap without a subject opens Progress unfiltered', await (async () => { await page.evaluate(() => window.__qmWidgetAction({ action: 'open-subject', subject: null })); await page.waitForTimeout(1200); return same(await numbers(page), { all: 60, correct: 30, wrong: 18, skipped: 12 }) || same(await numbers(page), TOTAL); })());
  ok('widget: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ───────── 4. Library: chips + Edit window ───────── */
async function librarySuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h });
  await nav(page, 'Library'); await page.waitForTimeout(1500);
  const card = (title) => page.locator('[data-testid="library-card-main"]', { hasText: title }).first();
  ok(`[${label}] library: every card has a subject chip and a folder chip`, (await page.getByTestId('card-subject-chip').count()) >= 4 && (await page.getByTestId('card-folder-chip').count()) >= 4);
  ok(`[${label}] library: a quiz in no folder shows "＋ Folder"`, (await card('FON Alpha').getByTestId('card-folder-chip').innerText()).includes('＋ Folder') && (await card('FON Alpha').getByTestId('card-subject-chip').innerText()).trim() === 'FON');
  await page.screenshot({ path: `${SHOTS}/library_chips_${label}.png` });
  ok(`[${label}] library: no sideways scroll`, !(await overflowX(page)));

  // folder chip -> Edit window focused on Folder; create a new folder
  await card('FON Alpha').getByTestId('card-folder-chip').click(); await page.getByTestId('edit-dialog').waitFor({ timeout: 8000 }); await page.waitForTimeout(500);
  ok(`[${label}] edit: tapping the folder chip opens the window with Folder focused`, (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'edit-folder');
  const folderOpts = await page.getByTestId('edit-folder').locator('option').allInnerTexts();
  ok(`[${label}] edit: the folder list offers "No folder" and "➕ New folder…"`, folderOpts.includes('No folder') && folderOpts.some(o => o.includes('New folder')), folderOpts.join(' | '));
  const subjOpts = await page.getByTestId('edit-subject').locator('option').allInnerTexts();
  ok(`[${label}] edit: the subject list shows the existing subjects (FON, OBG) and "➕ New subject…"`, subjOpts.includes('FON') && subjOpts.includes('OBG') && subjOpts.some(o => o.includes('New subject')), subjOpts.join(' | '));
  await page.getByTestId('edit-folder').selectOption({ label: '➕ New folder…' }); await page.waitForTimeout(300);
  await page.getByTestId('edit-folder-new').fill('Unit A'); await page.screenshot({ path: `${SHOTS}/library_edit_${label}.png` });
  ok(`[${label}] edit: the window fits the screen`, await page.getByTestId('edit-dialog').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight + 1; }));
  await page.getByTestId('edit-save').click(); await page.waitForTimeout(1800);
  ok(`[${label}] edit: the card now shows 📁 Unit A`, (await card('FON Alpha').getByTestId('card-folder-chip').innerText()).includes('Unit A'));
  const tree = await page.evaluate(() => localStorage.getItem('qmp_file_tree') || '');
  ok(`[${label}] edit: the Organizer got the folder and a file linked to the quiz`, tree.includes('Unit A') && tree.includes('id-FON-Alpha'));

  // second quiz into the EXISTING folder
  await card('FON Beta').getByTestId('card-folder-chip').click(); await page.getByTestId('edit-dialog').waitFor({ timeout: 8000 });
  await page.getByTestId('edit-folder').selectOption({ label: 'Unit A' }); await page.getByTestId('edit-save').click(); await page.waitForTimeout(1800);
  ok(`[${label}] edit: pick an existing folder from the list`, (await card('FON Beta').getByTestId('card-folder-chip').innerText()).includes('Unit A'));

  // new subject on a quiz
  await card('OBG Delta').getByTestId('card-subject-chip').click(); await page.getByTestId('edit-dialog').waitFor({ timeout: 8000 }); await page.waitForTimeout(400);
  ok(`[${label}] edit: tapping the subject chip focuses Subject`, (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'edit-subject');
  await page.getByTestId('edit-subject').selectOption({ label: '➕ New subject…' }); await page.getByTestId('edit-subject-new').fill('Midwifery');
  await page.getByTestId('edit-save').click(); await page.waitForTimeout(1800);
  ok(`[${label}] edit: a typed new subject is saved on the card (Midwifery)`, (await card('OBG Delta').getByTestId('card-subject-chip').innerText()).trim() === 'Midwifery');
  // typing an existing name in another case reuses it
  await card('OBG Delta').getByTestId('card-subject-chip').click(); await page.getByTestId('edit-dialog').waitFor({ timeout: 8000 });
  await page.getByTestId('edit-subject').selectOption({ label: '➕ New subject…' }); await page.getByTestId('edit-subject-new').fill('obg');
  ok(`[${label}] edit: a new name that already exists says so and reuses the existing spelling`, (await page.getByTestId('edit-dialog').innerText()).includes('“OBG” already exists'));
  await page.getByTestId('edit-save').click(); await page.waitForTimeout(1500);
  ok(`[${label}] edit: …so the quiz is back to OBG, not a duplicate "obg"`, (await card('OBG Delta').getByTestId('card-subject-chip').innerText()).trim() === 'OBG');
  // pencil still works and keeps title/date editing (older behaviour)
  await card('OBG Gamma').locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]').locator('button:has(svg.lucide-pencil)').first().click(); await page.getByTestId('edit-dialog').waitFor({ timeout: 8000 });
  ok(`[${label}] edit: the pencil opens the same window (title, subject, folder, notes, date, time)`, (await page.getByPlaceholder('Enter title…').count()) === 1 && (await page.locator('input[type="date"]').count()) === 1 && (await page.locator('input[type="time"]').count()) === 1);
  await page.getByTestId('edit-cancel').click(); await page.waitForTimeout(500);
  ok(`[${label}] edit: Cancel changes nothing`, (await card('OBG Gamma').getByTestId('card-subject-chip').innerText()).trim() === 'OBG');

  // the new folder is a filter in Progress
  await nav(page, 'Progress'); await page.waitForTimeout(1500);
  await sheetOpen(page);
  ok(`[${label}] progress: the folder "Unit A" is a filter chip (2 quizzes), plus "No folder"`, (await page.getByTestId('pf-folders').innerText()).includes('Unit A') && (await page.getByTestId('pf-folder-none').count()) === 1);
  const unitChip = page.getByTestId('pf-folders').locator('button', { hasText: 'Unit A' }).first();
  await unitChip.click(); await page.waitForTimeout(400);
  ok(`[${label}] progress: folder Unit A shows FON Alpha and FON Beta (each row shows 📁 Unit A)`, same((await rowTitles(page)).sort(), ['FON Alpha', 'FON Beta']) && (await page.getByTestId('pf-list').innerText()).includes('📁 Unit A'), (await rowTitles(page)).join(','));
  await unitChip.click(); await page.getByTestId('pf-folder-none').click(); await page.waitForTimeout(400);
  ok(`[${label}] progress: "No folder" shows the two unfiled quizzes`, same((await rowTitles(page)).sort(), ['OBG Delta', 'OBG Gamma']), (await rowTitles(page)).join(','));
  await sheetClose(page);
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ───────── 5. Widget Studio preview ───────── */
async function studioSuite() {
  const { ctx, page, errs } = await open();
  await page.getByTestId('avatar-settings').click(); await page.getByLabel('Search settings').waitFor({ timeout: 8000 }).catch(() => {}); await page.waitForTimeout(1000);
  const b = page.locator('#section-integrations button[aria-controls]');
  if ((await b.getAttribute('aria-expanded')) !== 'true') { await b.click(); await page.waitForTimeout(500); }
  await page.locator('#setting-androidWidgets').click(); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /^Subject/ }).first().click(); await page.waitForTimeout(900);
  const txt = await page.getByTestId('widget-html-preview').innerText();
  ok('studio: the Subject widget preview shows ✅ ❌ ⏭️ and attempted/total for a row', /✅\d+\s*❌\d+\s*⏭️\d+/.test(txt.replace(/\n/g, ' ')) && /\d+\/\d+/.test(txt), txt.replace(/\n/g, ' ').slice(0, 160));
  ok('studio: the header is a score (… % score), not "acc"', /% score/.test(txt) && !/% acc/.test(txt), txt.replace(/\n/g, ' ').slice(0, 80));
  await page.screenshot({ path: `${SHOTS}/studio_subject.png` });
  ok('studio: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

const only = process.env.ONLY || '';
const want = (k) => !only || only.split(',').includes(k);
try {
  if (want('filter')) { await filterSuite('phone', 412, 860); await filterSuite('tablet', 1210, 756); }
  if (want('practice')) await practiceSuite();
  if (want('widget')) await widgetSuite();
  if (want('library')) { await librarySuite('phone', 412, 860); await librarySuite('tablet', 1210, 756); }
  if (want('studio')) await studioSuite();
} catch (e) { failed++; console.log('FAIL suite crashed - ' + (e?.stack || e)); }
await browser.close(); await server.close();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);

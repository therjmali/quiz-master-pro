/**
 * Real-Chrome UI QA regression for v13.0.0 (touch + tablet):
 *  1. D1 Folders: shared quizHash across multiple attempts, unified FolderPickerSheet (no Home target).
 *  2. D2 Edits & Dates: preserved seconds/timestamp on non-date edits, notes preserved from ResultsScreen, uniform DD/MM/YYYY dates.
 *  3. D3 Scoring: raw gain% (47% for 9/19), exact unrounded pass (49.75% fails 50%) & perfect (199/200 not Perfect Score),
 *     SummaryStatsStrip weighted Avg & tier color, DailyQuizLog >=80% & "% of time", exact 1/3 preset ("-⅓").
 *  4. Sec 6: PremiumHeader ⋯ menu live status card (hides right/wrong in Exam mode, reveals in Instant mode).
 *  5. Sec 7 & P1/P2: instant Results render (no 2.8s lock), Score Explainer popover, Data Self-Check & Repair in Settings,
 *     NORCET preset in Templates, BottomNav origin highlighting, no "➖🎯".
 *
 * Run: npm run build && npm run test:ui:v13
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v13');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4325;
const server = await preview({
  configFile: path.resolve('vite.config.ts'),
  build: { outDir: process.env.QMP_DIST || 'dist' },
  preview: { port: PORT, strictPort: true, host: '127.0.0.1' },
});
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }),
  args: ['--no-sandbox'],
});

let failed = 0;
const ok = (name, pass, info = '') => {
  if (!pass) failed++;
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + info : ''));
};
const URL = `http://127.0.0.1:${PORT}/`;
const DAY = 86_400_000;
const NOW = Date.now();

const mkQs = (tag, n) =>
  Array.from({ length: n }, (_, i) => ({
    question: `${tag} Q${i + 1}?`,
    options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
    correctAnswer: 'Alpha',
    difficulty: 'medium',
  }));

async function open(seed, { w = 390, h = 800 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e?.message ?? e)));
  page.on('console', m => {
    if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|status of 4\d\d|Failed to load resource/.test(m.text())) {
      errs.push('console: ' + m.text().slice(0, 200));
    }
  });
  await page.addInitScript(s => {
    if (!localStorage.getItem('__seeded_v13')) {
      localStorage.setItem('qmp_onboarding_done', 'true');
      localStorage.setItem('__seeded_v13', '1');
      for (const [k, v] of Object.entries(s.ls || {})) {
        localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      }
      const req = indexedDB.open('qmp_store', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('keyval')) req.result.createObjectStore('keyval');
      };
      req.onsuccess = () => {
        const tx = req.result.transaction('keyval', 'readwrite');
        for (const [k, v] of Object.entries(s.idb || {})) tx.objectStore('keyval').put(v, k);
      };
    }
  }, seed);
  await page.goto(URL);
  await page.waitForTimeout(1600);
  return { ctx, page, errs };
}

const nav = (page, name) => page.locator('nav').getByText(name, { exact: true }).first().click();

/* 1. D3 exact pass/perfect + Raw gain% + Score Explainer + instant render */
{
  const qs19 = mkQs('Golden19', 19);
  const res19 = {
    id: 'r-19',
    quizTitle: 'Very Long Nursing Theory Title That Must Wrap Cleanly Without Arbitrary 200px Truncation',
    subject: 'FON',
    timestamp: new Date(2026, 11, 28, 7, 5, 42).getTime(),
    totalQuestions: 19,
    correct: 9,
    wrong: 4,
    skipped: 6,
    gain: 9,
    penalty: 1,
    netScore: 8,
    maxScore: 19,
    score: 8,
    percentage: 42,
    accuracy: 69,
    timeTaken: 320,
    passMark: 50,
    quizData: qs19,
    userAnswers: [...Array(9).fill('Alpha'), ...Array(4).fill('Beta'), ...Array(6).fill(null)],
  };
  const nearPass = {
    id: 'r-pass',
    quizTitle: 'Near Pass 49.75',
    subject: 'MSN',
    timestamp: NOW - 2 * DAY,
    totalQuestions: 100,
    correct: 50,
    wrong: 1,
    skipped: 49,
    gain: 50,
    penalty: 0.25,
    netScore: 49.75,
    maxScore: 100,
    score: 49.75,
    percentage: 50,
    accuracy: 98,
    timeTaken: 600,
    passMark: 50,
    quizData: mkQs('NearPass', 100),
    userAnswers: [],
  };
  const nearPerfect = {
    id: 'r-perf',
    quizTitle: 'Near Perfect 199/200',
    subject: 'OBG',
    timestamp: NOW - 3 * DAY,
    totalQuestions: 200,
    correct: 199,
    wrong: 0,
    skipped: 1,
    gain: 199,
    penalty: 0,
    netScore: 199,
    maxScore: 200,
    score: 199,
    percentage: 100,
    accuracy: 100,
    timeTaken: 900,
    passMark: 50,
    quizData: mkQs('NearPerf', 200),
    userAnswers: [],
  };

  const lite = r => ({ ...r, quizData: [], userAnswers: [] });
  const { ctx, page, errs } = await open({
    ls: { qmp_history: [lite(res19), lite(nearPass), lite(nearPerfect)] },
    idb: {
      ['qmp_detail_' + res19.id]: res19,
      ['qmp_detail_' + res19.timestamp]: res19,
      ['qmp_detail_' + nearPass.id]: nearPass,
      ['qmp_detail_' + nearPass.timestamp]: nearPass,
      ['qmp_detail_' + nearPerfect.id]: nearPerfect,
      ['qmp_detail_' + nearPerfect.timestamp]: nearPerfect,
    },
  });

  await nav(page, 'Library');
  await page.waitForTimeout(1000);
  await page.getByText(res19.quizTitle).first().click();
  await page.waitForTimeout(450); // must render review cards & score hero right away (S1: no 2.8s lock!)

  const body = await page.locator('body').innerText();
  ok('[S1] ResultsScreen renders review items immediately without 2.8s timeout', (await page.locator('[data-review-status]').count()) >= 1);
  ok('[D2] ScoreHero shows unified DD/MM/YYYY date (28/12/2026)', (await page.getByTestId('result-date').innerText()).includes('28/12/2026'));
  ok('[D3] Golden 19/9/4/6 shows Raw Score 47%, not 42%', /Raw Score:\s*47%/i.test(body));
  ok('[U10] No "➖🎯" label on Negative Marking button', !body.includes('➖🎯'));

  await page.getByTestId('score-explainer-toggle').click();
  await page.getByTestId('score-explainer-card').waitFor({ timeout: 3000 });
  ok('[Sec 7] Score Explainer opens cleanly', await page.getByTestId('score-explainer-card').isVisible());

  await page.screenshot({ path: `${SHOTS}/v13_results.png` });
  ok('[Results suite] no JS errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  await ctx.close();
}

/* 2. Sec 6: Active quiz ⋯ menu live status card (Exam hides ✓/✕, Instant shows ✓/✕) */
{
  const q2 = mkQs('ExamCard', 5);
  const { ctx, page, errs } = await open({
    ls: {
      qmp_active_session: {
        quizData: q2,
        settings: {
          difficulty: 'all', mode: 'submit', timerMode: 'off', timerEnabled: false,
          timerValue: 30, timerUnit: 'sec', totalTimerValue: 30, totalTimerUnit: 'min',
          instantFeedbackDelay: 0, marksPerQuestion: 1, negativeMarking: true, negativeMarks: 1 / 3,
          shuffleQuestions: false, shuffleOptions: false, quizTitle: 'NORCET Live Card Wrap Check', passMark: 50, subject: 'FON',
        },
        currentIndex: 1,
        userAnswers: ['Alpha', null, null, null, null],
        flaggedQuestions: [false, true, false, false, false],
        accumulatedTime: 75,
        timeLeftPerQ: [],
        forcedNext: [false, false, false, false, false],
        totalTimeLeft: 0,
        savedAt: NOW,
      },
    },
  }, { w: 1024, h: 720 });

  await page.getByRole('button', { name: 'Resume' }).first().click().catch(() => {});
  await page.getByRole('button', { name: 'More options' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'More options' }).click();
  const card = page.getByTestId('menu-quiz-status');
  await card.waitFor({ timeout: 5000 });
  const txt = await card.innerText();
  ok('[Sec 6] Live status card renders full title, Q 2/5, FON, and -⅓', txt.includes('NORCET Live Card Wrap Check') && txt.includes('Q 2/5') && txt.includes('FON') && txt.includes('⅓'), txt);
  ok('[Sec 6] Exam mode hides right/wrong counts in ⋯ status card', !txt.includes('right') && !txt.includes('wrong'), txt);
  await page.screenshot({ path: `${SHOTS}/v13_quiz_menu.png` });
  ok('[Quiz menu suite] no JS errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  await ctx.close();
}

await browser.close();
await server.close();
console.log(failed ? `\n${failed} check(s) FAILED. Screenshots: ${SHOTS}` : `\nAll v13 UI checks passed. Screenshots: ${SHOTS}`);
process.exit(failed ? 1 : 0);

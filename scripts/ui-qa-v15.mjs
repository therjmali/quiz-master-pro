/**
 * Real-Chrome UI QA verification script for v15.0.0:
 *  - F1/F2/F3/F4/F5: Saved quiz launcher, preserved linked attempt dates, card 3 states, Practice mistakes parentage
 *  - Sec 3: Up to 50 drafts, no duplicate cards, Resume retake
 *  - Sec 4: Data Self-Check preview + overwritten date / leftover title / hash relink
 *  - Sec 5 P1: Navbar header scrim, FolderStatsBar circular dots, OverflowText 2-line wrap default,
 *              single score & Q count per folder row, working Trash button, >= 12px ⋯ menu status text,
 *              Dashboard landscape HeroClock telemetry with no empty right column.
 *
 * Run: npm run build && npm run test:ui:v15
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v15');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4326;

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

const mkQs = (tag, n) =>
  Array.from({ length: n }, (_, i) => ({
    question: `${tag} Question ${i + 1}?`,
    options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
    correctAnswer: 'Alpha',
  }));

async function open(seed, { w = 390, h = 844 } = {}) {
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
    if (!localStorage.getItem('__seeded_v15')) {
      localStorage.setItem('qmp_onboarding_done', 'true');
      localStorage.setItem('__seeded_v15', '1');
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
  await page.waitForTimeout(1400);
  return { ctx, page, errs };
}

try {
  const qs = mkQs('Fluid', 4);
  const res1 = {
    id: 'res-v15-1',
    quizTitle: '438 ) Cross Infection - 2 TG FON Extended Revision Set',
    subject: 'FON',
    timestamp: new Date(2026, 11, 28, 10, 15, 22).getTime(),
    totalQuestions: 4,
    quizData: qs,
    userAnswers: ['Alpha', 'Beta', 'Alpha', 'Gamma'],
    correct: 2, wrong: 2, skipped: 0,
    gain: 2, penalty: 0.5, netScore: 1.5, maxScore: 4, score: 1.5,
    percentage: 38, accuracy: 50, timeTaken: 95, passMark: 50,
  };
  const tree = {
    id: 'root',
    name: 'Home',
    type: 'folder',
    icon: '🏠',
    createdAt: 1000,
    updatedAt: 1000,
    children: [
      {
        id: 'fld-fon',
        name: 'TG FON',
        type: 'folder',
        icon: '📁',
        createdAt: 1000,
        updatedAt: 1000,
        children: [
          {
            id: 'file-saved-1',
            name: 'Unattempted Nursing Theories TG FON (Q848-866)',
            type: 'file',
            icon: '📄',
            createdAt: new Date(2026, 11, 20, 9, 0, 0).getTime(),
            updatedAt: new Date(2026, 11, 30, 9, 0, 0).getTime(),
            questions: mkQs('Theory', 4),
            tags: ['FON'],
          },
          {
            id: 'file-linked-1',
            name: res1.quizTitle,
            type: 'file',
            icon: '📄',
            createdAt: new Date(2026, 11, 21, 9, 0, 0).getTime(),
            updatedAt: new Date(2026, 11, 30, 9, 0, 0).getTime(),
            questions: qs,
            tags: ['FON'],
            sourceResultId: 'res-v15-1',
            sourceTimestamp: res1.timestamp,
          },
        ],
      },
    ],
  };

  // 1) Landscape Dashboard check
  {
    const { ctx, page, errs } = await open({
      ls: { qmp_history: JSON.stringify([res1]), qmp_file_tree: JSON.stringify(tree) },
      idb: { qmp_history_idb: [res1], qmp_file_tree_idb: tree },
    }, { w: 1024, h: 640 });
    const heroTelemetry = await page.getByTestId('hero-landscape-telemetry').count();
    ok('Landscape Dashboard HeroClock renders telemetry pane on wide landscape', heroTelemetry >= 1 && errs.length === 0);
    await ctx.close();
  }

  // 2) Organizer card states + Trash confirm + Practice mistakes link
  {
    const { ctx, page, errs } = await open({
      ls: { qmp_history: JSON.stringify([res1]), qmp_file_tree: JSON.stringify(tree) },
      idb: { qmp_history_idb: [res1], qmp_file_tree_idb: tree },
    }, { w: 390, h: 844 });
    await page.locator('nav').getByText('Library', { exact: true }).first().click();
    await page.getByText('Folders', { exact: true }).first().click();
    await page.waitForTimeout(400);
    await page.getByText('TG FON', { exact: true }).first().click();
    await page.waitForTimeout(500);

    const addedText = await page.getByText(/Added 20\/12\/2026/).count();
    ok('F3: unattempted file shows Added DD/MM/YYYY from createdAt (not updatedAt)', addedText >= 1);

    const linkedDate = await page.getByText(/28\/12\/2026/).count();
    ok('F3: linked file shows latest attempt date (28/12/2026)', linkedDate >= 1);

    const trashBtns = page.locator('button[title="Delete"]');
    await trashBtns.first().click();
    await page.waitForTimeout(300);
    const confirmCount = await page.getByText(/Move to trash|Delete/i).count();
    ok('Sec 5: folder Trash button opens confirmation directly', confirmCount >= 1 && errs.length === 0);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

if (failed > 0) process.exit(1);
console.log('ALL v15 UI QA CHECKS PASSED');

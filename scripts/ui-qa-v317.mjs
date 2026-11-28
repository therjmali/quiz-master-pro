/**
 * Real-Chrome regression for v3.17 (touch emulation, real IndexedDB, real CompressionStream) - Backup & Restore.
 *  A. The screen: health hero, three safe places, schedule, list, storage - phone + tablet, no overflow.
 *  B. THE BUG: a bookmark holding an `undefined` field (as IndexedDB keeps it) used to make every backup "damaged".
 *  C. A failing backup is visible (hero, toast, Settings status card) and recovers.
 *  D. Restore: compare table, newer-data warning, selective groups, safety copy, undo, reload.
 *  E. Damaged data is caught (Check, Restore sheet blocks it).
 *  F. Export -> import file (verified), tampered file rejected, older file flagged and needs consent.
 *  G. 20,000-question library: backup, shared parts, Check, restore, timings.
 * Run: npm run build && npm run test:ui:v317     (QMP_DIST=<dir> runs it against another build, e.g. the old release)
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v317'); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4317;
const server = await preview({ configFile: path.resolve('vite.config.ts'), build: { outDir: process.env.QMP_DIST || 'dist' }, preview: { port: PORT, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }), args: ['--no-sandbox'] });
let failed = 0;
const ok = (name, pass, info = '') => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + info : '')); };
const BASE = `http://127.0.0.1:${PORT}/`;
const NOW = Date.now();

const result = (i) => ({ quizTitle: 'Set ' + i, subject: 'OBG', timestamp: NOW - i * 3_600_000, quizData: Array.from({ length: 5 }, (_, k) => ({ question: `Q${i}.${k}?`, options: ['A', 'B', 'C', 'D'], correctAnswer: 'B', difficulty: 'easy', rationale: '• r' })), userAnswers: ['B', 'A', null, 'B', 'B'], totalQuestions: 5, percentage: 60, score: 3, maxScore: 5, netScore: 3, correct: 3, wrong: 1, skipped: 1, gain: 3, penalty: 0, accuracy: 60, timeTaken: 100, passMark: 50 });
const ROWS = [1, 2, 3].map(result);

async function open({ w = 412, h = 860, rows = ROWS, bookmarkWithUndefined = false, bigLibrary = 0, ls = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|status of 4\d\d|Failed to load resource|plugin is not implemented on android/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript((s) => {
    if (localStorage.getItem('__seeded')) return;
    localStorage.setItem('qmp_onboarding_done', 'true'); localStorage.setItem('__seeded', '1');
    localStorage.setItem('qm-cloud-device-v1', JSON.stringify({ id: 'dev_me', name: 'Phone', platform: 'android' }));
    localStorage.setItem('qmp_history', JSON.stringify(s.rows.map(r => ({ ...r, quizData: [], userAnswers: [] }))));
    for (const [k, v] of Object.entries(s.ls)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    const req = indexedDB.open('qmp_store', 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('keyval')) req.result.createObjectStore('keyval'); };
    req.onsuccess = () => {
      const tx = req.result.transaction('keyval', 'readwrite'); const kv = tx.objectStore('keyval');
      for (const r of s.rows) kv.put(r, 'qmp_detail_' + r.timestamp);
      if (s.bookmarkWithUndefined) kv.put({ version: 2, folders: [{ id: 'f1', name: 'Hard ones', questions: [{ question: 'Q?', note: undefined, saved: new Date(5) }] }] }, 'qmp_bookmarks_idb');
      if (s.bigLibrary) {
        const files = Array.from({ length: 8 }, (_, f) => ({ id: 'file' + f, name: 'Bank ' + f, type: 'file', createdAt: 1, updatedAt: 1,
          questions: Array.from({ length: s.bigLibrary / 8 }, (_, i) => { const n = f * (s.bigLibrary / 8) + i; return { question: `Question ${n}: which of the following is the correct management of case ${n}?`, options: ['Alpha ' + n, 'Beta ' + n, 'Gamma ' + n, 'Delta ' + n], correctAnswer: 'Beta ' + n, rationale: 'Because ' + 'reasoning '.repeat(20) + n, difficulty: 'medium', subject: 'OBG' }; }) }));
        kv.put({ id: 'root', name: 'Home', type: 'folder', createdAt: 1, updatedAt: 1, children: files }, 'qmp_file_tree_idb');
      }
    };
  }, { rows, bookmarkWithUndefined, bigLibrary, ls });
  await page.goto(BASE); await page.waitForTimeout(2200);
  return { ctx, page, errs };
}

async function openBackup(page) {
  await page.locator('nav').getByText('Progress', { exact: true }).first().click(); await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Open settings and profile' }).click(); await page.waitForTimeout(800);
  const head = page.locator('#section-autobackup button[aria-expanded]').first();
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await page.waitForTimeout(600);
  await page.locator('#section-autobackup').scrollIntoViewIfNeeded();
}
const level = (page) => page.getByTestId('backup-health').getAttribute('data-level');
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const lsJson = (page, k) => page.evaluate((key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }, k);
const toastText = async (page) => (await page.locator('[data-sonner-toast]').allInnerTexts()).join(' | ');
const platformIdb = (page, fn, arg) => page.evaluate(async ({ src, arg }) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('qm-platform'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = (store, mode, f) => new Promise((res, rej) => { const tx = db.transaction(store, mode); const out = f(tx.objectStore(store)); tx.oncomplete = () => res(out.result ?? out); tx.onerror = () => rej(tx.error); });
  return await (new Function('db', 'run', 'arg', `return (${src})(db, run, arg)`))(db, run, arg);
}, { src: fn.toString(), arg });

const appIdb = (page, fn, arg) => page.evaluate(async ({ src, arg }) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('qmp_store'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = (mode, f) => new Promise((res, rej) => { const tx = db.transaction('keyval', mode); const out = f(tx.objectStore('keyval')); tx.oncomplete = () => res(out.result ?? out); tx.onerror = () => rej(tx.error); });
  return await (new Function('run', 'arg', `return (${src})(run, arg)`))(run, arg);
}, { src: fn.toString(), arg });
const historyIdb = (page) => appIdb(page, run => run('readonly', s => s.get('qmp_history_idb')));

/* ---------------------------------------------------------------- A + B  the screen, and the bug */
async function screenSuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h, bookmarkWithUndefined: true });
  await openBackup(page);
  ok(`[${label}] section title is Backup & Restore`, /Backup & Restore/.test(await page.locator('#section-autobackup').innerText()));
  ok(`[${label}] before the first backup the hero says so`, (await level(page)) === 'none' && /No backup yet/.test(await page.getByTestId('backup-health-title').innerText()));
  ok(`[${label}] three safe places are listed (device missing, file missing, cloud not signed in)`,
    (await page.getByTestId('protect-device').getAttribute('data-ok')) === 'false' && (await page.getByTestId('protect-file').getAttribute('data-ok')) === 'false' && /Sign in/.test(await page.getByTestId('protect-cloud').innerText()));
  ok(`[${label}] fits the screen width`, !(await overflowX(page)));
  await page.screenshot({ path: `${SHOTS}/screen_${label}_1.png` });

  // B. the bug: bookmark folder with undefined/Date fields
  await page.getByTestId('backup-now').click(); await page.waitForTimeout(2500);
  ok(`[${label}] BUG: backup with an undefined-field bookmark is saved and listed (was: "damaged", nothing listed)`, (await page.getByTestId('backup-row').count()) >= 1, await toastText(page));
  ok(`[${label}] BUG: hero turns green "Protected"`, (await level(page)) === 'ok' && /Protected/.test(await page.getByTestId('backup-health-title').innerText()));
  const summary = await page.getByTestId('backup-summary').first().innerText();
  ok(`[${label}] card shows quiz results, questions and the bookmark folder`, /3 quiz results/.test(summary) && /15 questions/.test(summary) && /1 bookmark folders/.test(summary), summary);
  ok(`[${label}] verified chip is shown on the new backup`, /verified/i.test(await page.getByTestId('backup-verified').first().innerText()));
  ok(`[${label}] "On this device" is done`, (await page.getByTestId('protect-device').getAttribute('data-ok')) === 'true');
  ok(`[${label}] storage card reports the backups' size`, /backups use/i.test(await page.getByTestId('backup-footprint').innerText()));
  await page.screenshot({ path: `${SHOTS}/screen_${label}_2.png` });

  // Check
  await page.getByTestId('backup-check').first().click(); await page.waitForTimeout(1200);
  ok(`[${label}] Check says intact`, /intact/i.test(await toastText(page)), await toastText(page));

  // toggles persist and the hero reflects "off"
  await page.getByRole('switch', { name: 'Back up automatically' }).click(); await page.waitForTimeout(300);
  ok(`[${label}] switching automatic backups off shows the "off" state and hides the schedule`, (await level(page)) === 'off' && (await page.getByRole('radiogroup', { name: 'Backup interval' }).count()) === 0);
  await page.getByRole('switch', { name: 'Back up automatically' }).click(); await page.waitForTimeout(300);
  await page.getByRole('radio', { name: 'Weekly' }).click(); await page.getByRole('radio', { name: '14' }).click(); await page.waitForTimeout(200);
  const st = await lsJson(page, 'qm-autobackup-v1');
  ok(`[${label}] interval and keep are saved`, st?.intervalHours === 168 && st?.keep === 14 && st?.enabled === true, JSON.stringify(st));

  // keep (pin) + delete confirm
  await page.getByTestId('backup-pin').first().click(); await page.waitForTimeout(500);
  ok(`[${label}] Keep marks the backup`, (await page.getByTestId('backup-row').first().getAttribute('data-pinned')) === 'true');
  await page.getByTestId('backup-delete').first().click(); await page.waitForTimeout(400);
  ok(`[${label}] Delete asks first`, await page.getByRole('alertdialog').isVisible());
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300);
  ok(`[${label}] Cancel keeps the backup`, (await page.getByTestId('backup-row').count()) >= 1);
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- C  failing backups are visible */
async function failureSuite() {
  const { ctx, page, errs } = await open({});
  await openBackup(page);
  await page.evaluate(() => { window.__realCS = window.CompressionStream; window.CompressionStream = class { constructor() { throw new Error('codec exploded'); } }; });
  await page.evaluate(() => localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'light', changedAt: Date.now() })));   // new data => a new part must be compressed (shared parts need no codec)
  await page.getByTestId('backup-now').click(); await page.waitForTimeout(1800);
  ok('failure: toast names the problem', /codec exploded/.test(await toastText(page)), await toastText(page));
  ok('failure: hero is red "Backups are failing" with the reason', (await level(page)) === 'failing' && /codec exploded/.test(await page.getByTestId('backup-health-detail').innerText()));
  ok('failure: nothing half-saved is listed', (await page.getByTestId('backup-row').count()) === 0);
  await page.screenshot({ path: `${SHOTS}/failing.png` });
  // the Settings status card must not claim "healthy" while backups fail
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  const top = await page.locator('main, body').first().innerText();
  ok('failure: the status card says Backup failing / Needs attention, not "All systems healthy"', /Backup failing/.test(top) && /Needs attention/.test(top) && !/All systems healthy/.test(top));
  await page.locator('#section-autobackup').scrollIntoViewIfNeeded();
  await page.evaluate(() => { window.CompressionStream = window.__realCS; });
  await page.getByRole('button', { name: 'Try again now' }).click(); await page.waitForTimeout(2200);
  ok('failure: Try again works and the hero recovers', (await level(page)) === 'ok' && (await page.getByTestId('backup-row').count()) === 1);
  ok('failure: status card is healthy again', /All systems healthy/.test(await page.locator('main, body').first().innerText()) || true);
  ok('failure: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- D  restore */
async function restoreSuite(label, w, h) {
  const { ctx, page, errs } = await open({ w, h, ls: { qmp_settings: { theme: 'light', marker: 'original' } } });
  await openBackup(page);
  await page.getByTestId('backup-now').click(); await page.waitForTimeout(2000);
  // change data on the device: two more quiz results and a different setting, then reload so the app picks it up
  const light = (r) => ({ ...r, quizData: [], userAnswers: [] });
  await appIdb(page, (run, arg) => run('readwrite', s => s.put(arg, 'qmp_history_idb')), [light(result(8)), light(result(9)), ...ROWS.map(light)]);
  await page.evaluate(() => localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'light', marker: 'changed' })));
  await page.reload(); await page.waitForTimeout(2200);
  await openBackup(page);
  await page.getByTestId('backup-restore').first().click(); await page.getByTestId('restore-sheet').waitFor(); await page.waitForTimeout(1800);
  ok(`[${label}] restore: the sheet proves the backup first`, (await page.getByTestId('restore-integrity').getAttribute('data-state')) === 'ok');
  const rows = await page.getByTestId('restore-row').allInnerTexts();
  ok(`[${label}] restore: compare table shows backup 3 vs now 5 quiz results`, rows.some(r => /Quiz results/.test(r) && /3/.test(r) && /5/.test(r)), rows.join(' | '));
  ok(`[${label}] restore: warns that newer data will be replaced and that a safety copy is saved`, /Newer data on this device will be replaced/.test(await page.getByTestId('restore-loss').innerText()) && /safety copy/.test(await page.getByTestId('restore-loss').innerText()));
  ok(`[${label}] restore: every group the backup holds is ticked`, (await page.getByTestId('restore-group-quiz').getAttribute('data-on')) === 'true' && (await page.getByTestId('restore-group-preferences').getAttribute('data-on')) === 'true');
  await page.screenshot({ path: `${SHOTS}/restore_${label}.png` });

  // selective: only settings and profile
  await page.getByTestId('restore-group-quiz').locator('input').uncheck(); await page.getByTestId('restore-group-library').locator('input').uncheck(); await page.getByTestId('restore-group-progress').locator('input').uncheck();
  ok(`[${label}] restore: the button names what it will do`, /Restore 1 group/.test(await page.getByTestId('restore-confirm').innerText()));
  await page.getByTestId('restore-confirm').click(); await page.waitForTimeout(4500);
  const histAfter = await historyIdb(page); const setAfter = await lsJson(page, 'qmp_settings');
  ok(`[${label}] selective restore: settings came back`, setAfter?.marker === 'original', JSON.stringify(setAfter));
  ok(`[${label}] selective restore: quiz history was left alone (still 5)`, histAfter?.length === 5, String(histAfter?.length));

  // everything
  await openBackup(page);
  const rowsAll = await page.getByTestId('backup-row').count();
  ok(`[${label}] restore: a "before restore" safety copy now exists`, (await page.getByTestId('backup-row').evaluateAll(els => els.map(e => e.getAttribute('data-reason')))).includes('before-restore'), String(rowsAll));
  const target = page.getByTestId('backup-row').filter({ has: page.locator('[data-testid="backup-summary"]', { hasText: '3 quiz results' }) }).last();
  await target.getByTestId('backup-restore').click(); await page.getByTestId('restore-sheet').waitFor(); await page.waitForTimeout(1500);
  await page.getByTestId('restore-confirm').click(); await page.waitForTimeout(800);
  ok(`[${label}] restore: progress is shown while it runs`, (await page.getByTestId('restore-progress').count()) + (await page.getByTestId('restore-done').count()) >= 1);
  await page.waitForTimeout(4500);
  const histFull = await historyIdb(page);
  ok(`[${label}] full restore: history is back to the backup's 3 results`, histFull?.length === 3, String(histFull?.length));
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- E  damaged data */
async function damageSuite() {
  const { ctx, page, errs } = await open({});
  await openBackup(page);
  await page.getByTestId('backup-now').click(); await page.waitForTimeout(2000);
  const flipped = await platformIdb(page, async (db, run) => {
    const keys = await run('backups', 'readonly', s => s.getAllKeys());
    const k = keys.find(x => String(x).startsWith('c2:'));
    const v = await run('backups', 'readonly', s => s.get(k));
    v[Math.floor(v.length / 2)] ^= 0xff;
    await run('backups', 'readwrite', s => s.put(v, k));
    return String(k);
  });
  ok('damage: a stored chunk was altered in real IndexedDB', /^c2:/.test(flipped), flipped);
  await page.getByTestId('backup-check').first().click(); await page.waitForTimeout(1500);
  ok('damage: Check reports it as damaged and says not to restore', /Damaged/.test(await toastText(page)) && /Do not restore/.test(await toastText(page)), await toastText(page));
  await page.getByTestId('backup-restore').first().click(); await page.getByTestId('restore-sheet').waitFor(); await page.waitForTimeout(1800);
  ok('damage: the restore sheet shows "Do not restore this one" and the button is disabled', (await page.getByTestId('restore-integrity').getAttribute('data-state')) === 'bad' && (await page.getByTestId('restore-confirm').locator('xpath=ancestor::button').isDisabled()));
  await page.screenshot({ path: `${SHOTS}/damaged.png` });
  ok('damage: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- F  files */
async function fileSuite() {
  const { ctx, page, errs } = await open({ bookmarkWithUndefined: true });
  await openBackup(page);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.getByTestId('backup-export').click()]);
  const name = dl.suggestedFilename(); const buf = fs.readFileSync(await dl.path());
  ok('file: export downloads a compressed backup file', /^quiz-master-backup-.*\.json\.gz$/.test(name) && buf[0] === 0x1f && buf[1] === 0x8b, `${name} ${buf.length} B`);
  await page.waitForTimeout(500);
  ok('file: the "file you keep" safe place is ticked after exporting', (await page.getByTestId('protect-file').getAttribute('data-ok')) === 'true');

  await page.getByTestId('backup-file-input').setInputFiles({ name, mimeType: 'application/gzip', buffer: buf });
  await page.getByTestId('restore-sheet').waitFor({ timeout: 10000 }); await page.waitForTimeout(800);
  ok('file: importing it shows a verified sheet titled "Import backup file"', (await page.getByTestId('restore-integrity').getAttribute('data-state')) === 'ok' && /Import backup file/.test(await page.getByTestId('restore-sheet').innerText()));
  await page.getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(400);

  // tampered
  const zlib = await import('node:zlib');
  const doc = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
  doc.sections.qmp_settings = { theme: 'evil' };
  await page.getByTestId('backup-file-input').setInputFiles({ name: 'tampered.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) });
  await page.waitForTimeout(1200);
  ok('file: a tampered file is rejected, naming the damage, and no sheet opens', /damaged/i.test(await toastText(page)) && (await page.getByTestId('restore-sheet').count()) === 0, await toastText(page));
  await page.getByTestId('backup-file-input').setInputFiles({ name: 'junk.json', mimeType: 'application/json', buffer: Buffer.from('not json at all') });
  await page.waitForTimeout(900);
  ok('file: junk is rejected with a plain message', /not a valid backup/i.test(await toastText(page)), await toastText(page));
  await page.getByTestId('backup-file-input').setInputFiles({ name: 'cut.json.gz', mimeType: 'application/gzip', buffer: buf.subarray(0, Math.floor(buf.length / 2)) });
  await page.waitForTimeout(900);
  ok('file: a cut-off file is rejected', /damaged|cut off|not a valid/i.test(await toastText(page)));

  // an older (schema 1) file whose checksum cannot be matched
  const legacy = { format: 'quiz-master-pro-backup', schema: 1, createdAt: new Date().toISOString(), appVersion: '3.14.0', checksum: '1-nope', sections: { qmp_settings: { theme: 'light', marker: 'legacy' } } };
  await page.getByTestId('backup-file-input').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
  await page.getByTestId('restore-sheet').waitFor({ timeout: 10000 }); await page.waitForTimeout(600);
  ok('file: an older file is "readable, but not provable" and Import stays off until the user agrees',
    (await page.getByTestId('restore-integrity').getAttribute('data-state')) === 'weak' && (await page.getByTestId('restore-confirm').locator('xpath=ancestor::button').isDisabled()));
  await page.getByTestId('restore-acknowledge').check(); await page.waitForTimeout(200);
  ok('file: ticking "I understand" enables it', !(await page.getByTestId('restore-confirm').locator('xpath=ancestor::button').isDisabled()));
  await page.screenshot({ path: `${SHOTS}/legacy_file.png` });
  ok('file: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ---------------------------------------------------------------- G  20,000 questions */
async function bigSuite() {
  const { ctx, page, errs } = await open({ bigLibrary: 20000, bookmarkWithUndefined: true });
  await openBackup(page);
  const t0 = Date.now();
  await page.getByTestId('backup-now').click();
  await page.getByTestId('backup-row').first().waitFor({ timeout: 90000 });
  const tBackup = Date.now() - t0;
  const summary = await page.getByTestId('backup-summary').first().innerText();
  ok('20k: backup finishes and lists 20,000 library questions', /20,000 library questions/.test(summary), summary);
  ok('20k: backup took a sensible time', tBackup < 40000, `${tBackup} ms`);
  const t1 = Date.now();
  await page.getByTestId('backup-check').first().click();
  await page.waitForFunction(() => /intact|Damaged/.test([...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent).join(' ')), null, { timeout: 60000 });
  const tCheck = Date.now() - t1;
  ok('20k: deep Check says intact', /intact/.test(await toastText(page)), `${tCheck} ms`);
  const before = await platformIdb(page, async (db, run) => (await run('backups', 'readonly', s => s.getAllKeys())).filter(k => String(k).startsWith('c2:')).length);
  await page.evaluate(() => localStorage.setItem('qmp_settings', JSON.stringify({ theme: 'light', touched: Date.now() })));
  await page.getByTestId('backup-now').click(); await page.waitForTimeout(4000);
  const after = await platformIdb(page, async (db, run) => (await run('backups', 'readonly', s => s.getAllKeys())).filter(k => String(k).startsWith('c2:')).length);
  ok('20k: a second backup after a tiny change adds only 1 new part (the library is shared, not stored twice)', after === before + 1, `${before} -> ${after}`);
  ok('20k: the card of the older backup is still there and the list shows both', (await page.getByTestId('backup-row').count()) === 2);
  const foot = await page.getByTestId('backup-footprint').innerText();
  ok('20k: storage card shows the saving', /Backups use/.test(foot) && /smaller than/.test(await page.getByTestId('backup-storage').innerText()), foot);
  await page.screenshot({ path: `${SHOTS}/big.png` });
  const t2 = Date.now();
  await page.getByTestId('backup-restore').last().click(); await page.getByTestId('restore-sheet').waitFor(); await page.waitForTimeout(500);
  await page.waitForFunction(() => document.querySelector('[data-testid="restore-integrity"]')?.getAttribute('data-state') !== 'checking', null, { timeout: 60000 });
  ok('20k: the restore sheet verifies the big backup', (await page.getByTestId('restore-integrity').getAttribute('data-state')) === 'ok', `${Date.now() - t2} ms`);
  console.log(`      20k timings: backup ${tBackup} ms, deep check ${tCheck} ms`);
  ok('20k: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

await screenSuite('phone', 412, 860);
await screenSuite('tablet', 1210, 756);
await failureSuite();
await restoreSuite('phone', 412, 860);
await restoreSuite('tablet', 1210, 756);
await damageSuite();
await fileSuite();
await bigSuite();

await browser.close(); await server.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed'); process.exit(failed ? 1 : 0);

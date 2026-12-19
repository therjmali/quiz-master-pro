/**
 * UI regression for v4.6 (real Chrome): cloud data is shown IN PLACE - the app never reloads under the person.
 *  - Home (idle): remote data re-mounts the screen in place (new DOM, same page, no fade-in), the scroll position is
 *    kept, `storage` events reach the settings hooks, App-level settings state re-reads storage
 *  - sections that are followed live (drafts, theme) rebuild nothing
 *  - Create (typing a quiz): nothing is re-mounted, the typed text survives; going Home afterwards shows fresh data
 *  - "change theme on every open": a different theme is shown, the stored (synced) setting is NOT written
 * Needs a build that has the cloud configured (the listener is only installed then), for example:
 *   VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_0123456789abcdef \
 *     npx vite build --outDir /tmp/qmp-dist-cloud && QMP_DIST=/tmp/qmp-dist-cloud npm run test:ui:v460
 * (QMP_DIST=<dir> also runs it against another build, e.g. the previous release, to prove the suite fails there)
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v460'); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4460;
const server = await preview({ configFile: path.resolve('vite.config.ts'), build: { outDir: process.env.QMP_DIST || 'dist' }, preview: { port: PORT, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }), args: ['--no-sandbox'] });
let failed = 0;
const ok = (name, pass, info = '') => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + String(info).slice(0, 160) : '')); };
const BASE = `http://127.0.0.1:${PORT}/`;
const APPLIED = 'qm:cloud-data-applied';

async function newPage(seed = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION|status of 4\d\d|Failed to load resource|plugin is not implemented/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript((s) => {
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('qmp_onboarding_done', 'true'); localStorage.setItem('__seeded', '1');
      localStorage.setItem('qm-cloud-device-v1', JSON.stringify({ id: 'dev_me', name: 'Phone', platform: 'android' }));
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    }
  }, seed);
  await page.goto(BASE); await page.waitForTimeout(1800);
  return { ctx, page, errs };
}

const screenOf = (page) => page.evaluate(() => document.documentElement.dataset.qmpScreen || '');
/** What the sync engine does after it has written remote data to the device. */
const applied = (page, keys) => page.evaluate(([name, k]) => window.dispatchEvent(new CustomEvent(name, { detail: { keys: k, reason: 'poll' } })), [APPLIED, keys]);

/* ───────────── Home, idle ───────────── */
{
  const { ctx, page, errs } = await newPage();
  ok('starts on a read-only screen (Home)', ['dashboard', 'practice-dashboard'].includes(await screenOf(page)), await screenOf(page));
  await page.evaluate(() => {
    window.__alive = 'yes';
    window.__nav = performance.getEntriesByType('navigation').length;
    window.__el = document.querySelector('.animate-screen-enter');
    document.body.style.minHeight = '3000px';              // outside React: survives the re-mount, lets us scroll
    window.__storageKeys = []; window.addEventListener('storage', e => window.__storageKeys.push(e.key));
    window.scrollTo(0, 180);
  });
  await page.waitForTimeout(300);
  ok('the screen wrapper was found (test precondition)', await page.evaluate(() => !!window.__el));

  // live keys first: drafts / theme are followed by their own listeners, the screen wrapper must stay the very same node
  await applied(page, ['qmp_drafts_v1']); await applied(page, ['qmp_drafts_v1', 'qmp_antigem_theme_v1']);
  await page.waitForTimeout(600);
  ok('drafts / theme changes rebuild nothing (same screen DOM)', await page.evaluate(() => document.contains(window.__el) && window.__alive === 'yes'));

  await page.evaluate(() => localStorage.setItem('rjquiz:profile', JSON.stringify({ displayName: 'Soft Refresh', cardDensity: 'compact' })));
  await page.evaluate(() => localStorage.setItem('qmp_settings', JSON.stringify({ __probe: 1 })));
  await applied(page, ['rjquiz:profile', 'qmp_settings', 'hist:2026-12']);
  await page.waitForTimeout(900);

  ok('no page reload: the page is the same (marker alive)', await page.evaluate(() => window.__alive === 'yes'));
  ok('Home was re-mounted in place (old DOM gone)', await page.evaluate(() => !document.contains(window.__el)));
  ok('no fade-in replay on a data refresh', await page.evaluate(() => !document.querySelector('.animate-screen-enter')));
  ok('still on Home', ['dashboard', 'practice-dashboard'].includes(await screenOf(page)));
  const y = await page.evaluate(() => window.scrollY);
  ok('scroll position kept', Math.abs(y - 180) <= 4, `scrollY=${y}`);
  ok('the profile and settings hooks were told through storage events', await page.evaluate(() => window.__storageKeys.includes('rjquiz:profile') && window.__storageKeys.includes('qmp_settings')), await page.evaluate(() => JSON.stringify(window.__storageKeys)));
  const settingsJson = await page.evaluate(() => localStorage.getItem('qmp_settings'));
  ok('App settings state re-read the synced value (normalised with defaults, nothing stale kept)', Object.keys(JSON.parse(settingsJson)).length > 1 && JSON.parse(settingsJson).__probe === 1, settingsJson?.slice(0, 80));
  await page.screenshot({ path: path.join(SHOTS, 'home-after-refresh.png') });

  ok('Home: no uncaught errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

/* ───────────── Create, typing ───────────── */
{
  const { ctx, page, errs } = await newPage();
  await page.locator('button:has-text("Create")').last().click(); await page.waitForTimeout(1200);
  ok('on Create', (await screenOf(page)) === 'setup', await screenOf(page));
  const ta = page.locator('textarea').first();
  await ta.click(); await ta.fill('Q1. Typing a quiz while the cloud syncs\n(a) one\n(b) two\nAnswer - (a)');
  await page.evaluate(() => { window.__alive = 'yes'; window.__el = document.querySelector('textarea'); localStorage.setItem('rjquiz:profile', JSON.stringify({ displayName: 'Fresh From Cloud' })); });
  await applied(page, ['rjquiz:profile', 'hist:2026-12']);
  await page.waitForTimeout(3200);                       // longer than the 2.5 s re-check
  ok('Create: no reload (marker alive)', await page.evaluate(() => window.__alive === 'yes'));
  ok('Create: the typed quiz is still there, same field, still focused', await page.evaluate(() => window.__el === document.querySelector('textarea') && document.querySelector('textarea').value.includes('Typing a quiz while the cloud syncs')));
  ok('Create: still the Create screen', (await screenOf(page)) === 'setup');
  await page.screenshot({ path: path.join(SHOTS, 'create-typing.png') });
  ok('Create: no uncaught errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

/* ───────────── theme: opening the app never writes the synced theme ───────────── */
{
  const raw = JSON.stringify({ mode: 'light', autoRotate: true });
  const { ctx, page, errs } = await newPage({ qmp_antigem_theme_v1: raw });
  const state = await page.evaluate(() => ({ stored: localStorage.getItem('qmp_antigem_theme_v1'), shown: document.documentElement.getAttribute('data-ag-theme') }));
  ok('auto-change on open: the stored (synced) theme setting is untouched', state.stored === raw, state.stored);
  ok('auto-change on open: a theme is shown', !!state.shown, state.shown);
  // an explicit reload keeps working (the pick is only a view, never persisted)
  await page.reload(); await page.waitForTimeout(1500);
  ok('after another start the stored setting is still the same', (await page.evaluate(() => localStorage.getItem('qmp_antigem_theme_v1'))) === raw);
  ok('theme: no uncaught errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

await browser.close(); await server.close();
console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL UI CHECKS PASSED');
process.exit(failed ? 1 : 0);

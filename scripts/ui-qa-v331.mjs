/**
 * UI regression for v3.31 (real Chrome): ONE universal app icon, switchable styles, never a second shortcut.
 *  - web: the style picker (6 styles) drives the header brand mark, the Settings preview, the favicon, the touch icon
 *    and the web-app manifest; a picture overrides the style, a style replaces the picture; Reset and reload work;
 *    there is no "Pin to home screen"; every style image loads
 *  - Android scenario (faked Capacitor bridge, like v329): the picker switches the REAL launcher icon through
 *    QmNative.setLauncherIcon (exactly one call, whitelisted key), saving a picture never touches the launcher and
 *    never calls a shortcut method, the phone is the truth at start-up, a refusal changes nothing, Reset restores the
 *    default launcher icon, and the old shortcut of earlier versions is switched off once
 * Run: npm run build && npm run test:ui:v331      (uses vite preview of ./dist)
 */
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const SHOTS = path.join(os.tmpdir(), 'qmp-ui-v331'); fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 4331;
const server = await preview({ configFile: path.resolve('vite.config.ts'), preview: { port: PORT, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || 'chrome' }), args: ['--no-sandbox'] });
let failed = 0;
const ok = (name, pass, info = '') => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  - ' + String(info).slice(0, 140) : '')); };
const URL = `http://127.0.0.1:${PORT}/`;

async function newPage(w, h, opt = {}) {
  const ctx = opt.ctx ?? await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => { if (!/plugin is not implemented on android/.test(String(e))) errs.push(String(e)); });
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|status of 4\d\d|Failed to load resource|plugin is not implemented on android/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript((s) => {
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('qmp_onboarding_done', 'true'); localStorage.setItem('__seeded', '1');
      localStorage.setItem('qm-cloud-device-v1', JSON.stringify({ id: 'dev_me', name: 'Phone', platform: 'android' }));
    }
    if (s.native) { // pretend to be the Android app and record every QmNative call
      window.androidBridge = { postMessage: () => {} };
      window.__calls = [];
      const mk = (n) => ({ name: n, rtype: 'promise' });
      window.Capacitor = {
        PluginHeaders: [
          { name: 'StatusBar', methods: ['hide', 'show', 'setStyle', 'setBackgroundColor', 'setOverlaysWebView', 'getInfo'].map(mk) },
          // pinShortcut is listed on purpose: an old build that still calls it is recorded, the new one must never call it
          { name: 'QmNative', methods: ['pinShortcut', 'clearLegacyShortcut', 'getLauncherIcons', 'setLauncherIcon', 'updateWidgetData', 'isPinWidgetSupported', 'requestPinWidget', 'renderWidgetPreview', 'inspectWidgets'].map(mk) },
        ],
        nativePromise: (plugin, method, options) => {
          if (plugin === 'QmNative') { window.__calls.push(method); (window.__args = window.__args || []).push([method, options]); }
          if (plugin === 'QmNative' && method === 'clearLegacyShortcut') {
            if (localStorage.getItem('__failLegacy') === '1') return Promise.reject(new Error('boom'));
            return Promise.resolve({ found: localStorage.getItem('__legacyFound') === '1' });
          }
          if (plugin === 'QmNative' && method === 'getLauncherIcons') {
            return Promise.resolve({ supported: true, current: localStorage.getItem('__launcherCurrent') || 'classic', available: ['classic', 'gold', 'ocean', 'forest', 'violet', 'rose', 'light', 'neon', 'holo', 'chrome', 'trophy'], healed: false });
          }
          if (plugin === 'QmNative' && method === 'setLauncherIcon') {
            if (localStorage.getItem('__failSet') === '1') return Promise.reject(new Error('refused'));
            localStorage.setItem('__launcherCurrent', options.key); return Promise.resolve({ current: options.key });
          }
          if (plugin === 'QmNative' && method === 'pinShortcut') return Promise.resolve({ supported: true, pinned: true });
          return Promise.resolve({});
        },
        nativeCallback: () => 'cb',
      };
    }
  }, opt);
  await page.goto(URL); await page.waitForTimeout(1700);
  return { ctx, page, errs };
}

async function openDevice(page) {
  await page.getByTestId('avatar-settings').click(); await page.getByLabel('Search settings').waitFor({ timeout: 8000 }).catch(() => {}); await page.waitForTimeout(1000);
  const b = page.locator('#section-device button[aria-controls]');
  if ((await b.getAttribute('aria-expanded')) !== 'true') { await b.click(); await page.waitForTimeout(500); }
  await page.locator('#section-device').scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
}

/** A 256 px picture with a clearly recognisable colour, made in the page and handed over as a real PNG file. */
async function pngBuffer(page, color) {
  const url = await page.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 256, 256); g.fillStyle = '#fff'; g.fillRect(96, 96, 64, 64); return cv.toDataURL('image/png'); }, color);
  return Buffer.from(url.split(',')[1], 'base64');
}

async function chooseAndSave(page, color) {
  const buffer = await pngBuffer(page, color);
  await page.locator('#section-device input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer });
  await page.getByRole('button', { name: 'Use this icon' }).waitFor({ timeout: 6000 });
  await page.getByRole('button', { name: 'Use this icon' }).click(); await page.waitForTimeout(900);
}

const stored = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('qm-app-icon-v1') || 'null'); } catch { return 'bad'; } });
const head = (page) => page.evaluate(() => ({
  icon: document.head.querySelector('link[rel="icon"]')?.getAttribute('href') || '',
  touch: document.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') || '',
  manifest: document.head.querySelector('link[rel="manifest"]')?.getAttribute('href') || '',
}));
const mark = (page) => page.evaluate(() => {
  const b = document.querySelector('[data-testid="brand-mark"]'); if (!b) return null;
  const img = b.querySelector('[data-testid="app-icon-img"]'); const r = b.getBoundingClientRect(); const ir = img?.getBoundingClientRect();
  return { img: !!img, kind: img?.getAttribute('data-kind') || '', src: img?.getAttribute('src') || '', def: !!b.querySelector('[data-testid="app-icon-default"]'), w: Math.round(r.width), h: Math.round(r.height), iw: ir ? Math.round(ir.width) : 0, ih: ir ? Math.round(ir.height) : 0, visible: r.width > 0 && r.bottom > 0 };
});

const STYLES = ['classic', 'gold', 'ocean', 'forest', 'violet', 'rose', 'light', 'neon', 'holo', 'chrome', 'trophy'];
const styleKey = (page) => page.evaluate(() => localStorage.getItem('qm-icon-style-v1'));
const tile = (page, k) => page.locator(`#section-device [data-testid="launcher-style-${k}"]`);
const active = async (page) => (await Promise.all(STYLES.map(async k => [k, await tile(page, k).getAttribute('data-active')]))).filter(([, v]) => v === 'true').map(([k]) => k);
const tileClick = async (page, k) => { await tile(page, k).scrollIntoViewIfNeeded(); await tile(page, k).click(); await page.waitForTimeout(700); };
const toasts = (page) => page.locator('[data-sonner-toast]').allInnerTexts();
const toTop = async (page) => { await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(350); };

async function webChecks(label, w, h) {
  const { ctx, page, errs } = await newPage(w, h);
  let m = await mark(page);
  ok(`[${label}] header brand mark shows the default app icon when nothing is chosen`, !!m && m.def && !m.img, JSON.stringify(m));
  await openDevice(page);
  const dev = await page.locator('#section-device').innerText();
  ok(`[${label}] Settings has NO "Pin to home screen" / shortcut button`, !/pin to home screen/i.test(dev) && !(await page.getByRole('button', { name: /pin to home screen/i }).count()), '');
  ok(`[${label}] every icon style is offered, Default is the active one by default`, (await page.locator('#section-device [data-testid^="launcher-style-"]').count()) === STYLES.length && JSON.stringify(await active(page)) === '["classic"]', JSON.stringify(await active(page)));
  const loaded = await page.evaluate(() => [...document.querySelectorAll('#section-device [data-testid^="launcher-style-"] img')].map(i => i.complete && i.naturalWidth >= 192));
  ok(`[${label}] every style image loads (artwork is served and precached)`, loaded.length === STYLES.length && loaded.every(Boolean), JSON.stringify(loaded));
  ok(`[${label}] web note shown, no Android note`, (await page.getByTestId('icon-web-note').count()) === 1 && (await page.getByTestId('icon-native-note').count()) === 0, '');

  // 1. pick a style
  await tileClick(page, 'ocean');
  ok(`[${label}] choosing Ocean: stored once, Ocean is the only active tile`, (await styleKey(page)) === 'ocean' && JSON.stringify(await active(page)) === '["ocean"]', await styleKey(page));
  ok(`[${label}] a toast confirms it`, (await toasts(page)).some(t => /Icon set to Ocean/.test(t)), (await toasts(page)).join('|').slice(0, 80));
  let hd = await head(page);
  ok(`[${label}] favicon + touch icon follow the style`, /icons\/launcher\/ocean-192\.png$/.test(hd.icon) && /icons\/launcher\/ocean-180\.png$/.test(hd.touch), `${hd.icon} ${hd.touch}`);
  const mf = await page.evaluate(async () => { const l = document.head.querySelector('link[rel="manifest"]'); try { return await (await fetch(l.href)).json(); } catch (e) { return { err: String(e) }; } });
  ok(`[${label}] web-app manifest: 192 + 512 + a real maskable icon of the style`, hd.manifest.startsWith('blob:') && Array.isArray(mf.icons) && mf.icons.length === 3 && mf.icons.every(i => /\/icons\/launcher\/ocean-/.test(i.src)) && mf.icons.some(i => i.purpose === 'maskable' && /maskable-512/.test(i.src)), JSON.stringify(mf).slice(0, 90));
  ok(`[${label}] Settings preview + name show the style`, /icons\/launcher\/ocean-192\.png/.test(await page.locator('#section-device img[alt="Current app icon"]').getAttribute('src')) && /Ocean style/.test(await page.getByTestId('icon-current').innerText()), await page.getByTestId('icon-current').innerText());
  await toTop(page);
  m = await mark(page);
  ok(`[${label}] header brand mark shows the style, fills its tile and is on screen`, !!m && m.img && m.kind === 'style' && /ocean-192\.png$/.test(m.src) && m.iw >= m.w - 4 && m.ih >= m.h - 4 && m.visible, JSON.stringify(m));
  ok(`[${label}] the brand mark keeps its size (no layout jump)`, !!m && m.w >= 34 && m.w <= 42 && m.w === m.h, `${m?.w}x${m?.h}`);
  await page.screenshot({ path: `${SHOTS}/web_${label.replace(/\W+/g, '_')}_ocean.png` });
  await openDevice(page); await page.locator('#section-device').screenshot({ path: `${SHOTS}/web_${label.replace(/\W+/g, '_')}_picker.png` });

  // 2. a picture overrides the style
  await openDevice(page);
  await chooseAndSave(page, '#e11d48');
  const pic = await stored(page);
  await toTop(page); m = await mark(page);
  ok(`[${label}] a picture overrides the style in the header, favicon and manifest`, !!pic && m?.kind === 'picture' && m.src === pic.dataUrl && (await head(page)).icon === pic.dataUrl, JSON.stringify({ ...m, src: '' }));
  ok(`[${label}] the remembered style is kept, but no style tile is active while a picture is`, (await styleKey(page)) === 'ocean' && (await active(page)).length === 0, JSON.stringify(await active(page)));

  // 3. a style replaces the picture
  await openDevice(page);
  await tileClick(page, 'rose');
  ok(`[${label}] choosing Rose drops the picture: one icon only`, (await stored(page)) === null && (await styleKey(page)) === 'rose' && JSON.stringify(await active(page)) === '["rose"]', '');
  await toTop(page); m = await mark(page);
  ok(`[${label}] header follows Rose`, m?.kind === 'style' && /rose-192\.png$/.test(m.src), JSON.stringify({ ...m, src: m?.src }));

  // 4. reload keeps it; every style can be picked
  await page.reload(); await page.waitForTimeout(1700);
  m = await mark(page); hd = await head(page);
  ok(`[${label}] after a reload the header, favicon and manifest still follow the style`, m?.kind === 'style' && /rose-192\.png$/.test(m.src) && /rose-192\.png$/.test(hd.icon) && hd.manifest.startsWith('blob:'), JSON.stringify({ k: m?.kind, i: hd.icon }));
  await openDevice(page);
  let allOk = true;
  for (const k of STYLES) { await tileClick(page, k); if ((await styleKey(page)) !== k || JSON.stringify(await active(page)) !== JSON.stringify([k])) allOk = false; }
  ok(`[${label}] all six styles can be selected, one at a time`, allOk, '');

  // 5. reset
  await page.locator('#section-device').getByRole('button', { name: 'Reset', exact: true }).click(); await page.waitForTimeout(800);
  await toTop(page); m = await mark(page); hd = await head(page);
  ok(`[${label}] Reset brings the built-in icon back in the header, favicon and manifest`, !!m && m.def && !m.img && /favicon\.svg$/.test(hd.icon) && /manifest\.webmanifest$/.test(hd.manifest) && (await stored(page)) === null && (await styleKey(page)) === null, JSON.stringify({ def: m?.def, icon: hd.icon }));

  // 6. a corrupt stored style is ignored
  await page.evaluate(() => localStorage.setItem('qm-icon-style-v1', 'bogus')); await page.reload(); await page.waitForTimeout(1500);
  m = await mark(page);
  ok(`[${label}] an unknown stored style is ignored (built-in look, no crash)`, !!m && m.def && !m.img, JSON.stringify({ def: m?.def }));
  ok(`[${label}] no horizontal overflow`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

async function nativeChecks(label, w, h) {
  // 1. first start after the update, an old pinned shortcut exists: it is found and switched off once
  const seed = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const first = await seed.newPage(); await first.goto(URL); await first.evaluate(() => { localStorage.setItem('__legacyFound', '1'); }); await first.close();
  const { ctx, page, errs } = await newPage(w, h, { native: true, ctx: seed });
  await page.waitForTimeout(3600);
  let calls = await page.evaluate(() => window.__calls.slice());
  ok(`[${label}] first start asks the phone to switch the old shortcut off, once`, calls.filter(c => c === 'clearLegacyShortcut').length === 1, calls.join(','));
  ok(`[${label}] the phone is asked which launcher icon is showing`, calls.includes('getLauncherIcons'), calls.join(','));
  ok(`[${label}] the flag is stored only after the phone answered`, await page.evaluate(() => localStorage.getItem('qm-legacy-icon-shortcut-v1') === '1'));
  const toastText = await toasts(page);
  ok(`[${label}] a one-time note says the extra icon was switched off`, toastText.some(t => /extra icon shortcut was switched off/i.test(t)), toastText.join(' | ').slice(0, 120));

  await openDevice(page);
  const dev = await page.locator('#section-device').innerText();
  ok(`[${label}] no "Pin to home screen" button in the Android app`, !/pin to home screen/i.test(dev) && !(await page.getByRole('button', { name: /pin to home screen/i }).count()), '');
  const note = await page.getByTestId('icon-native-note').innerText();
  ok(`[${label}] the note says the REAL app icon changes and no extra shortcut is added`, /real app icon/i.test(note) && /no extra shortcut is added/i.test(note), note.slice(0, 100));
  ok(`[${label}] the picture note explains a picture stays inside the app`, /stays inside the app/i.test(await page.getByTestId('icon-picture-note').innerText()), '');
  ok(`[${label}] the active tile is the launcher icon the phone reports (Classic)`, JSON.stringify(await active(page)) === '["classic"]', JSON.stringify(await active(page)));

  // 2. choose a style: the real launcher icon changes
  await page.evaluate(() => { window.__calls.length = 0; window.__args.length = 0; });
  await tileClick(page, 'ocean'); await page.waitForTimeout(500);
  let args = await page.evaluate(() => window.__args.slice());
  ok(`[${label}] choosing Ocean calls setLauncherIcon exactly once with {key:'ocean'}`, args.filter(a => a[0] === 'setLauncherIcon').length === 1 && args.find(a => a[0] === 'setLauncherIcon')[1].key === 'ocean', JSON.stringify(args));
  ok(`[${label}] the phone's launcher icon is now Ocean and Ocean is the active tile`, (await page.evaluate(() => localStorage.getItem('__launcherCurrent'))) === 'ocean' && JSON.stringify(await active(page)) === '["ocean"]', '');
  ok(`[${label}] a toast says the app icon changed`, (await toasts(page)).some(t => /App icon changed to Ocean/.test(t)), (await toasts(page)).join('|').slice(0, 80));
  calls = await page.evaluate(() => window.__calls.slice());
  ok(`[${label}] NO shortcut method is ever called`, !calls.some(c => /shortcut/i.test(c)), calls.join(','));
  await toTop(page); let m = await mark(page);
  ok(`[${label}] the header follows the launcher style`, m?.kind === 'style' && /ocean-192\.png$/.test(m.src), JSON.stringify({ ...m, src: m?.src }));
  await page.screenshot({ path: `${SHOTS}/native_${label.replace(/\W+/g, '_')}_ocean.png` });
  await openDevice(page); await page.locator('#section-device').screenshot({ path: `${SHOTS}/native_${label.replace(/\W+/g, '_')}_picker.png` });

  // 3. a picture never touches the launcher
  await openDevice(page);
  await page.evaluate(() => { window.__calls.length = 0; window.__args.length = 0; });
  await chooseAndSave(page, '#2563eb'); await page.waitForTimeout(600);
  calls = await page.evaluate(() => window.__calls.slice());
  const st = await stored(page);
  ok(`[${label}] saving a picture makes NO native call at all (the launcher keeps Ocean)`, calls.length === 0 && (await page.evaluate(() => localStorage.getItem('__launcherCurrent'))) === 'ocean', calls.join(',') || '(no native calls)');
  await toTop(page); m = await mark(page);
  ok(`[${label}] the header shows the picture`, m?.kind === 'picture' && m.src === st?.dataUrl, '');
  await page.screenshot({ path: `${SHOTS}/native_${label.replace(/\W+/g, '_')}_picture.png` });

  // 4. a refusal from the phone changes nothing
  await openDevice(page);
  await page.evaluate(() => localStorage.setItem('__failSet', '1'));
  const before = { pic: await stored(page), style: await styleKey(page) };
  await tileClick(page, 'violet'); await page.waitForTimeout(500);
  const after = { pic: await stored(page), style: await styleKey(page) };
  ok(`[${label}] if the phone refuses, nothing changes and an error is shown`, JSON.stringify(before) === JSON.stringify(after) && (await toasts(page)).some(t => /did not allow the icon change/i.test(t)) && (await page.evaluate(() => localStorage.getItem('__launcherCurrent'))) === 'ocean', (await toasts(page)).join('|').slice(0, 80));
  await page.evaluate(() => localStorage.setItem('__failSet', '0'));

  // 5. reset restores the default launcher icon
  await page.evaluate(() => { window.__args.length = 0; });
  await page.locator('#section-device').getByRole('button', { name: 'Reset', exact: true }).click(); await page.waitForTimeout(900);
  args = await page.evaluate(() => window.__args.slice());
  ok(`[${label}] Reset sets the launcher back to Classic and clears the app icon`, args.some(a => a[0] === 'setLauncherIcon' && a[1].key === 'classic') && (await page.evaluate(() => localStorage.getItem('__launcherCurrent'))) === 'classic' && (await stored(page)) === null && (await styleKey(page)) === null, JSON.stringify(args));

  // 6. later starts never ask about shortcuts again
  await page.evaluate(() => { localStorage.setItem('__legacyFound', '0'); }); await page.reload(); await page.waitForTimeout(3200);
  calls = await page.evaluate(() => window.__calls.slice());
  ok(`[${label}] later starts do not touch shortcuts again`, !calls.some(c => /shortcut/i.test(c)), calls.join(','));
  ok(`[${label}] no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();

  // 7. the phone is the truth: the launcher shows Forest although this app has no style stored (cleared app data)
  const c1ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const p1 = await c1ctx.newPage(); await p1.goto(URL); await p1.evaluate(() => { localStorage.setItem('__launcherCurrent', 'forest'); }); await p1.close();
  const c1 = await newPage(w, h, { native: true, ctx: c1ctx });
  await c1.page.waitForTimeout(3200);
  const m1 = await mark(c1.page);
  ok(`[${label}] start-up brings the app icon in line with the phone's launcher icon (Forest)`, (await styleKey(c1.page)) === 'forest' && m1?.kind === 'style' && /forest-192\.png$/.test(m1.src), JSON.stringify({ s: await styleKey(c1.page), k: m1?.kind }));
  await c1ctx.close();

  // 8. nothing was pinned before: switched off silently (no toast), flag set
  const c2 = await newPage(w, h, { native: true });
  await c2.page.waitForTimeout(3600);
  const t2 = await toasts(c2.page);
  ok(`[${label}] no old shortcut -> no toast, flag still set`, !t2.some(t => /extra icon shortcut/i.test(t)) && await c2.page.evaluate(() => localStorage.getItem('qm-legacy-icon-shortcut-v1') === '1'), t2.join('|'));
  await c2.ctx.close();

  // 9. the phone call fails: nothing breaks and it is retried at the next start
  const c3ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  const p0 = await c3ctx.newPage(); await p0.goto(URL); await p0.evaluate(() => { localStorage.setItem('__failLegacy', '1'); }); await p0.close();
  const c3 = await newPage(w, h, { native: true, ctx: c3ctx });
  await c3.page.waitForTimeout(3200);
  ok(`[${label}] a failing phone call is tolerated: flag NOT set, no errors`, await c3.page.evaluate(() => localStorage.getItem('qm-legacy-icon-shortcut-v1') === null) && c3.errs.length === 0, c3.errs.join('|'));
  await c3.page.evaluate(() => { localStorage.setItem('__failLegacy', '0'); }); await c3.page.reload(); await c3.page.waitForTimeout(3200);
  ok(`[${label}] ...and retried at the next start`, (await c3.page.evaluate(() => window.__calls.filter(c => c === 'clearLegacyShortcut').length)) === 1 && await c3.page.evaluate(() => localStorage.getItem('qm-legacy-icon-shortcut-v1') === '1'), '');
  await c3ctx.close();
}

try {
  await webChecks('phone 390x844', 390, 844);
  await webChecks('tablet 1210x756', 1210, 756);
  await nativeChecks('android phone 412x900', 412, 900);
} catch (e) { failed++; console.log('FAIL suite crashed: ' + (e && e.stack || e)); }
await browser.close(); await server.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);

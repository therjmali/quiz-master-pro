#!/usr/bin/env node
/**
 * Repository integrity check. Zero dependencies.
 *
 *   node scripts/verify-repo.mjs           check the source tree (files, config, icons, workflows, secrets)
 *   node scripts/verify-repo.mjs --dist    additionally check the production build in dist/
 *
 * Exits with code 1 if any check fails, so it can gate CI.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkDist = process.argv.includes('--dist');

const results = [];
const pass = (name, detail = '') => results.push({ ok: true, name, detail });
const fail = (name, detail = '') => results.push({ ok: false, name, detail });
const check = (name, condition, detail = '') => (condition ? pass(name) : fail(name, detail));
const read = rel => readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => existsSync(path.join(ROOT, rel));

function pngSize(rel) {
  const buf = readFileSync(path.join(ROOT, rel));
  const signature = buf.subarray(0, 8).toString('hex');
  if (signature !== '89504e470d0a1a0a') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function walk(dir, base = '') {
  return readdirSync(dir).flatMap(name => {
    const rel = base ? `${base}/${name}` : name;
    return statSync(path.join(dir, name)).isDirectory() ? walk(path.join(dir, name), rel) : [rel];
  });
}

let files = [];
const listFiles = () => {
  try { return execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch { return walk(ROOT).filter(f => !/^(node_modules|dist|android|\.git)\//.test(f)); }
};
files = listFiles();

// ---------------------------------------------------------------- required files
const REQUIRED = [
  'README.md', 'CHANGELOG.md', 'package.json', 'package-lock.json', '.npmrc', '.gitignore', '.env.example',
  'index.html', 'vite.config.ts', 'tsconfig.json', 'capacitor.config.ts',
  'build/vite-plugins.ts', 'build/sw.template.js',
  'public/manifest.webmanifest', 'public/favicon.svg',
  'src/main.tsx', 'src/App.tsx',
  'scripts/android-prepare.sh', 'scripts/verify-apk.sh', 'scripts/emulator-smoke.sh',
  'scripts/offline-smoke.mjs', 'scripts/generate-icons.py',
  '.github/workflows/ci.yml', '.github/workflows/pages.yml', '.github/workflows/android.yml',
  'supabase/quiz_schema.sql', 'supabase/tests/bootstrap.sql', 'supabase/tests/quiz_schema.test.sql', 'scripts/test-sql.sh',
  'docs/CLOUD_SETUP.md', 'scripts/check-cloud.mjs', '.github/workflows/cloud-check.yml', 'tests/checkCloud.test.ts',
  'src/platform/runtime.ts', 'src/platform/autoBackup.ts', 'src/platform/appIcon.ts', 'src/platform/cloud/syncEngine.ts',
  'src/platform/cloud/sections.ts', 'src/platform/cloud/authStore.ts', 'src/platform/notify/planner.ts', 'src/platform/notify/notifier.ts',
  'src/platform/ai/providers.ts', 'src/platform/ai/caller.ts', 'src/utils/historyTrash.ts',
  'android-res/java/MainActivity.java', 'android-res/java/QmNativePlugin.java', 'android-res/java/ApkUpdater.java', 'android-res/java/ReportSaver.java',
  'src/utils/reports/pdf/layout.ts', 'src/utils/reports/pdf/fontSet.ts', 'src/utils/reports/pdf/pdfWriter.ts', 'src/platform/reportFiles.ts', 'scripts/ui-qa-reports.mjs', 'tests/reportEngine.test.ts', 'src/utils/drafts.ts', 'src/components/dashboard/DraftsRail.tsx', 'tests/drafts.test.ts', 'scripts/ui-qa-v29.mjs',
  ...['inter-latin-400', 'inter-latin-700', 'inter-latin-ext-400', 'inter-latin-ext-700', 'inter-greek-400', 'inter-greek-700', 'noto-devanagari-400', 'noto-devanagari-700'].map(f => `src/assets/report-fonts/${f}.ttf`),
  'src/platform/updater.ts', 'src/components/update/UpdatePanel.tsx', 'src/components/settings/SettingsScreen.tsx', 'src/components/profile/ProgressScreen.tsx', 'tests/updaterState.test.ts',
  'src/platform/softRefresh.ts', 'tests/softRefresh.test.ts', 'scripts/ui-qa-v460.mjs',
  'tests/syncEngine.test.ts', 'tests/backup.test.ts', 'tests/notify.test.ts', 'tests/ai.test.ts', 'tests/platform.test.ts', 'tests/merge3.test.ts',
];
for (const f of REQUIRED) check(`file exists: ${f}`, exists(f), 'missing');

// ---------------------------------------------------------------- package.json
let pkg = {};
try {
  pkg = JSON.parse(read('package.json'));
  pass('package.json is valid JSON');
} catch (e) {
  fail('package.json is valid JSON', String(e));
}
check('package version is semver', /^\d+\.\d+\.\d+$/.test(pkg.version ?? ''), `got "${pkg.version}"`);
for (const s of ['dev', 'build', 'typecheck', 'verify:repo', 'verify:dist', 'test:offline', 'test:unit', 'test:sql', 'android:prepare']) {
  check(`npm script: ${s}`, Boolean(pkg.scripts?.[s]), 'missing');
}
check('CHANGELOG mentions current version', exists('CHANGELOG.md') && read('CHANGELOG.md').includes(`[${pkg.version}]`), `no [${pkg.version}] heading`);

// ---------------------------------------------------------------- PWA manifest + icons
try {
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  pass('manifest is valid JSON');
  check('manifest has name, short_name, start_url, display', ['name', 'short_name', 'start_url', 'display'].every(k => manifest[k]));
  check('manifest display is standalone', manifest.display === 'standalone');
  check('manifest start_url/scope are relative (work under any base path)', manifest.start_url === './' && manifest.scope === './');
  const icons = manifest.icons ?? [];
  check('manifest has a 192px and a 512px icon', icons.some(i => i.sizes === '192x192') && icons.some(i => i.sizes === '512x512'));
  check('manifest has a maskable icon', icons.some(i => (i.purpose ?? '').includes('maskable')));
  for (const icon of icons) {
    const rel = `public/${icon.src}`;
    const size = exists(rel) ? pngSize(rel) : null;
    const [w, h] = icon.sizes.split('x').map(Number);
    check(`icon ${icon.src} is a PNG of ${icon.sizes}`, size && size.w === w && size.h === h, size ? `actual ${size.w}x${size.h}` : 'missing or not PNG');
  }
} catch (e) {
  fail('manifest is valid JSON', String(e));
}
for (const f of ['public/icons/apple-touch-icon.png', 'public/icons/favicon-32.png']) {
  check(`file exists: ${f}`, exists(f), 'missing');
}

// ---------------------------------------------------------------- Android resources
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, scale] of Object.entries(DENSITIES)) {
  for (const [file, dp] of [['ic_launcher.png', 48], ['ic_launcher_round.png', 48], ['ic_launcher_foreground.png', 108]]) {
    const rel = `android-res/mipmap-${name}/${file}`;
    const want = Math.round(dp * scale);
    const size = exists(rel) ? pngSize(rel) : null;
    check(`android icon ${name}/${file} is ${want}px`, size && size.w === want && size.h === want, size ? `actual ${size.w}x${size.h}` : 'missing');
  }
}
check('android adaptive-icon background colour defined', exists('android-res/values/ic_launcher_background.xml') && read('android-res/values/ic_launcher_background.xml').includes('ic_launcher_background'));

// ---------------------------------------------------------------- Capacitor
if (exists('capacitor.config.ts')) {
  const cap = read('capacitor.config.ts');
  const appId = /appId:\s*'([^']+)'/.exec(cap)?.[1] ?? '';
  check('capacitor appId is a valid reverse-domain id', /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(appId), `got "${appId}"`);
  check("capacitor webDir is 'dist'", /webDir:\s*'dist'/.test(cap));
  check('capacitor uses the https androidScheme', /androidScheme:\s*'https'/.test(cap));
}

// ---------------------------------------------------------------- index.html (source)
if (exists('index.html')) {
  const html = read('index.html');
  check('index.html has no remote script/stylesheet', !/<(script|link)[^>]+(src|href)="https?:\/\//.test(html), 'remote resource found');
  check('index.html links the web manifest', html.includes('manifest.webmanifest'));
  check('index.html declares theme-color', html.includes('name="theme-color"'));
  check('index.html has a real <title>', /<title>(?!Zite App)[^<]+<\/title>/.test(html));
}

// ---------------------------------------------------------------- service worker template
if (exists('build/sw.template.js')) {
  const sw = read('build/sw.template.js');
  check('sw template has exactly one build-id stamp', sw.split('__BUILD_ID__').length - 1 === 1);
  check('sw template has exactly one precache stamp', sw.split('__PRECACHE_MANIFEST__').length - 1 === 1);
}
check('public/ has no un-stamped sw.js (would be shipped as-is)', !exists('public/sw.js'));

// ---------------------------------------------------------------- workflows
for (const wf of ['ci.yml', 'pages.yml', 'android.yml']) {
  const rel = `.github/workflows/${wf}`;
  if (!exists(rel)) continue;
  const text = read(rel);
  check(`${wf}: has name, on, jobs`, /^name:/m.test(text) && /^on:/m.test(text) && /^jobs:/m.test(text));
  check(`${wf}: no tab characters`, !text.includes('\t'));
}
if (exists('.github/workflows/android.yml')) {
  const text = read('.github/workflows/android.yml');
  check('android.yml runs the APK verifier', text.includes('scripts/verify-apk.sh'));
  check('android.yml runs the emulator smoke test', text.includes('scripts/emulator-smoke.sh'));
}

// ---------------------------------------------------------------- cloud + security contracts
if (exists('supabase/quiz_schema.sql')) {
  const sql = read('supabase/quiz_schema.sql');
  for (const fn of ['quiz_sync_pull', 'quiz_sync_push', 'quiz_sync_restore', 'quiz_sync_wipe', 'quiz_delete_my_data', 'quiz_delete_my_account']) {
    check(`schema defines ${fn}`, sql.includes(`function public.${fn}`));
  }
  check('schema enables row-level security on every quiz table', ['quiz_sync_docs', 'quiz_sync_sections', 'quiz_sync_revisions', 'quiz_devices'].every(t => new RegExp(`alter table public\\.${t}\\s+enable row level security`).test(sql)));
  check('schema never touches other apps tables (no un-prefixed sync_/profiles objects)', !/public\.(sync_|profiles\b|devices\b)/.test(sql));
  check('anonymous role is locked out of the sync functions', sql.includes('from public, anon'));
}
{
  const sectionsSrc = exists('src/platform/cloud/sections.ts') ? read('src/platform/cloud/sections.ts') : '';
  check('API keys are not in the sync set', !/'qmp_(user_)?api_keys'\s*,\s*label/.test(sectionsSrc));
  const appSources = files.filter(f => /^(src|\.env\.example|scripts|supabase|\.github)\//.test(f) || f === '.env.example');
  const leakedServiceRole = appSources.filter(f => exists(f) && !/\.(png|woff2?)$/.test(f) && /service_role\s*[:=]\s*['"][A-Za-z0-9._-]{20,}/.test(read(f)));
  check('no service_role key is ever committed', leakedServiceRole.length === 0, leakedServiceRole.join(', '));
}
if (exists('.github/workflows/ci.yml')) {
  const ci = read('.github/workflows/ci.yml');
  check('ci.yml runs the unit tests', ci.includes('npm run test:unit'));
  check('ci.yml runs the database tests', ci.includes('scripts/test-sql.sh'));
}

// ---------------------------------------------------------------- in-app updates + settings hub contracts
{
  const act = read('android-res/java/MainActivity.java');
  const upd = read('android-res/java/ApkUpdater.java');
  const prep = read('scripts/android-prepare.sh');
  for (const m of ['downloadUpdate', 'installUpdate', 'canInstallPackages', 'openInstallPermission']) {
    check(`MainActivity exposes ${m} to the web layer`, act.includes(`public ${m === 'canInstallPackages' ? 'boolean' : 'void'} ${m}(`), 'missing');
  }
  check('updater only downloads from this repo\'s GitHub releases', upd.includes('https://github.com/therjmali/quiz-master-pro/releases/download/'), 'ALLOWED_PREFIX changed');
  check('updater verifies package name, version and signing key', /getPackageName\(\)/.test(upd) && /versionCodeOf/.test(upd) && /signersOf/.test(upd), 'verification missing');
  check('android-prepare adds REQUEST_INSTALL_PACKAGES and checks the FileProvider', prep.includes('REQUEST_INSTALL_PACKAGES') && prep.includes('.fileprovider') && prep.includes('cache-path'), 'missing');
  const ui = files.filter(f => /^src\/.*\.(ts|tsx)$/.test(f)).map(f => ({ f, t: read(f) }));
  const stale = ui.filter(x => /Export, Deploy|Deploy & Install|webintoapp\.com|appsgeyser\.com/i.test(x.t)).map(x => x.f);
  check('Export / Deploy & Install screens are gone', stale.length === 0, stale.join(', '));
  for (const m of ['saveReport', 'openReport', 'shareReport', 'reportExists', 'deleteReport']) {
    check(`MainActivity exposes ${m} for offline report downloads`, act.includes(` ${m}(`), 'missing');
  }
  check('reports are saved to Downloads/RJ QUIZ through MediaStore', read('android-res/java/ReportSaver.java').includes('MediaStore.Downloads.EXTERNAL_CONTENT_URI'), 'ReportSaver changed');
  const exp = read('src/utils/reports/htmlReportBuilder.ts');
  check('PDF export no longer uses a print window or the server', !/window\.open\(/.test(exp), 'old print-window export is back');
  const serverPdf = ui.filter(x => /(import[^;]*\b(revisionSheetPdf|generateReportPdf)\b|\b(revisionSheetPdf|generateReportPdf)\()/.test(x.t) && !/EmailReportButton|^src\/api\//.test(x.f)).map(x => x.f);
  check('no screen depends on the PDF server any more', serverPdf.length === 0, serverPdf.join(', '));
  check('Settings has the Reports & downloads section', read('src/components/profile/settings/settingsSearch.ts').includes("reports:"), 'missing');
  check('status card is in Settings, not on the Progress screen', read('src/components/settings/SettingsScreen.tsx').includes('<StatusStrip') && !read('src/components/profile/ProgressScreen.tsx').includes('<StatusStrip'), 'moved back');
  check('dialogs sit above full-screen panels (Sync Center)', !/\bz-50\b/.test(read('packages/components/ui/dialog.tsx')) && !/\bz-50\b/.test(read('packages/components/ui/alert-dialog.tsx')), 'z-50 dialogs would hide behind the Sync Center');
  // ── accounts must work in the build we actually ship (no Supabase project in the APK) ──
  const authStore = read('src/platform/cloud/authStore.ts');
  check('the account store has an on-device path, not only Supabase',
    authStore.includes("from '../account/localAccount'") && authStore.includes('signInOnDevice') && authStore.includes('signUpOnDevice'),
    'sign-in would be dead again in a build without SUPABASE_URL');
  check('signing in never leaves the user without a reason',
    authStore.includes('function friendlyAuthError') && authStore.includes("code === 'not_configured'"),
    'a missing cloud must produce a human message');
  const localAccount = read('src/platform/account/localAccount.ts');
  check('device passwords are hashed with PBKDF2, never stored in clear text',
    localAccount.includes("name: 'PBKDF2'") && localAccount.includes('deriveBits') && localAccount.includes('randomSalt'),
    'password storage is not hashed');
  check('device passwords use a slow iteration count', /PBKDF2_ITERATIONS = 2\d{2}_\d{3}\b/.test(localAccount), 'iteration count too low');
  const signInWindow = read('src/components/cloud/SignInWindow.tsx');
  check('the sign-in window always renders the form (no dead panel)',
    !signInWindow.includes('Cloud sign-in is not configured') && signInWindow.includes('handleSubmit') && signInWindow.includes('showPassword'),
    'the form is hidden again when cloud is unconfigured');
  check('the password field has a reveal control', signInWindow.includes("aria-label={showPassword ? 'Hide password' : 'Show password'}"), 'no reveal button');
  // A stale "wrong password" under a corrected entry is the classic reason people give up.
  check('typing in the form clears the last failure',
    signInWindow.includes('const edited = () =>') && (signInWindow.match(/edited\(\);/g) || []).length >= 3 && signInWindow.includes('clearAuthMessages()'),
    'an old error can outlive the entry that caused it');
  check('the sign-in button is only disabled while busy or without WebCrypto', signInWindow.includes('disabled={auth.busy || !deviceSupported}'), 'the form can be permanently dead again');
  const cloudSection = read('src/components/profile/settings/sectionsCloud.tsx');
  check('Settings shows the account form even without a cloud project', !/isCloudConfigured\(\) \? <CloudBody \/> : <NotConfigured \/>/.test(cloudSection), 'the form is replaced by a warning again');
  // ── performance budget + crash evidence ──
  check('one adaptive performance budget replaces blanket glass', exists('src/platform/perfMode.ts') && read('src/index.css').includes('.qmp-perf-low'), 'perf mode missing');
  check('the performance budget is applied before the first paint', read('src/main.tsx').includes('applyPerfMode()'), 'perf mode is not applied at boot');
  check('crash/lag evidence is recorded on the device', read('src/main.tsx').includes('installDiagnostics()') && exists('src/platform/diagnostics.ts'), 'diagnostics not installed');
  const heroClock = read('src/components/dashboard/HeroClock.tsx');
  check('the analog clock no longer runs a requestAnimationFrame loop', !/\brequestAnimationFrame\(/.test(heroClock), 'the 30 fps clock loop is back');
  check('the analog clock stops when off screen', heroClock.includes('IntersectionObserver'), 'clock keeps ticking off screen');
  // One timer for the whole app instead of one per live widget (each was a 1 s wake-up, forever).
  const clockUsers = ['src/components/dashboard/LiveExamCountdown.tsx', 'src/components/dashboard/LiveClockWidget.tsx', 'src/components/stats/AnalyticsTrends.tsx'];
  const ownTimers = clockUsers.filter(f => /setInterval\(/.test(read(f)));
  check('live widgets share the single app clock', ownTimers.length === 0 && clockUsers.every(f => read(f).includes('useClock')), ownTimers.join(', ') || 'a widget runs its own 1 s timer');
  check('the shared clock sleeps while the app is hidden', read('src/hooks/useClock.ts').includes('stopClock();') && read('src/hooks/useClock.ts').includes("visibilityState !== 'hidden'"), 'the clock keeps ticking in the background');

  const sec = read('src/platform/cloud/sections.ts');
  check('drafts sync between devices', sec.includes("key: 'qmp_drafts_v1'"), 'drafts are device-only again');
  check('full quiz details sync (qd: shards) so other devices and backups can open every quiz', sec.includes('buildDetailShards') && sec.includes('DETAIL_PREFIX'), 'details are not synced');
  check('leaving a quiz saves a draft (max 5, no duplicates)', read('src/hooks/useQuizSession.ts').includes('saveDraftNow(true)') && read('src/utils/drafts.ts').includes('MAX_DRAFTS = 5'), 'exit no longer saves');
  const card = read('src/components/results/ReviewCard.tsx');
  check('question card: one-line emoji header + single-line action bar', card.includes('review-card-header') && card.includes('review-card-actions') && card.includes('grid grid-cols-4'), 'card layout changed');
  const nav = read('src/components/BottomNav.tsx');
  const bottom = nav.includes("label: 'Progress'") && !nav.includes("label: 'Profile'");
  check('bottom tab is "Progress" (not Profile)', bottom, 'bottom nav label');
  check('Navbar profile photo opens Settings', read('src/components/Navbar.tsx').includes('onOpenSettings'), 'missing');
  // v3.7 contracts: cross-device sync
  const rtSrc = read('src/platform/cloud/realtimeSync.ts'), engSrc = read('src/platform/cloud/syncEngine.ts');
  check('Realtime watches only tables that exist (quiz_sync_docs) plus a broadcast ping, on separate channels', rtSrc.includes("table: 'quiz_sync_docs'") && rtSrc.includes("'sync-ping'") && !/quiz_attempts|'reports'|'notes'|'bookmarks'/.test(rtSrc), 'Realtime subscribes to tables that are not in the schema');
  check('quiz_schema.sql puts quiz_sync_docs in the realtime publication (idempotent)', read('supabase/quiz_schema.sql').includes('alter publication supabase_realtime add table public.quiz_sync_docs') && read('supabase/quiz_schema.sql').includes('duplicate_object'), 'publication block missing');
  check('a successful sync drains the outbox (by time, not by wrong ids) and pings the other devices', engSrc.includes('dequeueQueuedBefore(startedAtMs)') && !engSrc.includes('dequeueMultiple') && engSrc.includes('sendSyncPing('), 'outbox drain or ping missing');
  check('one coalesced foreground sync; runtime.ts starts no syncs of its own; remote data is applied in place (softRefresh), never by reloading the page', engSrc.includes('requestForegroundSync') && !read('src/platform/runtime.ts').includes('syncFromCloud(') && read('src/platform/runtime.ts').includes('requestSoftRefresh('), 'duplicate foreground syncs are back, or remote data reloads the page again');
  check('header cloud badge distinguishes synced / syncing / offline (N) / waiting / retry', read('src/components/Navbar.tsx').includes('syncBadgeCopy') && read('src/platform/cloud/syncBadge.ts').includes("'attention'") && !exists('src/components/cloud/SyncStatusIndicator.tsx'), 'the badge mapping changed');
  // v3.3 contracts
  const popupUi = read('src/components/ui/ChoicePopup.tsx');
  check('settings that used to change by tapping open small popup windows (HeroClock cycles directly)', popupUi.includes('PopupShell') && ['src/components/reports/ReportPreviewPage.tsx', 'src/components/results/ReviewSection.tsx'].every(f => read(f).includes('ChoicePopup')) && read('src/components/Navbar.tsx').includes('ThemeQuickPanel') && !read('src/components/reports/ReportPreviewPage.tsx').includes('NEXT_ANSWER') && read('src/components/dashboard/HeroClock.tsx').includes('CLOCK_ORDER') && !read('src/components/dashboard/HeroClock.tsx').includes('PopupShell'), 'popup or direct clock-tap contract broken');
  check('exam paper: black & white, "Ans. 1 (C)", 📖 bullets, three answer modes, question numbers optional', exists('src/utils/reports/pdf/mono.ts') && read('src/utils/reports/pdf/model.ts').includes('mono: kind === \'exam\'') && read('src/utils/reports/pdf/layout.ts').includes('Ans. ${it.n} (${l})') && read('src/components/reports/ReportPreviewPage.tsx').includes('answers-eye'), 'exam paper format changed');
  check('bookmark exam paper uses the same offline engine and preview', exists('src/utils/reports/bookmarkSession.ts') && read('src/components/bookmarks/PdfControlsModal.tsx').includes('bookmarksToSession'), 'bookmark paper no longer goes through the report engine');
  check('AI Generation is one prominent row; no Zite / Custom AI modes; a chosen key is the only one used', read('src/components/AISourceControls.tsx').includes('ai-status') && !exists('src/components/setup/RationaleSourceControls.tsx') && !/Zite AI|Custom AI|Custom Key/.test(read('src/components/RationaleControlsButton.tsx')) && read('src/platform/ai/providers.ts').includes('prefs.only'), 'AI controls changed');
  check('native system-bar icons follow Light / Dark; a new install follows the phone once', read('android-res/java/MainActivity.java').includes('setThemeBars') && read('android-res/java/MainActivity.java').includes('setAppearanceLightStatusBars') && read('src/utils/theme.ts').includes('systemPrefersDark() ? \'dark\''), 'theme bars or first-run default missing');
  // v3.2 contracts
  const settingsScreen = read('src/components/settings/SettingsScreen.tsx');
  check('Android Widgets live under Settings > Integrations, not in the header', read('src/components/profile/settings/sectionsB.tsx').includes('IntegrationsSection') && settingsScreen.includes("view === 'widgets'") && !read('src/components/Navbar.tsx').includes('onOpenWidgets') && !read('src/App.tsx').includes('<WidgetManagerModal'), 'widgets are back in the header / main settings');
  const themeTypes = read('src/types/quiz.ts'), appearance = read('src/components/profile/settings/sectionsA.tsx');
  check('display modes (Light/Dark + AntiGem 3-way system/light/dark) and legacy migration', themeTypes.includes("ThemeMode = 'light' | 'dark'") && read('src/utils/theme.ts').includes("value === 'amoled'") && read('src/utils/theme.ts').includes("'qmp_antigem_theme_v1'") && !appearance.includes('ACCENT_PALETTES') && !appearance.includes('qmp_glass_intensity') && !exists('src/hooks/useTheme.ts'), 'theme types, migration, or banned legacy files check failed');
  check('Dark mode sets the Tailwind `dark` class and no theme uses hex-only CSS classes', read('src/utils/theme.ts').includes("classList.toggle('dark'") && !/\.app-amoled|amoled-mode|glass-dark/.test(read('src/index.css')), 'dark class missing or old amoled selectors remain');
  const aiCtl = read('src/components/AISourceControls.tsx');
  check('AI Generation is one ON/OFF switch with saved-key choices', aiCtl.includes('role="switch"') && aiCtl.includes('savedKeyChoices') && !aiCtl.includes('Zite AI') && !aiCtl.includes('Custom AI'), 'AI controls changed');
  const lay = read('src/utils/reports/pdf/layout.ts'), cm = read('src/utils/reports/pdf/cardModel.ts');
  check('reports: status cards, difficulty dots, check marks, 📖 rationale without text labels', lay.includes('cardGroups') && cm.includes("'#f0fdf4'") && cm.includes("'#fef2f2'") && cm.includes("'#fefce8'") && !/'(Explanation|Rationale|AI explanation):'/.test(lay.slice(lay.indexOf('function cardGroups'), lay.indexOf('function rationaleRows'))), 'card layout or its no-label rule changed');
  check('the default Master report uses the same question-card format', read('src/utils/reports/pdf/masterTemplate.ts').includes('decorOps') && read('src/utils/reports/pdf/masterTemplate.ts').includes('rationaleBullets') && read('src/utils/reports/pdf/masterHtml.ts').includes('rationaleBullets'), 'the master template no longer uses the shared card rules');
  check('Create Quiz preview hides answers until the eye button is tapped', read('src/components/setup/QuizPreview.tsx').includes('showAnswers') && read('src/components/setup/QuizPreview.tsx').includes('preview-toggle-answers'), 'preview toggle missing');
  const gFontsInSrc = ui.filter(x => /fonts\.(googleapis|gstatic)\.com/.test(x.t)).map(x => x.f);
  check('no Google Fonts requests in src/', gFontsInSrc.length === 0, gFontsInSrc.join(', '));
  const compPrint = ui.filter(x => /^src\/components\//.test(x.f) && /\bwindow\.print\s*\(/.test(x.t)).map(x => x.f);
  check('no window.print() in React components (use exportSmartReport)', compPrint.length === 0, compPrint.join(', '));
  // ── one overlay architecture ──
  const overlayUsers = ui.filter(x => /\bOverlay\b|MobilePopover/.test(x.t)).length;
  check('overlays go through the shared Overlay/ portal component', overlayUsers >= 20, `only ${overlayUsers} files use it`);
  const adHoc = ui.filter(x => /\bz-\[(?!\s*(var\(--qmp-z|calc\(var\(--qmp-z))/.test(x.t)).map(x => x.f);
  check('no ad-hoc z-index values in app code (one named scale, --qmp-z-*)', adHoc.length === 0, adHoc.join(', '));
  check('overlay layers are defined once, in index.css', /--qmp-z-nav:\s*100/.test(read('src/index.css')) && /--qmp-z-toast:\s*900/.test(read('src/index.css')), 'z scale missing');
  check('overlay layers stay in the documented order (nav < sheet < menu < panel < dialog < blocking < toast)',
    ['nav: 100', 'sheet: 400', 'menu: 450', 'panel: 500', 'dialog: 600', 'blocking: 800', 'toast: 900'].every(v => {
      const [k, n] = v.split(': ');
      return new RegExp(`--qmp-z-${k}:\\s*${n}`).test(read('src/index.css'));
    }), 'layer order changed');
  const strayPrint = ui.filter(x => /document\.body\.style\.overflow/.test(x.t) && !/overlayStack\.ts$/.test(x.f)).map(x => x.f);
  check('scroll locking is refcounted in overlayStack only', strayPrint.length === 0, strayPrint.join(', '));
  check('hardware back is handled by one chain', read('src/platform/backButton.ts').includes('export function handleBack') && read('src/main.tsx').includes('initBackButton'), 'back chain missing');
  check('the master report template exists and is dispatched', read('src/utils/reports/pdf/generate.ts').includes('layoutMasterReport') && read('src/utils/reports/pdf/types.ts').includes("template: 'master'"), 'master template not wired');
  check('MainActivity captures widget deep-link intents', act.includes('captureWidgetIntent') && act.includes('consumePendingWidgetAction'), 'missing widget intent bridge');
  // v3.10 contracts
  const reviewCardSrc = read('src/components/results/ReviewCard.tsx'), reviewSecSrc = read('src/components/results/ReviewSection.tsx');
  check('review cards show status as colour + icon only (shared option-state helper, no "You answered" sentence anywhere)', exists('src/utils/reviewOptions.ts') && reviewCardSrc.includes('optionVisuals') && !/You answered/.test(reviewCardSrc) && !/You answered/.test(read('src/utils/reports/pdf/masterTemplate.ts')) && !/You answered/.test(read('src/utils/reports/pdf/masterHtml.ts')), 'a "You answered" sentence is back, or the review card no longer uses reviewOptions');
  check('review cards and the colour report have no separate "Ans. -" line (the answer is the bold option)', !/Ans\. -/.test(reviewCardSrc) && !/Ans\. -/.test(read('src/utils/reports/pdf/masterHtml.ts')) && !/`Ans\. - /.test(read('src/utils/reports/pdf/masterTemplate.ts')) && read('src/utils/reports/pdf/masterTemplate.ts').includes('emphasisOptions') && read('src/utils/reports/pdf/masterHtml.ts').includes('emphasisOptions'), 'an Ans. - line is back in the review card or the colour report');
  // v3.12 contracts
  const sessionSrc = read('src/hooks/useQuizSession.ts'), providerSrc = read('src/contexts/QuizProvider.tsx'), appSrc = read('src/App.tsx');
  check('a finished quiz is never saved again as a draft or resume session (finished flag + markFinished)', sessionSrc.includes('finishedRef.current') && /saveDraftNow[\s\S]{0,200}finishedRef\.current/.test(sessionSrc) && providerSrc.includes('quiz.markFinished()'), 'the finished guard is missing');
  check('leftover drafts of finished quizzes are purged (drafts.purgeCompletedDrafts used by App)', read('src/utils/drafts.ts').includes('purgeCompletedDrafts') && appSrc.includes('purgeCompletedDrafts('), 'purge missing');
  check('Library edit is an immutable update by id with no Trash and key migration', appSrc.includes('applyHistoryEdit(') && appSrc.includes('migrateResultKeys(') && /withoutHistoryTrash\(\(\) => setHistoryStore\(updated\)\)/.test(appSrc) && exists('src/utils/historyRepair.ts'), 'onEditQuiz is not using historyEdit');
  check('saved results keep their permanent id and store the questions under it', /id: result\.id,/.test(read('src/hooks/useHistorySync.ts')) && read('src/hooks/useHistorySync.ts').includes('storeQuizDetail(String(result.id)'), 'summary lost its id');
  check('immersive quiz mode: @capacitor/status-bar dependency, hook used by the quiz screen, restore on unmount', /"@capacitor\/status-bar"/.test(read('package.json')) && read('src/platform/immersive.ts').includes("from '@capacitor/status-bar'") && read('src/components/quiz/QuizScreen.tsx').includes('useImmersiveQuiz()') && /applyStatusBar\(false\)/.test(read('src/hooks/useImmersiveQuiz.ts')), 'immersive mode is not wired');
  check('the quiz header uses the segmented progress bar (no continuous line)', read('src/components/quiz/PremiumHeader.tsx').includes('<SegmentedProgress') && !read('src/components/quiz/PremiumHeader.tsx').includes('qh-track'), 'old progress line is back');
  check('the Create form is reset after its quiz is finished', providerSrc.includes('resetCreateFormIfOwnQuiz(') && appSrc.includes('markCreatedQuiz(') && appSrc.includes('onCreateFormReset='), 'create-form reset is not wired');
  check('the review bar has no Answers show/hide modal (answers are always shown)', !reviewSecSrc.includes('review-opt-answers') && !reviewSecSrc.includes('qmp_show_answers_inline') && !/Show or hide the correct answers/.test(reviewSecSrc), 'the Answers modal is back');
  const clipUsers = ui.filter(x => /navigator\.clipboard\.(writeText|readText)/.test(x.t) && !/platform\/clipboard\.ts$/.test(x.f)).map(x => x.f);
  check('every clipboard read / write goes through platform/clipboard (native bridge + @capacitor/clipboard)', clipUsers.length === 0 && read('src/platform/clipboard.ts').includes("from '@capacitor/clipboard'") && /"@capacitor\/clipboard"/.test(read('package.json')), clipUsers.join(', ') || 'plugin import or dependency missing');
  check('Shuffle quick actions set both switches in one update (two calls overwrite each other)', read('src/components/ShuffleControlsButton.tsx').includes('onSetBoth(true, true)') && read('src/components/ShuffleControlsButton.tsx').includes('onSetBoth(false, false)') && read('src/components/setup/SetupScreen.tsx').includes('onSetBoth='), 'Original / Full Shuffle are back to two separate setters');
  // v3.13 contracts: one source of truth for status counts and filters
  const progressSrc = read('src/components/profile/ProgressScreen.tsx'), panelSrc = read('src/components/reports/ReportDownloadPanel.tsx'), histSrc = read('src/components/profile/HistoryList.tsx');
  check('status counts come from one util (attemptStats) and one hook (useStatusFilter) that never mutates the master list', exists('src/utils/attemptStats.ts') && exists('src/hooks/useStatusFilter.ts') && read('src/hooks/useStatusFilter.ts').includes('useMemo') && !/\.(sort|reverse|splice)\(/.test(read('src/hooks/useStatusFilter.ts')), 'attemptStats / useStatusFilter missing or mutating');
  check('Progress and every quiz report use the shared StatusFilterBar (no second filter bar)', exists('src/components/shared/StatusFilterBar.tsx') && progressSrc.includes('<StatusFilterBar') && reviewSecSrc.includes('<StatusFilterBar') && !progressSrc.includes('reviewCounts') && !reviewSecSrc.includes('FILTER_BTNS'), 'a screen still has its own status filter');
  check('Progress feeds pills, breakdown strip and report tiles from the same counts (hydrated master, no per-view recount)', progressSrc.includes('useHydratedResults(') && progressSrc.includes('counts={statusCounts}') && /QuestionBreakdownStrip totalQ=\{statusCounts\.all\}/.test(progressSrc) && panelSrc.includes('countsProp'), 'counts are not shared');
  check('report tiles show static counts (never blank, never from the displayed list) and export from the master results', !/difficulty === 'all' && n > 0/.test(panelSrc) && panelSrc.includes('buildQuestionDoc(full') && !panelSrc.includes('displayedItems'), 'tile counts or export source changed');
  check('HistoryList renders the slice it is given (no own dedupe or history re-scan)', histSrc.includes('items:') && !histSrc.includes('seen.has(') && !histSrc.includes('history.map'), 'HistoryList rebuilds its own list again');
  // v3.14 contracts: status bar everywhere, Overview on Home, one-line emoji bar, reading typography
  const homeSrc = read('src/components/dashboard/DashboardScreen.tsx'), barSrc = read('src/components/shared/StatusFilterBar.tsx'), cardSrc = read('src/components/results/ReviewCard.tsx');
  check('status bar: three modes (everywhere / quiz only / never), app-level hook, Settings control, transient swipe on Android', read('src/platform/immersive.ts').includes("'always' | 'quiz' | 'off'") && read('src/App.tsx').includes('useImmersiveApp(') && read('src/components/profile/settings/sectionsB.tsx').includes('Hide status bar') && read('android-res/java/MainActivity.java').includes('BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE'), 'status bar is not hidden app-wide');
  check('Overview lives on Home (HomeOverview), Progress keeps only the combined dashboards', exists('src/components/dashboard/HomeOverview.tsx') && homeSrc.includes('<HomeOverview') && !progressSrc.includes("from './OverviewTab'"), 'Overview moved back to Progress');
  check('status bar filter: All + emoji pills with counts on one straight line, bookmarks included, same bar in Progress and quiz reports', ['all', 'correct', 'wrong', 'skipped', 'bookmarked'].every(k => barSrc.includes(`key: '${k}'`)) && /grid-template-columns: 1\.3fr repeat\(4/.test(read('src/index.css')) && !reviewSecSrc.includes('review-filter-bookmarked') && progressSrc.includes("'bookmarked'"), 'filter bar changed');
  check('reading typography: bundled Atkinson Hyperlegible Next, 16px / weight 500 rationale, card uses it', read('package.json').includes('@fontsource/atkinson-hyperlegible-next') && read('src/main.tsx').includes('atkinson-hyperlegible-next/latin-500.css') && read('src/index.css').includes('.qmp-rationale') && cardSrc.includes('qmp-rationale') && cardSrc.includes('font-read'), 'reading style is not applied');
  // v3.15 contracts: bookmark state, multi-select filters, one stats panel, quiz switcher
  const treeSrc = read('src/utils/fileTree.ts'), heroSrc = read('src/components/results/ScoreHero.tsx'), resultsSrc = read('src/components/results/ResultsScreen.tsx');
  check('bookmarks: add/remove return a NEW tree (a mutated, same-reference tree left the quiz button outline) and the header shows 🔖', /const cloneTree =/.test(treeSrc) && treeSrc.includes('addBookmarkInPlace(cloneTree(root)') && treeSrc.includes('removeNode(cloneTree(root)') && read('src/components/quiz/PremiumHeader.tsx').includes('🔖') && !/setFileTree\(prev/.test(read('src/components/quiz/QuizScreen.tsx')), 'bookmark state can go stale again');
  check('filters are multi-select: facet helpers, aria-pressed bar, hook takes a selection', /export function applyFacets/.test(read('src/utils/attemptStats.ts')) && barSrc.includes('aria-pressed') && read('src/hooks/useStatusFilter.ts').includes('toggleFacet') && reviewSecSrc.includes('selected: selectedProp') && progressSrc.includes('progress_filters_v2'), 'filter is single-select again');
  check('the quiz dashboard has ONE stats panel (no QuestionBreakdownStrip / tap-card grid in the hero)', heroSrc.includes('<ResultStatsPanel') && !heroSrc.includes('QuestionBreakdownStrip') && !heroSrc.includes('Tap card to filter') && exists('src/components/results/ResultStatsPanel.tsx'), 'duplicate stats are back');
  check('top strip is ResultNavigator with the "Jump to a quiz" popup (name, subject, date filters), built on the shared Overlay', exists('src/components/results/ResultNavigator.tsx') && exists('src/components/results/QuizSwitcherSheet.tsx') && resultsSrc.includes('<ResultNavigator') && read('src/components/results/QuizSwitcherSheet.tsx').includes("from '../ui/Overlay'") && read('src/utils/quizSwitcher.ts').includes('filterSwitchList'), 'switcher is missing or no longer uses the shared Overlay');
  // v3.16 contracts: dispute & fix, quiz templates
  const fixSrc = read('src/hooks/useQuestionFix.tsx'), sheetSrc = read('src/components/results/DisputeModal.tsx'), tplSrc = read('src/utils/quizTemplates.ts'), setupSrc = read('src/components/setup/SetupScreen.tsx');
  check('dispute & fix: pure correction logic, engine that re-scores every attempt / library file / bookmark / mistake, provider in App, sheet uses the shared Overlay', exists('src/utils/questionFix.ts') && /export function fixAttempt/.test(read('src/utils/questionFix.ts')) && fixSrc.includes('await Promise.all(writes)') && fixSrc.includes('mapTree(') && read('src/App.tsx').includes('<QuestionFixProvider') && sheetSrc.includes("from '../ui/Overlay'") && sheetSrc.includes('useQuestionFixApi'), 'a correction no longer reaches everything');
  check('new attempts keep their marking rules (so a corrected key re-scores exactly)', read('src/hooks/useQuizSession.ts').includes('scoring: { marksPerQuestion') && read('src/hooks/useHistorySync.ts').includes('scoring: result.scoring'), 'scoring is not stored with attempts');
  check('quiz templates: 3 factory templates, editable / deletable store, default applied on paste, manager in Settings, synced to the cloud', ["id: 'default'", "id: 'practice'", "id: 'exam'"].every(x => tplSrc.includes(x)) && /export function deleteTemplate/.test(tplSrc) && setupSrc.includes('getDefaultTemplate()') && setupSrc.includes('rulesTouchedRef') && read('src/components/profile/TemplatesTab.tsx').includes('restoreFactoryTemplates') && read('src/platform/cloud/sections.ts').includes("'qmp_quiz_templates_v2'"), 'templates are not wired');
  // v3.17 contracts: backup & restore rebuilt (never hash live objects, never fail silently)
  const bkEngine = read('src/platform/backup/engine.ts'), bkStatus = read('src/platform/backup/status.ts'), bkHash = read('src/platform/backup/hash.ts');
  check('backups: SHA-256 over the stored bytes, per-part chunks shared between snapshots, verified BEFORE the index is written, one lock, mark-and-sweep cleanup', /export async function sha256Hex/.test(bkHash) && bkEngine.includes('chunkKey(') && bkEngine.includes('async function collectGarbage') && bkEngine.includes('withBackupLock') && bkEngine.indexOf("phase: 'verifying'") < bkEngine.indexOf('const manifest: Manifest ='), 'the backup engine lost its integrity design');
  check('backups: new backups never take a checksum from a live object graph (the old fingerprint() made undefined/Date fields "damaged")', !/checksum:\s*checksumOf\(/.test(bkEngine) && bkEngine.includes('sha256Hex(stored)') && bkEngine.includes('sha256OfText(JSON.stringify(sections[k]))'), 'a live-object checksum is back');
  check('backups: every run is recorded (a failure is shown, never swallowed) and the status card reads the real health', bkStatus.includes('recordRunFail') && bkEngine.includes('recordRunFail(e, at)') && read('src/platform/backup/notify.ts').includes('toast.error') && read('src/components/profile/StatusStrip.tsx').includes('useBackupHealth()'), 'backup failures are hidden again');
  check('backups: restore decodes and verifies everything first, saves a safety copy, can restore chosen groups', bkEngine.includes("'before-restore'") && bkEngine.includes("new BackupError('safety-failed'") && bkEngine.includes('const loaded = await source.load(wanted, progress)') && bkEngine.indexOf('const loaded = await source.load') < bkEngine.indexOf('applySectionsToDevice(target'), 'restore lost its safety net');
  check('backups: the restore sheet and section use the shared Overlay and the engine groups', read('src/components/profile/settings/backup/RestoreSheet.tsx').includes("from '../../../ui/Overlay'") && read('src/components/profile/settings/backup/RestoreSheet.tsx').includes('BACKUP_GROUPS') && read('src/components/profile/settings/sectionsPlatform.tsx').includes("from './backup/BackupSection'"), 'backup UI is not wired');
  // v3.18 contracts: the multi-format question engine
  const qParse = read('src/question/parse.ts'), qAns = read('src/question/answers.ts'), qGuide = read('src/question/guide.ts'), qKinds = read('src/question/kinds.ts');
  const kindIds = [...qKinds.matchAll(/^  (\w+):\s+\{ id: '([A-Z_]+)'/gm)].map(m => m[1]);
  check('questions: all 15 kinds exist and each one has a guide example (so the guide cannot drift from the parser)', kindIds.length === 15 && kindIds.every(k => new RegExp(`^  ${k}: \\{\\n    title:`, 'm').test(qGuide)), 'a question kind has no example in src/question/guide.ts');
  check('questions: the importer reports every bad block with its number and line, never silently skips', qParse.includes("issues.push({ label, line: i + 1, reason: out.reason") && qParse.includes('needsImages') && read('src/utils/quizParser.ts').includes("parseQuestions as parseMcqText"), 'the importer lost its error reporting');
  check('questions: scoring goes through the engine (part marks are opt-in) and keeps the old rule for classic quizzes', read('src/utils/scoring.ts').includes('questionMarks(q, userAnswers[i]') && /partial = false/.test(qAns) && !/correctAnswer\)?\s*\?\s*correct\+\+/.test(read('src/utils/scoring.ts')), 'scoring bypasses the question engine');
  check('questions: fixed-order kinds are never shuffled and answers are normalised when a quiz starts', read('src/utils/quizPrep.ts').includes('canShuffleOptions(q)') && read('src/utils/quizPrep.ts').includes('normalizeQuestion(raw)') && read('src/hooks/useQuizSession.ts').includes('prepareQuiz(questions, s)') && qKinds.includes('FIXED_ORDER_KINDS'), 'option shuffling can break A&R / statements / match / sequence');
  check('questions: the quiz and review draw kinds through QuestionBody and keep the classic layout for classic questions', read('src/components/quiz/QuizScreen.tsx').includes('needsQuestionBody(q) ? <QuestionBody') && read('src/components/results/ReviewCard.tsx').includes('needsQuestionBody(q)') && read('src/components/quiz/QuizScreen.tsx').includes("role={isMulti ? 'group' : 'radiogroup'}"), 'question layouts are not wired');
  check('questions: the full-screen picture viewer is built on the shared Overlay', read('src/components/ImageViewer.tsx').includes("from './ui/Overlay'") && read('src/components/QuestionImage.tsx').includes('ImageViewer'), 'the picture viewer bypasses Overlay');
  check('questions: docs/QUESTION_TYPES.md exists and the part-marks switch is in the scoring panel', exists('docs/QUESTION_TYPES.md') && read('src/components/setup/SettingsPanel.tsx').includes('partial-marking-row'), 'question-type docs or the part-marks switch are missing');
  // v3.19 -> v4.5: AntiGem unified 44-theme & 18-scenic-wallpaper engine + Overlay sheets
  const agThemesSrc = read('src/utils/antigemThemes.ts');
  check('v4.5 AntiGem engine: 44 built-in themes + 18 scenic wallpapers, stored under qmp_antigem_theme_v1 (device-local, reset cleanly)', (agThemesSrc.match(/^\s+mk\("/gm) || []).length >= 44 && (agThemesSrc.match(/\{ id: '[a-z_]+', name: '[^']+', dark: (?:true|false) \}/g) || []).length === 18 && !read('src/platform/cloud/sections.ts').includes("'qmp_antigem_theme_v1'") && read('src/platform/cloud/sections.ts').includes('Theme, wallpaper & quiz skin of this device') && read('src/utils/dataReset.ts').includes("'qmp_antigem_theme_v1'"), '44 themes, 18 scenic wallpapers, or device-only theme contract failed');
  check('v4.5 AntiGem CSS: data-ag-theme and data-ag-wallpaper styling present with WallpaperBackdrop in App', /html\[data-ag-theme\]/.test(read('src/index.css')) && /html\[data-ag-theme\]\[data-ag-wallpaper="on"\]/.test(read('src/index.css')) && read('src/App.tsx').includes('<WallpaperBackdrop') && read('src/components/quiz/QuizScreen.tsx').includes('SkinSheet'), 'AntiGem CSS variables or WallpaperBackdrop missing');
  check('v4.5 ThemeGallery wired in AppearanceSection with Auto/Light/Dark mode cards', read('src/components/profile/settings/sectionsA.tsx').includes('<ThemeGallery') && read('src/components/theme/ThemeGallery.tsx').includes("theme-mode-${item.id}"), 'ThemeGallery missing');
  check('v3.19 streak safety: quiz streak calculation respects isAnswerCorrect and quiz header keeps quiz screen distraction-free', read('src/utils/quizStreak.ts').includes('isAnswerCorrect'), 'no answer leak');
  check('v3.19 running quiz: settings and mode are changed in place through the session hook (no trip to the Create screen), and the sheets are really used', read('src/hooks/useQuizSession.ts').includes('reconfigureRunning') && read('src/hooks/useQuizSession.ts').includes('restoreRunning') && read('src/App.tsx').includes('quiz.reconfigureRunning(next, policy)') && !read('src/App.tsx').includes('handleEditQuizSettings') && read('src/components/quiz/QuizScreen.tsx').includes("from './QuizSettingsSheet'") && read('src/components/quiz/QuizScreen.tsx').includes("from './ModeSheet'") && read('src/components/quiz/QuizScreen.tsx').includes('SkinSheet'), 'in-place edit wired');
  check('v3.19 running quiz: the clocks are re-seeded for the new timer, expired questions stay locked, nothing drops below a floor', /forcedNext\[i\]\) \{ perQ\.push\(0\)/.test(read('src/utils/quizReconfig.ts')) && read('src/utils/quizReconfig.ts').includes('QUESTION_FLOOR_SECONDS') && read('src/utils/quizReconfig.ts').includes('TOTAL_FLOOR_SECONDS') && read('src/utils/quizReconfig.ts').includes('totalTimerSeconds(next, n)'), 'reconfigure rules');
  check('v3.19 sheets are built on the shared Overlay (layers, scroll lock, Escape, Android back, focus trap)', ['QuizSettingsSheet', 'ModeSheet'].every(f => read(`src/components/quiz/${f}.tsx`).includes("from '../ui/Overlay'")) && read('src/components/theme/ThemeQuickPanel.tsx').includes("from '../ui/Overlay'") && read('src/components/quiz/SkinPicker.tsx').includes('ThemeQuickPanel'), 'Overlay');
  check('v3.19 docs/LIVE_QUIZ.md exists and the changelog has the entry', exists('docs/LIVE_QUIZ.md') && read('CHANGELOG.md').includes('## [3.19.0]'), 'docs and changelog');
  check('no JSX generics like <Component<T>> (tsc accepts them, the production build does not)', !/<[A-Z][A-Za-z]*<[A-Za-z]/.test(read('src/components/profile/TemplatesTab.tsx') + read('src/components/results/DisputeModal.tsx')), 'generic JSX found');
}

// ---------------------------------------------------------------- v3.29 widgets (white card, scroll lock, exact preview)
{
  const REMOTE_OK = new Set(['FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout', 'AnalogClock', 'Button', 'Chronometer', 'ImageButton', 'ImageView', 'ProgressBar', 'TextClock', 'TextView', 'ViewFlipper', 'ListView', 'GridView', 'StackView', 'AdapterViewFlipper', 'ViewStub', 'CheckBox', 'RadioButton', 'RadioGroup', 'Switch']);
  const layouts = readdirSync(path.join(ROOT, 'android-res/layout')).filter(f => /^rj_widget_.*\.xml$/.test(f));
  const badTags = [];
  for (const f of layouts) {
    const xml = read(`android-res/layout/${f}`).replace(/<!--[\s\S]*?-->/g, '');
    for (const m of xml.matchAll(/<([A-Za-z][\w.]*)[\s/>]/g)) if (!REMOTE_OK.has(m[1])) badTags.push(`${f}:<${m[1]}>`);
  }
  check('v3.29 widgets: every widget layout only uses view classes RemoteViews can inflate (a <Space> turned the Main widget into a blank white card)', layouts.length >= 5 && badTags.length === 0, badTags.join(', '));
  const renderer = read('android-res/java/WidgetRenderer.java');
  check('v3.29 widgets: the card is one bitmap with the widget\'s own aspect ratio, exact corner radius, and the XML dark fill is made transparent', renderer.includes('cfg.cornerRadius * k') && renderer.includes('"setBackgroundColor", Color.TRANSPARENT') && !renderer.includes('w / 280f'), 'background drawing');
  check('v3.29 widgets: the size comes from the launcher per orientation (portrait min width x max height, landscape max width x min height)', renderer.includes('ORIENTATION_LANDSCAPE') && renderer.includes('land ? (maxW > 0 ? maxW : minW)') && renderer.includes('land ? (minH > 0 ? minH : maxH)'), 'measureBounds');
  const providers = ['Study', 'Subject', 'Exam', 'Focus'].map(k => read(`android-res/java/${k}WidgetProvider.java`));
  check('v3.29 widgets: a failed widget is logged and replaced by a safe card, never swallowed or left empty', renderer.includes('static void pushUpdate(') && renderer.includes('fallbackViews(') && exists('android-res/layout/rj_widget_fallback.xml') && providers.every(src => !src.includes('catch (Throwable ignored)') && src.includes('WidgetRenderer.pushUpdate(') && src.includes('static RemoteViews build(')), 'push/fallback');
  const prep = read('scripts/android-prepare.sh');
  check('v3.29 widgets: receivers are labelled for the picker, redraw on date / time / zone change, and every info file has a previewLayout', prep.includes('android:label="@string/rj_widget_${key}_name"') && ['DATE_CHANGED', 'TIME_SET', 'TIMEZONE_CHANGED'].every(a => prep.includes(`android.intent.action.${a}`)) && ['study', 'subject', 'exam', 'focus'].every(k => read(`android-res/xml/rj_${k}_widget_info.xml`).includes(`android:previewLayout="@layout/rj_widget_${k}"`)), 'manifest/picker');
  const modal = read('src/components/widgets/WidgetManagerModal.tsx');
  check('v3.29 widgets: the inline Widget Studio page is a plain block (the sheet-only .qmp-panel-body with overscroll-behavior: contain swallowed every swipe)', modal.includes("inline ? '' : 'qmp-panel-body '") && !modal.includes('className="qmp-panel-body'), 'scroll wrapper');
  const plugin = read('android-res/java/QmNativePlugin.java');
  const prev = read('android-res/java/WidgetPreview.java');
  check('v3.29 widgets: in the Android app the Studio shows the real widget (same RemoteViews, drawn on the phone) and can say why a layout fails to load', plugin.includes('renderWidgetPreview') && plugin.includes('inspectWidgets') && prev.includes('.apply(ctx, new FrameLayout(ctx))') && read('src/platform/widgetSync.ts').includes('renderNativeWidgetPreview') && read('src/components/widgets/WidgetPreviewStage.tsx').includes('WidgetHtmlPreview'), 'native preview');
  const app = read('src/App.tsx');
  check('v3.29 widgets: exam = nearest exam from today (finished ones skipped), days recounted by the phone from dateISO, the day key is the local day', app.includes('pickNextExam(getExamDates())') && app.includes('dateISO: nextExam.date') && renderer.includes('static int examDaysLeft(String iso)') && read('src/utils/widgetLayoutModel.ts').includes('getFullYear()') && !/toISOString\(\)\.split\('T'\)\[0\]/.test(modal), 'exam/day');
  check('v3.29 widgets: stored settings are validated (normalizeWidgetConfig) on load and on every update', read('src/utils/widgetConfig.ts').includes('export function normalizeWidgetConfig') && read('src/utils/widgetConfig.ts').includes('normalizeWidgetConfig({ ...prev, ...patch })'), 'config');
  check('v3.29 widgets: tests, docs and changelog are in place', exists('tests/widgetNative.test.ts') && exists('scripts/ui-qa-v329.mjs') && exists('docs/WIDGETS.md') && read('package.json').includes('"test:ui:v329"') && read('CHANGELOG.md').includes('## [3.29.0]'), 'tests/docs');
}

// ---------------------------------------------------------------- v3.30 progress filter centre, practice series, widget rows, library edit
{
  const prog = read('src/components/profile/ProgressScreen.tsx');
  const sheet = read('src/components/profile/ProgressFilterSheet.tsx');
  const pract = read('src/components/profile/PracticeSetupSheet.tsx');
  const scope = read('src/utils/progressScope.ts');
  const drafts = read('src/utils/drafts.ts');
  const series = read('src/utils/practiceSeries.ts');
  const java = read('android-res/java/SubjectWidgetProvider.java');
  const lib = read('src/components/library/LibraryScreen.tsx');
  check('v3.30 progress: the whole screen is built from ONE scope (filters + hand-picked quizzes) held in progressScope.ts; the old single subject / unit state is gone',
    prog.includes('resolveScope(sessionFiltered, scope, facts)') && prog.includes('const masterFiltered = resolved.scoped') && prog.includes('useProgressScope()') && !prog.includes('profileSubjectFilter') && !prog.includes('profileUnitFilter') && !prog.includes('showFilterBar'), 'ProgressScreen scope');
  check('v3.30 progress: the filter centre is built on the shared Overlay, ticks a quiz on row tap and opens its dashboard from the arrow at the right',
    sheet.includes("from '../ui/Overlay'") && sheet.includes('data-testid="pf-row-toggle"') && sheet.includes('data-testid="pf-row-open"') && sheet.includes('onOpenQuiz(r)') && sheet.includes('pf-select-all') && !sheet.includes('createPortal'), 'filter sheet');
  check('v3.30 progress: filters cover subject, folder, date, sort and difficulty; ticks that a filter hides are dropped',
    ['pf-subject-', 'pf-folder-', 'pf-date-', 'pf-sort-', 'pf-diff-'].every(t => sheet.includes(t)) && sheet.includes('const keep = new Set(filterScope(history, next, facts).map(keyOfResult))'), 'filter rows');
  check('v3.30 progress: nothing ticked = every filtered quiz; stale ticks fall back to all (never an empty screen)', scope.includes('scoped.length ? { candidates, scoped, tickedCount: scoped.length } : { candidates, scoped: candidates, tickedCount: 0 }'), 'resolveScope');
  check('v3.30 practice: lives under the net score of the lifetime card, counts wrong + skipped of the scope, and uses the sheet; the mistake book stays as a small link',
    prog.includes('data-testid="progress-practice"') && prog.indexOf('data-testid="progress-practice"') > prog.indexOf('Net Score</span>') && prog.includes('<PracticeSetupSheet') && prog.includes('data-testid="progress-mistake-book"') && !prog.includes('Practice Mistakes ('), 'practice card');
  check('v3.30 practice: equal split, names with the filter and the Q range, latest attempt decides, every part is a normal draft',
    series.includes('export function splitEqual') && series.includes("(Q ${from}-${to})") && series.includes('win === it') && series.includes('series: { id, part: p.part, parts: p.parts, from: p.from, to: p.to }') && pract.includes('createSeriesDrafts(series)') && pract.includes('onStart(saved[0].id)'), 'practice series');
  check('v3.30 drafts: practice parts have their own cap and never push out the drafts you left yourself; a resumed quiz clears an old practice link',
    drafts.includes('MAX_SERIES_DRAFTS') && drafts.includes('sorted.filter(d => !d.series).slice(0, MAX_DRAFTS)') && drafts.includes('...(series ? { series } : {})') && read('src/hooks/useQuizSession.ts').includes('practiceMetaRef.current = null; // a resumed quiz'), 'drafts series');
  check('v3.30 widgets: a Subject Mastery row shows the Progress score %, ✅ ❌ ⏭️ and attempted/total; the header is the weighted score; a tap opens Progress filtered to that subject',
    java.includes('static String subjectMeta(') && java.includes('"% score"') && !java.includes('% acc') && read('src/utils/subjectStats.ts').includes("filterBySession(history as QuizResult[], 'main')") && read('src/App.tsx').includes('setProgressScope(scopeForSubject(name))') && read('src/App.tsx').includes("navigateTo('profile');") && read('src/App.tsx').includes('computeSubjectRows(history'), 'subject widget');
  check('v3.30 library: every card shows subject and folder as tappable chips; the Edit window offers existing subjects / folders and "new" ones; a folder change moves the one filed copy',
    lib.includes('<SubjectFolderChips') && lib.includes('<EditQuizDialog') && read('src/components/library/EditQuizDialog.tsx').includes('➕ New subject…') && read('src/components/library/EditQuizDialog.tsx').includes('➕ New folder…') && lib.includes('fileQuizInFolder(tree, target, folderId, questions)') && read('src/utils/quizFolders.ts').includes('moveNode(root, links[0].file.id, folderId)'), 'library edit');
  check('v3.30: tests, docs and changelog are in place', exists('tests/progressScope.test.ts') && exists('tests/practiceSeries.test.ts') && exists('tests/quizFolders.test.ts') && exists('tests/subjectStats.test.ts') && exists('scripts/ui-qa-v330.mjs') && read('package.json').includes('test:ui:v330') && read('CHANGELOG.md').includes('## [3.30.0]'), 'v3.30 tests / changelog');
}

// ---------------------------------------------------------------- v3.31 one universal app icon: real launcher icon styles, never a second shortcut
{
  const walk = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
  const srcFiles = walk('src').filter(f => /\.(ts|tsx)$/.test(f));
  const icon = read('src/platform/appIcon.ts');
  const launcher = read('src/platform/launcherIcon.ts');
  const styles = JSON.parse(read('src/platform/iconStyles.json'));
  const java = read('android-res/java/QmNativePlugin.java');
  const device = read('src/components/profile/settings/sectionsPlatform.tsx');
  const mark = read('src/components/shared/AppIconMark.tsx');
  const nav = read('src/components/Navbar.tsx');
  const runtime = read('src/platform/runtime.ts');
  const prepare = read('scripts/android-prepare.sh');
  const aliases = read('scripts/android-icon-aliases.py');
  const keys = styles.styles.map(s => s.key);
  const pinners = srcFiles.filter(f => /pinShortcut|pinIconShortcut|buildLauncherIcon|requestPinShortcut/.test(read(f)));

  check('v3.31 icon: the app never pins a home-screen shortcut any more (no pin call anywhere in src, none in the native plugin)',
    pinners.length === 0 && !/requestPinShortcut|pinShortcut|ShortcutInfo\.Builder/.test(java) && !device.includes('Pin to home screen'), pinners.join(', ') || 'native / settings');
  check('v3.31 icon: an old pinned shortcut is switched off once - after the phone answered (flag set after the call), failures retried, found shortcuts disabled and dynamic copies removed',
    launcher.includes('export async function retireLegacyShortcut') && launcher.indexOf('await QmNative.clearLegacyShortcut()') > 0 && launcher.indexOf('await QmNative.clearLegacyShortcut()') < launcher.indexOf('localStorage.setItem(LEGACY_DONE_KEY') && java.includes('public void clearLegacyShortcut') && java.includes('manager.disableShortcuts(ids,') && java.includes('manager.removeDynamicShortcuts(ids)') && runtime.includes('void retireLegacyShortcut()'), 'legacy cleanup');

  // the REAL launcher icon: one activity-alias per style, exactly one enabled
  check('v3.31 icon: the style list is ONE file (iconStyles.json) - default exists and comes first, keys are unique lowercase letters, TypeScript, the generator and the alias step all read it',
    styles.default === keys[0] && new Set(keys).size === keys.length && keys.every(k => /^[a-z]+$/.test(k)) && keys.length >= 2 &&
    read('src/platform/iconStyles.ts').includes("from './iconStyles.json'") && read('scripts/generate-icons.py').includes('iconStyles.json') && aliases.includes('iconStyles.json'), keys.join(','));
  check('v3.31 icon: every style has its artwork - web (4 sizes), Android legacy + round + adaptive foreground in 5 densities, adaptive XML, and a native list entry',
    keys.every(k => ['192', '512', '180', 'maskable-512'].every(sz => exists(`public/icons/launcher/${k}-${sz}.png`)) &&
      ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].every(d => ['', '_round', '_foreground'].every(sf => exists(`android-res/mipmap-${d}/${k === styles.default ? 'ic_launcher' : 'ic_launcher_' + k}${sf}.png`))) &&
      (k === styles.default || (exists(`android-res/mipmap-anydpi-v26/ic_launcher_${k}.xml`) && exists(`android-res/mipmap-anydpi-v26/ic_launcher_${k}_round.xml`))) &&
      read('android-res/values/ic_launcher_styles.xml').includes(`<item>${k}</item>`)), 'icon artwork');
  check('v3.31 icon: the Android build turns MainActivity into a non-launcher and adds one alias per style (only the default enabled), and stops the build when the result is wrong',
    prepare.includes('python3 scripts/android-icon-aliases.py "$MANIFEST" "$RES"') && prepare.indexOf('android-icon-aliases.py') < prepare.indexOf('# Version') && prepare.includes('cp "$d"/*.xml "$RES/$name/"') &&
    aliases.includes('MainActivity is still a launcher entry itself') && aliases.includes('exactly the default alias must be enabled') && aliases.includes('<activity-alias') && aliases.includes('android:targetActivity=".MainActivity"') && aliases.includes('icon file missing') && aliases.includes('adaptive icon missing'), 'android-prepare.sh / android-icon-aliases.py');
  const enableOnly = java.slice(java.indexOf('private void enableOnlyIcon'), java.indexOf('public void getLauncherIcons'));
  check('v3.31 icon: the native switch enables the new alias FIRST and then disables the others, without killing the app; only keys of the generated list are accepted; a broken state (none / several enabled) is repaired',
    enableOnly.indexOf('COMPONENT_ENABLED_STATE_ENABLED') > 0 && enableOnly.indexOf('COMPONENT_ENABLED_STATE_ENABLED') < enableOnly.indexOf('COMPONENT_ENABLED_STATE_DISABLED') && enableOnly.includes('DONT_KILL_APP') &&
    java.includes('public void getLauncherIcons') && java.includes('public void setLauncherIcon') && java.includes('Unknown icon style') && java.includes('R.array.rj_icon_keys') && java.includes('enabledCount != 1') && java.includes('MATCH_DISABLED_COMPONENTS'), 'QmNativePlugin');
  const choose = launcher.slice(launcher.indexOf('export async function chooseIconStyle'), launcher.indexOf('export async function resetIcon'));
  check('v3.31 icon: choosing a style switches the real launcher icon FIRST; if the phone refuses nothing else changes; then the app icon follows and the picture is dropped',
    choose.indexOf('QmNative.setLauncherIcon') > 0 && choose.indexOf('QmNative.setLauncherIcon') < choose.indexOf('setStoredIconStyle(key, true)') && choose.includes('did not allow the icon change') && choose.indexOf('return { ok: false') < choose.indexOf('setStoredIconStyle(key, true)'), 'launcherIcon.chooseIconStyle');
  check('v3.31 icon: at start-up the phone is the truth for the launcher icon and the app icon is brought in line, without touching a picture',
    runtime.includes('syncLauncherFromNative()') && launcher.includes('setStoredIconStyle(st.current === DEFAULT_ICON_STYLE ? null : st.current, false)'), 'runtime / launcherIcon');

  // one icon everywhere inside the app
  check('v3.31 icon: ONE icon everywhere - header brand mark, Settings preview, favicon, touch icon and manifest all follow picture-else-style; the built-in cap is only the fallback',
    mark.includes('useAppIconArt()') && mark.includes('data-testid="app-icon-img"') && mark.includes('GraduationCap') && nav.includes('<AppIconMark />') && !nav.includes('GraduationCap') &&
    device.includes('useAppIconArt()') && device.includes('ICON_STYLES.map') && icon.includes("setLink('apple-touch-icon', picture.dataUrl)") && icon.includes("setLink('apple-touch-icon', iconStyleArt(style!, '180', BASE))") && icon.includes("purpose: 'maskable'") && icon.includes('export function getIconArt'), 'AppIconMark / appIcon / Settings');
  check('v3.31 icon: the Android copy says the REAL icon changes and no extra shortcut is added; the picture note says a picture stays inside the app',
    device.includes('data-testid="icon-native-note"') && device.includes('changes the real app icon on your phone - no extra shortcut is added') && device.includes('data-testid="icon-picture-note"') && device.includes('Android only allows the styles above as the home-screen icon'), 'settings copy');

  // CI proves it on the built APK
  check('v3.31 icon: the APK check and the emulator smoke test prove the aliases (one declared per style, exactly ONE launcher icon enabled at run time)',
    read('scripts/verify-apk.sh').includes('launcher alias .$CLS declared') && read('scripts/verify-apk.sh').includes('icon resources of style $KEY are in the APK') && read('scripts/verify-apk.sh').includes('dump resources') && read('scripts/emulator-smoke.sh').includes('exactly one launcher icon is enabled') && read('scripts/emulator-smoke.sh').includes('query-activities'), 'verify-apk.sh / emulator-smoke.sh');
  check('v3.31: tests, docs and changelog are in place', exists('scripts/ui-qa-v331.mjs') && exists('tests/iconStyles.test.ts') && exists('docs/APP_ICON.md') && read('package.json').includes('"test:ui:v331"') && read('CHANGELOG.md').includes('## [3.31.0]') && read('README.md').includes('one universal app icon') && read('README.md').includes('docs/APP_ICON.md'), 'v3.31 tests / docs');
}

// ---------------------------------------------------------------- .gitignore hygiene
if (exists('.gitignore')) {
  const gi = read('.gitignore');
  for (const entry of ['node_modules', 'dist', 'android/', '*.keystore', '.env']) {
    check(`.gitignore covers ${entry}`, gi.split('\n').some(l => l.trim() === entry || l.trim() === `${entry}/` || l.trim().startsWith(entry)));
  }
}

// ---------------------------------------------------------------- secret scan
const SECRET_PATTERNS = [
  ['GitHub token', /\b(github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{30,})\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Anthropic/OpenAI key', /\b(sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{40,})\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['Private key block', /-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
];
const SKIP_EXT = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|zip|pdf|keystore|jks)$/i;
const leaks = [];
for (const f of files) {
  if (f === 'package-lock.json' || SKIP_EXT.test(f) || !exists(f)) continue;
  let text;
  try { text = read(f); } catch { continue; }
  for (const [label, re] of SECRET_PATTERNS) if (re.test(text)) leaks.push(`${f} (${label})`);
}
check(`no secrets in ${files.length} scanned files`, leaks.length === 0, leaks.join(', '));

// ---------------------------------------------------------------- production build (dist/)
if (checkDist) {
  const DIST = path.join(ROOT, 'dist');
  const d = rel => path.join(DIST, rel);
  if (!existsSync(DIST)) {
    fail('dist/ exists (run `npm run build` first)');
  } else {
    const all = walk(DIST);
    for (const f of ['index.html', '404.html', 'sw.js', 'manifest.webmanifest', 'favicon.svg']) check(`dist/${f} exists`, existsSync(d(f)));

    const html = readFileSync(d('index.html'), 'utf8');
    check('dist/index.html has no remote script/stylesheet', !/<(script|link)[^>]+(src|href)="https?:\/\//.test(html), 'remote resource found');
    check('dist/index.html does not load the Zite runtime', !html.includes('app-runtime.js'));
    check('dist/404.html matches index.html (SPA fallback)', existsSync(d('404.html')) && readFileSync(d('404.html'), 'utf8') === html);

    // Everything index.html references must be a real file in dist/ (base-path aware).
    const base = (/href="([^"]*)manifest\.webmanifest"/.exec(html)?.[1]) ?? '/';
    const refs = [...html.matchAll(/(?:src|href)="([^"#?]+)"/g)].map(m => m[1]).filter(u => u.startsWith(base));
    const missing = refs.map(u => u.slice(base.length)).filter(rel => rel && !all.includes(rel));
    check(`all ${refs.length} local references in index.html resolve to files`, missing.length === 0, missing.join(', '));

    // Service worker: stamped, syntactically valid, and the precache list is exactly the build.
    const sw = existsSync(d('sw.js')) ? readFileSync(d('sw.js'), 'utf8') : '';
    check('sw.js placeholders are stamped', sw !== '' && !sw.includes('__BUILD_ID__') && !sw.includes('__PRECACHE_MANIFEST__'));
    const listText = /const PRECACHE = (\[.*\]);/.exec(sw)?.[1];
    let precache = [];
    try { precache = JSON.parse(listText ?? '[]'); pass('sw.js precache manifest parses'); } catch (e) { fail('sw.js precache manifest parses', String(e)); }
    const expected = new Set(all.filter(f => f !== 'sw.js' && f !== '404.html' && !f.endsWith('.map')).map(f => `./${f}`));
    expected.add('./');
    const listed = new Set(precache);
    const notCached = [...expected].filter(f => !listed.has(f));
    const phantom = [...listed].filter(f => !expected.has(f));
    check(`precache covers all ${expected.size} build files`, notCached.length === 0, `not precached: ${notCached.slice(0, 5).join(', ')}`);
    check('precache lists no files that do not exist', phantom.length === 0, `phantom: ${phantom.slice(0, 5).join(', ')}`);
    check('precache includes the app shell and manifest', listed.has('./index.html') && listed.has('./manifest.webmanifest'));
    check('precache includes bundled fonts (offline typography)', precache.some(f => f.endsWith('.woff2')));
    check('precache includes JS and CSS', precache.some(f => f.endsWith('.js')) && precache.some(f => f.endsWith('.css')));

    // Fonts must not come from Google any more.
    const css = all.filter(f => f.endsWith('.css')).map(f => readFileSync(d(f), 'utf8')).join('\n');
    check('no Google Fonts requests in CSS', !/fonts\.(googleapis|gstatic)\.com/.test(css));

    const bytes = all.reduce((n, f) => n + statSync(d(f)).size, 0);
    pass(`dist size ${(bytes / 1024 / 1024).toFixed(1)} MiB across ${all.length} files`);
  }
}

// ---------------------------------------------------------------- v4.6 background sync (soft refresh, no reload loop, slow server)
{
  // comments are removed first: a contract must not be satisfied (or broken) by a sentence in a comment
  const code = rel => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const runtime = code('src/platform/runtime.ts');
  const soft = code('src/platform/softRefresh.ts');
  const app = code('src/App.tsx');
  const theme = code('src/utils/theme.ts');
  const remote = code('src/platform/cloud/remote.ts');
  const engine = code('src/platform/cloud/syncEngine.ts');
  const schema = read('supabase/quiz_schema.sql');
  check('v4.6 remote data never reloads the page: runtime hands it to requestSoftRefresh', !/location\s*\.\s*reload|reloadForRemoteData/.test(runtime) && /DATA_APPLIED_EVENT[\s\S]{0,200}requestSoftRefresh\(/.test(runtime), 'runtime.ts still reloads on remote data');
  check('v4.6 soft refresh: busy check covers screens, overlays and focused fields; live keys and screen changes are respected', /IDLE_SCREENS/.test(soft) && /overlayCount\(\)/.test(soft) && /TEXTAREA/.test(soft) && /LIVE_KEYS/.test(soft) && /export function noteScreenChanged/.test(soft), 'softRefresh.ts');
  check('v4.6 App: screens are keyed by the data epoch, scroll is restored, App state re-reads on SOFT_REFRESH_EVENT', /key=\{`\$\{screen\}:\$\{dataEpoch\}`\}/.test(app) && /takeSavedScroll\(\)/.test(app) && /SOFT_REFRESH_EVENT/.test(app) && /noteScreenChanged\(\)/.test(app), 'App.tsx');
  check('v4.6 App: a resume triggers one coalesced sync (no direct syncFromCloud per focus / visibility / appStateChange event)', !/syncFromCloud\(/.test(app) && /requestForegroundSync\('app-foreground-resume'\)/.test(app), 'App.tsx');
  check('v4.6 history hook exposes reloadFromStore and clears the detail cache', /reloadFromStore/.test(read('src/hooks/useHistorySync.ts')) && /detailCacheRef\.current\.clear\(\)/.test(read('src/hooks/useHistorySync.ts')), 'useHistorySync.ts');
  check('v4.6 theme: "change theme on every open" is shown, never stored (only a forced shuffle is saved)', /rotationOverride/.test(theme) && /if \(force\) \{\s*saveState\(next\)/.test(theme), 'theme.ts writes the rotation to the synced setting again');
  check('v4.6 drafts: automatic saves are throttled and skipped when nothing changed', /draftSaveDue\(/.test(code('src/hooks/useQuizSession.ts')) && /DRAFT_THROTTLE_MS = 90_000/.test(code('src/utils/drafts.ts')), 'drafts');
  check('v4.6 slow server: timeouts are classified, retried once per call, and the engine waits instead of showing an error', /e\.status === 504/.test(code('src/platform/cloud/http.ts')) && /RETRY_ON_TIMEOUT/.test(remote) && /isSlow \? 'pending'/.test(engine) && /scheduleSlowRetry\(\)/.test(engine), 'remote.ts / syncEngine.ts');
  check('v4.6 server: a push answers with the sections metadata only (no full payload built and thrown away)', /function public\._quiz_sync_sections_meta/.test(schema) && !/_quiz_sync_payload\(uid, d\.version, d\.updated_at, null\) -> 'sections'/.test(schema) && /revoke all on function public\._quiz_sync_sections_meta/.test(schema), 'quiz_schema.sql');
  check('v4.6 changelog and docs carry the entry', read('CHANGELOG.md').includes('## [4.6.0]') && /soft refresh/i.test(read('docs/CLOUD_SETUP.md')), 'CHANGELOG / docs');
}

// ---------------------------------------------------------------- v4.7 unified AI Tutor, external sharing, immersive scroll chrome
{
  const code = rel => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const redaction = code('src/platform/aiHub/redaction.ts');
  const contextPack = code('src/platform/aiHub/contextPack.ts');
  const handoff = code('src/platform/aiHub/handoff.ts');
  const chatbot = code('src/components/AIChatbot.tsx');
  const shareSheet = code('src/components/ai/ShareToAiSheet.tsx');
  const previewSheet = code('src/components/ai/ContextPreviewSheet.tsx');
  const reportPage = code('src/components/reports/ReportPreviewPage.tsx');
  const resultsScreen = code('src/components/results/ResultsScreen.tsx');
  const mainAct = read('android-res/java/MainActivity.java');
  const prepSh = read('scripts/android-prepare.sh');

  const importsSecrets = src => /from\s+['"][^'"]*(?:apiKeys|authStore)['"]/.test(src);
  check('v4.7 aiHub: redaction and contextPack never import API key or cloud auth stores', !importsSecrets(redaction) && !importsSecrets(contextPack), 'secret store imported');
  check('v4.7 aiHub: handoff uses platform/clipboard.ts (never raw navigator.clipboard)', !/navigator\s*\.\s*clipboard/.test(handoff) && /platform\/clipboard|from '\.\.\/clipboard'/.test(handoff), 'handoff clipboard');
  check('v4.7 AI Tutor & Share sheets use the unified Overlay primitive', /OverlayLayer|Overlay/.test(chatbot) && /<Overlay\b/.test(shareSheet) && /<Overlay\b/.test(previewSheet), 'Overlay usage');
  check('v4.7 AI Tutor: uses dynamic active provider subtitle & StudyContextPack (no hardcoded Gemini badge)', !/Powered by Gemini/.test(chatbot) && /buildStudyContextPack/.test(chatbot) && /student_data/.test(code('src/platform/ai/localEndpoints.ts')), 'AIChatbot / localEndpoints');
  check('v4.7 Android: native FileProvider share bridge & <queries> visibility for Claude/Gemini', /aiPortalShareToApp/.test(mainAct) && /FileProvider\.getUriForFile/.test(mainAct) && /com\.anthropic\.claude/.test(prepSh) && /com\.google\.android\.apps\.bard/.test(prepSh), 'MainActivity / android-prepare.sh');
  check('v4.7 Android status bar: native immersive applied from onCreate/onResume/onWindowFocusChanged', /applyNativeStatusBarIfAlways/.test(mainAct) && /onWindowFocusChanged/.test(mainAct) && /setStatusBarMode/.test(mainAct), 'MainActivity status bar');
  check('v4.7 scroll chrome: synced header/footer auto-hide + floating status pills on Reports & Results', /useGlobalScrollChrome/.test(code('src/components/BottomNav.tsx')) && /qmp-navbar/.test(code('src/components/Navbar.tsx')) && /computeScrollHideDecision/.test(reportPage) && /report-status-pill/.test(reportPage) && /results-status-pill/.test(resultsScreen), 'scrollChrome integration');
  check('v4.7 changelog and AI Hub doc exist', read('CHANGELOG.md').includes('## [4.7.0]') && exists('docs/AI_HUB.md'), 'CHANGELOG / docs/AI_HUB.md');
}

// ---------------------------------------------------------------- v13.0.0 P0-P2 fixes, live menu status card, self-check & NORCET preset
{
  const code = rel => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const scoring = code('src/utils/scoring.ts');
  const folders = code('src/utils/quizFolders.ts');
  const dateFmt = code('src/utils/dateFormat.ts');
  const histEdit = code('src/utils/historyEdit.ts');
  const repair = code('src/utils/historyRepair.ts');
  const hero = code('src/components/results/ScoreHero.tsx');
  const res = code('src/components/results/ResultsScreen.tsx');
  const hdr = code('src/components/quiz/PremiumHeader.tsx');
  const dataSec = code('src/components/profile/settings/sectionsPlatform.tsx');
  const tpl = code('src/utils/quizTemplates.ts');
  const sess = code('src/hooks/useQuizSession.ts');

  check('v13 P0-D1: full-set quizHash matching across attempts and shared FolderPickerSheet (no root filing)', exists('src/utils/quizHash.ts') && folders.includes('hashOfResult') && folders.includes('ROOT_ID') && !code('src/components/library/LibraryScreen.tsx').includes('function FolderPickerSheet('), 'D1 folder integrity');
  check('v13 P0-D2: timestamp preservation, folder relinking, cloud shard dedup & repair tools wired', dateFmt.includes('resolveEditedTimestamp') && histEdit.includes('syncFolderLinksAfterEdit') && repair.includes('previewHistoryRepair') && repair.includes('repairHistoryData') && code('src/platform/cloud/sections.ts').includes('historyMonthKey(entry.item.timestamp)'), 'D2 date & repair integrity');
  check('v13 P0-D3: weighted averages, exact pass/perfect checks, raw gain%, 1/3 preset & floor indicator', scoring.includes('weightedAveragePct') && scoring.includes('isExactPass') && scoring.includes('isExactPerfect') && scoring.includes('rawPercentage') && scoring.includes('formatNegMarks') && hero.includes('rawPercentage(') && hero.includes('isExactPass(') && code('src/components/stats/DailyQuizLog.tsx').includes('% of time') && !code('src/components/stats/DailyQuizLog.tsx').includes('≥75%'), 'D3 scoring accuracy');
  check('v13 Sec 6-7 & P1-P2: live menu status card, Score Explainer, Data repair UI, NORCET preset, instant results & UI polish', hdr.includes('menu-quiz-status') && hero.includes('score-explainer-toggle') && dataSec.includes('repairHistoryData(') && tpl.includes('NORCET_PRESET') && res.includes("useState<RevealPhase>('complete')") && !res.includes('truncate max-w-[200px]') && code('src/components/BottomNav.tsx').includes('resultOrigin') && sess.includes('userAnswers, flaggedQuestions, currentIndex'), 'v13 UX & features');
  check('v13 release files: CHANGELOG, package.json, package-lock.json and ui-qa-v13 wired', read('CHANGELOG.md').includes('## [13.0.0]') && exists('scripts/ui-qa-v13.mjs') && /^(1[3-9]|[2-9]\d)\./.test(pkg.version) && pkg.scripts?.['test:ui:v13'] === 'node scripts/ui-qa-v13.mjs', 'v13 release metadata');
}

// ---------------------------------------------------------------- v13.1.0 Download Report Book Answer toggle & Pro Max B&W Exam Paper
{
  const code = rel => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const types = code('src/utils/reports/pdf/types.ts');
  const model = code('src/utils/reports/pdf/model.ts');
  const cardModel = code('src/utils/reports/pdf/cardModel.ts');
  const layout = code('src/utils/reports/pdf/layout.ts');
  const preview = code('src/components/reports/ReportPreviewPage.tsx');
  check('v13.1 report book answer toggle & monochrome exam paper contracts', types.includes('showBookAnswer') && model.includes('showBookAnswer') && cardModel.includes('showBookAnswer') && layout.includes('GENERAL INSTRUCTIONS:') && preview.includes('Book answer (Correct answer)'), 'report bookAnswer / exam paper');
  check('v13.1 release metadata: CHANGELOG, tests & version sequence preserved', read('CHANGELOG.md').includes('## [13.1.0]') && /^(1[3-9]|[2-9]\d)\./.test(pkg.version) && exists('tests/examPaperAndBookAnswer.test.ts'), 'v13.1 release metadata');
}

// ---------------------------------------------------------------- v15.0.0 Saved Quiz Identity, Card States, Practice Parentage, Repair & P1 Fixes
{
  const code = rel => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const saved = code('src/utils/savedQuizSession.ts');
  const link = code('src/utils/historyLink.ts');
  const draftsCode = code('src/utils/drafts.ts');
  const repair = code('src/utils/historyRepair.ts');
  const weak = code('src/components/results/WeakTopicsSummary.tsx');
  const fm = code('src/components/library/FileManager.tsx');
  const tm = code('src/platform/textMotion.ts');
  check('v15 P0: savedQuizSession, unified historyLink, 50 drafts & data repair contracts', saved.includes('buildSavedQuizStartPlan') && saved.includes('buildPracticeMistakesPlan') && saved.includes('deriveSavedCardState') && link.includes('sourceFileId') && draftsCode.includes('MAX_DRAFTS = 50') && repair.includes('scanBackupDateConflicts') && repair.includes('findLeftoverTitleRepairs'), 'v15 P0 & repair');
  check('v15 P1: difficulty guard, 2-line wrap default, unified week, subject badge & direct trash', !weak.includes('q.difficulty.charAt') && tm.includes("mode: 'static'") && code('src/components/library/SummaryStatsStrip.tsx').includes("resolveStatsRangeBounds('week')") && fm.includes('getSubjectColors') && exists('scripts/ui-qa-v15.mjs') && pkg.scripts?.['test:ui:v15'] === 'node scripts/ui-qa-v15.mjs', 'v15 P1 & QA wiring');
  check('v15.0.0-v20.0.0 release metadata & Flashcards/device-local sync contracts', read('CHANGELOG.md').includes('## [15.0.0]') && read('CHANGELOG.md').includes('## [19.0.0]') && read('CHANGELOG.md').includes('## [20.0.0]') && pkg.version === '20.0.0' && read('package-lock.json').includes('"version": "20.0.0"') && exists('tests/v15Fixes.test.ts') && exists('src/utils/flashcardSummary.ts') && code('src/components/quiz/QuizScreen.tsx').includes('registerBackHandler') && !read('src/App.tsx').includes('rotateThemeOnResume(') && read('android-res/java/MainActivity.java').includes('public void onSaveInstanceState(Bundle outState)') && code('src/components/flashcards/FlashcardScreen.tsx').includes('qmp-fc-workspace') && !code('src/platform/cloud/sections.ts').includes("'qmp_font_size'"), 'v20.0.0 release metadata');
}

// ---------------------------------------------------------------- report
const width = Math.max(...results.map(r => r.name.length));
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(width)}${r.ok || !r.detail ? '' : `  -> ${r.detail}`}`);
}
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed${checkDist ? ' (source + dist)' : ''}`);
if (failed.length) {
  console.error(`${failed.length} check(s) failed`);
  process.exit(1);
}

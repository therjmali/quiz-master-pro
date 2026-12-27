import './setup';
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { freshLocalStorage } from './setup';
import {
  IDLE_SCREENS, LIVE_KEYS, SOFT_REFRESH_EVENT, __resetSoftRefreshForTests, getDataEpoch, isPersonBusy,
  isRefreshWaiting, noteScreenChanged, requestSoftRefresh, takeSavedScroll, type BusyProbe,
} from '../src/platform/softRefresh';
import { popOverlay, pushOverlay } from '../src/lib/overlayStack';
import { DRAFT_THROTTLE_MS, draftSaveDue } from '../src/utils/drafts';
import { toCloudError } from '../src/platform/cloud/http';
import { ANTIGEM_BUILT_IN_THEMES } from '../src/utils/antigemThemes';
import { ANTIGEM_THEME_KEY, getActiveTheme, getAntiGemState, rotateThemeOnOpen, selectTheme, setThemeAutoRotate } from '../src/utils/theme';

const g = globalThis as unknown as Record<string, any>;

/** Makes the shim `document` report the given screen. */
function atScreen(screen: string): void {
  g.document.documentElement.dataset = { qmpScreen: screen };
  g.document.activeElement = null;
}

beforeEach(() => {
  __resetSoftRefreshForTests();
  atScreen('dashboard');
  g.scrollY = 0;
});

/* ───────────────────────── busy / idle ───────────────────────── */

test('busy check: only the read-only screens are idle; everything the person works in is busy', () => {
  for (const s of IDLE_SCREENS) { atScreen(s); assert.equal(isPersonBusy(), false, `${s} is idle`); }
  for (const s of ['quiz', 'summary', 'results', 'setup', 'flashcards', 'report-preview', 'library', 'settings', '']) {
    atScreen(s); assert.equal(isPersonBusy(), true, `${s || '(unknown)'} is busy`);
  }
});

test('busy check: an open popup or sheet, or a focused text field, is busy even on the Home screen', () => {
  atScreen('dashboard');
  const { id } = pushOverlay(undefined, 'sheet');
  assert.equal(isPersonBusy(), true, 'a sheet is open');
  popOverlay(id);
  assert.equal(isPersonBusy(), false, 'closed again');

  const body = {};
  const probe = (el: BusyProbe['activeElement']): BusyProbe => ({ documentElement: { dataset: { qmpScreen: 'dashboard' } }, activeElement: el, body });
  assert.equal(isPersonBusy(probe({ tagName: 'INPUT' })), true);
  assert.equal(isPersonBusy(probe({ tagName: 'TEXTAREA' })), true);
  assert.equal(isPersonBusy(probe({ tagName: 'DIV', isContentEditable: true })), true);
  assert.equal(isPersonBusy(probe({ tagName: 'BUTTON' })), false, 'a focused button is not typing');
  assert.equal(isPersonBusy(probe(body as never)), false, 'focus on <body> is nothing');
});

/* ───────────────────────── the refresh itself ───────────────────────── */

test('idle: remote data re-mounts the screens at once, keeps the scroll position, and tells App state to re-read', () => {
  const seen: Array<{ keys: string[]; reason: string }> = [];
  const on = (e: Event) => seen.push((e as CustomEvent).detail);
  g.addEventListener(SOFT_REFRESH_EVENT, on);
  g.scrollY = 240;
  requestSoftRefresh({ keys: ['hist:2026-12', 'qmp_settings'], reason: 'poll' });
  g.removeEventListener(SOFT_REFRESH_EVENT, on);
  assert.equal(getDataEpoch(), 1, 'the screens were re-mounted once');
  assert.equal(isRefreshWaiting(), false);
  assert.deepEqual(seen, [{ keys: ['hist:2026-12', 'qmp_settings'], reason: 'poll' }]);
  assert.equal(takeSavedScroll(), 240, 'the scroll position is kept for the new screen');
  assert.equal(takeSavedScroll(), null, 'and read only once');
});

test('busy: the refresh waits, App state still re-reads at once, and a screen change cancels the wait (the next screen mounts fresh)', () => {
  atScreen('results');
  let events = 0;
  const on = () => { events++; };
  g.addEventListener(SOFT_REFRESH_EVENT, on);
  requestSoftRefresh({ keys: ['hist:2026-12'], reason: 'poll' });
  g.removeEventListener(SOFT_REFRESH_EVENT, on);
  assert.equal(events, 1, 'history / settings state is refreshed immediately');
  assert.equal(getDataEpoch(), 0, 'but nothing was re-mounted under the person');
  assert.equal(isRefreshWaiting(), true);
  noteScreenChanged();
  assert.equal(isRefreshWaiting(), false);
  assert.equal(getDataEpoch(), 0, 'no needless re-mount: the new screen reads the fresh data itself');
});

test('busy then free: the waiting refresh is applied as soon as the person is idle (re-checked every 2.5 s)', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    atScreen('setup');
    requestSoftRefresh({ keys: ['qmp_user_subjects'], reason: 'poll' });
    assert.equal(getDataEpoch(), 0);
    mock.timers.tick(2500);
    assert.equal(getDataEpoch(), 0, 'still typing a quiz: keeps waiting');
    assert.equal(isRefreshWaiting(), true);
    atScreen('dashboard');
    mock.timers.tick(2500);
    assert.equal(getDataEpoch(), 1, 'idle now: refreshed');
    assert.equal(isRefreshWaiting(), false);
    mock.timers.tick(10_000);
    assert.equal(getDataEpoch(), 1, 'and only once');
  } finally {
    mock.timers.reset();
  }
});

test('keys that screens already follow live (drafts, theme) never re-mount anything', () => {
  for (const key of LIVE_KEYS) assert.ok(typeof key === 'string');
  requestSoftRefresh({ keys: ['qmp_drafts_v1'], reason: 'realtime' });
  requestSoftRefresh({ keys: ['qmp_drafts_v1', 'qmp_antigem_theme_v1'], reason: 'realtime' });
  assert.equal(getDataEpoch(), 0);
  assert.equal(isRefreshWaiting(), false);
  requestSoftRefresh({ keys: ['qmp_drafts_v1', 'qmp_pinned'], reason: 'realtime' });
  assert.equal(getDataEpoch(), 1, 'one ordinary key among them is enough');
  requestSoftRefresh({ keys: [], reason: 'sync' });
  assert.equal(getDataEpoch(), 2, 'an unspecific refresh re-reads everything');
});

test('synced settings are announced with a storage event so the theme, profile and widget hooks update in place', () => {
  const sent: Array<{ key: string | null; newValue: string | null }> = [];
  g.StorageEvent = class extends Event {
    key: string | null; newValue: string | null; storageArea: unknown;
    constructor(type: string, init: { key?: string; newValue?: string | null; storageArea?: unknown } = {}) {
      super(type); this.key = init.key ?? null; this.newValue = init.newValue ?? null; this.storageArea = init.storageArea;
    }
  };
  const on = (e: Event) => sent.push({ key: (e as any).key, newValue: (e as any).newValue });
  g.addEventListener('storage', on);
  try {
    localStorage.setItem('qmp_profile', '{"name":"RR"}');
    requestSoftRefresh({ keys: ['qmp_profile', 'hist:2026-12', 'not_a_synced_key'], reason: 'poll' });
  } finally {
    g.removeEventListener('storage', on);
    delete g.StorageEvent;
  }
  assert.deepEqual(sent, [{ key: 'qmp_profile', newValue: '{"name":"RR"}' }], 'only plain synced settings, with their new value');
});

/* ───────────────────────── theme: opening the app must not write synced data ───────────────────────── */

test('"change theme on every open" shows a pick but never writes it to the synced setting (it fed a cloud ping-pong)', () => {
  freshLocalStorage();
  setThemeAutoRotate(true);
  const stored = localStorage.getItem(ANTIGEM_THEME_KEY);
  assert.ok(stored);
  const before = getAntiGemState();
  const beforeActive = getActiveTheme(before);
  const picked = rotateThemeOnOpen(() => 0.5);          // what main.tsx does on every start
  assert.notEqual(picked, beforeActive.id, 'another theme is shown');
  assert.equal(localStorage.getItem(ANTIGEM_THEME_KEY), stored, 'the stored (and synced) setting is untouched');
  assert.equal(getActiveTheme(getAntiGemState()).id, picked, 'the screen shows the pick');
  assert.equal(getAntiGemState(), getAntiGemState(), 'a stable snapshot (useSyncExternalStore re-renders forever otherwise)');

  // another device (or the person) changes the stored setting: the pick is dropped, the new setting wins
  const other = ANTIGEM_BUILT_IN_THEMES.find(t => !t.dark && t.id !== picked && t.id !== before.lightId)!;
  localStorage.setItem(ANTIGEM_THEME_KEY, JSON.stringify({ ...JSON.parse(stored!), lightId: other.id }));
  assert.equal(getAntiGemState().lightId, other.id);

  // choosing a theme is explicit: stored, and it ends any pick
  const chosen = ANTIGEM_BUILT_IN_THEMES.find(t => !t.dark && t.id !== other.id)!;
  selectTheme(chosen.id);
  assert.equal(JSON.parse(localStorage.getItem(ANTIGEM_THEME_KEY)!).lightId, chosen.id);
  assert.equal(getAntiGemState().lightId, chosen.id);
});

test('a forced shuffle ("change now") is a decision of the person: it is stored', () => {
  freshLocalStorage();
  setThemeAutoRotate(true);
  const stored = localStorage.getItem(ANTIGEM_THEME_KEY);
  const picked = rotateThemeOnOpen(() => 0.25, true);
  assert.notEqual(localStorage.getItem(ANTIGEM_THEME_KEY), stored);
  const saved = JSON.parse(localStorage.getItem(ANTIGEM_THEME_KEY)!);
  assert.equal(getActiveTheme(saved).id, picked);
});

/* ───────────────────────── drafts: fewer, meaningful cloud uploads ───────────────────────── */

test('draft saving: always when leaving, otherwise at most every 90 s and only when the answers changed', () => {
  const base = { force: false, now: 1_000_000, lastAt: 1_000_000 - DRAFT_THROTTLE_MS, sig: 'a', lastSig: 'b' };
  assert.equal(draftSaveDue(base), true, 'throttle elapsed and the answers changed');
  assert.equal(draftSaveDue({ ...base, lastAt: base.now - DRAFT_THROTTLE_MS + 1 }), false, 'too soon');
  assert.equal(draftSaveDue({ ...base, lastSig: 'a' }), false, 'nothing changed since the last save: no upload for a new time stamp');
  assert.equal(draftSaveDue({ ...base, force: true, lastAt: base.now, lastSig: 'a' }), true, 'leaving / background always saves');
  assert.ok(DRAFT_THROTTLE_MS >= 90_000);
});

/* ───────────────────────── a slow server is not an offline phone and not an error ───────────────────────── */

test('slow-server responses are classified as timeouts, offline stays offline, auth stays auth', () => {
  for (const status of [502, 503, 504, 546]) assert.equal(toCloudError({ status, message: 'gateway' }).code, 'timeout', `HTTP ${status}`);
  assert.equal(toCloudError({ code: '57014', message: 'canceling statement due to statement timeout', status: 500 }).code, 'timeout');
  assert.equal(toCloudError({ name: 'AbortError', message: 'aborted' }).code, 'timeout');
  assert.equal(toCloudError({ status: 0, message: 'Failed to fetch' }).code, 'offline');
  assert.equal(toCloudError({ status: 401, message: 'jwt expired' }).code, 'session_expired');
  assert.equal(toCloudError({ status: 500, message: 'boom' }).code, 'request_failed');
});

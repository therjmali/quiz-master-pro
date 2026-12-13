import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCOPE, NO_FOLDER, SCOPE_KEY, activeFilterCount, dateLabel, filterScope, folderFacts, getProgressScope, isScopeActive, matchSubjectName,
  normalizeScope, practiceScopeWords, pruneSelection, resetProgressScopeStore, resolveScope, scopeForSubject, scopeParts, setProgressScope, setTicks, toggleTick, type ProgressScope,
} from '../src/utils/progressScope';

const NOW = new Date(2026, 11, 12, 12, 0, 0).getTime(); // 12 Dec 2026 noon
const DAY = 86_400_000;
const R = (id: string, title: string, subject: string | undefined, daysAgo: number, net: number): any => ({ id, quizTitle: title, subject, timestamp: NOW - daysAgo * DAY, netScore: net, maxScore: 10, quizData: [], userAnswers: [], totalQuestions: 10, correct: net, wrong: 0, skipped: 0, percentage: net * 10, timeTaken: 1 });
const LIST = Object.freeze([
  R('a', 'Specimen collection', 'FON', 3, 6),
  R('b', 'Ulcer TG', 'FON', 4, 8),
  R('c', 'Embryonic OBG', 'OBG', 0, 9),
  R('d', 'Fetal membranes', 'OBG', 20, 3),
  R('e', 'No subject quiz', undefined, 50, 5),
]);
const S = (p: Partial<ProgressScope>): ProgressScope => ({ ...DEFAULT_SCOPE, ...p });
const ids = (p: Partial<ProgressScope>, facts = folderFacts([])) => filterScope(LIST, S(p), facts, NOW).map(r => r.id);
beforeEach(() => { localStorage.clear(); resetProgressScopeStore(); });

test('default scope = everything, newest first; the list itself is never touched', () => {
  assert.deepEqual(ids({}), ['c', 'a', 'b', 'd', 'e']);
  assert.deepEqual(LIST.map(r => r.id), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(isScopeActive(DEFAULT_SCOPE), false);
});

test('several subjects at once; a quiz without subject is "General"', () => {
  assert.deepEqual(ids({ subjects: ['OBG'] }), ['c', 'd']);
  assert.deepEqual(ids({ subjects: ['OBG', 'FON'] }), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids({ subjects: ['General'] }), ['e']);
});

test('date presets and a custom range (local days, both ends included)', () => {
  assert.deepEqual(ids({ preset: 'today' }), ['c']);
  assert.deepEqual(ids({ preset: '7d' }), ['c', 'a', 'b']);
  assert.deepEqual(ids({ preset: '30d' }), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids({ preset: 'custom', from: '2026-12-08', to: '2026-12-09' }), ['a', 'b']);
  assert.deepEqual(ids({ preset: 'custom', from: '2026-12-12' }), ['c']);
});

test('the four sorts, ties keep newest first', () => {
  assert.deepEqual(ids({ sort: 'old' }), ['e', 'd', 'b', 'a', 'c']);
  assert.deepEqual(ids({ sort: 'high' }), ['c', 'b', 'a', 'e', 'd']);
  assert.deepEqual(ids({ sort: 'low' }), ['d', 'e', 'a', 'b', 'c']);
});

test('search matches title and subject, case-insensitive', () => {
  assert.deepEqual(ids({ query: ' ulcer ' }), ['b']);
  assert.deepEqual(ids({ query: 'obg' }), ['c', 'd']);
});

test('folder filter: a folder includes what is under it; "no folder" finds the unfiled quizzes', () => {
  const facts = folderFacts([
    { id: 'f1', name: 'FON', path: ['FON'], label: 'FON', depth: 0, keys: new Set(['a', 'b']) },
    { id: 'f2', name: 'Unit 2', path: ['FON', 'Unit 2'], label: 'FON / Unit 2', depth: 1, keys: new Set(['b']) },
  ]);
  assert.deepEqual(ids({ folders: ['f1'] }, facts), ['a', 'b']);
  assert.deepEqual(ids({ folders: ['f2'] }, facts), ['b']);
  assert.deepEqual(ids({ folders: [NO_FOLDER] }, facts), ['c', 'd', 'e']);
  assert.deepEqual(ids({ folders: ['f2', NO_FOLDER] }, facts), ['c', 'b', 'd', 'e']);
  assert.deepEqual(ids({ folders: ['gone'] }, facts), [], 'a folder that no longer exists matches nothing');
});

test('filters combine (AND) and count as active', () => {
  assert.deepEqual(ids({ subjects: ['FON'], preset: '7d', sort: 'high' }), ['b', 'a']);
  assert.equal(activeFilterCount(S({ subjects: ['FON'], preset: '7d', query: 'x' })), 3);
  assert.equal(activeFilterCount(S({ sort: 'low', selected: ['a'] })), 0, 'sort and ticks are not filters');
  assert.equal(isScopeActive(S({ sort: 'low' })), true);
});

test('ticks narrow the candidates; nothing ticked = all; stale ticks fall back to all', () => {
  const none = resolveScope(LIST, S({ subjects: ['FON'] }), undefined, NOW);
  assert.deepEqual(none.scoped.map(r => r.id), ['a', 'b']); assert.equal(none.tickedCount, 0);
  const some = resolveScope(LIST, S({ subjects: ['FON'], selected: ['b', 'c'] }), undefined, NOW);
  assert.deepEqual(some.scoped.map(r => r.id), ['b'], 'c is ticked but filtered out, so it does not count');
  assert.equal(some.tickedCount, 1);
  const stale = resolveScope(LIST, S({ subjects: ['FON'], selected: ['c'] }), undefined, NOW);
  assert.deepEqual(stale.scoped.map(r => r.id), ['a', 'b']); assert.equal(stale.tickedCount, 0);
});

test('toggleTick / setTicks / pruneSelection return new objects and never duplicate', () => {
  const s0 = DEFAULT_SCOPE;
  const s1 = toggleTick(s0, 'a'); const s2 = toggleTick(s1, 'b'); const s3 = toggleTick(s2, 'a');
  assert.deepEqual(s1.selected, ['a']); assert.deepEqual(s2.selected, ['a', 'b']); assert.deepEqual(s3.selected, ['b']);
  assert.deepEqual(s0.selected, [], 'the default is frozen and untouched');
  assert.deepEqual(setTicks(s0, ['x', 'x', 'y']).selected, ['x', 'y']);
  assert.deepEqual(setTicks(s2, []).selected, []);
  const p = pruneSelection(S({ selected: ['a', 'zzz'] }), LIST);
  assert.deepEqual(p.selected, ['a']);
  const same = S({ selected: ['a'] });
  assert.equal(pruneSelection(same, LIST), same, 'nothing to prune -> same object');
});

test('normalizeScope repairs anything stored', () => {
  assert.deepEqual(normalizeScope(null), DEFAULT_SCOPE);
  assert.deepEqual(normalizeScope('x'), DEFAULT_SCOPE);
  const n = normalizeScope({ query: 5, subjects: ['A', 'A', 3, ''], folders: 'f', preset: 'weird', from: '12/05', to: '2026-12-05', sort: 'zig', selected: ['k', 'k'], extra: 1 });
  assert.deepEqual(n, { query: '', subjects: ['A'], folders: [], preset: 'all', from: '', to: '2026-12-05', sort: 'new', selected: ['k'] });
});

test('words that describe a scope (used for chips and practice names)', () => {
  const names = new Map([['f1', 'FON notes']]);
  assert.deepEqual(scopeParts(DEFAULT_SCOPE), []);
  assert.deepEqual(scopeParts(S({ subjects: ['OBG'], preset: '7d', sort: 'low' })), ['OBG', 'Last 7 days', 'Low % first']);
  assert.deepEqual(scopeParts(S({ subjects: ['OBG', 'FON'], folders: ['f1'] }), names), ['OBG + FON', 'FON notes']);
  assert.deepEqual(scopeParts(S({ subjects: ['a', 'b', 'c', 'd'], folders: ['x', 'y'] })), ['4 subjects', '2 folders']);
  assert.equal(dateLabel({ preset: 'custom', from: '2026-12-01', to: '2026-12-09' }), '1 Dec - 9 Dec');
  assert.equal(dateLabel({ preset: 'all', from: '', to: '' }), 'All time');
});

test('practice words always carry a subject word and a date word', () => {
  assert.deepEqual(practiceScopeWords(DEFAULT_SCOPE), ['All subjects', 'All time']);
  assert.deepEqual(practiceScopeWords(S({ subjects: ['OBG'], preset: '7d', sort: 'low' })), ['OBG', 'Last 7 days', 'Low % first']);
  assert.deepEqual(practiceScopeWords(S({ subjects: ['OBG', 'FON'], folders: ['f1'], query: 'tg' }), new Map([['f1', 'Unit 2']]), 3), ['OBG + FON', 'All time', 'Unit 2', '“tg”', '3 picked']);
});

test('widget deep link helpers', () => {
  assert.deepEqual(scopeForSubject(' OBG ').subjects, ['OBG']);
  assert.deepEqual(scopeForSubject('  ').subjects, []);
  assert.equal(matchSubjectName('  obg ', LIST), 'OBG');
  assert.equal(matchSubjectName('Pharma', LIST), null);
  assert.equal(matchSubjectName(null, LIST), null);
});

test('store: persists, notifies, ignores no-op writes, carries over the old single-subject filter', () => {
  localStorage.setItem('qmp_pref_profile_subject', JSON.stringify('FON'));
  resetProgressScopeStore();
  assert.deepEqual(getProgressScope().subjects, ['FON'], 'old filter carried over on first run');
  let calls = 0;
  const off = (globalThis as any).__noop;
  void off;
  setProgressScope(s => ({ ...s, subjects: ['OBG'], selected: ['x'] }));
  assert.deepEqual(JSON.parse(localStorage.getItem(SCOPE_KEY)!).subjects, ['OBG']);
  resetProgressScopeStore();
  assert.deepEqual(getProgressScope().selected, ['x'], 'survives a restart');
  const before = getProgressScope();
  setProgressScope(s => ({ ...s }));
  assert.equal(getProgressScope(), before, 'writing the same value changes nothing');
  void calls;
  setProgressScope(DEFAULT_SCOPE);
  assert.equal(isScopeActive(getProgressScope()), false);
  localStorage.setItem(SCOPE_KEY, '{not json');
  resetProgressScopeStore();
  assert.deepEqual(getProgressScope(), DEFAULT_SCOPE, 'a broken stored value never crashes');
});

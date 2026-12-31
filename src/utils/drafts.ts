/**
 * Quiz drafts: leaving a quiz keeps your progress.
 *  - up to 50 drafts you leave yourself (the oldest is dropped when a 51st arrives);
 *  - a practice series (one Progress practice split into several quizzes) is kept apart: its parts do not count
 *    towards those 50 and never push them out, so "split into 4" really leaves 4 drafts (up to MAX_SERIES_DRAFTS);
 *  - one draft per quiz (same questions = same draft, however often you leave and come back);
 *  - drafts sync between your devices (section `qmp_drafts_v1`), so a quiz left on the phone can be resumed
 *    on the tablet. The newest save wins when two devices changed the same draft.
 * Stored as { v: 1, items: { [draftId]: "<json of Draft>" } }: each draft is one opaque string so a merge
 * always takes a whole draft from one device and never mixes answers from two.
 */
import { useEffect, useState } from 'react';
import type { QuizQuestion, QuizSettings } from '../types/quiz';
import { getDeviceIdentity } from '../platform/cloud/device';

export const DRAFTS_KEY = 'qmp_drafts_v1';
export const MAX_DRAFTS = 50;
export const MAX_SERIES_DRAFTS = 20;
export const DRAFTS_EVENT = 'qm:drafts-changed';
const DATA_APPLIED_EVENT = 'qm:cloud-data-applied';

/** Same shape the live quiz session saves (see useQuizSession). */
export interface SessionBlob {
  quizData: QuizQuestion[];
  settings: QuizSettings;
  currentIndex: number;
  userAnswers: (string | null)[];
  flaggedQuestions: boolean[];
  accumulatedTime: number;
  timeLeftPerQ: number[];
  forcedNext: boolean[];
  totalTimeLeft: number;
  savedAt: number;
  targetFolderId?: string | null;
  /** Saved Organizer file ID when resumed/started from Folders. */
  sourceFileId?: string;
  /** Canonical stem hash of this quiz's question set. */
  quizHash?: string;
  /** Preserved practice attempt metadata when pausing/resuming a practice or retake session. */
  practiceMeta?: {
    attemptType?: 'main' | 'practice';
    attemptNumber?: number;
    parentQuizTimestamp?: number;
    parentQuizId?: string;
    sourceFileId?: string;
  } | null;
}

/** Set on the drafts of a practice series (a Progress practice split into equal quizzes). */
export interface DraftSeries {
  id: string;
  /** 1-based */
  part: number;
  parts: number;
  /** question range of this part inside the whole practice, 1-based inclusive ("Q 26-50") */
  from: number;
  to: number;
}

export interface Draft {
  id: string;
  title: string;
  subject?: string;
  total: number;
  answered: number;
  index: number;
  savedAt: number;
  deviceId: string;
  deviceName: string;
  session: SessionBlob;
  series?: DraftSeries;
}

/** cyrb53 over the sorted question texts: the same quiz gives the same id even when the order is shuffled. */
export function draftIdFor(quizData: readonly { question: string }[]): string {
  const str = quizData.map(q => String(q.question ?? '').trim().toLowerCase()).sort().join('\u241f');
  let h1 = 0xdeadbeef ^ str.length, h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `d${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}q${quizData.length}`;
}

function readRaw(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(DRAFTS_KEY) || 'null');
    const items = parsed && typeof parsed === 'object' ? (parsed as { items?: unknown }).items : null;
    return items && typeof items === 'object' ? { ...(items as Record<string, string>) } : {};
  } catch { return {}; }
}

function writeRaw(items: Record<string, string>): void {
  try {
    if (Object.keys(items).length === 0) localStorage.removeItem(DRAFTS_KEY);
    else localStorage.setItem(DRAFTS_KEY, JSON.stringify({ v: 1, items }));
  } catch { /* storage full */ }
  try { window.dispatchEvent(new Event(DRAFTS_EVENT)); } catch { /* ignore */ }
}

function parseDraft(id: string, raw: unknown): Draft | null {
  try {
    const d = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Draft;
    if (!d || typeof d !== 'object' || !Array.isArray(d.session?.quizData) || d.session.quizData.length === 0) return null;
    return { ...d, id: d.id || id };
  } catch { return null; }
}

/** Keeps the newest MAX_DRAFTS of your own drafts and the newest MAX_SERIES_DRAFTS practice parts; returns the kept ids. */
function trimmed(all: Draft[]): Draft[] {
  const sorted = [...all].sort((a, b) => b.savedAt - a.savedAt);
  const own = sorted.filter(d => !d.series).slice(0, MAX_DRAFTS);
  const series = sorted.filter(d => d.series).slice(0, MAX_SERIES_DRAFTS);
  return [...own, ...series].sort((a, b) => b.savedAt - a.savedAt);
}

/** Newest first. Your own drafts are capped at MAX_DRAFTS, practice parts at MAX_SERIES_DRAFTS. Extra / broken entries are removed from storage. */
export function listDrafts(): Draft[] {
  const raw = readRaw();
  const all = Object.entries(raw).map(([id, v]) => parseDraft(id, v)).filter((d): d is Draft => !!d);
  const keep = trimmed(all);
  if (keep.length !== Object.keys(raw).length) {
    const next: Record<string, string> = {};
    for (const d of keep) next[d.id] = raw[d.id] ?? JSON.stringify(d);
    writeRaw(next);
  }
  return keep;
}

export const getDraft = (id: string): Draft | undefined => listDrafts().find(d => d.id === id);

/** Rewrites storage with the trimmed set of drafts found in `raw`. */
function commit(raw: Record<string, string>): void {
  const all = Object.entries(raw).map(([k, v]) => parseDraft(k, v)).filter((d): d is Draft => !!d);
  const next: Record<string, string> = {};
  for (const d of trimmed(all)) next[d.id] = raw[d.id] ?? JSON.stringify(d);
  writeRaw(next);
}

/** Fewest milliseconds between two automatic draft saves while answering. */
export const DRAFT_THROTTLE_MS = 90_000;

/**
 * Should the draft be written now? `force` (leaving the quiz, the app going to the background) always saves.
 * While answering, a save is a cloud upload, so it waits DRAFT_THROTTLE_MS and happens only when the answers,
 * flags or position changed (`sig` is a fingerprint of those): re-saving the same answers with a new time stamp
 * kept the cloud at hundreds of versions a day.
 */
export function draftSaveDue(o: { force: boolean; now: number; lastAt: number; sig: string; lastSig: string }): boolean {
  if (o.force) return true;
  if (o.now - o.lastAt < DRAFT_THROTTLE_MS) return false;
  return o.sig !== o.lastSig;
}

/** Creates or replaces the draft of this quiz. Returns it, or null when there is nothing worth keeping. */
export function upsertDraft(session: SessionBlob, now = Date.now()): Draft | null {
  if (!session?.quizData?.length) return null;
  const id = draftIdFor(session.quizData);
  const dev = (() => { try { return getDeviceIdentity(); } catch { return { id: '', name: 'This device' }; } })();
  const raw = readRaw();
  // a practice part stays a practice part however often it is saved
  const series = parseDraft(id, raw[id])?.series;
  const draft: Draft = {
    id,
    title: session.settings?.quizTitle?.trim() || session.quizData[0]?.question?.slice(0, 48) || 'Untitled quiz',
    subject: session.settings?.subject?.trim() || undefined,
    total: session.quizData.length,
    answered: (session.userAnswers ?? []).filter(a => a !== null && a !== undefined).length,
    index: Math.max(0, session.currentIndex ?? 0),
    savedAt: now,
    deviceId: dev.id,
    deviceName: dev.name,
    session: { ...session, savedAt: now },
    ...(series ? { series } : {}),
  };
  raw[id] = JSON.stringify(draft);
  commit(raw);
  return draft;
}

/** Puts a draft back exactly as it was (undo). */
export function putDraft(d: Draft): void {
  const raw = readRaw();
  raw[d.id] = JSON.stringify(d);
  commit(raw);
}

/**
 * Saves a whole practice series at once. Part 1 gets the newest time stamp so the Drafts list reads Part 1, 2, 3 ...
 * A part that already exists (same questions) is replaced - the caller tells the person first when it had progress.
 */
export function putSeriesDrafts(drafts: readonly Draft[], now = Date.now()): Draft[] {
  const raw = readRaw();
  const saved = drafts.map((d, i) => ({ ...d, savedAt: now - i }));
  for (const d of saved) raw[d.id] = JSON.stringify(d);
  commit(raw);
  return saved;
}

/** Drafts of this id that already have answers (so replacing them would lose progress). */
export function draftsWithProgress(ids: readonly string[]): Draft[] {
  const want = new Set(ids);
  return listDrafts().filter(d => want.has(d.id) && d.answered > 0);
}

export function removeDraft(id: string): void {
  const raw = readRaw();
  if (!(id in raw)) return;
  delete raw[id];
  writeRaw(raw);
}

export function removeDraftForQuiz(quizData: readonly { question: string }[]): void {
  if (quizData?.length) removeDraft(draftIdFor(quizData));
}

export function clearDrafts(): void { writeRaw({}); }

/** Just the fields of a finished result that identify "this exact attempt". */
export interface FinishedSummary {
  quizTitle?: string;
  totalQuestions?: number;
  correct?: number;
  wrong?: number;
  timeTaken?: number;
  timestamp: number;
}

/**
 * True when `d` is only a leftover copy of an attempt that was already finished: same title, same question count,
 * same number answered, same time on the clock (within 2 s), and saved after that attempt ended. A genuine retake
 * in progress never matches that tightly. (Older versions re-saved a finished quiz as a draft when the app went to
 * the background on the results screen.)
 */
export function isCompletedLeftover(d: Draft, history: readonly FinishedSummary[]): boolean {
  const title = (d.session.settings?.quizTitle ?? '').trim();
  return history.some(r =>
    (r.quizTitle ?? '').trim() === title &&
    r.totalQuestions === d.total &&
    typeof r.correct === 'number' && typeof r.wrong === 'number' &&
    r.correct + r.wrong === d.answered &&
    Math.abs((d.session.accumulatedTime ?? 0) - (r.timeTaken ?? Number.NaN)) <= 2 &&
    r.timestamp <= d.savedAt);
}

/** Removes drafts of quizzes that are already in History. Returns how many were removed. */
export function purgeCompletedDrafts(history: readonly FinishedSummary[]): number {
  if (!history.length) return 0;
  let removed = 0;
  for (const d of listDrafts()) {
    if (isCompletedLeftover(d, history)) { removeDraft(d.id); removed++; }
  }
  return removed;
}


/** Live list for React; refreshes on local changes, other tabs and after a cloud merge. */
export function useDrafts(): Draft[] {
  const [drafts, setDrafts] = useState<Draft[]>(listDrafts);
  useEffect(() => {
    const on = () => setDrafts(listDrafts());
    window.addEventListener(DRAFTS_EVENT, on);
    window.addEventListener(DATA_APPLIED_EVENT, on);
    window.addEventListener('storage', on);
    on();
    return () => { window.removeEventListener(DRAFTS_EVENT, on); window.removeEventListener(DATA_APPLIED_EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return drafts;
}

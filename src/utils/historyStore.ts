/**
 * Centralized History Store — single source of truth for quiz history.
 *
 * Uses IndexedDB as primary storage (virtually unlimited) with an in-memory
 * cache for synchronous reads.  Mirrors the most recent 50 summary records
 * to localStorage for instant first-paint before IDB finishes loading.
 *
 * All components that previously hit `localStorage.getItem('qmp_history')`
 * directly should import from here instead.
 */

import { QuizQuestion, QuizResult } from '../types/quiz';
import { idbGet, idbSet } from './indexedDB';
import { trashRemovedResults } from './historyTrash';

/** Normalize a question record on load so missing fields like `difficulty` never crash UI analytics. */
export function normalizeLoadedQuestion(raw: QuizQuestion | Record<string, unknown>): QuizQuestion {
  const q = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuizQuestion>;
  const diff = q.difficulty === 'easy' || q.difficulty === 'medium' || q.difficulty === 'hard' ? q.difficulty : 'medium';
  return {
    ...(q as QuizQuestion),
    question: typeof q.question === 'string' ? q.question : String(q.question ?? ''),
    options: Array.isArray(q.options) ? q.options : [],
    correctAnswer: typeof q.correctAnswer === 'string' ? q.correctAnswer : String(q.correctAnswer ?? ''),
    difficulty: diff,
  };
}

/** Normalize a loaded history record so corrupt/partial backups never display NaN/undefined% or crash screens. */
export function normalizeLoadedResult(raw: unknown): QuizResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuizResult>;
  const rawQs = Array.isArray(r.quizData) ? r.quizData : [];
  const quizData = rawQs.map(normalizeLoadedQuestion);
  const userAnswers = Array.isArray(r.userAnswers) ? r.userAnswers : [];
  const correct = Number.isFinite(Number(r.correct)) ? Number(r.correct) : 0;
  const wrong = Number.isFinite(Number(r.wrong)) ? Number(r.wrong) : 0;
  const skipped = Number.isFinite(Number(r.skipped)) ? Number(r.skipped) : 0;
  const totalQuestions = Number.isFinite(Number(r.totalQuestions)) && Number(r.totalQuestions) > 0
    ? Number(r.totalQuestions)
    : (quizData.length || (correct + wrong + skipped));
  const maxScore = Number.isFinite(Number(r.maxScore)) && Number(r.maxScore) > 0 ? Number(r.maxScore) : totalQuestions;
  const netScore = Number.isFinite(Number(r.netScore))
    ? Number(r.netScore)
    : (Number.isFinite(Number(r.score)) ? Number(r.score) : correct);
  const pct = maxScore > 0
    ? Math.max(0, Math.min(100, Math.round((netScore / maxScore) * 100)))
    : (Number.isFinite(Number(r.percentage)) ? Math.max(0, Math.min(100, Math.round(Number(r.percentage)))) : 0);
  const accuracy = Number.isFinite(Number(r.accuracy))
    ? Math.max(0, Math.min(100, Math.round(Number(r.accuracy))))
    : ((correct + wrong) > 0 ? Math.round((correct / (correct + wrong)) * 100) : 0);
  const gain = Number.isFinite(Number(r.gain)) ? Number(r.gain) : correct;
  const penalty = Number.isFinite(Number(r.penalty)) ? Number(r.penalty) : 0;
  const timeTaken = Number.isFinite(Number(r.timeTaken)) && Number(r.timeTaken) >= 0 ? Number(r.timeTaken) : 0;
  const timestamp = Number.isFinite(Number(r.timestamp)) && Number(r.timestamp) > 0 ? Number(r.timestamp) : Date.now();
  return {
    ...(r as QuizResult),
    totalQuestions,
    quizData,
    userAnswers,
    correct,
    wrong,
    skipped,
    gain,
    penalty,
    netScore,
    maxScore,
    score: Number.isFinite(Number(r.score)) ? Number(r.score) : netScore,
    percentage: pct,
    accuracy,
    timeTaken,
    timestamp,
  };
}

// ─── Constants ──────────────────────────────────────────────────────────────────

const IDB_KEY = 'qmp_history_idb';
const LS_MIRROR_KEY = 'qmp_history'; // keep same key for backward compat
const LS_MIRROR_MAX = 50;

// ─── In-memory cache ────────────────────────────────────────────────────────────

let _cache: QuizResult[] | null = null;
let _initPromise: Promise<void> | null = null;
let _writeLock = false;

// ─── Event bus ──────────────────────────────────────────────────────────────────

type Listener = (history: QuizResult[]) => void;
const _listeners = new Set<Listener>();

function _notify() {
  const snap = _cache ?? [];
  _listeners.forEach(fn => { try { fn(snap); } catch {} });
}

/** Subscribe to history changes. Returns an unsubscribe function. */
export function onHistoryChange(fn: Listener): () => void {
  _listeners.add(fn);
  return () => { _listeners.delete(fn); };
}

// ─── Bootstrap ──────────────────────────────────────────────────────────────────

/** Eagerly load from IDB into the in-memory cache. Call once at app startup. */
export function initHistoryStore(): Promise<void> {
  if (_initPromise) return _initPromise;
  _initPromise = (async () => {
    // IndexedDB holds the FULL history (with quiz data) and is authoritative.
    // An existing-but-empty array is a valid state (e.g. after "Clear Local Data").
    try {
      const idbData = await idbGet<QuizResult[]>(IDB_KEY);
      if (Array.isArray(idbData)) {
        _cache = idbData.map(normalizeLoadedResult);
        return;
      }
    } catch {}
    // Fallback: hydrate from localStorage mirror (first-ever migration or IDB failure)
    try {
      const raw = localStorage.getItem(LS_MIRROR_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        _cache = Array.isArray(parsed) ? parsed.map(normalizeLoadedResult) : [];
        // Persist to IDB so future loads are complete and fast
        if (_cache.length > 0) idbSet(IDB_KEY, _cache).catch(() => {});
        return;
      }
    } catch {}
    _cache = [];
  })();
  return _initPromise;
}

/** Forget the init promise so the next init re-reads storage (used after a full reset). */
export function resetHistoryStoreInit(): void {
  _initPromise = null;
}

// ─── Sync reads (from in-memory cache) ──────────────────────────────────────────

/**
 * Synchronous read — returns the in-memory cache instantly.
 * If the store hasn't initialized yet, falls back to localStorage mirror.
 */
export function getHistorySync(): QuizResult[] {
  if (_cache !== null) return _cache;
  // Fallback: read from localStorage for instant first paint
  try {
    const raw = localStorage.getItem(LS_MIRROR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      _cache = Array.isArray(parsed) ? parsed.map(normalizeLoadedResult) : [];
      return _cache;
    }
  } catch {}
  return [];
}

/** Async read — ensures IDB is fully loaded first. */
export async function getHistory(): Promise<QuizResult[]> {
  await initHistoryStore();
  return _cache ?? [];
}

// ─── Writes ─────────────────────────────────────────────────────────────────────

/**
 * Replace the entire history array.
 * Updates in-memory cache synchronously, then persists to IDB + localStorage
 * mirror in the background.
 */
export function setHistory(history: QuizResult[]): void {
  const previous = _cache;
  _cache = history;
  // Anything that disappeared is parked in the local trash (restorable for 30 days by default).
  trashRemovedResults(previous, history);
  _persistAsync(history);
  _notify();
}

/**
 * Read-modify-write with a simple async lock to prevent concurrent overwrites.
 * The `updater` receives the current history and must return the new array.
 */
export async function updateHistory(
  updater: (current: QuizResult[]) => QuizResult[],
): Promise<QuizResult[]> {
  // Wait for any in-flight write to finish
  while (_writeLock) await new Promise(r => setTimeout(r, 10));
  const current = getHistorySync();
  const next = updater(current);
  setHistory(next);
  return next;
}

/**
 * Convenience: push a single result to the front of history.
 * Returns the updated array.
 */
export function pushResult(result: QuizResult): QuizResult[] {
  const current = getHistorySync();
  // Deduplicate by id or timestamp
  const key = result.id || String(result.timestamp);
  const filtered = current.filter(r => (r.id || String(r.timestamp)) !== key);
  const next = [result, ...filtered];
  setHistory(next);
  return next;
}

/**
 * Remove a single result by id or timestamp.
 */
export function removeResult(idOrTimestamp: string | number): QuizResult[] {
  const current = getHistorySync();
  const key = String(idOrTimestamp);
  const next = current.filter(r => (r.id || String(r.timestamp)) !== key);
  setHistory(next);
  return next;
}

// ─── Persistence (fire-and-forget) ──────────────────────────────────────────────

async function _persistAsync(history: QuizResult[]): Promise<void> {
  _writeLock = true;
  try {
    // 1. Write full data to IndexedDB (unlimited storage)
    await idbSet(IDB_KEY, history);
  } catch {}
  try {
    // 2. Mirror top N summaries to localStorage for instant first-paint
    const mirror = history.slice(0, LS_MIRROR_MAX).map(r => ({
      ...r,
      quizData: undefined,
      userAnswers: undefined,
    }));
    localStorage.setItem(LS_MIRROR_KEY, JSON.stringify(mirror));
  } catch {}
  _writeLock = false;
}

// ─── Utility ────────────────────────────────────────────────────────────────────

/** Completely clear the history store (for dev/testing). */
export async function clearHistoryStore(): Promise<void> {
  _cache = [];
  _initPromise = null;
  try { await idbSet(IDB_KEY, []); } catch {}
  try { localStorage.removeItem(LS_MIRROR_KEY); } catch {}
  _notify();
}

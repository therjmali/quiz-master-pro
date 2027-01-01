import { useState, useRef, useCallback, useEffect } from 'react';
import { collectQuestionAssetRefs, prepareQuiz } from '../utils/quizPrep';
import { AssetStorageService } from '../storage/AssetStorageService';
import { reconfigure, type ClockPolicy } from '../utils/quizReconfig';
import { QuizQuestion, QuizSettings, QuizResult, Screen } from '../types/quiz';
import { calculateScore } from '../utils/scoring';
import { totalTimerSeconds } from '../utils/examModes';
import { quizHashFor } from '../utils/quizHash';
import { normalizeQuizTitle } from '../utils/historyEdit';
import { saveConfidenceRecord } from '../utils/confidenceTracker';
import { addWrongQuestionsToSR } from '../utils/spacedRepetition';
import { toast } from 'sonner';
import { draftSaveDue, getDraft, removeDraftForQuiz, upsertDraft, type SessionBlob } from '../utils/drafts';
import { generateUUID } from '../platform/cloud/uuid';

const SESSION_KEY = 'qmp_active_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export function checkSavedSession(): boolean {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return !!(parsed.savedAt && Date.now() - parsed.savedAt < SESSION_TTL_MS && parsed.quizData?.length > 0);
  } catch { return false; }
}

export function useQuizSession(settingsRef: React.MutableRefObject<QuizSettings>) {
  const [quizData, setQuizData] = useState<QuizQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<(string | null)[]>([]);
  const [flaggedQuestions, setFlaggedQuestions] = useState<boolean[]>([]);
  const [accumulatedTime, setAccumulatedTime] = useState(0);
  const [timeLeftPerQ, setTimeLeftPerQ] = useState<number[]>([]);
  const [forcedNext, setForcedNext] = useState<boolean[]>([]);
  const [totalTimeLeft, setTotalTimeLeft] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [hasSavedSession, setHasSavedSession] = useState(checkSavedSession);
  const [confidenceLevels, setConfidenceLevels] = useState<('sure' | 'guessing' | null)[]>([]);
  const [adaptiveDifficulty, setAdaptiveDifficulty] = useState<string>('medium');
  const [sessionNonce, setSessionNonce] = useState(0);

  const quizDataRef = useRef<QuizQuestion[]>([]);
  const userAnswersRef = useRef<(string | null)[]>([]);
  const flaggedRef = useRef<boolean[]>([]);
  const accTimeRef = useRef(0);
  const currentIdxRef = useRef(0);
  const forcedNextRef = useRef<boolean[]>([]);
  const isPausedRef = useRef(false);
  const totalTimeLeftRef = useRef(0);
  const timeLeftPerQRef = useRef<number[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const questionTimingsRef = useRef<number[]>([]);
  const questionStartAccRef = useRef<number>(0);
  const doFinishQuizRef = useRef<(save?: boolean) => void>(() => {});

  // Keep refs in sync
  useEffect(() => { quizDataRef.current = quizData; }, [quizData]);
  useEffect(() => { userAnswersRef.current = userAnswers; }, [userAnswers]);
  useEffect(() => { flaggedRef.current = flaggedQuestions; }, [flaggedQuestions]);
  useEffect(() => { accTimeRef.current = accumulatedTime; }, [accumulatedTime]);
  useEffect(() => { currentIdxRef.current = currentIndex; }, [currentIndex]);
  useEffect(() => { forcedNextRef.current = forcedNext; }, [forcedNext]);
  useEffect(() => { isPausedRef.current = isPaused; }, [isPaused]);
  useEffect(() => { timeLeftPerQRef.current = timeLeftPerQ; }, [timeLeftPerQ]);

  // Cleanup timer
  useEffect(() => {
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  // S4: Fast crash-safe local snapshot on answer/flag changes (localStorage only, no cloud sync spam)
  useEffect(() => {
    if (finishedRef.current || !quizData.length) return;
    const t = setTimeout(() => {
      if (finishedRef.current || !quizDataRef.current.length) return;
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify({
          quizData: quizDataRef.current, settings: settingsRef.current,
          currentIndex: currentIdxRef.current, userAnswers: userAnswersRef.current,
          flaggedQuestions: flaggedRef.current, accumulatedTime: accTimeRef.current,
          timeLeftPerQ: timeLeftPerQRef.current, forcedNext: forcedNextRef.current,
          totalTimeLeft: totalTimeLeftRef.current, savedAt: Date.now(),
          targetFolderId: targetFolderIdRef.current,
          sourceFileId: sourceFileIdRef.current,
          quizHash: sourceQuizHashRef.current,
          practiceMeta: practiceMetaRef.current,
        }));
      } catch { /* storage full */ }
    }, 350);
    return () => clearTimeout(t);
  }, [quizData.length, userAnswers, flaggedQuestions, currentIndex, settingsRef]);

  const lastDraftAtRef = useRef(0);
  const lastDraftSigRef = useRef('');
  /**
   * True once the quiz was finished. The questions stay loaded for the results screen, so without this the
   * "save when the app goes to the background / page hides / every 15 s" handlers re-created the draft and the
   * resume session of a quiz that was already completed.
   */
  const finishedRef = useRef(false);
  const sessionBlob = useCallback((): SessionBlob => ({
    quizData: quizDataRef.current, settings: settingsRef.current,
    currentIndex: currentIdxRef.current, userAnswers: userAnswersRef.current,
    flaggedQuestions: flaggedRef.current, accumulatedTime: accTimeRef.current,
    timeLeftPerQ: timeLeftPerQRef.current, forcedNext: forcedNextRef.current,
    totalTimeLeft: totalTimeLeftRef.current, savedAt: Date.now(),
    targetFolderId: targetFolderIdRef.current,
    sourceFileId: sourceFileIdRef.current,
    quizHash: sourceQuizHashRef.current,
    practiceMeta: practiceMetaRef.current,
  }), [settingsRef]);
  /**
   * Keeps the quiz in Drafts (max 5, one per quiz, synced). `force` (leaving, background) always saves.
   * While answering, a draft is saved at most every 90 s and only when the answers, flags or position changed:
   * every save is a cloud upload, and re-saving the same answers with a new time stamp kept the cloud at
   * hundreds of versions a day.
   */
  const saveDraftNow = useCallback((force = false) => {
    if (finishedRef.current || !quizDataRef.current.length) return null;
    const sig = JSON.stringify([currentIdxRef.current, userAnswersRef.current, flaggedRef.current]);
    if (!draftSaveDue({ force, now: Date.now(), lastAt: lastDraftAtRef.current, sig, lastSig: lastDraftSigRef.current })) return null;
    lastDraftAtRef.current = Date.now();
    lastDraftSigRef.current = sig;
    return upsertDraft(sessionBlob());
  }, [sessionBlob]);

  // Save session to localStorage during quiz — uses ONLY refs so it's never stale
  const saveSessionToStorage = useCallback((screen: Screen) => {
    if (finishedRef.current || screen !== 'quiz' || !quizDataRef.current.length) return;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        quizData: quizDataRef.current, settings: settingsRef.current,
        currentIndex: currentIdxRef.current, userAnswers: userAnswersRef.current,
        flaggedQuestions: flaggedRef.current, accumulatedTime: accTimeRef.current,
        timeLeftPerQ: timeLeftPerQRef.current, forcedNext: forcedNextRef.current,
        totalTimeLeft: totalTimeLeftRef.current, savedAt: Date.now(),
        targetFolderId: targetFolderIdRef.current,
        sourceFileId: sourceFileIdRef.current,
        quizHash: sourceQuizHashRef.current,
        practiceMeta: practiceMetaRef.current,
      }));
    } catch {}
  }, [settingsRef]);

  // Immediate save helper — can be called from anywhere without screen arg
  const saveSessionNow = useCallback((forceDraft = false) => {
    if (finishedRef.current || !quizDataRef.current.length) return;
    saveDraftNow(forceDraft);
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        quizData: quizDataRef.current, settings: settingsRef.current,
        currentIndex: currentIdxRef.current, userAnswers: userAnswersRef.current,
        flaggedQuestions: flaggedRef.current, accumulatedTime: accTimeRef.current,
        timeLeftPerQ: timeLeftPerQRef.current, forcedNext: forcedNextRef.current,
        totalTimeLeft: totalTimeLeftRef.current, savedAt: Date.now(),
        targetFolderId: targetFolderIdRef.current,
        sourceFileId: sourceFileIdRef.current,
        quizHash: sourceQuizHashRef.current,
        practiceMeta: practiceMetaRef.current,
      }));
    } catch {}
  }, [settingsRef, saveDraftNow]);

  // Auto-pause on tab switch / app close + save before unload
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden && quizDataRef.current.length > 0) {
        isPausedRef.current = true;
        setIsPaused(true);
        saveSessionNow(true);
      }
    };
    const handleBeforeUnload = () => {
      if (quizDataRef.current.length > 0) {
        saveSessionNow();
      }
    };
    // Use pagehide as well — more reliable on mobile than beforeunload
    const handlePageHide = () => {
      if (quizDataRef.current.length > 0) {
        saveSessionNow(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [saveSessionNow]);

  // ── Auto-save every 15 seconds while quiz is active (was 30s) ──
  useEffect(() => {
    const interval = setInterval(() => {
      if (quizDataRef.current.length > 0 && !isPausedRef.current) {
        saveSessionNow();
      }
    }, 15_000);
    return () => clearInterval(interval);
  }, [saveSessionNow]);

  // Practice & source identity metadata stored when startQuiz is called
  const practiceMetaRef = useRef<{ attemptType?: 'main' | 'practice'; attemptNumber?: number; parentQuizTimestamp?: number; parentQuizId?: string; sourceFileId?: string } | null>(null);
  const sourceFileIdRef = useRef<string | undefined>(undefined);
  const sourceQuizHashRef = useRef<string | undefined>(undefined);

  // Target folder for auto-filing after quiz completion
  const targetFolderIdRef = useRef<string | null>(null);
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  useEffect(() => { targetFolderIdRef.current = targetFolderId; }, [targetFolderId]);

  const startQuiz = useCallback((questions: QuizQuestion[], practiceMeta?: { attemptType?: 'main' | 'practice'; attemptNumber?: number; parentQuizTimestamp?: number; parentQuizId?: string; sourceFileId?: string; quizHash?: string }) => {
    if (timerRef.current) clearInterval(timerRef.current);
    finishedRef.current = false; // a new run of a quiz
    localStorage.removeItem(SESSION_KEY);
    setHasSavedSession(false);
    questionTimingsRef.current = [];
    questionStartAccRef.current = 0;
    sourceFileIdRef.current = practiceMeta?.sourceFileId;
    sourceQuizHashRef.current = practiceMeta?.quizHash || quizHashFor(questions) || undefined;
    practiceMetaRef.current = practiceMeta?.attemptType ? {
      attemptType: practiceMeta.attemptType,
      attemptNumber: practiceMeta.attemptNumber,
      parentQuizTimestamp: practiceMeta.parentQuizTimestamp,
      parentQuizId: practiceMeta.parentQuizId,
      sourceFileId: practiceMeta.sourceFileId,
    } : null;
    const s = settingsRef.current;
    const { ordered, secondsPerQuestion: tl, totalSeconds: totalSecs } = prepareQuiz(questions, s);
    totalTimeLeftRef.current = totalSecs;
    setTotalTimeLeft(totalSecs);
    const initialTimePerQ = new Array(ordered.length).fill(tl);
    setQuizData(ordered);
    setCurrentIndex(0);
    setUserAnswers(new Array(ordered.length).fill(null));
    setFlaggedQuestions(new Array(ordered.length).fill(false));
    setAccumulatedTime(0);
    setTimeLeftPerQ(initialTimePerQ);
    timeLeftPerQRef.current = initialTimePerQ;
    setForcedNext(new Array(ordered.length).fill(false));
    setConfidenceLevels(new Array(ordered.length).fill(null));
    setIsPaused(false);
    setAdaptiveDifficulty('medium');
    setSessionNonce(n => n + 1);
  }, [settingsRef]);

  /**
   * Restart the active quiz cleanly from Q1 using the exact same questions & settings ("same details"),
   * wiping current answers, flags, expired locks, clocks, and any half-done draft progress.
   */
  const restartQuiz = useCallback(() => {
    const current = quizDataRef.current;
    if (!current.length) return;
    if (timerRef.current) clearInterval(timerRef.current);
    finishedRef.current = false;
    removeDraftForQuiz(current);
    lastDraftAtRef.current = 0;
    lastDraftSigRef.current = '';
    questionTimingsRef.current = [];
    questionStartAccRef.current = 0;

    const s = settingsRef.current;
    const secondsPerQuestion = s.timerMode === 'per-question' ? s.timerValue * (s.timerUnit === 'min' ? 60 : 1) : 0;
    const totalSeconds = totalTimerSeconds(s, current.length);
    const initialTimePerQ = new Array(current.length).fill(secondsPerQuestion);
    const freshQuestions = [...current];
    const freshAnswers = new Array(freshQuestions.length).fill(null);
    const freshFlags = new Array(freshQuestions.length).fill(false);
    const freshForced = new Array(freshQuestions.length).fill(false);
    const freshConf = new Array(freshQuestions.length).fill(null);

    quizDataRef.current = freshQuestions;
    userAnswersRef.current = freshAnswers;
    flaggedRef.current = freshFlags;
    accTimeRef.current = 0;
    currentIdxRef.current = 0;
    forcedNextRef.current = freshForced;
    totalTimeLeftRef.current = totalSeconds;
    timeLeftPerQRef.current = initialTimePerQ;
    isPausedRef.current = false;

    setQuizData(freshQuestions);
    setCurrentIndex(0);
    setUserAnswers(freshAnswers);
    setFlaggedQuestions(freshFlags);
    setAccumulatedTime(0);
    setTotalTimeLeft(totalSeconds);
    setTimeLeftPerQ(initialTimePerQ);
    setForcedNext(freshForced);
    setConfidenceLevels(freshConf);
    setAdaptiveDifficulty('medium');
    setIsPaused(false);
    setHasSavedSession(false);
    setSessionNonce(n => n + 1);

    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        quizData: freshQuestions,
        settings: s,
        currentIndex: 0,
        userAnswers: freshAnswers,
        flaggedQuestions: freshFlags,
        accumulatedTime: 0,
        timeLeftPerQ: initialTimePerQ,
        forcedNext: freshForced,
        totalTimeLeft: totalSeconds,
        savedAt: Date.now(),
        targetFolderId: targetFolderIdRef.current,
        sourceFileId: sourceFileIdRef.current,
        quizHash: sourceQuizHashRef.current,
        practiceMeta: practiceMetaRef.current,
      }));
    } catch { /* storage full */ }

    toast.success('🔄 Quiz restarted from Q1', { duration: 2200 });
  }, [settingsRef]);

  const handleResumeSession = useCallback((announce?: string) => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return false;
      finishedRef.current = false;
      practiceMetaRef.current = null; // a resumed quiz clears any stale practice link unless saved draft carried one
      const { quizData: qd, settings: qs, currentIndex: ci, userAnswers: ua,
        flaggedQuestions: fq, accumulatedTime: at, timeLeftPerQ: tl,
        forcedNext: fn, totalTimeLeft: ttl, targetFolderId: savedFolderId,
        sourceFileId: savedFileId, quizHash: savedHash, practiceMeta: savedPracticeMeta } = JSON.parse(raw);
      sourceFileIdRef.current = savedFileId;
      sourceQuizHashRef.current = savedHash || (qd?.length ? quizHashFor(qd) : undefined);
      if (savedPracticeMeta) practiceMetaRef.current = savedPracticeMeta;
      if (savedFolderId) { setTargetFolderId(savedFolderId); targetFolderIdRef.current = savedFolderId; }
      const currentSettings = settingsRef.current;
      // The quiz's OWN saved settings win (timer, marks, mode…); app-wide settings only fill in what the
      // saved quiz did not record. (It used to be the other way round, so a resumed timed quiz could
      // silently lose or change its timer.)
      const mergedSettings = {
        ...currentSettings, ...qs,
        timerMode: qs.timerMode || (qs.timerEnabled ? 'per-question' : currentSettings.timerMode || 'off'),
      };
      // Update settings through ref (caller should sync)
      Object.assign(settingsRef.current, mergedSettings);
      setQuizData(qd); setCurrentIndex(ci);
      const resumeAssets = collectQuestionAssetRefs(qd);
      if (resumeAssets.length > 0) void AssetStorageService.prefetchAssets(resumeAssets).catch(() => undefined);
      totalTimeLeftRef.current = ttl ?? 0;
      setTotalTimeLeft(ttl ?? 0);
      setUserAnswers(ua); setFlaggedQuestions(fq || new Array(qd.length).fill(false));
      setAccumulatedTime(at);
      setTimeLeftPerQ(tl);
      timeLeftPerQRef.current = tl || [];
      setForcedNext(fn);
      setConfidenceLevels(new Array(qd.length).fill(null));
      setHasSavedSession(false);
      setIsPaused(false);
      toast.success(announce || 'Quiz resumed! ✅');
      return true;
    } catch { toast.error('Could not resume session.'); return false; }
  }, [settingsRef]);

  const recordCurrentQuestionTime = useCallback(() => {
    const elapsed = accTimeRef.current - questionStartAccRef.current;
    const idx = currentIdxRef.current;
    questionTimingsRef.current[idx] = (questionTimingsRef.current[idx] || 0) + Math.max(0, elapsed);
    questionStartAccRef.current = accTimeRef.current;
  }, []);

  const handleToggleFlag = useCallback((idx: number) => {
    setFlaggedQuestions(prev => { const next = [...prev]; next[idx] = !next[idx]; return next; });
  }, []);

  const handleExitQuiz = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    recordCurrentQuestionTime();
    // Leaving a quiz never loses it: it goes to Drafts (up to 50, one per quiz) and can be resumed on any device.
    const draft = saveDraftNow(true);
    localStorage.removeItem(SESSION_KEY);
    setHasSavedSession(false);
    setQuizData([]); setUserAnswers([]); setFlaggedQuestions([]);
    setCurrentIndex(0); setAccumulatedTime(0); setIsPaused(false);
    if (draft) toast.success('Saved to Drafts', { description: `${draft.answered}/${draft.total} answered · resume it from the home screen` });
    else toast('Quiz exited.');
  }, [recordCurrentQuestionTime, saveDraftNow]);

  /** Opens a draft (from this or another device) as the running quiz. */
  const resumeFromDraft = useCallback((id: string): boolean => {
    const d = getDraft(id);
    if (!d) { toast.error('That draft is no longer available.'); return false; }
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ ...d.session, savedAt: Date.now() })); } catch { /* storage full */ }
    lastDraftAtRef.current = Date.now();
    // a practice part that was never opened is a fresh start, not a "resume"
    return handleResumeSession(d.series && d.answered === 0 ? `🎯 Practice · Part ${d.series.part} of ${d.series.parts} · ${d.total} questions` : undefined);
  }, [handleResumeSession]);

  /** The quiz is done: from now on nothing may turn it back into a draft or a resumable session. */
  const markFinished = useCallback(() => {
    finishedRef.current = true;
    if (timerRef.current) clearInterval(timerRef.current);
    localStorage.removeItem(SESSION_KEY);
    removeDraftForQuiz(quizDataRef.current);
  }, []);

  const discardSession = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    setHasSavedSession(false);
  }, []);

  const buildResult = useCallback((confidences: ('sure' | 'guessing' | null)[]): QuizResult => {
    const lastElapsed = accTimeRef.current - questionStartAccRef.current;
    const lastIdx = currentIdxRef.current;
    questionTimingsRef.current[lastIdx] = (questionTimingsRef.current[lastIdx] || 0) + Math.max(0, lastElapsed);

    const qd = quizDataRef.current;
    const ua = userAnswersRef.current;
    const fq = flaggedRef.current;
    const s = settingsRef.current;
    const scored = calculateScore(qd, ua, s.marksPerQuestion, s.negativeMarking, s.negativeMarks, { partialMarking: s.partialMarking });

    const rawTimings = [...questionTimingsRef.current];
    const totalTracked = rawTimings.reduce((a, b) => a + (b || 0), 0);
    const avgT = qd.length > 0 ? accTimeRef.current / qd.length : 0;
    const questionTimings = qd.map((_, i) => {
      const t = rawTimings[i];
      return t && t > 0 ? t : (totalTracked > 0 ? 0 : avgT);
    });

    const result: QuizResult = {
      id: generateUUID(),
      ...scored, totalQuestions: qd.length, quizData: qd, userAnswers: ua,
      flaggedQuestions: fq, score: scored.netScore, timeTaken: accTimeRef.current,
      difficulty: s.difficulty, timestamp: Date.now(),
      quizTitle: normalizeQuizTitle(s.quizTitle || '') || undefined,
      subject: normalizeQuizTitle(s.subject || '') || undefined,
      passMark: s.passMark, questionTimings,
      quizHash: sourceQuizHashRef.current || quizHashFor(qd) || undefined,
      ...(sourceFileIdRef.current || practiceMetaRef.current?.sourceFileId
        ? { sourceFileId: sourceFileIdRef.current || practiceMetaRef.current?.sourceFileId }
        : {}),
      scoring: { marksPerQuestion: s.marksPerQuestion, negativeMarking: s.negativeMarking, negativeMarks: s.negativeMarks, ...(s.partialMarking ? { partialMarking: true } : {}) },
      confidenceLevels: confidences.some(c => c !== null) ? [...confidences] : undefined,
      attemptType: practiceMetaRef.current?.attemptType || 'main',
      attemptNumber: practiceMetaRef.current?.attemptNumber,
      parentQuizTimestamp: practiceMetaRef.current?.parentQuizTimestamp,
      parentQuizId: practiceMetaRef.current?.parentQuizId,
      isMockExam: s.mockExamMode || undefined,
      isAdaptive: s.adaptiveMode || undefined,
      adaptiveSkillLevel: s.adaptiveMode ? (() => {
        const diffs = qd.map(q => q.difficulty || 'medium');
        const scores: Record<string, number> = { easy: 1, medium: 2, hard: 3 };
        const avg = diffs.reduce((a, d) => a + (scores[d] || 2), 0) / diffs.length;
        return avg >= 2.5 ? 'Advanced' : avg >= 1.5 ? 'Intermediate' : 'Beginner';
      })() : undefined,
    };

    // Save confidence calibration
    if (confidences.some(c => c !== null)) {
      let confident = 0, confidentCorrect = 0, confidentWrong = 0;
      let guessing = 0, guessingCorrect = 0, guessingWrong = 0;
      qd.forEach((q, i) => {
        const correct = ua[i] === q.correctAnswer;
        if (confidences[i] === 'sure') { confident++; if (correct) confidentCorrect++; else confidentWrong++; }
        if (confidences[i] === 'guessing') { guessing++; if (correct) guessingCorrect++; else guessingWrong++; }
      });
      if (confident + guessing > 0) {
        saveConfidenceRecord({ confident, confidentCorrect, confidentWrong, guessing, guessingCorrect, guessingWrong });
      }
    }

    // Feed wrong questions into Spaced Repetition
    if (scored.wrong > 0) {
      const wrongQs = qd.filter((q, i) => ua[i] !== null && ua[i] !== q.correctAnswer);
      const added = addWrongQuestionsToSR(wrongQs);
      if (added > 0) toast(`📅 ${added} question${added > 1 ? 's' : ''} added to spaced review`, { duration: 3000 });
    }

    return result;
  }, [settingsRef]);

  /**
   * Change the settings of the quiz that is running right now and carry on with the new ones.
   * Re-seeds the clocks for the new timer (see utils/quizReconfig.ts), updates the settings ref the timer loop
   * and the scorer read, and saves the session + draft at once so a crash or a resume keeps the new settings.
   * Returns what the caller needs to show an Undo.
   */
  const reconfigureRunning = useCallback((next: QuizSettings, policy: ClockPolicy = 'keep') => {
    const before = {
      settings: { ...settingsRef.current } as QuizSettings,
      timeLeftPerQ: [...timeLeftPerQRef.current],
      totalTimeLeft: totalTimeLeftRef.current,
    };
    const res = reconfigure({
      settings: settingsRef.current, questionCount: quizDataRef.current.length,
      timeLeftPerQ: timeLeftPerQRef.current, forcedNext: forcedNextRef.current,
      totalTimeLeft: totalTimeLeftRef.current, accumulatedTime: accTimeRef.current,
    }, next, policy);
    settingsRef.current = res.settings;
    timeLeftPerQRef.current = res.timeLeftPerQ;
    setTimeLeftPerQ(res.timeLeftPerQ);
    totalTimeLeftRef.current = res.totalTimeLeft;
    setTotalTimeLeft(res.totalTimeLeft);
    saveSessionNow(true);
    return { ...res, before };
  }, [settingsRef, saveSessionNow]);

  /** Put back exactly what `reconfigureRunning` returned in `before` (the Undo). */
  const restoreRunning = useCallback((before: { settings: QuizSettings; timeLeftPerQ: number[]; totalTimeLeft: number }) => {
    settingsRef.current = before.settings;
    timeLeftPerQRef.current = before.timeLeftPerQ;
    setTimeLeftPerQ(before.timeLeftPerQ);
    totalTimeLeftRef.current = before.totalTimeLeft;
    setTotalTimeLeft(before.totalTimeLeft);
    saveSessionNow(true);
    return before.settings;
  }, [settingsRef, saveSessionNow]);

  /** Marks a question as expired (locked). Moving on is handled by QuizScreen so it also works after a resume. */
  const handleTimeExpired = useCallback((idx: number) => {
    setForcedNext(prev => { if (prev[idx]) return prev; const n = [...prev]; n[idx] = true; return n; });
  }, []);

  return {
    // State
    quizData, currentIndex, userAnswers, flaggedQuestions, accumulatedTime,
    timeLeftPerQ, forcedNext, totalTimeLeft, isPaused, hasSavedSession,
    confidenceLevels, adaptiveDifficulty, sessionNonce,
    // Setters
    setQuizData, setCurrentIndex, setUserAnswers, setFlaggedQuestions,
    setAccumulatedTime, setTimeLeftPerQ, setForcedNext, setTotalTimeLeft,
    setIsPaused, setHasSavedSession, setConfidenceLevels, setAdaptiveDifficulty,
    // Refs
    quizDataRef, userAnswersRef, flaggedRef, accTimeRef, currentIdxRef,
    forcedNextRef, isPausedRef, totalTimeLeftRef, timeLeftPerQRef, timerRef,
    questionTimingsRef, questionStartAccRef, doFinishQuizRef,
    // Actions
    startQuiz, restartQuiz, handleResumeSession, resumeFromDraft, saveDraftNow, handleExitQuiz, handleToggleFlag, markFinished,
    handleTimeExpired, recordCurrentQuestionTime, buildResult, reconfigureRunning, restoreRunning,
    saveSessionToStorage, saveSessionNow, discardSession,
    SESSION_KEY,
    // Target folder
    targetFolderId, setTargetFolderId, targetFolderIdRef,
  };
}

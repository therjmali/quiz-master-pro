/**
 * Builds structured, privacy-redacted, byte-budgeted study context packs for
 * the In-App AI Tutor, Share-to-AI portal, Custom Quiz sharing, and Progress/Backup sharing.
 */
import type { QuizQuestion, QuizResult, ScoreResult } from '../../types/quiz';
import type { QuestionContext } from '../../components/AIChatbot';
import type { ProfileData } from '../../hooks/useProfileStore';
import { getHistory, getHistorySync } from '../../utils/historyStore';
import { computeSubjectRows } from '../../utils/subjectStats';
import { calculateStreak } from '../../utils/scoring';
import { computeRank } from '../../utils/rank';
import { getActiveMistakes, initMistakeStore, type MistakeEntry } from '../../utils/globalMistakes';
import { getBookmarkStore, initBookmarkStore, type BookmarkFolder } from '../../utils/bookmarkStore';
import { getUpcomingExams } from '../../utils/examDates';
import { decodeSet, isAnswerCorrect } from '../../question/answers';

function formatAnswerDisplay(q: Pick<QuizQuestion, 'kind'>, answer: string | null | undefined): string {
  if (!answer) return 'Skipped';
  if (q.kind === 'multiple') return decodeSet(answer).join(', ') || answer;
  return answer;
}
import { toQuestionText } from '../../question/serialize';
import { idbGet } from '../../utils/indexedDB';
import { buildBackupPayload, gatherAllLocalDataWithIDB } from '../../utils/backupUtils';
import type { FileNode } from '../../utils/fileTree';
import {
  CONTEXT_BUDGETS,
  formatLocalDate,
  type AiContextSettings,
  type ContextTier,
  type ShareFormat,
} from './portalLogic';
import {
  sanitizeText,
  stripSensitiveBackupFields,
  trimUtf8ToBudget,
  utf8ByteLength,
} from './redaction';

export interface ContextStatsSummary {
  quizCount: number;
  totalQuestions: number;
  accuracyPct: number;
  avgScorePct: number;
  streakDays: number;
  activeMistakes: number;
  bookmarkedQuestions: number;
  upcomingExams: number;
  studyMinutes: number;
  byteCount: number;
  truncated: boolean;
}

export interface StudyContextPack {
  tier: ContextTier;
  format: ShareFormat;
  content: string;
  stats: ContextStatsSummary;
  generatedAt: number;
}

export interface BuildStudyPackInput {
  settings: AiContextSettings;
  format?: ShareFormat;
  history?: QuizResult[];
  mistakes?: MistakeEntry[];
  bookmarkFolders?: BookmarkFolder[];
  exams?: ReturnType<typeof getUpcomingExams>;
  profile?: Partial<ProfileData> | null;
  questionContext?: QuestionContext | null;
  offlineNotesCount?: number;
  savedQuizTitles?: string[];
}

function readProfileSnapshot(): Partial<ProfileData> | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('rjquiz:profile') : null;
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readOfflineNotesSummary(): { count: number; titles: string[] } {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('qmp_offline_notes') : null;
    if (!raw) return { count: 0, titles: [] };
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        count: parsed.length,
        titles: parsed.slice(0, 8).map((x: any) => sanitizeText(x?.title || x?.subject || 'Note', 60)),
      };
    }
    if (parsed && typeof parsed === 'object') {
      const keys = Object.keys(parsed);
      return { count: keys.length, titles: keys.slice(0, 8).map(k => sanitizeText(k, 60)) };
    }
  } catch { /* ignore */ }
  return { count: 0, titles: [] };
}

function flattenSavedQuizFiles(nodes: FileNode[] | undefined, acc: string[] = []): string[] {
  if (!Array.isArray(nodes)) return acc;
  for (const n of nodes) {
    if (n.type === 'file' && n.name) {
      const count = Array.isArray(n.questions) ? ` (${n.questions.length} Qs)` : '';
      acc.push(`${sanitizeText(n.name, 55)}${count}`);
    }
    if (Array.isArray(n.children)) flattenSavedQuizFiles(n.children, acc);
    if (acc.length >= 25) break;
  }
  return acc;
}

function readSavedQuizTitlesSync(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('qmp_file_tree') : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return flattenSavedQuizFiles(Array.isArray(parsed) ? parsed : []);
  } catch {
    return [];
  }
}

function summarizeHistoryTotals(history: QuizResult[]) {
  const main = history.filter(r => r.attemptType !== 'practice');
  const pool = main.length > 0 ? main : history;
  const quizCount = pool.length;
  const totalQuestions = pool.reduce((s, r) => s + (r.totalQuestions || 0), 0);
  const correct = pool.reduce((s, r) => s + (r.correct || 0), 0);
  const wrong = pool.reduce((s, r) => s + (r.wrong || 0), 0);
  const avgScorePct = quizCount > 0
    ? Math.round(pool.reduce((s, r) => s + (r.percentage || 0), 0) / quizCount)
    : 0;
  const accuracyPct = (correct + wrong) > 0 ? Math.round((correct / (correct + wrong)) * 100) : 0;
  const studyMinutes = Math.round(history.reduce((s, r) => s + (r.timeTaken || 0), 0) / 60);
  const streakDays = calculateStreak(history.map(r => r.timestamp).filter(Boolean));
  return { quizCount, totalQuestions, correct, wrong, avgScorePct, accuracyPct, studyMinutes, streakDays };
}

/**
 * Pure synchronous builder suitable for deterministic unit tests and instant UI preview.
 */
export function buildStudyContextPackSync(input: BuildStudyPackInput): StudyContextPack {
  const { settings, format = 'markdown', questionContext } = input;
  const history = input.history ?? getHistorySync();
  const mistakes = input.mistakes ?? getActiveMistakes();
  const bookmarkFolders = input.bookmarkFolders ?? getBookmarkStore().folders;
  const exams = input.exams ?? getUpcomingExams(6);
  const profile = input.profile !== undefined ? input.profile : readProfileSnapshot();
  const notesMeta = input.offlineNotesCount !== undefined
    ? { count: input.offlineNotesCount, titles: [] as string[] }
    : readOfflineNotesSummary();
  const savedQuizTitles = input.savedQuizTitles ?? readSavedQuizTitlesSync();

  const totals = summarizeHistoryTotals(history);
  const rank = computeRank(totals.quizCount, totals.accuracyPct);
  const bookmarkedQuestions = bookmarkFolders.reduce((s, f) => s + (f.questions?.length || 0), 0);
  const subjectRows = computeSubjectRows(history);

  const limits = settings.tier === 'compact'
    ? { subjects: 8, recentQuizzes: 5, detailQuizzes: 1, detailQs: 8, mistakes: 6, bookmarks: 6 }
    : settings.tier === 'smart'
      ? { subjects: 16, recentQuizzes: 15, detailQuizzes: 3, detailQs: 18, mistakes: 15, bookmarks: 12 }
      : { subjects: 40, recentQuizzes: 40, detailQuizzes: 8, detailQs: 35, mistakes: 35, bookmarks: 30 };

  const budget = CONTEXT_BUDGETS[settings.tier];
  let content = '';

  if (format === 'json') {
    const payload = {
      app: 'RJ Quiz Master Pro',
      tier: settings.tier,
      generatedAt: formatLocalDate(),
      learner: {
        name: sanitizeText(profile?.displayName || 'Learner', 40),
        rank: rank.label,
        dailyGoalQuizzes: profile?.dailyGoal ?? 3,
        dailyQuestionGoal: profile?.dailyQuestionGoal ?? 30,
        weeklyGoalQuizzes: profile?.weeklyGoal ?? 15,
      },
      summary: totals,
      upcomingExams: settings.includeExams
        ? exams.map(ex => ({
            subject: sanitizeText(ex.subject, 60),
            date: sanitizeText(ex.date, 20),
            daysLeft: ex.daysLeft,
            targetScore: ex.targetScore,
          }))
        : [],
      subjects: settings.includeWeakAreas
        ? subjectRows.slice(0, limits.subjects).map(s => ({
            name: sanitizeText(s.name, 60),
            total: s.total,
            scorePct: s.scorePct,
            accuracy: s.accuracy,
            wrong: s.wrong,
            minutes: Math.round(s.seconds / 60),
          }))
        : [],
      recentAttempts: history.slice(0, limits.recentQuizzes).map(r => ({
        title: sanitizeText(r.quizTitle || r.subject || 'Quiz', 80),
        subject: sanitizeText(r.subject || '', 50),
        scorePct: r.percentage,
        accuracy: r.accuracy,
        correct: r.correct,
        wrong: r.wrong,
        skipped: r.skipped,
        date: formatLocalDate(r.timestamp),
        type: r.attemptType || 'main',
      })),
      activeMistakes: settings.includeMistakes
        ? mistakes.slice(0, limits.mistakes).map(m => ({
            subject: sanitizeText(m.subject || m.quizTitle || '', 50),
            question: sanitizeText(m.question, 220),
            picked: sanitizeText(m.userAnswer, 80),
            correct: sanitizeText(m.correctAnswer, 80),
            rationale: sanitizeText(m.rationale || '', 180),
          }))
        : [],
      savedQuizzes: savedQuizTitles.slice(0, 15),
      focusedQuestion: questionContext
        ? {
            question: sanitizeText(questionContext.question, 500),
            options: questionContext.options.map(o => sanitizeText(o, 160)),
            correctAnswer: sanitizeText(questionContext.correctAnswer, 160),
            userAnswer: sanitizeText(questionContext.userAnswer ?? 'Skipped', 160),
            rationale: sanitizeText(questionContext.rationale || '', 500),
            difficulty: questionContext.difficulty,
          }
        : undefined,
    };
    content = JSON.stringify(payload, null, 2);
  } else {
    const lines: string[] = [
      '# RJ Quiz Master Pro — Personal Study Context',
      `Generated: ${formatLocalDate()} · Mode: ${settings.tier.toUpperCase()}`,
      '',
      '## Learner Snapshot',
      `- Rank: ${rank.label}${rank.next ? ` (Next: ${rank.next.label} — ${rank.quizzesLeft} quizzes / ${rank.accuracyLeft}% accuracy left)` : ' (Top Rank)'}`,
      `- Quizzes completed: ${totals.quizCount} (${totals.totalQuestions} questions answered · ${totals.studyMinutes}m study time)`,
      `- Average score: ${totals.avgScorePct}% · Accuracy: ${totals.accuracyPct}% · Streak: ${totals.streakDays}d`,
      `- Targets: ${profile?.dailyQuestionGoal ?? 30} Qs/day · ${profile?.dailyGoal ?? 3} quizzes/day · ${profile?.weeklyGoal ?? 15} quizzes/week`,
    ];

    if (questionContext) {
      lines.push(
        '',
        '## Focused Review Question',
        `- Prompt: ${sanitizeText(questionContext.question, 600)}`,
        ...questionContext.options.map((o, idx) => `  - (${String.fromCharCode(65 + idx)}) ${sanitizeText(o, 220)}`),
        `- Student picked: ${sanitizeText(questionContext.userAnswer ?? 'Skipped', 200)}`,
        `- Correct answer: ${sanitizeText(questionContext.correctAnswer, 200)}`,
      );
      if (questionContext.rationale) {
        lines.push(`- Rationale: ${sanitizeText(questionContext.rationale, 600)}`);
      }
    }

    if (settings.includeExams && exams.length > 0) {
      lines.push('', '## Upcoming Exams');
      exams.forEach(ex => {
        const target = ex.targetScore ? ` · Target ${ex.targetScore}%` : '';
        lines.push(`- ${sanitizeText(ex.subject, 60)}: ${ex.daysLeft} days left (${sanitizeText(ex.date, 20)})${target}`);
      });
    }

    if (settings.includeWeakAreas && subjectRows.length > 0) {
      const weakFirst = [...subjectRows].sort((a, b) => a.scorePct - b.scorePct);
      lines.push('', '## Subject Mastery (Weakest First)');
      weakFirst.slice(0, limits.subjects).forEach(s => {
        lines.push(
          `- ${sanitizeText(s.name, 55)}: Score ${s.scorePct}% · Accuracy ${s.accuracy}% · ${s.correct}✓ / ${s.wrong}✗ / ${s.skipped} skipped (${s.total} Qs)`,
        );
      });
    }

    if (history.length > 0) {
      lines.push('', '## Recent Quiz History');
      history.slice(0, limits.recentQuizzes).forEach(r => {
        const tag = r.attemptType === 'practice' ? ' [Practice]' : '';
        const title = sanitizeText(r.quizTitle || r.subject || 'Untitled Quiz', 70);
        const subj = r.subject ? ` (${sanitizeText(r.subject, 40)})` : '';
        lines.push(
          `- ${formatLocalDate(r.timestamp)} · ${title}${subj}${tag}: ${r.percentage}% (${r.correct}/${r.totalQuestions}, acc ${r.accuracy}%)`,
        );
      });
    }

    if (settings.includeQuestionHistory) {
      const hydratedAttempts = history
        .filter(r => Array.isArray(r.quizData) && r.quizData.length > 0)
        .slice(0, limits.detailQuizzes);
      if (hydratedAttempts.length > 0) {
        lines.push('', '## Recent Question-Level Review');
        hydratedAttempts.forEach(r => {
          lines.push(`### ${sanitizeText(r.quizTitle || r.subject || 'Quiz', 70)} (${r.percentage}%)`);
          const qs = r.quizData.slice(0, limits.detailQs);
          qs.forEach((q, idx) => {
            const ua = r.userAnswers?.[idx] ?? null;
            const status = ua === null ? 'SKIPPED' : isAnswerCorrect(q, ua) ? 'OK' : 'WRONG';
            const fixedTag = q.fix ? ' [Corrected]' : '';
            lines.push(
              `- Q${idx + 1} [${status}${fixedTag}]: ${sanitizeText(q.question, 160)} | Picked: ${sanitizeText(ua ? formatAnswerDisplay(q, ua) : 'Skipped', 80)} | Key: ${sanitizeText(formatAnswerDisplay(q, q.correctAnswer), 80)}`,
            );
            if (status === 'WRONG' && q.rationale) {
              lines.push(`  Note: ${sanitizeText(q.rationale, 180)}`);
            }
          });
        });
      }
    }

    if (settings.includeMistakes && mistakes.length > 0) {
      lines.push('', `## Active Mistake Bank (${mistakes.length} unresolved)`);
      mistakes.slice(0, limits.mistakes).forEach((m, i) => {
        const ctx = m.subject || m.quizTitle ? `[${sanitizeText(m.subject || m.quizTitle, 40)}] ` : '';
        lines.push(
          `- ${i + 1}. ${ctx}${sanitizeText(m.question, 160)} (Wrong: "${sanitizeText(m.userAnswer, 65)}" → Correct: "${sanitizeText(m.correctAnswer, 65)}")`,
        );
      });
    }

    if (settings.includeBookmarks && bookmarkedQuestions > 0) {
      lines.push('', `## Bookmarked Questions (${bookmarkedQuestions} across ${bookmarkFolders.length} folders)`);
      let shown = 0;
      for (const f of bookmarkFolders) {
        if (shown >= limits.bookmarks) break;
        const folderLabel = sanitizeText(f.name || f.subject || 'Saved', 50);
        for (const bq of f.questions || []) {
          if (shown >= limits.bookmarks) break;
          lines.push(`- [${folderLabel}] ${sanitizeText(bq.question, 150)} → ${sanitizeText(bq.correctAnswer, 70)}`);
          shown++;
        }
      }
    }

    if (settings.includeNotes && (savedQuizTitles.length > 0 || notesMeta.count > 0)) {
      lines.push('', '## Library & Study Notes');
      if (savedQuizTitles.length > 0) {
        lines.push(`- Saved quizzes: ${savedQuizTitles.slice(0, 12).join(', ')}`);
      }
      if (notesMeta.count > 0) {
        lines.push(`- Offline revision notes saved: ${notesMeta.count}${notesMeta.titles.length ? ` (${notesMeta.titles.join(', ')})` : ''}`);
      }
    }

    content = lines.join('\n');
  }

  const rawBytes = utf8ByteLength(content);
  const trimmed = trimUtf8ToBudget(content, budget);
  const byteCount = utf8ByteLength(trimmed);

  return {
    tier: settings.tier,
    format,
    content: trimmed,
    stats: {
      quizCount: totals.quizCount,
      totalQuestions: totals.totalQuestions,
      accuracyPct: totals.accuracyPct,
      avgScorePct: totals.avgScorePct,
      streakDays: totals.streakDays,
      activeMistakes: mistakes.length,
      bookmarkedQuestions,
      upcomingExams: exams.length,
      studyMinutes: totals.studyMinutes,
      byteCount,
      truncated: rawBytes > budget,
    },
    generatedAt: Date.now(),
  };
}

/**
 * Full async builder that ensures IDB history, mistakes, bookmarks, and recent
 * quiz questions are hydrated before assembling the StudyContextPack.
 */
export async function buildStudyContextPack(input: BuildStudyPackInput): Promise<StudyContextPack> {
  let history = input.history;
  if (!history) {
    try {
      history = await getHistory();
    } catch {
      history = getHistorySync();
    }
  }
  const detailCount = input.settings.tier === 'full' ? 8 : input.settings.tier === 'smart' ? 3 : 1;
  if (history.length > 0 && input.settings.includeQuestionHistory) {
    try {
      const { loadFullResults } = await import('../../utils/reports/loadFull');
      const { results: hydrated } = await loadFullResults(history.slice(0, detailCount));
      const map = new Map(hydrated.map(r => [r.id || String(r.timestamp), r]));
      history = history.map(r => map.get(r.id || String(r.timestamp)) ?? r);
    } catch { /* fallback cleanly to already loaded history */ }
  }

  let mistakes = input.mistakes;
  if (!mistakes) {
    try {
      const store = await initMistakeStore();
      mistakes = getActiveMistakes(store);
    } catch {
      mistakes = getActiveMistakes();
    }
  }

  let bookmarkFolders = input.bookmarkFolders;
  if (!bookmarkFolders) {
    try {
      const store = await initBookmarkStore();
      bookmarkFolders = store.folders;
    } catch {
      bookmarkFolders = getBookmarkStore().folders;
    }
  }

  return buildStudyContextPackSync({
    ...input,
    history,
    mistakes,
    bookmarkFolders,
  });
}

export interface CustomQuizShareInput {
  title: string;
  subject?: string;
  questions: QuizQuestion[];
  userAnswers?: (string | null)[];
  scoreResult?: Partial<ScoreResult> | null;
  notes?: string;
  includeAnswers: boolean;
  mistakesOnly?: boolean;
  format?: ShareFormat;
  sourceLabel?: string;
}

/**
 * Formats any custom quiz (from Setup preview, Library Saved Quiz, or Results Dashboard)
 * cleanly for sharing to Claude, Gemini, or any external AI app.
 */
export function buildCustomQuizSharePack(input: CustomQuizShareInput): { content: string; questionCount: number } {
  const {
    title,
    subject,
    questions,
    userAnswers,
    scoreResult,
    notes,
    includeAnswers,
    mistakesOnly = false,
    format = 'markdown',
    sourceLabel = 'Custom Quiz',
  } = input;

  const entries = questions.map((q, idx) => ({ q, ua: userAnswers?.[idx] ?? null, index: idx }));
  const filtered = mistakesOnly && userAnswers
    ? entries.filter(e => e.ua === null || !isAnswerCorrect(e.q, e.ua))
    : entries;
  const activeEntries = filtered.length > 0 ? filtered : entries;

  if (format === 'json') {
    const jsonPayload = {
      type: 'rj-quiz-master-custom-quiz',
      source: sanitizeText(sourceLabel, 40),
      title: sanitizeText(title || 'Custom Quiz', 100),
      subject: sanitizeText(subject || '', 60) || undefined,
      includeAnswers,
      scoreSummary: includeAnswers && scoreResult ? scoreResult : undefined,
      notes: notes ? sanitizeText(notes, 1000) : undefined,
      questions: activeEntries.map(({ q, ua, index }) => ({
        number: index + 1,
        question: sanitizeText(q.question, 1000),
        kind: q.kind || 'single',
        difficulty: q.difficulty,
        options: q.options.map(o => sanitizeText(o, 400)),
        ...(includeAnswers
          ? {
              correctAnswer: sanitizeText(q.correctAnswer, 400),
              userAnswer: userAnswers ? sanitizeText(ua ?? 'Skipped', 400) : undefined,
              rationale: q.rationale ? sanitizeText(q.rationale, 1000) : undefined,
            }
          : {}),
      })),
    };
    const serialized = trimUtf8ToBudget(JSON.stringify(jsonPayload, null, 2), CONTEXT_BUDGETS.full);
    return { content: serialized, questionCount: activeEntries.length };
  }

  const lines: string[] = [
    `# ${sanitizeText(title || 'Custom Quiz', 100)}`,
    `Source: ${sanitizeText(sourceLabel, 40)}${subject ? ` · Subject: ${sanitizeText(subject, 60)}` : ''} · Questions: ${activeEntries.length}${mistakesOnly ? ' (Mistakes & Skipped Focus)' : ''}`,
  ];

  if (includeAnswers && scoreResult && typeof scoreResult.percentage === 'number') {
    lines.push(
      `Score: ${scoreResult.percentage}% · Accuracy: ${scoreResult.accuracy ?? scoreResult.percentage}% · Correct: ${scoreResult.correct ?? 0} · Wrong: ${scoreResult.wrong ?? 0} · Skipped: ${scoreResult.skipped ?? 0}`,
    );
  }
  if (notes?.trim()) {
    lines.push('', '## Quiz Notes', sanitizeText(notes, 1000));
  }

  lines.push('');
  if (includeAnswers) {
    // Reuse canonical serializer so special question kinds (assertion-reason, match, case, multiple) stay faithful
    lines.push(sanitizeText(toQuestionText(activeEntries.map(e => e.q))));
    if (userAnswers) {
      lines.push('', '## Learner Attempt Summary');
      activeEntries.forEach(({ q, ua, index }) => {
        const status = ua === null ? 'SKIPPED' : isAnswerCorrect(q, ua) ? 'CORRECT' : 'WRONG';
        lines.push(
          `- Q${index + 1} [${status}]: Picked "${sanitizeText(ua ? formatAnswerDisplay(q, ua) : 'Skipped', 120)}" · Key "${sanitizeText(formatAnswerDisplay(q, q.correctAnswer), 120)}"`,
        );
      });
    }
  } else {
    activeEntries.forEach(({ q, index }) => {
      lines.push(`Q${index + 1}. ${sanitizeText(q.question, 1000)}`);
      q.options.forEach((opt, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        lines.push(`(${letter}) ${sanitizeText(opt, 400)}`);
      });
      lines.push('');
    });
  }

  const output = trimUtf8ToBudget(lines.join('\n'), CONTEXT_BUDGETS.full);
  return { content: output, questionCount: activeEntries.length };
}

/**
 * Builds an AI-safe Progress & Backup share payload (either rich Markdown digest
 * or sanitized Backup JSON with credentials & media blobs stripped).
 */
export async function buildProgressBackupSharePack(opts: {
  format: ShareFormat;
  history?: QuizResult[];
}): Promise<{ content: string; quizCount: number }> {
  let history = opts.history;
  if (!history) {
    try { history = await getHistory(); } catch { history = getHistorySync(); }
  }

  if (opts.format === 'markdown') {
    const pack = await buildStudyContextPack({
      settings: {
        tier: 'full',
        includeWeakAreas: true,
        includeMistakes: true,
        includeBookmarks: true,
        includeExams: true,
        includeNotes: true,
        includeQuestionHistory: true,
      },
      format: 'markdown',
      history,
    });
    return { content: pack.content, quizCount: history.length };
  }

  // Hydrate full records from local data + build sanitized backup payload
  const localData = await gatherAllLocalDataWithIDB(idbGet);
  const rawPayload = buildBackupPayload({
    cloudRecords: history,
    localData,
    userEmail: 'redacted',
    userName: 'Learner',
  });
  // Keep recent 40 full quizData arrays and strip oversized visual blocks from older records so AI context stays fast
  const sanitized = stripSensitiveBackupFields(rawPayload);
  const qh = sanitized.quizHistory as { records?: Record<string, unknown>[] } | undefined;
  if (qh && Array.isArray(qh.records)) {
    qh.records = qh.records.map((rec, idx) => {
      if (idx < 25) return rec;
      const copy = { ...rec };
      delete copy.quizData;
      delete copy.userAnswers;
      return copy;
    });
  }
  const serialized = trimUtf8ToBudget(JSON.stringify(sanitized, null, 2), CONTEXT_BUDGETS.full);
  return { content: serialized, quizCount: history.length };
}

/**
 * Cross-platform AI handoff & Question-to-AI helpers:
 * - Native Android FileProvider ACTION_SEND to Claude / Gemini / System chooser
 * - Web Share API (with files) + Save Blob & Clipboard fallback (via platform/clipboard.ts)
 * - Canonical `openQuestionInAiChat` helper matching RJ Tracker's clean separation:
 *   full Q + Options + Answer + Rationale on clipboard / tutor context,
 *   Question + Options ONLY inside the visible composer!
 */
import type { QuizQuestion } from '../../types/quiz';
import type { QuestionContext } from '../../components/AIChatbot';
import { writeClipboardText } from '../clipboard';
import { saveBlobFile } from '../files';
import { isAnswerCorrect } from '../../question/answers';
import type { ShareTarget } from './portalLogic';
import { sanitizeText } from './redaction';

interface NativeAiBridge {
  aiPortalIsAppInstalled?: (target: 'claude' | 'gemini') => boolean;
  aiPortalOpenOfficialApp?: (target: 'claude' | 'gemini') => boolean;
  aiPortalShareToApp?: (
    target: ShareTarget,
    fileName: string,
    mime: string,
    content: string,
    starterPrompt: string,
  ) => string;
}

function getBridge(): NativeAiBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { QmNative?: NativeAiBridge; RJNative?: NativeAiBridge };
  return w.QmNative ?? w.RJNative ?? null;
}

export function isOfficialAppInstalled(target: 'claude' | 'gemini'): boolean {
  try {
    return !!getBridge()?.aiPortalIsAppInstalled?.(target);
  } catch {
    return false;
  }
}

export function openOfficialApp(target: 'claude' | 'gemini'): boolean {
  try {
    return !!getBridge()?.aiPortalOpenOfficialApp?.(target);
  } catch {
    return false;
  }
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    await writeClipboardText(text);
    return true;
  } catch {
    return false;
  }
}

export interface ShareToAiParams {
  target: ShareTarget;
  title: string;
  content: string;
  starterPrompt: string;
  fileName: string;
  mimeType: string;
}

export interface ShareToAiResult {
  ok: boolean;
  method: 'native' | 'webshare' | 'download-copy' | 'cancelled';
  fallbackUsed?: boolean;
  copiedPrompt?: boolean;
  error?: string;
}

export async function shareContextToAi(params: ShareToAiParams): Promise<ShareToAiResult> {
  const cleanContent = sanitizeText(params.content);
  const cleanPrompt = sanitizeText(params.starterPrompt);

  // Also place starter prompt on clipboard as a helpful convenience when external apps accept file-only URI
  const copiedPrompt = await copyTextSafely(cleanPrompt);

  const bridge = getBridge();
  if (bridge?.aiPortalShareToApp) {
    try {
      const raw = bridge.aiPortalShareToApp(
        params.target,
        params.fileName,
        params.mimeType,
        cleanContent,
        cleanPrompt,
      );
      const res = JSON.parse(raw || '{}') as { ok?: boolean; target?: string; error?: string };
      if (res.ok) {
        return {
          ok: true,
          method: 'native',
          fallbackUsed: res.target === 'chooser',
          copiedPrompt,
        };
      }
      return {
        ok: false,
        method: 'native',
        copiedPrompt,
        error: res.error || 'Could not launch share sheet on Android.',
      };
    } catch (e) {
      return {
        ok: false,
        method: 'native',
        copiedPrompt,
        error: e instanceof Error ? e.message : 'Native AI share failed',
      };
    }
  }

  // Browser / PWA: try Web Share API with attached File
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    try {
      const file = new File([cleanContent], params.fileName, { type: params.mimeType });
      const canFiles = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
      if (canFiles) {
        await navigator.share({
          title: params.title,
          text: cleanPrompt,
          files: [file],
        });
        return { ok: true, method: 'webshare', copiedPrompt };
      }
      await navigator.share({
        title: params.title,
        text: `${cleanPrompt}\n\n---\n${cleanContent}`,
      });
      return { ok: true, method: 'webshare', copiedPrompt };
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') {
        return { ok: false, method: 'cancelled', copiedPrompt };
      }
      // Fall through cleanly to file download + clipboard copy
    }
  }

  try {
    const blob = new Blob([cleanContent], { type: params.mimeType });
    await saveBlobFile(params.fileName, blob);
    return { ok: true, method: 'download-copy', copiedPrompt };
  } catch (e) {
    return {
      ok: false,
      method: 'download-copy',
      copiedPrompt,
      error: e instanceof Error ? e.message : 'Could not export study file',
    };
  }
}

export interface QuestionToAiMeta {
  userAnswer: string | null;
  subject?: string;
  quizTitle?: string;
  questionNumber?: number;
}

export interface QuestionAiDraft {
  questionContext: QuestionContext;
  /** Question + options only (no answer/rationale leaked in composer) */
  composerDraft: string;
  /** Full Q + options + corrected answer + rationale for clipboard */
  clipboardText: string;
}

export interface QuestionDraftSource {
  question: string;
  options: string[];
  correctAnswer: string;
  rationale?: string;
  difficulty?: string;
  questionType?: string;
  kind?: QuizQuestion['kind'];
}

/**
 * Formats a reviewed question cleanly:
 * - Clipboard receives full Question + Options + Answer + Rationale (safe to paste into any AI)
 * - Composer draft receives Question + Options only so the tutor reasons with the learner first!
 */
export function buildQuestionAiDraft(
  q: QuestionDraftSource,
  meta: QuestionToAiMeta,
): QuestionAiDraft {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const cleanQ = sanitizeText(q.question);
  const cleanOptions = (q.options || []).map(o => sanitizeText(o));
  const optsBlock = cleanOptions.map((o, i) => `(${letters[i] ?? i + 1}) ${o}`).join('\n');

  const composerParts = [cleanQ];
  if (optsBlock) composerParts.push(optsBlock);
  composerParts.push('Explain how to solve this question step by step.');
  const composerDraft = composerParts.join('\n\n');

  const statusTag = meta.userAnswer == null
    ? 'Skipped'
    : isAnswerCorrect(q as QuizQuestion, meta.userAnswer)
      ? 'Correct'
      : `Wrong (Picked: ${sanitizeText(meta.userAnswer)})`;

  const clipParts = [
    meta.quizTitle ? `Quiz: ${sanitizeText(meta.quizTitle)}${meta.subject ? ` (${sanitizeText(meta.subject)})` : ''}` : '',
    cleanQ,
    optsBlock,
    `Correct Answer: ${sanitizeText(q.correctAnswer)}`,
    `Your Attempt: ${statusTag}`,
    q.rationale ? `Rationale: ${sanitizeText(q.rationale)}` : '',
  ].filter(Boolean);

  const questionContext: QuestionContext = {
    question: cleanQ,
    options: cleanOptions,
    correctAnswer: sanitizeText(q.correctAnswer),
    userAnswer: meta.userAnswer ? sanitizeText(meta.userAnswer) : null,
    rationale: q.rationale ? sanitizeText(q.rationale) : undefined,
    difficulty: q.difficulty,
    questionType: q.questionType || q.kind,
  };

  return {
    questionContext,
    composerDraft,
    clipboardText: clipParts.join('\n\n'),
  };
}

export async function openQuestionInAiChat(
  q: QuestionDraftSource,
  meta: QuestionToAiMeta,
  openFn?: (ctx: QuestionContext) => void,
): Promise<QuestionAiDraft> {
  const draft = buildQuestionAiDraft(q, meta);
  // Copy full Q+A+rationale in background so user can paste into external AI if needed
  void copyTextSafely(draft.clipboardText);
  openFn?.(draft.questionContext);
  return draft;
}

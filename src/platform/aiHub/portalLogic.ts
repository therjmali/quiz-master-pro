/**
 * Pure configuration, metadata, starter prompts, and helper utilities
 * for the unified AI Tutor & Share-to-AI Portal.
 */

export type ShareTarget = 'claude' | 'gemini' | 'system';
export type ContextTier = 'compact' | 'smart' | 'full';
export type ShareFormat = 'markdown' | 'json';
export type PromptScope = 'overview' | 'question' | 'custom_quiz' | 'backup';

export interface AiContextSettings {
  tier: ContextTier;
  includeWeakAreas: boolean;
  includeMistakes: boolean;
  includeBookmarks: boolean;
  includeExams: boolean;
  includeNotes: boolean;
  includeQuestionHistory: boolean;
}

export const DEFAULT_CONTEXT_SETTINGS: AiContextSettings = {
  tier: 'smart',
  includeWeakAreas: true,
  includeMistakes: true,
  includeBookmarks: true,
  includeExams: true,
  includeNotes: true,
  includeQuestionHistory: true,
};

export const CONTEXT_BUDGETS: Record<ContextTier, number> = {
  compact: 15_000,
  smart: 60_000,
  full: 1_500_000,
};

export const OFFICIAL_PACKAGES: Record<'claude' | 'gemini', string> = {
  claude: 'com.anthropic.claude',
  gemini: 'com.google.android.apps.bard',
};

export interface ShareTargetInfo {
  id: ShareTarget;
  label: string;
  shortLabel: string;
  subtitle: string;
  packageName?: string;
}

export const SHARE_TARGETS: readonly ShareTargetInfo[] = [
  {
    id: 'claude',
    label: 'Claude App',
    shortLabel: 'Claude',
    subtitle: 'Send context + prompt to Claude',
    packageName: OFFICIAL_PACKAGES.claude,
  },
  {
    id: 'gemini',
    label: 'Gemini App',
    shortLabel: 'Gemini',
    subtitle: 'Send context + prompt to Gemini',
    packageName: OFFICIAL_PACKAGES.gemini,
  },
  {
    id: 'system',
    label: 'Any AI / Share Sheet',
    shortLabel: 'Any App',
    subtitle: 'ChatGPT, Perplexity, Drive, Files…',
  },
];

export interface QuickPrompt {
  id: string;
  label: string;
  scope: PromptScope;
  prompt: string;
}

export const QUICK_PROMPTS: readonly QuickPrompt[] = [
  // Overview / Study Dashboard
  {
    id: 'weak-drill',
    label: 'Weak areas & next drill',
    scope: 'overview',
    prompt: 'Analyze my attached study context. Identify my top 3 weakest subjects/patterns and give me a focused drill plan for today.',
  },
  {
    id: 'revision-plan',
    label: '7-day revision plan',
    scope: 'overview',
    prompt: 'Using my quiz history, exam dates, and mistake bank in the attached data, build a realistic 7-day prioritized revision timetable.',
  },
  {
    id: 'mistake-patterns',
    label: 'Mistake pattern audit',
    scope: 'overview',
    prompt: 'Audit my active mistakes and recent wrong answers. Categorize why I am losing marks (conceptual gap, negative marking, rushing, misreading) and how to fix each.',
  },
  {
    id: 'exam-readiness',
    label: 'Exam readiness check',
    scope: 'overview',
    prompt: 'Evaluate my exam readiness honestly against my upcoming exam dates and target scores. Highlight high-ROI topics first.',
  },
  // Question-specific
  {
    id: 'q-explain',
    label: 'Explain step-by-step',
    scope: 'question',
    prompt: 'Explain the attached question step-by-step, clearly showing the underlying concept and why the correct option wins.',
  },
  {
    id: 'q-trap',
    label: 'Why distractors are wrong',
    scope: 'question',
    prompt: 'Compare each option in the attached question, explain why each distractor is wrong, and highlight the exam trap to watch for.',
  },
  {
    id: 'q-memory',
    label: 'Memory hook + 2 MCQs',
    scope: 'question',
    prompt: 'Give me a crisp high-yield memory aid for the attached question, then quiz me with 2 similar exam-style follow-up MCQs.',
  },
  // Custom Quiz
  {
    id: 'cq-review',
    label: 'Review quiz & explanations',
    scope: 'custom_quiz',
    prompt: 'Review the attached custom quiz. Summarize key concepts tested, clarify tricky questions, and flag any subtle edge cases.',
  },
  {
    id: 'cq-solve',
    label: 'Solve & explain each',
    scope: 'custom_quiz',
    prompt: 'Work through the attached custom quiz questions one by one, giving concise step-by-step reasoning and high-yield takeaways.',
  },
  {
    id: 'cq-variant',
    label: 'Create 10 similar MCQs',
    scope: 'custom_quiz',
    prompt: 'Based on the style, difficulty, and topics in the attached custom quiz, write 10 fresh high-yield practice MCQs with rationales.',
  },
  // Backup & Full Progress
  {
    id: 'bk-audit',
    label: 'Full backup & trajectory audit',
    scope: 'backup',
    prompt: 'Analyze my full study progress & backup snapshot. Summarize long-term trends, net score trajectory, strong subjects, chronic blind spots, and a 2-week mastery roadmap.',
  },
  {
    id: 'bk-schedule',
    label: 'Long-term spaced schedule',
    scope: 'backup',
    prompt: 'From my full progress data, active mistake bank, and bookmarks, design an actionable spaced-repetition schedule.',
  },
];

export function getPromptsForScope(scope: PromptScope): QuickPrompt[] {
  const scoped = QUICK_PROMPTS.filter(p => p.scope === scope);
  return scoped.length ? scoped : QUICK_PROMPTS.filter(p => p.scope === 'overview');
}

export function getStarterPrompt(scope: PromptScope, customTitle?: string): string {
  const first = getPromptsForScope(scope)[0];
  if (!customTitle) return first.prompt;
  if (scope === 'custom_quiz') {
    return `${first.prompt}\n(Attached custom quiz: "${customTitle}")`;
  }
  return first.prompt;
}

export function normalizeContextSettings(raw: Partial<AiContextSettings> | null | undefined): AiContextSettings {
  const tier: ContextTier =
    raw?.tier === 'compact' || raw?.tier === 'smart' || raw?.tier === 'full'
      ? raw.tier
      : DEFAULT_CONTEXT_SETTINGS.tier;
  return {
    tier,
    includeWeakAreas: raw?.includeWeakAreas ?? DEFAULT_CONTEXT_SETTINGS.includeWeakAreas,
    includeMistakes: raw?.includeMistakes ?? DEFAULT_CONTEXT_SETTINGS.includeMistakes,
    includeBookmarks: raw?.includeBookmarks ?? DEFAULT_CONTEXT_SETTINGS.includeBookmarks,
    includeExams: raw?.includeExams ?? DEFAULT_CONTEXT_SETTINGS.includeExams,
    includeNotes: raw?.includeNotes ?? DEFAULT_CONTEXT_SETTINGS.includeNotes,
    includeQuestionHistory: raw?.includeQuestionHistory ?? DEFAULT_CONTEXT_SETTINGS.includeQuestionHistory,
  };
}

export function formatLocalDate(ms: number | Date = Date.now()): string {
  const d = ms instanceof Date ? ms : new Date(ms);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function slugifyFilename(input: string, fallback = 'study-context'): string {
  const clean = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  return clean || fallback;
}

export function buildContextFileName(
  prefix: string,
  detail: string,
  ext: 'md' | 'json',
  date = formatLocalDate(),
): string {
  const p = slugifyFilename(prefix, 'rj-quiz');
  const d = slugifyFilename(detail, 'context');
  return `${p}-${d}-${date}.${ext}`;
}

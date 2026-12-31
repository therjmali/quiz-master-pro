export type Screen = 'dashboard' | 'practice-dashboard' | 'setup' | 'quiz' | 'summary' | 'results' | 'profile' | 'settings' | 'library' | 'stats' | 'report-preview' | 'flashcards';

// ─── AI Source ────────────────────────────────────────────────────────────────
export type AIMode = 'off' | 'local' | 'cloud';

/** Controls which AI backend powers quiz gen & report helpers */
export interface AIPrefs {
  /** Q.H — Quiz Helper: which AI generates quizzes */
  quizHelper: AIMode;
  /** R.H — Report Helper: which AI generates rationale/explanations */
  reportHelper: AIMode;
  /** Prompt focus when generating / copying MCQ prompts */
  promptMode?: 'both' | 'text' | 'visual';
}

export const DEFAULT_AI_PREFS: AIPrefs = {
  quizHelper: 'local',
  reportHelper: 'local',
};

// ─── Rationale Visibility ─────────────────────────────────────────────────────
/** Controls what rationale panels are visible in every review / report section */
export interface RationalePrefs {
  /** Show 📖 Book Rationale — extracted from source text or embedded in quiz data */
  showBook: boolean;
  /** Show 💡 AI Rationale — generated on-demand by Gemini / Claude */
  showAi: boolean;
}

export const DEFAULT_RATIONALE_PREFS: RationalePrefs = {
  showBook: true,
  showAi: true,
};

/** The app has exactly two display modes. */
export type ThemeMode = 'light' | 'dark';
export type AppTheme = ThemeMode;

/**
 * Report ordering modes — fully independent from live-quiz shuffle.
 *   original = questions & options exactly as pasted (matches physical book)
 *   attempt  = questions & options as presented during the quiz attempt
 */
export type ReportOrder = 'original' | 'attempt';

/**
 * What kind of question this is. A missing kind means a classic single-answer MCQ, so every quiz made before
 * the question engine keeps working untouched. Every kind keeps `question`, `options` and `correctAnswer`
 * (a multiple-answer question stores its answers as one canonical string, see src/question/answers.ts), so
 * reports, bookmarks, history, backups and sync need no special handling.
 */
export type QuestionKind =
  | 'single' | 'multiple' | 'true_false' | 'assertion_reason' | 'statement' | 'match' | 'sequence'
  | 'case' | 'image' | 'fill_blank' | 'negative' | 'numerical' | 'clinical' | 'matrix' | 'emq';

/** The question text split into its parts, only so a nicer layout can be drawn. `raw` is the text it was built from. */
export interface QuestionParts {
  raw: string;
  /** free text lines (the question itself) */
  lead: string[];
  assertion?: string;
  reason?: string;
  statements?: string[];
  columnA?: string[];
  columnB?: string[];
  /** numbered items to put in order */
  items?: string[];
}

export interface MatrixSpec {
  rows: string[];
  cols: string[];
  correctCells: Record<string, string[]>;
}

export interface NumericSpec {
  value: number;
  tolerance: number;
  unit?: string;
}

export interface BookImagePlaceholder {
  id: string;
  index: number;
  page?: string;
  description: string;
  raw: string;
}

export type VisualContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; src: string; alt?: string; assetId?: string }
  | { type: 'svg'; svg: string; assetId?: string }
  | { type: 'html'; html: string; assetId?: string; interactive?: boolean; strippedDangerous?: boolean }
  | { type: 'placeholder'; placeholder: BookImagePlaceholder };

export interface QuizQuestion {
  question: string;
  options: string[];
  correctAnswer: string;
  /** Alternative accepted answers: picking ANY ONE of them is correct (set by a dispute that accepts more than one key). */
  correctAnswers?: string[];
  /** Question engine: the kind of question (absent = single-answer MCQ). */
  kind?: QuestionKind;
  /** Question engine: for `multiple`, ALL of these options must be picked; `correctAnswer` is their canonical join. */
  correctSet?: string[];
  /** Question engine: the question text split into parts for the premium layouts (ignored when `raw` no longer matches `question`). */
  parts?: QuestionParts;
  /** Question engine: shared case scenario / extended-matching theme shown above the question. */
  passage?: string;
  /** Question engine: questions with the same caseId share one passage. */
  caseId?: string;
  caseTitle?: string;
  /** Question engine: an `Image - [IMAGE_001]` placeholder that has no picture attached yet. */
  imageRef?: string;
  /** Universal Visual Engine: rich blocks in question stem (absent on classic plain-text questions). */
  promptBlocks?: VisualContentBlock[];
  /** Universal Visual Engine: rich blocks parallel to `options` (absent when all options are plain text). */
  optionBlocks?: VisualContentBlock[][];
  /** Universal Visual Engine: rich blocks in rationale (absent when rationale is plain text). */
  rationaleBlocks?: VisualContentBlock[];
  /** Universal Visual Engine: rich blocks in case/EMQ passage. */
  passageBlocks?: VisualContentBlock[];
  /** Universal Visual Engine: canonical option identifiers (`a`, `b`, ...) for visual/mixed options. */
  optionIds?: string[];
  /** Universal Visual Engine: stable `asset_*` IDs referenced by this question for sync/backup prefetch. */
  assets?: string[];
  /** Universal Visual Engine: unresolved `[IMG_NEEDED: ...]` textbook placeholders attached to this question. */
  pendingPlaceholders?: BookImagePlaceholder[];
  /** Unified v2 Engine: explicit Matrix grid specification when options (a)-(d) are omitted. */
  matrixSpec?: MatrixSpec;
  /** Unified v2 Engine: direct numeric input target + tolerance + unit when options (a)-(d) are omitted. */
  numericSpec?: NumericSpec;
  /** Unified v2 Engine: true when the student answers via interactive matcher / sequence / matrix / numeric input rather than (a)-(d) options. */
  directAnswerMode?: boolean;
  difficulty: 'easy' | 'medium' | 'hard';
  rationale?: string;
  /** Rationale as an array of trimmed, cleaned bullet strings (set by the parser). */
  rationaleBullets?: string[];
  /** Question type extracted from Q.[Type] bracket notation (e.g. "Pharmacology") */
  questionType?: string;
  shuffledOpts?: string[];
  imageUrl?: string;
  /**
   * Zero-based index of this question in the ORIGINAL (pre-shuffle) array.
   * Stamped by startQuiz() before any shuffling so reports can always restore
   * original order regardless of how the live quiz was ordered.
   */
  originalIndex?: number;
  /**
   * Set when the question was corrected after the quiz (answer key changed, text or options edited).
   * `original` is the question as it was, so the correction can be undone and shown as "Corrected".
   */
  fix?: {
    at: number;
    by: 'user' | 'ai';
    original: { question: string; options: string[]; correctAnswer: string; correctAnswers?: string[]; rationale?: string; difficulty: 'easy' | 'medium' | 'hard' };
  };
}

export interface QuizSettings {
  difficulty: 'all' | 'easy' | 'medium' | 'hard';
  mode: 'submit' | 'live';
  /** Timer mode — replaces old `timerEnabled` boolean */
  timerMode: 'off' | 'per-question' | 'total';
  timerEnabled: boolean; // kept for backward-compat; derived from timerMode
  timerValue: number;    // per-question time value
  timerUnit: 'sec' | 'min';
  totalTimerValue: number;  // total-quiz time value
  totalTimerUnit: 'sec' | 'min';
  /** When > 0 and timerMode is 'total', the exam clock = question count × this many minutes (legacy NORCET/AAO preset). */
  totalMinutesPerQuestion?: number;
  /** Which quiz-mode preset is applied (drives the highlighted card). */
  practiceMode?: 'practice' | 'exam';
  /** Id of the quiz template that was applied (the active card on the Create screen). */
  templateId?: string;
  /** Seconds before auto-advancing in Instant Feedback mode. 0 = manual next. */
  instantFeedbackDelay: number;
  /** Whether the mark/flag button is visible during quiz (default: true) */
  markEnabled?: boolean;
  /** Training mode: show the live +/− score in the quiz header (default: true) */
  showMarksInQuiz?: boolean;
  /** Mock exam mode: no back navigation, no rationale, strict timer */
  mockExamMode?: boolean;
  /** Adaptive (CAT) mode: dynamically adjusts difficulty */
  adaptiveMode?: boolean;
  marksPerQuestion: number;
  negativeMarking: boolean;
  negativeMarks: number;
  /**
   * Question engine: give part marks for multiple-answer, match and sequence questions
   * (off = all-or-nothing, the strict exam rule).
   */
  partialMarking?: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  quizTitle: string;
  passMark: number;
  subject: string;
}

export interface UploadedFile {
  base64: string;
  mimeType: string;
  name: string;
  size: number;
}

export interface ScoreResult {
  correct: number;
  wrong: number;
  skipped: number;
  gain: number;
  penalty: number;
  netScore: number;
  maxScore: number;
  percentage: number;
  accuracy: number;
}

/**
 * Lightweight summary for list views — quizData/userAnswers are optional.
 * The main history state holds QuizSummary[] (no heavy JSON from server).
 * Components that need full question data should use fetchFullDetail().
 */
export interface QuizSummary extends ScoreResult {
  id?: string;
  totalQuestions: number;
  /** Optional — only present if loaded from full detail or local save */
  quizData?: QuizQuestion[];
  /** Optional — only present if loaded from full detail or local save */
  userAnswers?: (string | null)[];
  score: number;
  timeTaken: number;
  difficulty?: string;
  timestamp: number;
  quizTitle?: string;
  subject?: string;
  passMark?: number;
  attemptType?: 'main' | 'practice';
  attemptNumber?: number;
  parentQuizTimestamp?: number;
  parentQuizId?: string;
  notes?: string;
  isMockExam?: boolean;
  isAdaptive?: boolean;
  adaptiveSkillLevel?: 'Beginner' | 'Intermediate' | 'Advanced';
  isRetrySession?: boolean;
  flaggedQuestions?: boolean[];
  questionTimings?: number[];
  confidenceLevels?: ('sure' | 'guessing' | null)[];
  /** The marking rules this attempt was scored with (kept so a corrected answer key can be re-scored exactly). */
  scoring?: { marksPerQuestion: number; negativeMarking: boolean; negativeMarks: number; partialMarking?: boolean };
  /** Content hash over all question stems — shared across attempts of the same quiz. */
  quizHash?: string;
  /** Organizer file ID when started or filed from a saved quiz card. */
  sourceFileId?: string;
  /** When a question of this attempt was last corrected. */
  fixedAt?: number;
}

export interface QuizResult extends ScoreResult {
  id?: string;
  totalQuestions: number;
  quizData: QuizQuestion[];
  userAnswers: (string | null)[];
  score: number;
  timeTaken: number;
  difficulty?: string;
  timestamp: number;
  quizTitle?: string;
  subject?: string;
  passMark?: number;
  isRetrySession?: boolean;
  flaggedQuestions?: boolean[];
  /** Seconds spent on each question (index-matched to quizData) */
  questionTimings?: number[];
  /** Confidence levels per question: 'sure' | 'guessing' | null */
  confidenceLevels?: ('sure' | 'guessing' | null)[];
  /** Whether this was a mock exam attempt */
  isMockExam?: boolean;
  /** Whether this was an adaptive (CAT) quiz */
  isAdaptive?: boolean;
  /** Calibrated skill level from adaptive quiz */
  adaptiveSkillLevel?: 'Beginner' | 'Intermediate' | 'Advanced';
  /** 'main' for original attempts, 'practice' for retries */
  attemptType?: 'main' | 'practice';
  /** Practice attempt number (1st, 2nd, 3rd...) */
  attemptNumber?: number;
  /** Timestamp of the parent/original quiz this practice is linked to */
  parentQuizTimestamp?: number;
  /** Cloud record ID of the parent quiz */
  parentQuizId?: string;
  /** User notes about this quiz */
  notes?: string;
  /** The marking rules this attempt was scored with (kept so a corrected answer key can be re-scored exactly). */
  scoring?: { marksPerQuestion: number; negativeMarking: boolean; negativeMarks: number; partialMarking?: boolean };
  /** Content hash over all question stems — shared across attempts of the same quiz. */
  quizHash?: string;
  /** Organizer file ID when started or filed from a saved quiz card. */
  sourceFileId?: string;
  /** When a question of this attempt was last corrected. */
  fixedAt?: number;
}


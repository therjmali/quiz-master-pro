import { QuizQuestion } from '../types/quiz';
import { parseQuestions } from '../question/parse';

/**
 * MCQ text format — the ONE format this app reads and writes.
 *
 *   Q1(E). Question text
 *
 *   (a) Option 1
 *
 *   (b) Option 2
 *
 *   (c) Option 3
 *
 *   (d) Option 4
 *
 *   Answer - (b) Option 2
 *
 *   • Explanation of why the answer is correct.
 *
 *   • Second point, only if needed.
 *
 * Rules
 *  1. Question line: Q + number + (E|M|H) + "." + one space + question.
 *  2. Exactly four options (a)–(d), lowercase, in order, one per line.
 *  3. Exactly one correct answer (options must be distinct).
 *  4. Answer line: "Answer - (letter) full option text" — text must match that option.
 *  5. Explanation: 1 or 2 bullets, "• " only, one per line.
 *  6. One blank line between blocks is recommended; blank lines, CRLF, tabs and
 *     trailing spaces are tolerated and ignored.
 *  Anything else is not counted.
 */

export const MCQ_SAMPLE = `Q1(E). Which organelle is known as the powerhouse of the cell?

(a) Nucleus

(b) Mitochondria

(c) Ribosome

(d) Golgi apparatus

Answer - (b) Mitochondria

• Mitochondria produce most of the cell's ATP through oxidative phosphorylation.

• They have their own circular DNA, inherited from the mother.`;

export const MCQ_RULES: { label: string; example: string }[] = [
  { label: 'Question', example: 'Q1(E). Question text — difficulty E, M or H' },
  { label: 'Options', example: '(a) (b) (c) (d) — four, lowercase, one per line (True/False has two)' },
  { label: 'Answer', example: 'Answer - (b) full option text' },
  { label: 'Explanation', example: 'Lines starting with • or 📖 (or after "Rationale -"), one per line' },
  { label: 'Type (optional)', example: 'Type - MULTIPLE_CORRECT, TRUE_FALSE, MATCH_FOLLOWING … see "Question types"' },
  { label: 'Spacing', example: 'One blank line between every line and between questions' },
];

export type { McqIssue, McqParseResult } from '../question/parse';
export {
  parseQuestions as parseMcqText,
  looksLikeQuestions as looksLikeMCQ,
  hasMcqMarkers,
  preprocessRawQuizInput,
} from '../question/parse';
export { toQuestionText as toMcqText } from '../question/serialize';

/** Parse pasted questions. Throws when nothing valid is found (the message names the first problem). */
export function localOfflineParser(text: string): QuizQuestion[] {
  const { questions, issues } = parseQuestions(text);
  if (questions.length === 0) {
    const first = issues[0];
    throw new Error(first
      ? `${first.label}: ${first.reason}.`
      : 'No questions found. Use the format: Q1(E). Question · (a)–(d) · Answer - (b) text · • explanation');
  }
  return questions;
}

/** Exact text copied by the "Copy Prompt" button — nothing else is ever appended. */
export const COPY_PROMPT_TEXT = `MCQ FORMAT

Q1(E). Question text

(a) Option 1

(b) Option 2

(c) Option 3

(d) Option 4

Answer - (b) Option 2

• Explanation of why the answer is correct.

• Second point, only if needed.

STRUCTURE RULES

1. Question line: Q, the question number, the difficulty tag in brackets, a full stop, one space, then the question. Example: Q12(M). Question text
2. Difficulty tags: E = Easy, M = Moderate, H = Hard.
3. Write exactly four options, (a) to (d), in lowercase, each on its own line.
4. There must be exactly one correct answer.
5. Answer line: Answer - (letter) full option text. The letter and text must match the option listed above.
6. Explanation: 1 or 2 bullets only, after the answer line. Use only the • symbol, with no emojis, dashes or numbering. Add the second bullet only when needed.
7. Start every line at the very left edge, with no leading spaces or tabs. Put each bullet on its own line, and never join two bullets in one line or paragraph.
8. Leave one blank line between every block: question, each option, answer line, each bullet, and between consecutive questions.
9. Order inside every MCQ: question, options (a) to (d), answer, explanation bullets.
10. Number questions in sequence. A new subject or chapter restarts at Q1 unless told to continue. Never repeat a question already given.
11. Give exactly the number of questions requested.
12. Plain text only: no bold, asterisks, headings, tables or code blocks.
13. Give only the MCQs, with no introduction, closing note or commentary.`;

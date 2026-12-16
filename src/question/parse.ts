/**
 * The text importer: one parser for every kind of question.
 *
 * The classic format keeps working exactly as before:
 *
 *   Q1(E). Which vitamin is essential for blood clotting?
 *   (a) Vitamin A    (b) Vitamin C    (c) Vitamin K    (d) Vitamin D
 *   Answer - (c) Vitamin K
 *   • Vitamin K is required for clotting factors II, VII, IX and X.        (or:  Rationale -  /  📖 - ...)
 *
 * Everything new is written with extra lines that can sit anywhere before the answer:
 *   Type - MULTIPLE_CORRECT | TRUE_FALSE | ASSERTION_REASON | STATEMENT_BASED | MATCH_FOLLOWING | SEQUENCE |
 *          CASE_BASED | IMAGE_BASED | FILL_BLANK_MCQ | NEGATIVE_MCQ | NUMERICAL_MCQ | CLINICAL_PRIORITY | MATRIX | EXTENDED_MATCHING
 *   Assertion (A): ...   Reason (R): ...        Column A: / Column B: lists        1. 2. 3. numbered statements / items
 *   Image - [IMAGE_001]                         CASE 1 - title (shared scenario, closed by END CASE)
 *   EMQ 1 - theme with shared options (a)..(j)  (closed by END EMQ)
 * Without a Type line the kind is recognised from the content (two or more answers = multiple, Column A/B = match, ...).
 *
 * A block that is not valid is never silently skipped: it is reported with its question number, line and the
 * exact reason, and only the valid blocks become questions.
 */
import type { BookImagePlaceholder, MatrixSpec, NumericSpec, QuestionKind, QuestionParts, QuizQuestion, VisualContentBlock } from '../types/quiz';
import { cleanExplanationText } from '../lib/rationaleFormat';
import { encodeSet, formatMatrixCells, matchPairs, parseMatrixCells, sequenceOf } from './answers';
import { hasNegation, hasPriorityCue } from './display';
import { KIND_IDS, KIND_META, kindFromType } from './kinds';
import { resolveImageSpec } from './images';
import {
  expandVisualCodeTokensForText,
  extractVisualCodePlaceholders,
  hasVisualSyntax,
  isPureVisualLine,
  parseVisualSegments,
  stripVisualMarkers,
  type ExtractedVisualCode,
} from './visualParse';

export interface McqIssue {
  /** Question label as written, e.g. "Q4" (or "CASE 1") */
  label: string;
  /** 1-based line number where the block starts */
  line: number;
  reason: string;
}

export interface McqParseResult {
  questions: QuizQuestion[];
  issues: McqIssue[];
  /** Questions whose text repeats an earlier one, e.g. "Q7 repeats Q2" */
  duplicates: string[];
  /** How many of each kind were read (single is counted too) */
  kinds: Partial<Record<QuestionKind, number>>;
  /** Pictures that are named in the text but not attached yet: the question waits for them */
  needsImages: { label: string; ref: string }[];
  /** Physical textbook placeholders ([IMG_NEEDED: ...]) awaiting cropped scans */
  bookImagePlaceholders?: BookImagePlaceholder[];
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const DIFF: Record<string, QuizQuestion['difficulty']> = { E: 'easy', M: 'medium', H: 'hard' };

export const Q_LINE = /^Q(\d+)\s?\(([EMH])\)\.\s*(.*)$/;
const Q_ATTEMPT = /^Q\s*[.:]?\s*\d+/i;
const OPT_LINE = /^\(([a-z])\)\s*(\S.*)$/;
const UPPER_OPT = /^\(([A-Z])\)\s*\S/;
const ANS_LINE = /^Answer\s*[-–—:]\s*(\S.*)$/i;
const TYPE_LINE = /^Type\s*[-–—:]\s*(\S.*)$/i;
const TYPE_VALUE = /^[A-Za-z_\s/-]{2,40}$/;
const IMAGE_LINE = /^Image\s*[-–—:]\s*(\S.*)$/i;
const RAT_LINE = /^(?:Rationale|Explanation)\s*[-–—:]\s*(.*)$/i;
const BULLET_LINE = /^(?:•|📖\uFE0F?|·|▪|▫|◦|‣|➤|➜|✓|✔|└─?|[-*](?=\s))\s*(?:[-–—]\s*)?(\S.*)$/;
const ASSERTION_LINE = /^Assertion\s*(?:\(\s*A\s*\))?\s*[:\-–—]\s*(\S.*)$/i;
const REASON_LINE = /^Reason\s*(?:\(\s*R\s*\))?\s*[:\-–—]\s*(\S.*)$/i;
const COL_A = /^Column\s*A\s*[:\-–—]?\s*$/i;
const COL_B = /^Column\s*B\s*[:\-–—]?\s*$/i;
const ROWS_LINE = /^Rows?\s*[:\-–—]\s*(.*)$/i;
const COLS_LINE = /^(?:Columns?|Cols?)\s*[:\-–—]\s*(.*)$/i;
const OPTIONS_POOL_HDR = /^Options\s*(?:Pool)?\s*[:\-–—]?\s*$/i;
const NUMBERED = /^(\d{1,2})[.)]\s+(\S.*)$/;
const LETTERED = /^([A-Z])[.)]\s+(\S.*)$/;
const CASE_HDR = /^CASE\s+(\d+)\s*(?:[-–—:]\s*(.*))?$/i;
const EMQ_HDR = /^EMQ\s+(\d+)\s*(?:[-–—:]\s*(.*))?$/i;
const END_HDR = /^END(?:_|\s+)(?:CASE|EMQ|GROUP)\s*$/i;
const SEQ_WORDS = /\b(?:arrange|sequence|order|steps?)\b/i;

/** Kinds that always stand alone and must close any preceding unclosed CASE header. */
const STANDALONE_KINDS: ReadonlySet<QuestionKind> = new Set<QuestionKind>([
  'true_false', 'assertion_reason', 'statement', 'match', 'matrix', 'sequence', 'emq',
]);

/**
 * Strip accidental Python/JS file-writer wrappers (`content = """..."""`, `with open(...)`,
 * `f.write(...)`, `print(...)`) or outer ```markdown/```txt wrapper fences without touching
 * internal ```svg / ```html-visual blocks or valid MCQs. O(1) slice checks (scale safe).
 */
export function preprocessRawQuizInput(raw: string): string {
  let s = String(raw || '').replace(/\r\n?/g, '\n');

  // 1. Leading Python / JS string-assignment wrapper on first ~300 chars
  const head = s.slice(0, 320);
  const pyAssign = head.match(/^\s*(?:(?:const|let|var|export\s+(?:const|let))\s+)?[A-Za-z_]\w*\s*=\s*(?:r|u|f)?("""|'''|`)/i)
    ?? head.match(/^\s*("""|''')/);
  const quoteToken = pyAssign ? pyAssign[1] : null;
  if (pyAssign && pyAssign.index !== undefined) {
    s = s.slice(pyAssign.index + pyAssign[0].length);
  }

  // 2. Trailing closing quote + script boilerplate inside the last ~1500 chars
  const tailOffset = Math.max(0, s.length - 1500);
  const tail = s.slice(tailOffset);
  if (quoteToken) {
    const closeIdx = tail.lastIndexOf(quoteToken);
    if (closeIdx >= 0) {
      const afterClose = tail.slice(closeIdx + quoteToken.length);
      if (/^[; \t]*\n?(?:\s*(?:#|\/\/|path\s*=|with\s+open|f\.write|print\s*\(|console\.log|fs\.write|Path\()[\s\S]*)?$/i.test(afterClose)) {
        s = s.slice(0, tailOffset + closeIdx);
      }
    }
  } else {
    const pyTail = tail.match(/\n[ \t]*(?:"""|''')?[ \t]*\n(?:path\s*=.*\n)?[ \t]*(?:with\s+open\s*\(|Path\([^\n]*\)\.write_text|fs\.writeFileSync)[\s\S]*$/i);
    if (pyTail && pyTail.index !== undefined) {
      s = s.slice(0, tailOffset + pyTail.index);
    }
  }

  // 3. Outer ```text / ```txt / ```md / ```markdown / ``` wrapper (never strips ```svg / ```html-visual)
  const firstNl = s.indexOf('\n');
  const firstLine = (firstNl >= 0 ? s.slice(0, firstNl) : s).trim();
  if (/^```(?:txt|text|md|markdown|quiz)?$/i.test(firstLine) && firstNl >= 0) {
    const trimmedEnd = s.replace(/\s+$/, '');
    const lastNl = trimmedEnd.lastIndexOf('\n');
    const lastLine = lastNl >= 0 ? trimmedEnd.slice(lastNl + 1).trim() : '';
    if (lastLine === '```' && lastNl > firstNl) {
      s = trimmedEnd.slice(firstNl + 1, lastNl);
    }
  }

  return s;
}

function parseDirectNumericAnswer(raw: string): { value: number; tolerance: number; unit?: string } | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  let tolerance = 0;
  const tolMatch = s.match(/\(?\s*(?:tolerance|tol)\s*[:=]?\s*(?:±|\+\/-)\s*([0-9]+(?:\.[0-9]+)?)\s*\)?|\(\s*(?:±|\+\/-)\s*([0-9]+(?:\.[0-9]+)?)\s*\)/i);
  let body = s;
  if (tolMatch) {
    tolerance = Number(tolMatch[1] ?? tolMatch[2]) || 0;
    body = s.slice(0, tolMatch.index).trim() + ' ' + s.slice((tolMatch.index ?? 0) + tolMatch[0].length).trim();
    body = body.trim();
  }
  const m = body.match(/^([-+]?\d+(?:\.\d+)?)\s*(.*)$/);
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value)) return null;
  const unit = m[2].replace(/^[\s,;]+|[\s,;]+$/g, '').trim() || undefined;
  return { value, tolerance, ...(unit ? { unit } : {}) };
}

function pushInlineNumbered(raw: string, into: { n: number; text: string }[]): boolean {
  const parts = raw.includes('|') ? raw.split('|') : raw.split(/\s+(?=\d{1,2}[.)]\s)/);
  let pushed = false;
  for (const p of parts) {
    const m = p.trim().match(NUMBERED);
    if (m) { into.push({ n: Number(m[1]), text: m[2].trim() }); pushed = true; }
  }
  return pushed;
}

function pushInlineLettered(raw: string, into: { l: string; text: string }[]): boolean {
  const parts = raw.includes('|') ? raw.split('|') : raw.split(/\s+(?=[A-Z][.)]\s)/);
  let pushed = false;
  for (const p of parts) {
    const m = p.trim().match(LETTERED);
    if (m) { into.push({ l: m[1], text: m[2].trim() }); pushed = true; }
  }
  return pushed;
}

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();
const cleanLine = (l: string): string => l.replace(/[\u00A0\u2007\u202F\t]/g, ' ').replace(/ {2,}/g, ' ').trim();
const short = (s: string): string => (s.length > 40 ? s.slice(0, 37) + '…' : s);
const isBoundary = (t: string): boolean => Q_ATTEMPT.test(t) || CASE_HDR.test(t) || EMQ_HDR.test(t) || END_HDR.test(t);

interface Row { text: string; idx: number }
interface Group { type: 'case' | 'emq'; num: number; id: string; title: string; label: string; passage: string[]; options: string[]; imageSpec?: string; line: number; attempts: number }

/**
 * "(c) Vitamin K" -> letter c. "(a), (c), (d)" or "(a) Vitamin A, (c) Vitamin D" -> a, c, d.
 * A further letter only counts when it follows a comma, "and", "&" or another letter; a "(b)" that is part of an
 * option's own wording ("Vitamin (B) complex") is text, not an answer.
 */
function parseAnswerLine(s: string): { letters: string[]; rest: string; raw: string } {
  const letters: string[] = [];
  const re = /(?:^|[,;&]|\band\b|\))\s*\(\s*([a-z])\s*\)/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) letters.push(m[1].toLowerCase());
  return { letters, rest: s.replace(/^\(\s*[a-z]\s*\)\s*/i, '').trim(), raw: s.trim() };
}

const ordinal = (i: number): string => `(${LETTERS[i]})`;

function checkNumbering(nums: number[], what: string): string | null {
  for (let i = 0; i < nums.length; i++) if (nums[i] !== i + 1) return `${what} must be numbered 1, 2, 3 … in order (found ${nums.join(', ')})`;
  return null;
}

type BlockOut = { q?: QuizQuestion; reason?: string; needImage?: string };

function parseBlock(
  rows: Row[],
  group: Group | null,
  extraImages?: Record<string, string>,
  visualEntries?: ReadonlyMap<string, ExtractedVisualCode>,
  phCounter?: { n: number },
): BlockOut {
  const entries = visualEntries ?? new Map<string, ExtractedVisualCode>();
  const qm = rows[0].text.match(Q_LINE);
  if (!qm) return { reason: 'question line must look like "Q1(E). Question text"' };

  // the text after "Q1(E)." is read like any other line of the question
  const work: string[] = [];
  if (qm[3]) work.push(qm[3]);

  const stem: string[] = [];                // every line of the question, in order (this becomes the question text)
  const lead: string[] = [];                // only the free-text lines
  const items: { n: number; text: string }[] = [];
  const colA: { n: number; text: string }[] = [];
  const colB: { l: string; text: string }[] = [];
  let assertion: string | undefined; let reasonText: string | undefined;
  let colMode: '' | 'A' | 'B' = ''; let sawColA = false; let sawColB = false; let usedMatrixRowsCols = false;
  const options: string[] = [];
  let explicit: string | undefined; let imageSpec: string | undefined;
  let ans: { letters: string[]; rest: string; raw: string } | undefined;
  let phase: 'stem' | 'opt' | 'tail' = 'stem';
  let sawRationaleHeader = false;
  const bullets: string[] = [];

  const rest = rows.slice(1).map(r => r.text);
  const lines = [...work, ...rest];
  for (let idx = 0; idx < lines.length; idx++) {
    const t = lines[idx];
    let m: RegExpMatchArray | null;
    if ((m = t.match(TYPE_LINE)) && TYPE_VALUE.test(m[1].trim())) { explicit = m[1]; continue; }
    if ((m = t.match(IMAGE_LINE))) { imageSpec = m[1].trim(); continue; }

    if (phase === 'stem' || phase === 'opt') {
      // Tolerate `(c)\n[IMG: ...]` or `(c)\n```svg...``` ` where visual sits on the next line
      const emptyOpt = t.match(/^\(([a-z])\)\s*$/);
      if (emptyOpt && idx + 1 < lines.length && hasVisualSyntax(lines[idx + 1])) {
        const want = LETTERS[options.length];
        if (emptyOpt[1] !== want) return { reason: `missing option (${want})` };
        options.push(lines[++idx].trim());
        phase = 'opt';
        continue;
      }
      if ((m = t.match(OPT_LINE))) {
        const want = LETTERS[options.length];
        if (m[1] !== want) return { reason: `missing option (${want})` };
        options.push(m[2].trim()); phase = 'opt'; continue;
      }
      if (UPPER_OPT.test(t)) return { reason: 'options must use lowercase letters: (a), (b), (c), (d)' };
      if ((m = t.match(ANS_LINE))) { ans = parseAnswerLine(m[1]); phase = 'tail'; continue; }
      if (phase === 'opt' && (RAT_LINE.test(t) || BULLET_LINE.test(t))) return { reason: 'missing answer line "Answer - (x) option text"' };
      if (phase === 'opt' && options.length > 0 && isPureVisualLine(t)) {
        options[options.length - 1] += `\n${t}`;
        continue;
      }
      if (phase === 'opt') return { reason: `unexpected line "${short(t)}" between the options and the answer` };

      // ── still in the question ──
      if ((m = t.match(ASSERTION_LINE))) { assertion = m[1].trim(); stem.push(t); continue; }
      if ((m = t.match(REASON_LINE))) { reasonText = m[1].trim(); stem.push(t); continue; }
      if (COL_A.test(t)) { colMode = 'A'; sawColA = true; stem.push(t); continue; }
      if (COL_B.test(t)) { colMode = 'B'; sawColB = true; stem.push(t); continue; }
      if ((m = t.match(ROWS_LINE))) {
        colMode = 'A'; sawColA = true; usedMatrixRowsCols = true;
        if (m[1].trim()) pushInlineNumbered(m[1].trim(), colA);
        stem.push(t); continue;
      }
      if ((m = t.match(COLS_LINE))) {
        colMode = 'B'; sawColB = true; usedMatrixRowsCols = true;
        if (m[1].trim()) pushInlineLettered(m[1].trim(), colB);
        stem.push(t); continue;
      }
      if (colMode === 'B' && (m = t.match(LETTERED))) { colB.push({ l: m[1], text: m[2].trim() }); stem.push(t); continue; }
      if ((m = t.match(NUMBERED))) {
        if (colMode === 'A') colA.push({ n: Number(m[1]), text: m[2].trim() });
        else items.push({ n: Number(m[1]), text: m[2].trim() });
        stem.push(t); continue;
      }
      lead.push(t); stem.push(t);
      continue;
    }

    // ── after the answer: rationale ──
    if (ANS_LINE.test(t)) return { reason: 'more than one answer line' };
    if ((m = t.match(RAT_LINE))) {
      sawRationaleHeader = true;
      const inline = m[1].replace(/^(?:•|📖\uFE0F?|·|▪|▫|◦|‣|➤|➜|✓|✔|└─?|[-*](?=\s))\s*(?:[-–—]\s*)?/, '').trim();
      if (inline) { const c = hasVisualSyntax(inline) ? inline : cleanExplanationText(inline); if (c) bullets.push(c); }
      continue;
    }
    if ((m = t.match(BULLET_LINE))) {
      const rawBullet = m[1];
      const c = hasVisualSyntax(rawBullet) ? rawBullet : cleanExplanationText(rawBullet);
      if (c) bullets.push(c);
      continue;
    }
    if (isPureVisualLine(t)) {
      if (bullets.length > 0) bullets[bullets.length - 1] += `\n${t}`;
      else bullets.push(t);
      continue;
    }
    if (sawRationaleHeader) {
      const c = hasVisualSyntax(t) ? t : cleanExplanationText(t);
      if (c) bullets.push(c);
      continue;
    }
    return { reason: 'explanation lines must start with "•" or "📖" (or follow "Rationale -")' };
  }

  // ── the options ──
  const emqShared = group?.type === 'emq';
  if (emqShared && options.length > 0) return { reason: 'a question inside an EMQ uses the shared options of its EMQ header; do not repeat (a), (b) ...' };
  const rawOpts = emqShared ? [...group!.options] : options;
  const stemText = stem.join('\n').trim();
  const stemHasVisual = hasVisualSyntax(stemText);
  const optsHaveVisual = rawOpts.some(hasVisualSyntax);
  const groupHasVisual = Boolean(group?.passage.some(hasVisualSyntax));
  const bulletsHaveVisual = bullets.some(hasVisualSyntax);
  const anyVisual = stemHasVisual || optsHaveVisual || groupHasVisual || bulletsHaveVisual;

  // Resolve visual segments upfront when visual tokens are present so validation & option text are accurate
  const assetSet = new Set<string>();
  const allPlaceholders: BookImagePlaceholder[] = [];

  let promptBlocks: VisualContentBlock[] | undefined;
  let finalQuestionText = stemText;
  if (stemHasVisual) {
    const seg = parseVisualSegments(stemText, entries, { extraImages, nextPlaceholderIndex: phCounter });
    if (seg.error) return { reason: seg.error, ...(seg.needImage ? { needImage: seg.needImage } : {}) };
    promptBlocks = seg.blocks;
    finalQuestionText = seg.plainText || (seg.blocks.some(b => b.type !== 'text') ? 'Visual question' : '');
    for (const a of seg.assets) assetSet.add(a);
    allPlaceholders.push(...seg.placeholders);
  }

  let optionBlocks: VisualContentBlock[][] | undefined;
  const opts: string[] = [];
  const optPlainTexts: string[] = [];
  if (optsHaveVisual) {
    optionBlocks = [];
    for (let i = 0; i < rawOpts.length; i++) {
      const ro = rawOpts[i];
      if (hasVisualSyntax(ro)) {
        const seg = parseVisualSegments(ro, entries, { extraImages, nextPlaceholderIndex: phCounter });
        if (seg.error) return { reason: seg.error, ...(seg.needImage ? { needImage: seg.needImage } : {}) };
        optionBlocks.push(seg.blocks);
        for (const a of seg.assets) assetSet.add(a);
        allPlaceholders.push(...seg.placeholders);
        opts.push(expandVisualCodeTokensForText(ro, entries));
        optPlainTexts.push(stripVisualMarkers(ro));
      } else {
        optionBlocks.push([{ type: 'text', text: ro }]);
        opts.push(ro);
        optPlainTexts.push(ro);
      }
    }
  } else {
    opts.push(...rawOpts);
    optPlainTexts.push(...rawOpts);
  }

  // ── which kind ──
  let kind: QuestionKind;
  if (explicit !== undefined) {
    const k = kindFromType(explicit);
    if (!k) return { reason: `unknown question type "${short(explicit)}". Use one of: ${KIND_IDS.join(', ')}` };
    kind = k;
  } else {
    const text = stemText;
    const letters = ans?.letters.length ?? 0;
    const tf = opts.length === 2 && new Set(opts.map(norm)).size === 2 && opts.every(o => ['true', 'false'].includes(norm(o)));
    if (emqShared) kind = 'emq';
    else if (assertion !== undefined && reasonText !== undefined) kind = 'assertion_reason';
    else if (sawColA && sawColB && (usedMatrixRowsCols || (ans && opts.length === 0 && !matchPairs(ans.raw) && parseMatrixCells(ans.raw)))) kind = 'matrix';
    else if (sawColA && sawColB) kind = 'match';
    else if (letters > 1) kind = 'multiple';
    else if (imageSpec || group?.imageSpec || stemHasVisual || optsHaveVisual) kind = 'image';
    else if (items.length >= 2 && SEQ_WORDS.test(text)) kind = 'sequence';
    else if (items.length >= 2) kind = 'statement';
    else if (tf) kind = 'true_false';
    else if (opts.length === 0 && ans && ans.letters.length === 0 && parseDirectNumericAnswer(ans.raw)) kind = 'numerical';
    else if (/_{3,}/.test(text)) kind = 'fill_blank';
    else if (hasNegation(text)) kind = 'negative';
    else if (group?.type === 'case') kind = 'case';
    else if (hasPriorityCue(text)) kind = 'clinical';
    else kind = 'single';
  }
  const tag = KIND_META[kind].id;
  if (kind === 'case' && group?.type !== 'case') return { reason: `${tag} question must sit under a "CASE 1 - …" header (close it with END CASE)` };
  if (kind === 'emq' && !emqShared) return { reason: `${tag} question must sit under an "EMQ 1 - …" header with shared options (close it with END EMQ)` };

  const supportsDirectMode = kind === 'match' || kind === 'matrix' || kind === 'sequence' || kind === 'numerical';
  const directAnswerMode = supportsDirectMode && opts.length === 0 && (!ans || ans.letters.length === 0);

  // ── option count, wording, duplicates ──
  const n = opts.length;
  if (!directAnswerMode) {
    if (kind === 'true_false') {
      if (n !== 2 || !opts.every(o => ['true', 'false'].includes(norm(o))) || new Set(opts.map(norm)).size !== 2) return { reason: `${tag} needs exactly two options: (a) True and (b) False` };
    } else if (kind === 'emq') {
      if (n < 3) return { reason: 'the EMQ header needs at least three shared options (a), (b), (c) …' };
      if (n > LETTERS.length) return { reason: `an EMQ header supports up to ${LETTERS.length} options` };
    } else if (kind === 'multiple') {
      if (n < 4) return { reason: `missing option ${ordinal(n)}` };
      if (n > 10) return { reason: 'a multiple-answer question supports four to ten options' };
    } else {
      if (n < 4) return { reason: `missing option ${ordinal(n)}` };
      if (n > 4) return { reason: 'this question type takes exactly four options (a)–(d)' };
    }
    const seenOpt = new Map<string, number>();
    for (let i = 0; i < opts.length; i++) {
      const k = norm(opts[i]);
      if (seenOpt.has(k)) return { reason: `options ${ordinal(seenOpt.get(k)!)} and ${ordinal(i)} are the same answer` };
      seenOpt.set(k, i);
    }
  }

  // ── the answer ──
  if (!ans) return { reason: 'missing answer line "Answer - (x) option text"' };
  let idxs: number[] = [];
  if (!directAnswerMode) {
    if (ans.letters.length === 0) return { reason: 'the answer line must name the option letter, like "Answer - (b) text"' };
    idxs = ans.letters.map(l => LETTERS.indexOf(l));
    for (const i of idxs) if (i < 0 || i >= n) return { reason: `answer (${LETTERS[i] ?? '?'}) is not one of the options (a)–(${LETTERS[n - 1]})` };
    if (new Set(idxs).size !== idxs.length) return { reason: 'the answer lists the same option twice' };
    if (kind === 'multiple') {
      if (idxs.length >= n) return { reason: 'every option is marked correct; a multiple-answer question needs at least one wrong option' };
    } else {
      if (idxs.length > 1) return { reason: `the answer lists ${idxs.length} options but a ${KIND_META[kind].label.toLowerCase()} question has one correct answer (write "Type - MULTIPLE_CORRECT" if several are right)` };
      if (ans.rest) {
        const targetIdx = idxs[0];
        const targetRaw = opts[targetIdx];
        const targetPlain = optPlainTexts[targetIdx];
        const restNorm = norm(ans.rest);
        const restExpandedNorm = norm(expandVisualCodeTokensForText(ans.rest, entries));
        const optIsVisual = optsHaveVisual && hasVisualSyntax(rawOpts[targetIdx]);
        const optIsPureVisual = optIsVisual && norm(targetPlain) === '';
        const exactMatch = restNorm === norm(targetRaw) || restExpandedNorm === norm(targetRaw);
        const plainLabelMatch = norm(targetPlain) !== '' && restNorm === norm(targetPlain);
        const pureVisualDescMatch = optIsPureVisual && !hasVisualSyntax(ans.rest);
        if (!exactMatch && !plainLabelMatch && !pureVisualDescMatch) {
          return { reason: `answer letter (${ans.letters[0]}) does not match its option text` };
        }
      }
    }
  }

  // ── structure that each kind needs ──
  const text = anyVisual ? finalQuestionText : stemText;
  let parts: QuestionParts | undefined;
  let matrixSpec: MatrixSpec | undefined;
  let numericSpec: NumericSpec | undefined;
  let directCorrectAnswer: string | undefined;

  if (kind === 'assertion_reason') {
    if (assertion === undefined || reasonText === undefined) return { reason: `${tag} needs both an "Assertion (A): …" line and a "Reason (R): …" line` };
    parts = { raw: text, lead, assertion, reason: reasonText };
  } else if (kind === 'statement') {
    if (items.length < 2) return { reason: `${tag} needs at least two numbered statements (1. …, 2. …)` };
    const bad = checkNumbering(items.map(i => i.n), 'statements'); if (bad) return { reason: bad };
    parts = { raw: text, lead, statements: items.map(i => i.text) };
  } else if (kind === 'match' || kind === 'matrix') {
    if (!sawColA || !sawColB) return { reason: `${tag} needs ${kind === 'matrix' ? '"Rows:" and "Columns:" (or "Column A:" / "Column B:")' : '"Column A:" and "Column B:"'} lists` };
    if (colA.length < 2) return { reason: `${usedMatrixRowsCols ? 'Rows' : 'Column A'} needs at least two numbered items (1. …, 2. …)` };
    if (kind === 'match' && colB.length < colA.length) return { reason: `Column B has ${colB.length} item${colB.length === 1 ? '' : 's'} but Column A has ${colA.length}: some pairs have nothing to match` };
    if (kind === 'matrix' && colB.length < 2) return { reason: 'Columns need at least two lettered items (A. …, B. …)' };
    const badA = checkNumbering(colA.map(i => i.n), usedMatrixRowsCols ? 'Rows' : 'Column A'); if (badA) return { reason: badA };
    const wantLetters = colB.map((_, i) => String.fromCharCode(65 + i));
    if (colB.some((b, i) => b.l !== wantLetters[i])) return { reason: `${usedMatrixRowsCols ? 'Columns' : 'Column B'} must be lettered A, B, C … in order (found ${colB.map(b => b.l).join(', ')})` };

    if (directAnswerMode) {
      if (kind === 'matrix') {
        const cells = parseMatrixCells(ans.raw);
        if (!cells) return { reason: 'matrix answer must look like "Answer - 1: A,C | 2: B" or pick an option "(a)"' };
        for (const [rowKey, cols] of Object.entries(cells)) {
          const rNum = Number(rowKey);
          if (rNum < 1 || rNum > colA.length) return { reason: `answer refers to row ${rowKey}, but there are ${colA.length} rows` };
          for (const c of cols) if (!wantLetters.includes(c)) return { reason: `answer refers to column ${c}, but columns are ${wantLetters.join(', ')}` };
        }
        for (let k = 1; k <= colA.length; k++) if (!cells[String(k)]?.length) return { reason: `matrix answer is missing column match for row ${k}` };
        matrixSpec = { rows: colA.map(i => i.text), cols: colB.map(i => i.text), correctCells: cells };
        directCorrectAnswer = formatMatrixCells(cells);
      } else {
        const pairs = matchPairs(ans.raw);
        if (!pairs) return { reason: 'match answer must list pairs like "Answer - 1-B, 2-D, 3-A, 4-C" or option "(a)"' };
        for (const [num, letter] of pairs) {
          if (Number(num) < 1 || Number(num) > colA.length) return { reason: `answer refers to item ${num}, but Column A has ${colA.length}` };
          if (!wantLetters.includes(letter)) return { reason: `answer refers to ${letter}, but Column B has ${wantLetters.join(', ')}` };
        }
        for (let k = 1; k <= colA.length; k++) if (!pairs.has(String(k))) return { reason: `answer does not match item ${k} of Column A` };
        directCorrectAnswer = Array.from({ length: colA.length }, (_, k) => `${k + 1}-${pairs.get(String(k + 1))}`).join(', ');
      }
    } else {
      for (let i = 0; i < opts.length; i++) {
        const pairs = matchPairs(opts[i]);
        const cells = !pairs && kind === 'matrix' ? parseMatrixCells(opts[i]) : null;
        if (!pairs && !cells) return { reason: `option ${ordinal(i)} is not a list of pairs like "1-B, 2-D, 3-A, 4-C"` };
        if (pairs) {
          for (const [num, letter] of pairs) {
            if (Number(num) < 1 || Number(num) > colA.length) return { reason: `option ${ordinal(i)} refers to item ${num}, but Column A has ${colA.length}` };
            if (!wantLetters.includes(letter)) return { reason: `option ${ordinal(i)} refers to ${letter}, but Column B has ${wantLetters.join(', ')}` };
          }
          for (let k = 1; k <= colA.length; k++) if (!pairs.has(String(k))) return { reason: `option ${ordinal(i)} does not match item ${k} of Column A` };
        } else if (cells) {
          for (const [rk, cs] of Object.entries(cells)) {
            if (Number(rk) < 1 || Number(rk) > colA.length) return { reason: `option ${ordinal(i)} refers to row ${rk}, but there are ${colA.length} rows` };
            for (const c of cs) if (!wantLetters.includes(c)) return { reason: `option ${ordinal(i)} refers to column ${c}, but columns are ${wantLetters.join(', ')}` };
          }
          for (let k = 1; k <= colA.length; k++) if (!cells[String(k)]?.length) return { reason: `option ${ordinal(i)} leaves out row ${k}` };
        }
      }
    }
    parts = { raw: text, lead, columnA: colA.map(i => i.text), columnB: colB.map(i => i.text) };
  } else if (kind === 'sequence') {
    if (items.length < 2) return { reason: `${tag} needs at least two numbered items to put in order` };
    const bad = checkNumbering(items.map(i => i.n), 'items'); if (bad) return { reason: bad };
    if (directAnswerMode) {
      const seq = sequenceOf(ans.raw);
      if (!seq) return { reason: 'sequence answer must list item numbers (like "Answer - 2, 5, 1, 4, 3") or pick option "(a)"' };
      const tooBig = seq.find(v => v < 1 || v > items.length);
      if (tooBig !== undefined) return { reason: `answer lists item ${tooBig}, but there are only ${items.length} items` };
      const dup = seq.find((v, k) => seq.indexOf(v) !== k);
      if (dup !== undefined) return { reason: `answer lists item ${dup} twice` };
      if (seq.length !== items.length) {
        const missing = items.map((_, k) => k + 1).find(v => !seq.includes(v));
        return { reason: `answer leaves out item ${missing}` };
      }
      directCorrectAnswer = seq.join(', ');
    } else {
      for (let i = 0; i < opts.length; i++) {
        const seq = sequenceOf(opts[i]);
        if (!seq) return { reason: `option ${ordinal(i)} has no item numbers (like "2, 5, 1, 4, 3")` };
        const tooBig = seq.find(v => v < 1 || v > items.length);
        if (tooBig !== undefined) return { reason: `option ${ordinal(i)} lists item ${tooBig}, but there are only ${items.length} items` };
        const dup = seq.find((v, k) => seq.indexOf(v) !== k);
        if (dup !== undefined) return { reason: `option ${ordinal(i)} lists item ${dup} twice` };
        if (seq.length !== items.length) { const missing = items.map((_, k) => k + 1).find(v => !seq.includes(v)); return { reason: `option ${ordinal(i)} leaves out item ${missing}` }; }
      }
    }
    parts = { raw: text, lead, items: items.map(i => i.text) };
  } else if (kind === 'fill_blank') {
    if (!/_{2,}/.test(text)) return { reason: `${tag} needs a blank (_____) in the question` };
  } else if (kind === 'numerical') {
    if (directAnswerMode) {
      const numSpec = parseDirectNumericAnswer(ans.raw);
      if (!numSpec) return { reason: `numerical answer needs a number (like "Answer - 2 mg/mL (Tolerance: ±0.05)") or options (a)–(d)` };
      numericSpec = numSpec;
      directCorrectAnswer = numSpec.unit ? `${numSpec.value} ${numSpec.unit}` : String(numSpec.value);
    } else {
      const noNum = opts.findIndex(o => !/\d/.test(o));
      if (noNum >= 0) return { reason: `option ${ordinal(noNum)} has no number (${tag} options are values)` };
    }
  }

  if (!text && !stemHasVisual) return { reason: 'question text is empty' };

  // ── picture ──
  const spec = imageSpec ?? group?.imageSpec;
  let imageUrl: string | undefined;
  if (spec) {
    const r = resolveImageSpec(spec, extraImages);
    if (r.url) imageUrl = r.url;
    else if (r.ref) return { reason: `picture ${r.ref} is not attached yet`, needImage: r.ref };
    else return { reason: 'the "Image -" line is empty' };
  } else if (kind === 'image' && !stemHasVisual && !optsHaveVisual) {
    return { reason: `${tag} needs an "Image - [IMAGE_001]", [IMG: ...], or diagram block` };
  }

  // ── explanation ──
  if (bullets.length < 1) return { reason: 'missing explanation (• bullet, 📖 line or "Rationale - …")' };
  if (bullets.length > 40) return { reason: 'more than 40 explanation lines' };

  let rationaleBlocks: VisualContentBlock[] | undefined;
  const cleanBullets: string[] = [];
  if (bulletsHaveVisual) {
    rationaleBlocks = [];
    for (const b of bullets) {
      if (hasVisualSyntax(b)) {
        const seg = parseVisualSegments(b, entries, { extraImages, nextPlaceholderIndex: phCounter });
        if (seg.error) return { reason: seg.error, ...(seg.needImage ? { needImage: seg.needImage } : {}) };
        rationaleBlocks.push(...seg.blocks);
        for (const a of seg.assets) assetSet.add(a);
        allPlaceholders.push(...seg.placeholders);
        cleanBullets.push(seg.plainText ? cleanExplanationText(seg.plainText) || seg.plainText : 'Visual explanation');
      } else {
        rationaleBlocks.push({ type: 'text', text: b });
        cleanBullets.push(b);
      }
    }
  } else {
    cleanBullets.push(...bullets);
  }

  let passageBlocks: VisualContentBlock[] | undefined;
  let cleanPassage: string | undefined;
  if (group) {
    const rawPassage = group.passage.join('\n').trim();
    if (groupHasVisual) {
      const seg = parseVisualSegments(rawPassage, entries, { extraImages, nextPlaceholderIndex: phCounter });
      if (seg.error) return { reason: seg.error, ...(seg.needImage ? { needImage: seg.needImage } : {}) };
      passageBlocks = seg.blocks;
      cleanPassage = seg.plainText || rawPassage;
      for (const a of seg.assets) assetSet.add(a);
      allPlaceholders.push(...seg.placeholders);
    } else {
      cleanPassage = rawPassage;
    }
  }

  const q: QuizQuestion = {
    question: text,
    options: opts,
    correctAnswer: directCorrectAnswer ?? opts[idxs[0]],
    difficulty: DIFF[qm[2]],
    rationale: cleanBullets.join('\n'),
    rationaleBullets: cleanBullets,
  };
  if (kind !== 'single') q.kind = kind;
  if (kind === 'multiple') { const set = idxs.map(i => opts[i]); q.correctSet = [...set].sort((a, b) => opts.indexOf(a) - opts.indexOf(b)); q.correctAnswer = encodeSet(opts, set); }
  if (parts) q.parts = parts;
  if (matrixSpec) q.matrixSpec = matrixSpec;
  if (numericSpec) q.numericSpec = numericSpec;
  if (directAnswerMode) q.directAnswerMode = true;
  if (imageUrl) q.imageUrl = imageUrl;
  if (group) {
    q.passage = cleanPassage ?? group.passage.join('\n').trim();
    q.caseId = group.id;
    q.caseTitle = group.title;
  }
  if (anyVisual) {
    if (promptBlocks && promptBlocks.some(b => b.type !== 'text')) q.promptBlocks = promptBlocks;
    if (optionBlocks && optsHaveVisual) q.optionBlocks = optionBlocks;
    if (rationaleBlocks && bulletsHaveVisual) q.rationaleBlocks = rationaleBlocks;
    if (passageBlocks && groupHasVisual) q.passageBlocks = passageBlocks;
    q.optionIds = opts.map((_, i) => LETTERS[i]);
    if (assetSet.size > 0) q.assets = [...assetSet];
    if (allPlaceholders.length > 0) q.pendingPlaceholders = allPlaceholders;
  }
  return { q };
}

/** Read the lines that follow a CASE / EMQ header up to the first question. */
function readGroupHeader(lines: string[], start: number): { group: Group; next: number } | null {
  const first = lines[start];
  const cm = first.match(CASE_HDR); const em = first.match(EMQ_HDR);
  const m = cm ?? em; if (!m) return null;
  const type: Group['type'] = cm ? 'case' : 'emq';
  const num = Number(m[1]);
  const heading = (m[2] ?? '').trim();
  const g: Group = {
    type, num, id: `${type}-${num}-${start + 1}`,
    title: type === 'case' ? `Case ${num}${heading ? ' · ' + heading : ''}` : `Extended matching ${num}${heading ? ' · ' + heading : ''}`,
    label: `${type === 'case' ? 'CASE' : 'EMQ'} ${num}`, passage: [], options: [], line: start + 1, attempts: 0,
  };
  let i = start + 1;
  for (; i < lines.length; i++) {
    const t = lines[i];
    if (!t) continue;
    if (isBoundary(t)) break;
    let om: RegExpMatchArray | null;
    if ((om = t.match(IMAGE_LINE))) { g.imageSpec = om[1].trim(); continue; }
    if (type === 'emq' && OPTIONS_POOL_HDR.test(t)) continue;
    if (type === 'emq' && (om = t.match(OPT_LINE)) && om[1] === LETTERS[g.options.length]) { g.options.push(om[2].trim()); continue; }
    g.passage.push(t);
  }
  return { group: g, next: i };
}

/** Parse pasted text. Only valid questions are returned; every problem is reported with its question number. */
export function parseQuestions(text: string, extraImages?: Record<string, string>): McqParseResult {
  const pre = extractVisualCodePlaceholders(preprocessRawQuizInput(String(text || '')));
  const lines = pre.text.replace(/\r\n?/g, '\n').split('\n').map(cleanLine);
  const questions: QuizQuestion[] = [];
  const issues: McqIssue[] = [];
  const duplicates: string[] = [];
  const kinds: Partial<Record<QuestionKind, number>> = {};
  const needsImages: { label: string; ref: string }[] = [];
  const bookImagePlaceholders: BookImagePlaceholder[] = [];
  const phCounter = { n: 1 };
  const seen = new Map<string, string>();
  let group: Group | null = null;

  const closeGroup = (): void => {
    if (!group) return;
    if (group.attempts === 0) issues.push({ label: group.label, line: group.line, reason: 'has no questions under it' });
    group = null;
  };

  let i = 0;
  while (i < lines.length) {
    const t = lines[i];
    if (!t) { i++; continue; }
    if (CASE_HDR.test(t) || EMQ_HDR.test(t)) {
      closeGroup();
      const g = readGroupHeader(lines, i)!;
      group = g.group; i = g.next;
      if (group.type === 'case' && group.passage.length === 0) issues.push({ label: group.label, line: group.line, reason: 'has no scenario text; write the case after the header' });
      if (group.type === 'emq' && group.options.length < 3) issues.push({ label: group.label, line: group.line, reason: 'needs at least three shared options (a), (b), (c) … after the header' });
      continue;
    }
    if (END_HDR.test(t)) { closeGroup(); i++; continue; }
    if (!Q_ATTEMPT.test(t)) { i++; continue; }

    // a question block runs to the next question / header / END
    const rows: Row[] = [];
    let j = i;
    for (; j < lines.length; j++) {
      if (j > i && isBoundary(lines[j])) break;
      if (lines[j]) rows.push({ text: lines[j], idx: j });
    }
    const label = 'Q' + (t.match(/\d+/)?.[0] || '');
    // A block that declares a standalone type (e.g. TRUE_FALSE, ASSERTION_REASON, EMQ) closes
    // an open CASE header without END CASE; contextual kinds (CLINICAL_PRIORITY, NEGATIVE_MCQ,
    // MULTIPLE_CORRECT, FILL_BLANK_MCQ, NUMERICAL_MCQ, IMAGE_BASED, CASE_BASED) stay bound.
    if (group) {
      const declared = rows.slice(1).map(r => r.text.match(TYPE_LINE)).find(m => m && TYPE_VALUE.test(m[1].trim()));
      const k = declared ? kindFromType(declared[1]) : null;
      const hasStandaloneStructure = rows.some(r =>
        COL_A.test(r.text) || ROWS_LINE.test(r.text) || ASSERTION_LINE.test(r.text),
      );
      if (group.type === 'emq') {
        const hasOwnBody = group.attempts > 0 && rows.some(r => OPT_LINE.test(r.text) || NUMBERED.test(r.text));
        if ((k && k !== 'emq') || hasStandaloneStructure || (!k && hasOwnBody)) closeGroup();
      } else if (group.type === 'case') {
        if ((k && STANDALONE_KINDS.has(k)) || (!k && hasStandaloneStructure)) closeGroup();
      }
    }
    if (group) group.attempts++;
    const brokenGroup = group && ((group.type === 'case' && group.passage.length === 0) || (group.type === 'emq' && group.options.length < 3));
    if (brokenGroup) {
      issues.push({ label, line: i + 1, reason: `belongs to ${group!.label}, which is incomplete (see the ${group!.label} message)` });
    } else {
      const out = parseBlock(rows, group, extraImages, pre.entries, phCounter);
      if (out.q) {
        const visSig = out.q.promptBlocks
          ? out.q.promptBlocks
              .map(b => b.type === 'image' ? b.src : b.type === 'svg' ? `${b.svg.length}:${b.svg.slice(0, 64)}` : b.type === 'html' ? `${b.html.length}:${b.html.slice(0, 64)}` : b.type === 'placeholder' ? b.placeholder.raw : '')
              .filter(Boolean).join('|')
          : '';
        const key = norm(out.q.question + (out.q.passage ? '\u0001' + out.q.passage : '') + (visSig ? '\u0002' + visSig : ''));
        const prev = seen.get(key);
        if (prev) duplicates.push(`${label} repeats ${prev}`); else seen.set(key, label);
        questions.push(out.q);
        if (out.q.pendingPlaceholders?.length) bookImagePlaceholders.push(...out.q.pendingPlaceholders);
        const k = out.q.kind ?? 'single';
        kinds[k] = (kinds[k] ?? 0) + 1;
      } else {
        issues.push({ label, line: i + 1, reason: out.reason || 'Not in the required format' });
        if (out.needImage) needsImages.push({ label, ref: out.needImage });
      }
    }
    i = j;
  }
  closeGroup();
  const res: McqParseResult = { questions, issues, duplicates, kinds, needsImages };
  if (bookImagePlaceholders.length > 0) res.bookImagePlaceholders = bookImagePlaceholders;
  return res;
}

/** True when the text contains strong MCQ markers (prevents false AI-generation fallback). */
export function hasMcqMarkers(text: string): boolean {
  const clean = preprocessRawQuizInput(String(text || ''));
  if (!clean.trim()) return false;
  if (/^\s*(?:Q\s*[.:]?\s*\d+\s*(?:\([EMH]\))?\.|(?:CASE|EMQ)\s+\d+|Type\s*[-–—:]\s*(?:SINGLE|MULTIPLE|TRUE_FALSE|ASSERTION|STATEMENT|MATCH|SEQUENCE|CASE|IMAGE|FILL_BLANK|NEGATIVE|NUMERICAL|CLINICAL|MATRIX|EXTENDED))/im.test(clean)) {
    return true;
  }
  const hasA = /^\s*\(a\)\s+\S/im.test(clean);
  const hasB = /^\s*\(b\)\s+\S/im.test(clean);
  const hasAns = /^\s*Answer\s*[-–—:]/im.test(clean);
  return hasA && hasB && hasAns;
}

/** True when the text looks like formatted MCQs and must be parsed offline (never sent to AI generation). */
export function looksLikeQuestions(text: string): boolean {
  const clean = preprocessRawQuizInput(String(text || ''));
  return clean.split(/\r?\n/).some(l => Q_LINE.test(cleanLine(l))) || hasMcqMarkers(clean);
}

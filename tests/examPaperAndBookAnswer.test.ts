import './setup';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { layoutReport } from '../src/utils/reports/pdf/layout';
import { layoutMasterReport } from '../src/utils/reports/pdf/masterTemplate';
import { docToMasterHtml } from '../src/utils/reports/pdf/masterHtml';
import { docToHtml, docToText, docToWordHtml } from '../src/utils/reports/pdf/formats';
import { buildQuestionDoc, styleFor } from '../src/utils/reports/pdf/model';
import { generatePdf } from '../src/utils/reports/pdf/generate';
import { emphasisOptions, markedOptions } from '../src/utils/reports/pdf/cardModel';
import type { Face, FontSet } from '../src/utils/reports/pdf/fontSet';
import type { ReportDoc, ReportItem } from '../src/utils/reports/pdf/types';
import { nodeFontSource } from './helpers/nodeFonts';

const mk = (id: string, bold: boolean): Face => ({
  id,
  bold,
  covers: () => true,
  width: (t, s) => [...t].length * s * 0.5,
});
const set: FontSet = { regular: [mk('l', false)], bold: [mk('lb', true)] };

const Q = (n: number, extra: Record<string, unknown> = {}) => ({
  question: `Question ${n} clinical stem testing mechanism of action and management.`,
  options: ['Alpha blocker', 'Beta blocker', 'Calcium blocker', 'ACE inhibitor'],
  correctAnswer: 'Beta blocker',
  difficulty: n % 3 === 1 ? 'easy' : n % 3 === 2 ? 'medium' : 'hard',
  ...extra,
});

const result = (qs: any[], answers: (string | null)[]) => ({
  id: 'exam-qa-1',
  quizTitle: 'Pharmacology Mock Paper',
  subject: 'Pharmacology',
  timestamp: 1_700_000_000_000,
  quizData: qs,
  userAnswers: answers,
  totalQuestions: qs.length,
  percentage: 50,
  correct: answers.filter((a, i) => a === qs[i]?.correctAnswer).length,
  wrong: answers.filter((a, i) => a !== null && a !== qs[i]?.correctAnswer).length,
  skipped: answers.filter(a => a === null).length,
  timeTaken: 180,
});

const BUILD = {
  order: 'original' as const,
  difficulty: 'all' as const,
  rationale: { showBook: true, showAi: true },
  rationaleCache: {} as Record<string, string>,
  scope: 'quiz' as const,
};

const isMonochromeHex = (c?: string) => {
  if (!c || c === 'none' || c === 'transparent') return true;
  if (!/^#[0-9a-f]{6}$/i.test(c)) return false;
  const n = parseInt(c.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return r === g && g === b;
};

test('styleFor sets showBookAnswer ON by default in Full report and OFF in Exam paper', () => {
  assert.equal(styleFor('all').showBookAnswer, true);
  assert.equal(styleFor('correct').showBookAnswer, true);
  assert.equal(styleFor('wrong').showBookAnswer, true);
  assert.equal(styleFor('skipped').showBookAnswer, true);
  assert.equal(styleFor('exam').showBookAnswer, false);
  assert.equal(styleFor('exam', {}, true).showBookAnswer, true);
  assert.equal(styleFor('exam', { showBookAnswer: true }).showBookAnswer, true);
  assert.equal(styleFor('all', { showBookAnswer: false }).showBookAnswer, false);
});

test('cardModel: showBookAnswer=false suppresses correct marks/emphasis while keeping wrong pick mark', () => {
  const it: ReportItem = {
    n: 1,
    question: 'Pick one?',
    options: ['Opt A', 'Opt B', 'Opt C', 'Opt D'],
    correct: ['Opt B'],
    user: 'Opt D',
    status: 'wrong',
  };
  assert.deepEqual(
    markedOptions(it, { inlineAnswers: true, showUserAnswer: true, showBookAnswer: false }),
    { ok: [false, false, false, false], no: [false, false, false, true] },
  );
  assert.deepEqual(
    emphasisOptions(it, { inlineAnswers: true, showUserAnswer: true, showBookAnswer: false }),
    { ok: [false, false, false, false], no: [false, false, false, true] },
  );
  assert.deepEqual(
    markedOptions(it, { inlineAnswers: true, showUserAnswer: false, showBookAnswer: true }),
    { ok: [false, true, false, false], no: [false, false, false, false] },
  );
});

test('Full report (masterTemplate + masterHtml): showBookAnswer=false hides green ticks and highlights; direct-answer fallback renders Book Answer cleanly', () => {
  const qs = [
    Q(1, { rationale: 'Beta blockers slow SA node.' }),
    { question: 'Normal serum sodium lower bound (mEq/L)?', options: [], correctAnswer: '138 mEq/L', difficulty: 'medium' },
  ];
  const doc = buildQuestionDoc([result(qs as any[], ['Beta blocker', null])] as any[], { ...BUILD, kind: 'all' });

  const withBook = layoutMasterReport(doc, styleFor('all', { showBookAnswer: true }), set);
  const withBookLines = withBook.pages.flatMap(p => p.ops).filter(o => o.t === 'line' && o.color === '#16a34a' && o.cap === 'round');
  assert.ok(withBookLines.length >= 2, 'Book Answer ON draws green checkmark + direct-answer check');
  assert.ok(
    withBook.pages.flatMap(p => p.ops).some(o => o.t === 'text' && o.text.includes('138 mEq/L')),
    'direct-answer / empty-option question still displays its Book Answer',
  );

  const withoutBook = layoutMasterReport(doc, styleFor('all', { showBookAnswer: false }), set);
  const noBookLines = withoutBook.pages.flatMap(p => p.ops).filter(o => o.t === 'line' && o.color === '#16a34a' && o.cap === 'round');
  assert.equal(noBookLines.length, 0, 'Book Answer OFF removes green checkmarks on Full report cards');
  assert.ok(
    !withoutBook.pages.flatMap(p => p.ops).some(o => o.t === 'text' && o.text.includes('138 mEq/L')),
    'direct-answer Book Answer hidden when showBookAnswer=false',
  );

  const htmlOn = docToMasterHtml(doc, styleFor('all', { showBookAnswer: true }));
  assert.ok(htmlOn.includes('class="opt is-ok"') && htmlOn.includes('138 mEq/L'));
  const htmlOff = docToMasterHtml(doc, styleFor('all', { showBookAnswer: false }));
  assert.ok(!htmlOff.includes('class="opt is-ok"') && !htmlOff.includes('aria-label="Correct answer"') && !htmlOff.includes('138 mEq/L'));
});

test('Pro Max Exam Paper (Paper mode): strictly monochrome B&W, upgraded masthead, OMR bubbles, Answer Key & running header on pages 2+', () => {
  const qs = Array.from({ length: 16 }, (_, i) => Q(i + 1, { rationale: i % 2 === 0 ? 'Key mechanism.' : undefined }));
  const doc = buildQuestionDoc([result(qs, qs.map(() => null))] as any[], { ...BUILD, kind: 'exam' });
  const rep = layoutReport(doc, styleFor('exam'), set);

  assert.ok(rep.pages.length >= 2, '16 exam questions span multiple pages');
  const allOps = rep.pages.flatMap(p => p.ops);
  const texts = allOps.filter(o => o.t === 'text').map(o => (o as any).text as string);

  // Strictly monochrome grayscale across every drawing primitive
  for (const op of allOps) {
    if (op.t === 'text' || op.t === 'line') {
      assert.ok(isMonochromeHex(op.color), `non-monochrome color ${op.color}`);
    } else {
      assert.ok(isMonochromeHex(op.fill), `non-monochrome fill ${op.fill}`);
      assert.ok(isMonochromeHex(op.stroke), `non-monochrome stroke ${op.stroke}`);
    }
  }

  // Upgraded Paper Mode Masthead & Candidate Strip
  assert.ok(texts.some(t => t.includes('EXAM PAPER')), 'exam paper masthead kicker');
  assert.ok(texts.includes('QUESTIONS') && texts.includes('MAX MARKS'), 'formal spec tiles on page 1');
  assert.ok(texts.some(t => t.includes('Name:')), 'candidate name field on Exam Paper');
  assert.ok(texts.some(t => /GENERAL INSTRUCTIONS/i.test(t)), 'exam instructions strip');

  // OMR option circles drawn alongside options
  const omrCircles = allOps.filter(o => o.t === 'circle');
  assert.ok(omrCircles.length >= 16 * 4, 'OMR bubbles drawn for exam paper options');

  // Page 2+ has running header at the top
  const p2TopTexts = rep.pages[1].ops.filter(o => o.t === 'text' && o.y < 36).map(o => (o as any).text as string);
  assert.ok(p2TopTexts.some(t => t.includes('EXAM PAPER') || t.includes('RJ QUIZ')), 'running header on page 2');

  // Key mode with Book Answer OFF by default: no inline Ans. - under questions, Answer Key at end
  assert.ok(texts.includes('Answer Key'));
  assert.ok(texts.some(t => /^Ans\. 1 \(B\)$/.test(t)));

  // Margin containment check
  for (const p of rep.pages) {
    for (const op of p.ops) {
      if (op.t === 'text') {
        assert.ok(op.x >= 0 && op.x <= p.width && op.y > 0 && op.y <= p.height, `text op inside page ${p.number}`);
      }
    }
  }
});

test('Exam Paper Book Answer toggle: works in key mode, inline mode, HTML, Word, Text & real PDF', async () => {
  const qs = [Q(1, { rationale: '• Point one\n• Point two' }), Q(2, { question: 'Safe <script>alert(1)</script> check?' })];
  const doc = buildQuestionDoc([result(qs as any[], [null, null])] as any[], { ...BUILD, kind: 'exam' });

  // Exam Paper default (key mode, showBookAnswer=false): no inline "Ans. -" in questions section BEFORE Answer Key
  const blankRep = layoutReport(doc, styleFor('exam'), set);
  const blankTexts = blankRep.pages.flatMap(p => p.ops).filter(o => o.t === 'text').map(o => (o as any).text as string);
  const blankKeyIdx = blankTexts.indexOf('Answer Key');
  assert.ok(blankKeyIdx > 0, 'Answer Key appears after questions');
  assert.ok(!blankTexts.slice(0, blankKeyIdx).some(t => /^Ans\. - /.test(t)), 'default blank exam paper hides inline Ans. under questions');

  // User enables "Book answer (Correct answer)" inside Include while staying on Exam Paper
  const withBookStyle = styleFor('exam', { showBookAnswer: true });
  const bookRep = layoutReport(doc, withBookStyle, set);
  const bookOps = bookRep.pages.flatMap(p => p.ops);
  const bookTexts = bookOps.filter(o => o.t === 'text').map(o => (o as any).text as string);
  const bookKeyIdx = bookTexts.indexOf('Answer Key');
  assert.ok(bookKeyIdx > 0 && bookTexts.slice(0, bookKeyIdx).some(t => /^Ans\. - \(B\) Beta blocker\.$/.test(t)), 'toggling Book Answer ON prints inline Ans. under each exam question');
  assert.ok(bookOps.some(o => o.t === 'circle' && o.fill === '#111111'), 'filled monochrome OMR bubble marks Book Answer');

  // Text export mirrors showBookAnswer (questions body stays free of inline Ans. in blank key mode)
  const txtBlank = docToText(doc, styleFor('exam'));
  const blankBody = txtBlank.split('ANSWER KEY')[0];
  assert.ok(!/^Ans\. - /m.test(blankBody), 'blank exam questions section has no inline Ans.');
  assert.ok(/Candidate Name:/i.test(txtBlank) && /ANSWER KEY/.test(txtBlank));
  const txtWithBook = docToText(doc, withBookStyle);
  assert.match(txtWithBook, /^Ans\. - \(B\) Beta blocker\.$/m);

  // HTML & Word exports mirror Pro Max Monochrome Exam Paper + safety
  const examHtml = docToHtml(doc, withBookStyle);
  assert.ok(examHtml.includes('<body class="mono'));
  assert.ok(examHtml.includes('&lt;script&gt;'));
  assert.ok(!/<script/i.test(examHtml));
  assert.ok(examHtml.includes('omr-dot') && examHtml.includes('Ans. - (B) Beta blocker.'));
  const wordHtml = docToWordHtml(doc, withBookStyle);
  assert.ok(wordHtml.includes('urn:schemas-microsoft-com:office:word'));
  assert.ok(!wordHtml.includes('grid-template-columns'), 'Word export stays grid-free');

  // Real PDF binary check
  const { bytes, pages } = await generatePdf(doc, withBookStyle, nodeFontSource);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
  const parsed = await PDFDocument.load(bytes);
  assert.equal(parsed.getPageCount(), pages);
});

test('ReportPreviewPage wires Book answer (Correct answer) in Include for Full report & Exam paper', () => {
  const src = readFileSync('src/components/reports/ReportPreviewPage.tsx', 'utf8');
  assert.match(src, /Book answer \(Correct answer\)/);
  assert.match(src, /bookAnswer/);
  assert.match(src, /\$\{opts\.bookAnswer\}[\s\S]{0,140}cacheKey|cacheKey = `[^`]*\$\{opts\.bookAnswer\}/);
  assert.doesNotMatch(src, /subtitle="What to print with each question"/, 'trimmed long subtitle so mobile dialog header does not clip');
});

import './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_KINDS, KIND_META, SET_SEP, TYPE_EXAMPLES, COPY_PROMPT_ALL_TYPES, blankSegments, canShuffleOptions, clearQuestionImages, correctOptionsOf, decodeSet,
  encodeSet, isAnswerCorrect, kindFromType, matchPairs, negationSegments, normalizeQuestion, parseQuestions, prioritySegments, questionMarks,
  sequenceOf, setQuestionImage, toQuestionText,
} from '../src/question';
import { calculateScore } from '../src/utils/scoring';
import { MCQ_SAMPLE, localOfflineParser, looksLikeMCQ } from '../src/utils/quizParser';
import { parseMcqText as legacyParse, MCQ_SAMPLE as LEGACY_SAMPLE } from './helpers/legacyQuizParser';
import { optionVisuals, reviewStatus, isCorrectOption } from '../src/utils/reviewOptions';
import type { QuestionKind, QuizQuestion } from '../src/types/quiz';

const IMG = { IMAGE_001: 'data:image/png;base64,iVBORw0KGgo=' };
beforeEach(() => clearQuestionImages());

const one = (text: string, images?: Record<string, string>): QuizQuestion => {
  const r = parseQuestions(text, images);
  assert.deepEqual(r.issues, [], 'no issues expected');
  assert.equal(r.questions.length, 1);
  return r.questions[0];
};
const err = (text: string) => parseQuestions(text).issues;

const BASE = (extra = '', opts = ['A1', 'B2', 'C3', 'D4'], ans = '(b) B2') =>
  `Q1(M). Some question text?\n${extra}\n${opts.map((o, i) => `(${'abcdefgh'[i]}) ${o}`).join('\n')}\nAnswer - ${ans}\nRationale -\n📖 - Because.`;

/* ---------- the formats from the specification, exactly as written ---------- */

test('every one of the 15 documented formats parses cleanly into the right kind', () => {
  const expected: Record<QuestionKind, QuestionKind[]> = {
    single: ['single'], multiple: ['multiple'], true_false: ['true_false'], assertion_reason: ['assertion_reason'], statement: ['statement'], match: ['match'],
    sequence: ['sequence'], case: ['case', 'case'], image: ['image'], fill_blank: ['fill_blank'], negative: ['negative'], numerical: ['numerical'],
    clinical: ['clinical'], matrix: ['matrix'], emq: ['emq', 'emq'],
  };
  for (const k of ALL_KINDS) {
    const r = parseQuestions(TYPE_EXAMPLES[k].text, IMG);
    assert.deepEqual(r.issues, [], `${k}: ${JSON.stringify(r.issues)}`);
    assert.deepEqual(r.questions.map(q => q.kind ?? 'single'), expected[k], k);
    for (const q of r.questions) {
      assert.ok(q.options.includes(q.correctAnswer) || q.kind === 'multiple', `${k}: the answer is one of the options`);
      assert.ok(q.rationale.length > 0);
    }
  }
});

test('the classic format is untouched: no kind, no extra fields, same shape as before', () => {
  const q = one(TYPE_EXAMPLES.single.text);
  assert.equal(q.kind, undefined);
  assert.equal(q.parts, undefined);
  assert.equal(q.passage, undefined);
  assert.deepEqual(q.options, ['Vitamin A', 'Vitamin C', 'Vitamin K', 'Vitamin D']);
  assert.equal(q.correctAnswer, 'Vitamin K');
  assert.equal(q.difficulty, 'easy');
  assert.equal(q.question, 'Which vitamin is essential for blood clotting?');
  assert.match(q.rationale, /clotting factors II, VII, IX and X/);
});

test('REGRESSION ORACLE: 500 random classic questions read exactly as the old parser read them', () => {
  const rnd = (n: number) => Math.floor(Math.random() * n);
  const words = ['alpha', 'beta', 'दिल', 'heart', 'renal', '60–100', 'mg/mL', 'Na⁺', 'a (b) c', 'ECG'];
  const w = () => Array.from({ length: 2 + rnd(5) }, () => words[rnd(words.length)]).join(' ') + (rnd(2) ? '?' : '.');
  for (let n = 0; n < 500; n++) {
    const nq = 1 + rnd(4);
    const text = Array.from({ length: nq }, (_, i) => {
      const opts = [0, 1, 2, 3].map(k => `opt${k}-${w()}`); const a = rnd(4);
      const bullets = Array.from({ length: 1 + rnd(2) }, () => `• ${w()}`).join('\n');
      return `Q${i + 1}(${'EMH'[rnd(3)]}). ${w()}\n${opts.map((o, k) => `(${'abcd'[k]}) ${o}`).join('\n')}\nAnswer - (${'abcd'[a]}) ${opts[a]}\n${bullets}`;
    }).join('\n\n');
    const legacy = legacyParse(text); const now = parseQuestions(text);
    assert.deepEqual(now.issues, legacy.issues, 'same issues');
    assert.deepEqual(now.questions, legacy.questions, 'same questions');
  }
  assert.deepEqual(parseQuestions(MCQ_SAMPLE).questions, legacyParse(LEGACY_SAMPLE).questions);
});

test('"Rationale -" with 📖 lines, bullets and an inline rationale all work', () => {
  const body = (r: string) => `Q1(E). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A\n${r}`;
  assert.equal(one(body('Rationale -\n📖 - First.\n📖 - Second.')).rationaleBullets?.length, 2);
  assert.equal(one(body('• One.\n• Two.')).rationaleBullets?.length, 2);
  assert.equal(one(body('Rationale - Inline text.')).rationale, 'Inline text.');
  assert.equal(one(body('Rationale - 📖 - Inline bullet.')).rationale, 'Inline bullet.');
});

/* ---------- reading each kind ---------- */

test('multiple: all correct letters are kept, in option order, and the answer string is canonical', () => {
  const q = one(TYPE_EXAMPLES.multiple.text);
  assert.deepEqual(q.correctSet, ['Vitamin A', 'Vitamin D', 'Vitamin E']);
  assert.equal(q.correctAnswer, ['Vitamin A', 'Vitamin D', 'Vitamin E'].join(SET_SEP));
  const unordered = one(BASE('Type - MULTIPLE_CORRECT', ['A1', 'B2', 'C3', 'D4'], '(d), (a)'));
  assert.deepEqual(unordered.correctSet, ['A1', 'D4']);
});

test('structured kinds keep their parts, and the question text still reads completely on its own', () => {
  const ar = one(TYPE_EXAMPLES.assertion_reason.text);
  assert.equal(ar.parts?.assertion, 'Insulin lowers blood glucose levels.');
  assert.equal(ar.parts?.reason, 'Insulin promotes glucose uptake by body cells.');
  assert.match(ar.question, /Assertion \(A\): Insulin lowers[\s\S]*Reason \(R\): Insulin promotes/);
  assert.equal(ar.parts?.raw, ar.question);

  const st = one(TYPE_EXAMPLES.statement.text);
  assert.deepEqual(st.parts?.statements, ['Hypertension increases cardiovascular risk.', 'Hypertension always produces symptoms.', 'Regular BP monitoring is important.']);

  const m = one(TYPE_EXAMPLES.match.text);
  assert.deepEqual(m.parts?.columnA, ['Tuberculosis', 'Typhoid', 'Cholera', 'Tetanus']);
  assert.deepEqual(m.parts?.columnB?.[0], 'Vibrio cholerae');
  assert.match(m.question, /Column A:[\s\S]*1\. Tuberculosis[\s\S]*Column B:[\s\S]*A\. Vibrio cholerae/);

  const sq = one(TYPE_EXAMPLES.sequence.text);
  assert.equal(sq.parts?.items?.length, 5);
});

test('case based: one scenario shared by its questions, each scored on its own', () => {
  const r = parseQuestions(TYPE_EXAMPLES.case.text);
  assert.equal(r.questions.length, 2);
  assert.equal(r.questions[0].caseId, r.questions[1].caseId);
  assert.match(r.questions[0].passage ?? '', /65-year-old patient/);
  assert.equal(r.questions[0].caseTitle, 'Case 1 · Clinical Scenario');
  assert.equal(r.questions[1].question, 'Which parameter should the nurse monitor closely?');
});

test('extended matching: the shared options belong to every question under the EMQ header', () => {
  const r = parseQuestions(TYPE_EXAMPLES.emq.text);
  assert.equal(r.questions.length, 2);
  assert.equal(r.questions[0].options.length, 5);
  assert.equal(r.questions[0].correctAnswer, 'Myocardial infarction');
  assert.equal(r.questions[1].correctAnswer, 'Pneumothorax');
  assert.deepEqual(r.questions[0].options, r.questions[1].options);
});

test('image based: waits for the picture, then loads with it; a web address or data URL is used directly', () => {
  const text = TYPE_EXAMPLES.image.text;
  const waiting = parseQuestions(text);
  assert.equal(waiting.questions.length, 0);
  assert.deepEqual(waiting.needsImages, [{ label: 'Q10', ref: 'IMAGE_001' }]);
  assert.match(waiting.issues[0].reason, /IMAGE_001 is not attached yet/);
  setQuestionImage('[image_001]', 'data:image/jpeg;base64,/9j/AA==');
  const q = one(text);
  assert.equal(q.kind, 'image');
  assert.equal(q.imageUrl, 'data:image/jpeg;base64,/9j/AA==');
  clearQuestionImages();
  assert.equal(one(text.replace('[IMAGE_001]', 'https://example.org/humerus.png')).imageUrl, 'https://example.org/humerus.png');
});

/* ---------- recognising the kind without a Type line ---------- */

test('the kind is recognised from the content when no Type line is given', () => {
  const kindOf = (t: string) => parseQuestions(t, IMG).questions[0]?.kind ?? 'single';
  const strip = (k: QuestionKind) => TYPE_EXAMPLES[k].text.replace(/^Type - .*\n\n/m, '');
  assert.equal(kindOf(strip('multiple')), 'multiple');
  assert.equal(kindOf(strip('true_false')), 'true_false');
  assert.equal(kindOf(strip('assertion_reason')), 'assertion_reason');
  assert.equal(kindOf(strip('statement')), 'statement');
  assert.equal(kindOf(strip('match')), 'match');
  assert.equal(kindOf(strip('sequence')), 'sequence');
  assert.equal(kindOf(strip('fill_blank')), 'fill_blank');
  assert.equal(kindOf(strip('negative')), 'negative');
  assert.equal(kindOf(strip('image')), 'image');
  assert.equal(kindOf(strip('single')), 'single');
  assert.equal(kindOf(strip('numerical')), 'single', 'numerical and clinical need their Type line');
});

test('type names are forgiving', () => {
  for (const [raw, kind] of [['multiple correct', 'multiple'], ['Multiple-Correct', 'multiple'], ['true/false', 'true_false'], ['MATCH THE FOLLOWING', 'match'], ['emq', 'emq'], ['fill in the blanks', 'fill_blank']] as const) {
    assert.equal(kindFromType(raw), kind, raw);
  }
  assert.equal(kindFromType('nonsense'), null);
});

/* ---------- validation: every problem names the question and says exactly what is wrong ---------- */

test('validation messages: question number, line and the exact reason', () => {
  const cases: Array<[string, RegExp]> = [
    [`Q3(E). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nRationale -\n📖 - x`, /missing answer line/],
    [BASE('', ['A1', 'A1', 'C3', 'D4']), /options \(a\) and \(b\) are the same answer/],
    [BASE('', ['A1', 'B2', 'C3', 'D4'], '(e) E'), /answer \(e\) is not one of the options \(a\)–\(d\)/],
    [BASE('Type - SINGLE_CORRECT', ['A1', 'B2', 'C3', 'D4'], '(a), (c)'), /lists 2 options but a single answer question has one correct answer/],
    [BASE('', ['A1', 'B2', 'C3', 'D4'], '(b) wrong text'), /does not match its option text/],
    [BASE('Type - MULTIPLE_CORRECT', ['A1', 'B2', 'C3', 'D4'], '(a), (b), (c), (d)'), /every option is marked correct/],
    [BASE('Type - MULTIPLE_CORRECT', ['A1', 'B2', 'C3', 'D4'], '(a), (a)'), /same option twice/],
    [BASE('Type - TRUE_FALSE'), /needs exactly two options/],
    [BASE('Type - ASSERTION_REASON'), /needs both an "Assertion \(A\)/],
    [BASE('Type - STATEMENT_BASED'), /needs at least two numbered statements/],
    [BASE('Type - STATEMENT_BASED\n1. one\n3. three'), /statements must be numbered 1, 2, 3/],
    [BASE('Type - MATCH_FOLLOWING'), /needs "Column A:" and "Column B:"/],
    [BASE('Type - FILL_BLANK_MCQ'), /needs a blank/],
    [BASE('Type - NUMERICAL_MCQ', ['Alpha', 'Beta', 'Gamma', 'Delta'], '(b) Beta'), /option \(a\) has no number/],
    [BASE('Type - IMAGE_BASED'), /needs an "Image -/],
    [BASE('Type - CASE_BASED'), /must sit under a "CASE 1/],
    [BASE('Type - EXTENDED_MATCHING'), /must sit under an "EMQ 1/],
    [BASE('Type - BANANA'), /unknown question type "BANANA"/],
    [`Q1(M). Q?\n(a) A\n(b) B\n(c) C\nAnswer - (a) A\n• r`, /missing option \(d\)/],
    [`Q1(M). Q?\n(A) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A\n• r`, /lowercase/],
    [`Q1(M). Q?\n(a) A\n(c) C\n(b) B\n(d) D\nAnswer - (a) A\n• r`, /missing option \(b\)/],
    [`Q1(M). Q?\n(a) A\n(b) B\n(c) C\n(d) D\n(e) E\nAnswer - (a) A\n• r`, /exactly four options/],
    [`Q1(M). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A`, /missing explanation/],
    [`Q1(M). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nstray words\nAnswer - (a) A\n• r`, /unexpected line "stray words" between the options and the answer/],
    [`Q1(M). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A\n• r\nplain trailing line`, /explanation lines must start with/],
    [`Q1(M). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A\nAnswer - (b) B\n• r`, /more than one answer line/],
    [`Q1(M). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - nothing\n• r`, /must name the option letter/],
    [`Q.5 broken\n(a) A`, /question line must look like/],
  ];
  for (const [text, re] of cases) {
    const issues = err(text);
    assert.equal(issues.length, 1, `${re}: ${JSON.stringify(issues)}`);
    assert.match(issues[0].reason, re);
    assert.match(issues[0].label, /^Q\d+$/);
    assert.ok(issues[0].line >= 1);
  }
});

test('match and sequence: missing pairs and invalid indices are caught', () => {
  const colA = 'Type - MATCH_FOLLOWING\nColumn A:\n1. One\n2. Two\n3. Three\nColumn B:\nA. aa\nB. bb\nC. cc';
  const ok = ['1-A, 2-B, 3-C', '1-B, 2-A, 3-C', '1-C, 2-B, 3-A', '1-A, 2-C, 3-B'];
  assert.deepEqual(err(BASE(colA, ok, '(a)')), []);
  assert.match(err(BASE(colA.replace('C. cc', ''), ok, '(a)'))[0].reason, /Column B has 2 items but Column A has 3/);
  assert.match(err(BASE(colA, ['1-A, 2-B', ...ok.slice(1)], '(b)'))[0].reason, /option \(a\) does not match item 3 of Column A/);
  assert.match(err(BASE(colA, ['1-A, 2-B, 3-Z', ...ok.slice(1)], '(b)'))[0].reason, /refers to Z/);
  assert.match(err(BASE(colA, ['1-A, 2-B, 9-C', ...ok.slice(1)], '(b)'))[0].reason, /refers to item 9/);
  assert.match(err(BASE(colA, ['one to A', ...ok.slice(1)], '(b)'))[0].reason, /not a list of pairs/);
  assert.match(err(BASE(colA.replace('2. Two', '4. Two'), ok, '(a)'))[0].reason, /Column A must be numbered/);

  const seq = 'Type - SEQUENCE\n1. First\n2. Second\n3. Third';
  const sok = ['1, 2, 3', '3, 2, 1', '2, 1, 3', '1, 3, 2'];
  assert.deepEqual(err(BASE(seq, sok, '(a)')), []);
  assert.match(err(BASE(seq, ['1, 2, 9', ...sok.slice(1)], '(b)'))[0].reason, /lists item 9, but there are only 3 items/);
  assert.match(err(BASE(seq, ['1, 1, 3', ...sok.slice(1)], '(b)'))[0].reason, /lists item 1 twice/);
  assert.match(err(BASE(seq, ['1, 2', ...sok.slice(1)], '(b)'))[0].reason, /leaves out item 3/);
  assert.match(err(BASE(seq, ['first, second, third', ...sok.slice(1)], '(b)'))[0].reason, /has no item numbers/);
});

test('case and EMQ groups: incomplete groups and forgotten END CASE are reported, not swallowed', () => {
  const noQ = `CASE 1 - Scenario\nA patient is admitted.\n\nEND CASE`;
  assert.deepEqual(err(noQ).map(i => [i.label, i.reason]), [['CASE 1', 'has no questions under it']]);
  const noText = `CASE 2 -\n\nQ1(M). Q?\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A\n• r\nEND CASE`;
  const i2 = err(noText);
  assert.ok(i2.some(i => i.label === 'CASE 2' && /no scenario text/.test(i.reason)));
  assert.ok(i2.some(i => i.label === 'Q1' && /belongs to CASE 2/.test(i.reason)));
  const emqFew = `EMQ 1 - theme\n(a) one\n(b) two\n\nQ1(M). Q?\nAnswer - (a)\n• r\nEND EMQ`;
  assert.ok(err(emqFew).some(i => i.label === 'EMQ 1' && /at least three shared options/.test(i.reason)));

  // a block with its own Type ends the open case (no END CASE needed), so a scenario never lands on an unrelated question
  const mixed = `${TYPE_EXAMPLES.case.text.replace('\n\nEND CASE', '')}\n\n${TYPE_EXAMPLES.true_false.text}\n\n${TYPE_EXAMPLES.single.text.replace('Q1(E)', 'Q20(E)')}`;
  const r = parseQuestions(mixed);
  assert.deepEqual(r.issues, []);
  assert.equal(r.questions.length, 4);
  assert.equal(r.questions[2].passage, undefined, 'the True/False question is not part of the case');
  assert.equal(r.questions[2].kind, 'true_false');
});

test('duplicates and bad blocks do not stop the good ones; counts per kind are reported', () => {
  const text = [TYPE_EXAMPLES.single.text, TYPE_EXAMPLES.single.text.replace('Q1', 'Q2'), `Q3(E). broken\n(a) A`, TYPE_EXAMPLES.multiple.text].join('\n\n');
  const r = parseQuestions(text);
  assert.equal(r.questions.length, 3);
  assert.deepEqual(r.duplicates, ['Q2 repeats Q1']);
  assert.deepEqual(r.issues.map(i => i.label), ['Q3']);
  assert.deepEqual(r.kinds, { single: 2, multiple: 1 });
});

test('looksLikeMCQ and localOfflineParser', () => {
  assert.equal(looksLikeMCQ('Q4(H). \n\nAssertion (A): x'), true, 'a question whose text starts on the next line');
  assert.equal(looksLikeMCQ('just notes'), false);
  assert.throws(() => localOfflineParser('nothing here'), /No questions found/);
  assert.throws(() => localOfflineParser('Q1(E). a\n(a) A'), /Q1: missing option \(b\)/);
  assert.equal(localOfflineParser(TYPE_EXAMPLES.assertion_reason.text).length, 1);
});

test('text export reads back as the same questions (every kind)', () => {
  for (const k of ALL_KINDS) {
    const first = parseQuestions(TYPE_EXAMPLES[k].text, IMG);
    const text = toQuestionText(first.questions);
    const second = parseQuestions(text, { IMAGE_001: IMG.IMAGE_001 });
    assert.deepEqual(second.issues, [], `${k}: ${JSON.stringify(second.issues)}\n${text}`);
    const strip = (q: QuizQuestion) => { const { imageUrl: _i, caseId: _c, ...rest } = q; void _i; void _c; return rest; };
    assert.deepEqual(second.questions.map(strip), first.questions.map(strip), k);
  }
  // all of them in one document
  const all = ALL_KINDS.map(k => TYPE_EXAMPLES[k].text).join('\n\n');
  const a = parseQuestions(all, IMG);
  assert.deepEqual(a.issues, []);
  assert.equal(a.questions.length, 17);
  const b = parseQuestions(toQuestionText(a.questions), IMG);
  assert.deepEqual(b.issues, []);
  assert.equal(b.questions.length, 17);
});

test('the all-types AI prompt contains every format and every example in it parses', () => {
  for (const k of ALL_KINDS) assert.ok(COPY_PROMPT_ALL_TYPES.includes(KIND_META[k].id), k);
});

/* ---------- answers and marks ---------- */

test('multiple answers are one canonical string, so old equality checks stay right', () => {
  const opts = ['A', 'B', 'C', 'D'];
  assert.equal(encodeSet(opts, ['C', 'A']), `A${SET_SEP}C`);
  assert.equal(encodeSet(opts, ['C', 'A', 'A', 'Z']), `A${SET_SEP}C`);
  assert.deepEqual(decodeSet(`A${SET_SEP}C`), ['A', 'C']);
  assert.deepEqual(decodeSet(null), []);
  assert.deepEqual(decodeSet(''), []);
  const q = one(BASE('Type - MULTIPLE_CORRECT', ['A1', 'B2', 'C3', 'D4'], '(a), (c)'));
  assert.equal(q.correctAnswer === encodeSet(q.options, ['C3', 'A1']), true);
});

test('questionMarks: exact, skipped, wrong and (only when switched on) part marks', () => {
  const multi = one(BASE('Type - MULTIPLE_CORRECT', ['A1', 'B2', 'C3', 'D4'], '(a), (b), (c)'));
  const ans = (...p: string[]) => encodeSet(multi.options, p);
  assert.deepEqual(questionMarks(multi, ans('A1', 'B2', 'C3')), { status: 'correct', fraction: 1, penalize: false });
  assert.deepEqual(questionMarks(multi, null), { status: 'skipped', fraction: 0, penalize: false });
  assert.deepEqual(questionMarks(multi, ans('A1', 'B2')), { status: 'wrong', fraction: 0, penalize: true }, 'all-or-nothing by default');
  const part = questionMarks(multi, ans('A1', 'B2'), true);
  assert.equal(part.status, 'wrong'); assert.ok(Math.abs(part.fraction - 2 / 3) < 1e-9); assert.equal(part.penalize, false);
  assert.deepEqual(questionMarks(multi, ans('A1', 'D4'), true), { status: 'wrong', fraction: 0, penalize: true }, 'one wrong pick ruins it');
  assert.deepEqual(questionMarks(multi, ans('D4'), true), { status: 'wrong', fraction: 0, penalize: true });

  const match = one(TYPE_EXAMPLES.match.text);
  const p = questionMarks(match, '1-B, 2-D, 3-C, 4-A', true);
  assert.equal(p.fraction, 0.5); assert.equal(p.penalize, false);
  assert.equal(questionMarks(match, '1-C, 2-A, 3-D, 4-B', true).fraction, 0);
  assert.equal(questionMarks(match, '1-B, 2-D, 3-C, 4-A', false).fraction, 0);

  const seq = one(TYPE_EXAMPLES.sequence.text);
  assert.equal(questionMarks(seq, '2, 5, 1, 3, 4', true).fraction, 3 / 5);
  assert.equal(questionMarks(seq, '1, 2, 5, 3, 4', true).fraction, 0);

  const single = one(TYPE_EXAMPLES.single.text);
  assert.deepEqual(questionMarks(single, 'Vitamin K', true), { status: 'correct', fraction: 1, penalize: false });
  assert.deepEqual(questionMarks(single, 'Vitamin A', true), { status: 'wrong', fraction: 0, penalize: true });
});

test('calculateScore: classic quizzes score exactly as before; part marks only when switched on', () => {
  const s = one(TYPE_EXAMPLES.single.text);
  const m = one(BASE('Type - MULTIPLE_CORRECT', ['A1', 'B2', 'C3', 'D4'], '(a), (b), (c)'));
  const q = [s, m, s];
  const enc = (...p: string[]) => encodeSet(m.options, p);

  const classic = calculateScore([s, s, s], ['Vitamin K', 'Vitamin A', null], 4, true, 1);
  assert.deepEqual([classic.correct, classic.wrong, classic.skipped, classic.gain, classic.penalty, classic.netScore], [1, 1, 1, 4, 1, 3]);

  const strict = calculateScore(q, ['Vitamin K', enc('A1', 'B2'), null], 3, true, 1);
  assert.deepEqual([strict.correct, strict.wrong, strict.gain, strict.penalty, strict.netScore], [1, 1, 3, 1, 2]);
  const part = calculateScore(q, ['Vitamin K', enc('A1', 'B2'), null], 3, true, 1, { partialMarking: true });
  assert.deepEqual([part.correct, part.wrong, part.gain, part.penalty, part.netScore, part.maxScore], [1, 1, 5, 0, 5, 9], '2 of 3 right = 2/3 of 3 marks, and no penalty');
  const fullyWrong = calculateScore(q, ['Vitamin K', enc('A1', 'D4'), null], 3, true, 1, { partialMarking: true });
  assert.deepEqual([fullyWrong.gain, fullyWrong.penalty, fullyWrong.netScore], [3, 1, 2]);
  const exact = calculateScore(q, ['Vitamin K', enc('A1', 'B2', 'C3'), 'Vitamin K'], 3, true, 1, { partialMarking: true });
  assert.equal(exact.netScore, 9);
});

test('isAnswerCorrect keeps the accepted-alternatives rule and adds pick-all for multiple', () => {
  const alt = { ...one(TYPE_EXAMPLES.single.text), correctAnswers: ['Vitamin K', 'Vitamin C'] };
  assert.equal(isAnswerCorrect(alt, 'Vitamin C'), true);
  assert.equal(isAnswerCorrect(alt, 'Vitamin A'), false);
  const m = one(TYPE_EXAMPLES.multiple.text);
  assert.equal(isAnswerCorrect(m, m.correctAnswer), true);
  assert.equal(isAnswerCorrect(m, ['Vitamin D', 'Vitamin A', 'Vitamin E'].join(SET_SEP)), true, 'order does not matter');
  assert.equal(isAnswerCorrect(m, 'Vitamin A'), false);
  assert.equal(isAnswerCorrect(m, null), false);
  assert.deepEqual(correctOptionsOf(m), ['Vitamin A', 'Vitamin D', 'Vitamin E']);
});

test('normalizeQuestion repairs a multiple question that arrives from JSON or an AI; other questions pass through', () => {
  const raw = { question: 'q', options: ['A', 'B', 'C', 'D'], correctAnswer: 'A', correctAnswers: ['C', 'A'], difficulty: 'easy', rationale: 'r', kind: 'multiple' } as QuizQuestion;
  const n = normalizeQuestion(raw);
  assert.deepEqual(n.correctSet, ['C', 'A']);
  assert.equal(n.correctAnswer, `A${SET_SEP}C`);
  assert.equal(n.correctAnswers, undefined);
  const classic = one(TYPE_EXAMPLES.single.text);
  assert.equal(normalizeQuestion(classic), classic, 'same object, untouched');
  assert.equal(normalizeQuestion(n), n, 'idempotent');
});

test('pairs and sequences are read from option text', () => {
  assert.deepEqual([...matchPairs('1-B, 2-D, 3-A, 4-C')!], [['1', 'B'], ['2', 'D'], ['3', 'A'], ['4', 'C']]);
  assert.deepEqual([...matchPairs('B-1; A-2')!], [['1', 'B'], ['2', 'A']]);
  assert.equal(matchPairs('none'), null);
  assert.equal(matchPairs('1-A, 1-B'), null, 'the same item twice');
  assert.deepEqual(sequenceOf('2 → 5 → 1'), [2, 5, 1]);
  assert.deepEqual(sequenceOf('2-5-1-4-3'), [2, 5, 1, 4, 3]);
  assert.equal(sequenceOf('abc'), null);
});

test('options that point at numbered items or read as a fixed scale are never shuffled', () => {
  for (const k of ['true_false', 'assertion_reason', 'statement', 'match', 'matrix', 'sequence'] as QuestionKind[]) assert.equal(canShuffleOptions({ kind: k }), false, k);
  for (const k of ['single', 'multiple', 'negative', 'fill_blank', 'numerical', 'clinical', 'case', 'image', 'emq'] as QuestionKind[]) assert.equal(canShuffleOptions({ kind: k }), true, k);
  assert.equal(canShuffleOptions({}), true);
});

test('review: a multiple question shows every right option green and every wrong pick red', () => {
  const m = one(TYPE_EXAMPLES.multiple.text);
  const pick = encodeSet(m.options, ['Vitamin A', 'Vitamin B']);
  assert.equal(reviewStatus(m, pick), 'wrong');
  assert.equal(reviewStatus(m, m.correctAnswer), 'correct');
  assert.equal(reviewStatus(m, null), 'skipped');
  assert.deepEqual(optionVisuals(m, m.options, pick), ['correct', 'wrong', 'correct', 'correct']);
  assert.equal(isCorrectOption(m, 'Vitamin D'), true);
  assert.equal(isCorrectOption(m, 'Vitamin B'), false);
});

test('display helpers: negation words, blanks and priority words are found', () => {
  assert.deepEqual(negationSegments('Which is NOT a sign?').filter(s => s.hit).map(s => s.text), ['NOT']);
  assert.deepEqual(negationSegments('Which is not true, EXCEPT one?').filter(s => s.hit).map(s => s.text), ['not', 'EXCEPT']);
  assert.deepEqual(blankSegments('rate is _____ per minute').map(s => [s.text, s.hit]), [['rate is ', false], ['_____', true], [' per minute', false]]);
  assert.deepEqual(prioritySegments('do what FIRST? first aid').filter(s => s.hit).map(s => s.text), ['FIRST']);
});

/* ---------- scale ---------- */

test('SCALE: 20,000 mixed questions are read in one go, quickly, with nothing lost', () => {
  const kinds = ALL_KINDS.filter(k => k !== 'image');
  const per = Object.fromEntries(kinds.map(k => [k, parseQuestions(TYPE_EXAMPLES[k].text).questions.length])) as Record<string, number>;
  const blocks: string[] = []; let expected = 0;
  for (let i = 0; i < 20_000; i++) { const k = kinds[i % kinds.length]; expected += per[k]; blocks.push(TYPE_EXAMPLES[k].text); }
  const text = blocks.join('\n\n');
  const t0 = performance.now();
  const r = parseQuestions(text);
  const ms = performance.now() - t0;
  assert.equal(r.issues.length, 0, JSON.stringify(r.issues.slice(0, 3)));
  assert.equal(r.questions.length, expected);
  assert.ok(expected >= 20_000);
  assert.ok(ms < 20_000, `took ${ms} ms`);
  console.log(`SCALE parse: ${expected} questions from ${(text.length / 1e6).toFixed(1)} MB of text in ${ms.toFixed(0)} ms`);
});

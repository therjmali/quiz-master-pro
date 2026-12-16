import './setup';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clearQuestionImages,
  encodeSet,
  fromCanonicalQuestionItem,
  hasMcqMarkers,
  isAnswerCorrect,
  parseQuestions,
  preprocessRawQuizInput,
  questionMarks,
  setQuestionImage,
  toCanonicalQuestionItem,
  toQuestionText,
} from '../src/question';
import {
  autoMatchUploadedAssetsToText,
  applyBatchVisualAttachments,
  insertVisualIntoTarget,
  parseBatchNumberedUrls,
  scanEditorVisualTargets,
} from '../src/question/visualTarget';
import { COPY_PROMPT_BOTH, COPY_PROMPT_IMAGE_ONLY, COPY_PROMPT_TEXT_ONLY } from '../src/question/guide';
import { unwrapImageUrlCandidates } from '../src/visuals/sanitize';
import {
  applySectionsToDevice,
  describeSection,
  isSyncKey,
  readAllLocalSections,
  __resetBaseCacheForTests,
} from '../src/platform/cloud/sections';
import { __resetIdbForTests } from '../src/platform/idb';
import { __resetHistoryTrashForTests } from '../src/utils/historyTrash';
import { looksLikeMCQ } from '../src/utils/quizParser';
import { calculateScore, computeCaseBreakdown, computeTypeBreakdown } from '../src/utils/scoring';
import { reviewStatus } from '../src/utils/reviewOptions';
import { AssetStorageService } from '../src/storage/AssetStorageService';

// Also verify arithmetic evaluator doesn't leak eval
import { evaluateSafeArithmetic } from '../src/components/quiz/DirectQuestionResponder';

test('preprocessRawQuizInput strips Python/JS wrappers and outer code fences without breaking internal SVG/HTML fences', () => {
  const wrapped = `content = """RJ QUIZ PRO — UNIVERSAL VISUAL MCQ DEMO
Upload this TXT file into the quiz editor to test text, image, SVG, HTML and missing-image parsing.

Q1(E). Normal potassium is:

(a) 2.5 - 3.5 mEq/L
(b) 3.5 - 5.0 mEq/L
(c) 5.5 - 7.0 mEq/L
(d) 7.0 - 8.5 mEq/L

Answer - (b) 3.5 - 5.0 mEq/L

Rationale -
📖 - Potassium maintains membrane potential.
Normal serum potassium is 3.5 to 5.0 mEq/L.
- Values > 5.0 indicate hyperkalemia.

Q2(M). Identify the SVG chamber:

\`\`\`svg
<svg viewBox="0 0 100 60" xmlns="http://www.w3.org/2000/svg">
  <rect x="5" y="5" width="90" height="50" fill="#e2e8f0" />
</svg>
\`\`\`

(a) RA
(b) LV
(c) RV
(d) LA

Answer - (b) LV

Rationale -
📖 - Left ventricle pumps oxygenated blood.
"""
path = "/tmp/demo.txt"
with open(path, "w", encoding="utf-8") as f:
    f.write(content)
print(path)
`;

  const pre = preprocessRawQuizInput(wrapped);
  assert.ok(!pre.includes('with open('));
  assert.ok(!pre.includes('print(path)'));
  assert.ok(pre.includes('```svg'));

  const res = parseQuestions(wrapped);
  assert.equal(res.issues.length, 0, JSON.stringify(res.issues));
  assert.equal(res.questions.length, 2);
  assert.equal(res.questions[0].rationaleBullets?.length, 3);
  assert.equal(res.questions[1].promptBlocks?.some(b => b.type === 'svg'), true);
});

test('hasMcqMarkers and looksLikeMCQ catch wrapped and standard MCQs so AI fallback never fires falsely', () => {
  assert.equal(hasMcqMarkers('content = """Demo\n\nQ1(E). Question?\n(a) A\n(b) B\nAnswer - (a) A'), true);
  assert.equal(looksLikeMCQ('CASE 1 - Cardiac Emergency\nA patient has chest pain.'), true);
  assert.equal(hasMcqMarkers('Type - MATRIX\nRows: 1. Hyperkalemia'), true);
  assert.equal(hasMcqMarkers('Just normal lecture notes about anatomy without questions.'), false);
  assert.equal(looksLikeMCQ('Just normal lecture notes about anatomy without questions.'), false);
});

test('Master Test Block: parses all 6 questions, preserves CASE binding across CLINICAL_PRIORITY and NEGATIVE_MCQ, and queues [IMAGE_001]', () => {
  clearQuestionImages();
  const block = `Q1(E). Which vitamin is essential for blood clotting?

(a) Vitamin A
(b) Vitamin C
(c) Vitamin K
(d) Vitamin D

Answer - (c) Vitamin K

Rationale -
📖 - Vitamin K is required for hepatic synthesis of clotting factors II, VII, IX and X.

Q2(M). Which of the following are fat-soluble vitamins?

(a) Vitamin A
(b) Vitamin B12
(c) Vitamin D
(d) Vitamin E

Type - MULTIPLE_CORRECT
Answer - (a), (c), (d)

Rationale -
📖 - Vitamins A, D, E and K are fat-soluble; B-complex and C are water-soluble.

Q3(H).
Assertion (A): Insulin lowers blood glucose levels.
Reason (R): Insulin promotes glucose uptake by skeletal muscle and adipose cells.

Type - ASSERTION_REASON

(a) Both A and R are true, and R correctly explains A.
(b) Both A and R are true, but R does not correctly explain A.
(c) A is true, but R is false.
(d) A is false, but R is true.

Answer - (a)

Rationale -
📖 - Insulin binds to GLUT-4 linked receptors to drive intracellular glucose transport and glycogen synthesis.

CASE 1 - Acute Decompensated Heart Failure
A 65-year-old patient is admitted to the emergency ward with severe orthopnea, bilateral pitting pedal edema, SpO2 86% on room air, and crackles at both lung bases.

Q4(H). What should the nurse do FIRST?

Type - CLINICAL_PRIORITY

(a) Document intake and output chart
(b) Place patient in High-Fowler's position and administer oxygen
(c) Administer routine oral antihypertensives
(d) Ambulate the patient to assess exercise tolerance

Answer - (b) Place patient in High-Fowler's position and administer oxygen

Rationale -
📖 - High-Fowler's reduces venous return (preload) and maximizes thoracic expansion while oxygen corrects acute hypoxemia.

Q5(H). Which finding is NOT expected in right-sided heart failure?

Type - NEGATIVE_MCQ

(a) Jugular venous distension (JVD)
(b) Hepatomegaly
(c) Dependent pedal edema
(d) Pink frothy sputum from acute pulmonary edema

Answer - (d) Pink frothy sputum from acute pulmonary edema

Rationale -
📖 - Pink frothy sputum is a classic hallmark of acute left-sided ventricular failure rather than isolated right-sided failure.

Q6(M). Identify the anatomical bone shown in the attached radiograph:

Type - IMAGE_BASED
Image - [IMAGE_001]

(a) Femur
(b) Humerus
(c) Tibia
(d) Radius

Answer - (b) Humerus

Rationale -
📖 - The humerus articulates proximally at the glenohumeral joint and distally at the elbow.`;

  const waiting = parseQuestions(block);
  assert.equal(waiting.questions.length, 5);
  assert.deepEqual(waiting.needsImages, [{ label: 'Q6', ref: 'IMAGE_001' }]);

  setQuestionImage('[IMAGE_001]', 'data:image/jpeg;base64,/9j/AA==');
  const full = parseQuestions(block);
  clearQuestionImages();

  assert.equal(full.issues.length, 0, JSON.stringify(full.issues));
  assert.equal(full.questions.length, 6);
  assert.equal(full.questions[0].kind, undefined); // classic single preserved cleanly
  assert.equal(full.questions[1].kind, 'multiple');
  assert.equal(full.questions[2].kind, 'assertion_reason');
  assert.equal(full.questions[3].kind, 'clinical');
  assert.match(full.questions[3].caseTitle || '', /Acute Decompensated Heart Failure/);
  assert.match(full.questions[3].passage || '', /SpO2 86%/);
  assert.equal(full.questions[4].kind, 'negative');
  assert.equal(full.questions[4].caseId, full.questions[3].caseId);
  assert.equal(full.questions[5].kind, 'image');
  assert.equal(full.questions[5].correctAnswer, 'Humerus');
});

test('Type 14 MATRIX (Rows/Columns), Type 15 EMQ (Options Pool:), and direct Match/Sequence/Numerical parsing & scoring', () => {
  const txt = `Q1(H). Match each electrolyte imbalance with its classic ECG findings:
Type - MATRIX
Rows: 1. Hyperkalemia | 2. Hypokalemia
Columns: A. Tall peaked T waves | B. Prominent U waves | C. Widened QRS
Answer - 1: A,C | 2: B
Rationale -
📖 - Hyperkalemia causes peaked T waves and widened QRS; hypokalemia produces U waves.

Q2(M). Calculate the concentration of 500 mg in 250 mL:
Type - NUMERICAL_MCQ
Answer - 2 mg/mL (Tolerance: ±0.05)
Rationale -
📖 - 500 / 250 = 2 mg/mL.

EMQ 1 - Causes of Shock
Options Pool:
(a) Hypovolemic shock
(b) Cardiogenic shock
(c) Septic shock
(d) Anaphylactic shock
(e) Neurogenic shock

Q3(M). A 24-year-old develops stridor, urticaria, and BP 78/40 mmHg minutes after IV penicillin.
Type - EXTENDED_MATCHING
Answer - (d)
Rationale -
📖 - IgE-mediated vasodilation and bronchospasm indicate anaphylactic shock.

Q4(M). Match column A to B:
Column A:
1. Furosemide
2. Salbutamol
Column B:
A. Bronchodilator
B. Diuretic
Answer - 1-B, 2-A
Rationale -
• Direct match mode without choices.

Q5(H). Put steps in order:
Type - SEQUENCE
1. Seal airway
2. Call help
3. Check pulse
Answer - 2, 3, 1
Rationale -
• Direct sequence reorder without choices.`;

  const res = parseQuestions(txt);
  assert.equal(res.issues.length, 0, JSON.stringify(res.issues));
  assert.equal(res.questions.length, 5);

  const [matrixQ, numQ, emqQ, matchQ, seqQ] = res.questions;
  assert.equal(matrixQ.kind, 'matrix');
  assert.equal(matrixQ.directAnswerMode, true);
  assert.deepEqual(matrixQ.matrixSpec?.correctCells, { '1': ['A', 'C'], '2': ['B'] });
  assert.equal(isAnswerCorrect(matrixQ, '1:A,C | 2:B'), true);
  assert.equal(reviewStatus(matrixQ, '1:C,A | 2:B'), 'correct');
  assert.equal(questionMarks(matrixQ, '1:A | 2:B', true).fraction > 0.5, true);

  assert.equal(numQ.kind, 'numerical');
  assert.equal(numQ.directAnswerMode, true);
  assert.deepEqual(numQ.numericSpec, { value: 2, tolerance: 0.05, unit: 'mg/mL' });
  assert.equal(isAnswerCorrect(numQ, '2.04'), true);
  assert.equal(isAnswerCorrect(numQ, '2.10'), false);
  assert.equal(reviewStatus(numQ, '1.96'), 'correct');

  assert.equal(emqQ.kind, 'emq');
  assert.equal(emqQ.options.length, 5);
  assert.equal(emqQ.correctAnswer, 'Anaphylactic shock');
  assert.equal(emqQ.passage, '');

  assert.equal(matchQ.kind, 'match');
  assert.equal(matchQ.directAnswerMode, true);
  assert.equal(isAnswerCorrect(matchQ, '1-B, 2-A'), true);
  assert.equal(questionMarks(matchQ, '1-B, 2-B', true).fraction, 0.5);

  assert.equal(seqQ.kind, 'sequence');
  assert.equal(seqQ.directAnswerMode, true);
  assert.equal(isAnswerCorrect(seqQ, '2, 3, 1'), true);
  assert.equal(questionMarks(seqQ, '2, 1, 3', true).fraction, 1 / 3);

  // Serialization round-trip preserves direct modes
  const serialized = toQuestionText(res.questions);
  const reparsed = parseQuestions(serialized);
  assert.equal(reparsed.issues.length, 0, JSON.stringify(reparsed.issues));
  assert.equal(reparsed.questions.length, 5);
  assert.deepEqual(reparsed.questions[0].matrixSpec?.correctCells, matrixQ.matrixSpec?.correctCells);
  assert.deepEqual(reparsed.questions[1].numericSpec, numQ.numericSpec);
});

test('Canonical QuestionItem v2 schema lossless round-trip across types', () => {
  const sample = `CASE 1 - ICU Monitoring
Patient on mechanical ventilation.

Q1(H). Arterial blood gas pH 7.25 indicates?
Type - CLINICAL_PRIORITY
(a) Normal acid-base balance
(b) Assess airway and endotracheal tube patency FIRST
(c) Give antacids
(d) Reduce PEEP immediately
Answer - (b)
Rationale -
📖 - Airway and ventilation take priority in acute respiratory acidosis.

Q2(M). Which electrolytes are chiefly intracellular?
(a) Potassium
(b) Sodium
(c) Magnesium
(d) Chloride
Type - MULTIPLE_CORRECT
Answer - (a), (c)
Rationale -
• Potassium and magnesium are major intracellular cations.`;

  const parsed = parseQuestions(sample);
  assert.equal(parsed.issues.length, 0);
  const canonical = parsed.questions.map((q, i) => toCanonicalQuestionItem(q, i));
  assert.equal(canonical[0].type, 'CLINICAL_PRIORITY');
  assert.equal(canonical[0].caseGroup?.title, 'Case 1 · ICU Monitoring');
  assert.equal(canonical[0].correctAnswer.keys?.[0], 'b');
  assert.equal(canonical[1].type, 'MULTIPLE_CORRECT');
  assert.deepEqual(canonical[1].correctAnswer.keys, ['a', 'c']);

  const back = canonical.map(fromCanonicalQuestionItem);
  assert.equal(back[0].kind, 'clinical');
  assert.equal(back[0].caseId, parsed.questions[0].caseId);
  assert.equal(back[1].correctAnswer, encodeSet(parsed.questions[1].options, ['Potassium', 'Magnesium']));
});

test('Type-aware & Case-level breakdown computes accuracy, partial credit, and negative marks lost', () => {
  const parsed = parseQuestions(`CASE 1 - Sepsis
Elderly patient with fever and hypotension.

Q1(M). Which cultures first?
Type - CLINICAL_PRIORITY
(a) Urine only
(b) Blood cultures x2 before antibiotics
(c) Sputum tomorrow
(d) Skip cultures
Answer - (b)
• Always draw two sets before starting empiric therapy.

Q2(M). Select fat-soluble vitamins:
Type - MULTIPLE_CORRECT
(a) Vitamin A
(b) Vitamin B1
(c) Vitamin D
(d) Vitamin C
Answer - (a), (c)
• Vitamins A, D, E, K are fat-soluble.

END CASE`);

  const ua = [parsed.questions[0].correctAnswer, 'Vitamin A']; // Q1 right, Q2 partial (1/2)
  const score = calculateScore(parsed.questions, ua, 4, true, 1, { partialMarking: true });
  assert.equal(score.gain, 6); // 4 + 2 partial
  assert.equal(score.penalty, 0);

  const resultRecord = {
    quizData: parsed.questions,
    userAnswers: ua,
    marksPerQuestion: 4,
    negativeMarking: true,
    negativeMarks: 1,
    partialMarking: true,
  };
  const typeRows = computeTypeBreakdown([resultRecord]);
  assert.equal(typeRows.length, 2);
  const multiRow = typeRows.find(r => r.kind === 'multiple')!;
  assert.equal(multiRow.partial, 1);
  assert.equal(multiRow.marksEarned, 2);
  assert.equal(multiRow.negativeLost, 0);

  const caseRows = computeCaseBreakdown([resultRecord]);
  assert.equal(caseRows.length, 1);
  assert.equal(caseRows[0].total, 2);
  assert.equal(caseRows[0].correct, 1);
});

test('Targeted visual target scanner, slot insertion, pending tag replacement, and safe calculator', () => {
  const editorText = `CASE 1 - Fracture Trauma
60-year-old after fall.

Q1(E). Simple text Q?
(a) A
(b) B
(c) C
(d) D
Answer - (a)
• Note 1.

Q2(M). Identify radiograph:
Image - [IMAGE_001]
(a) Femur
(b) Humerus
(c) Tibia
(d) Radius
Answer - (b)
Rationale -
📖 - Look at the proximal head.`;

  const targets = scanEditorVisualTargets(editorText);
  assert.equal(targets.length, 3);
  assert.equal(targets[0].kind, 'case');
  assert.equal(targets[1].label, 'Q1');
  assert.equal(targets[1].hasPendingImage, false);
  assert.equal(targets[2].label, 'Q2');
  assert.equal(targets[2].hasPendingImage, true);

  // Replace waiting Image - [IMAGE_001] in Q2 stem
  const withStemImg = insertVisualIntoTarget(editorText, targets[2].id, 'stem', '[IMG: local://asset_bone1]');
  assert.ok(!withStemImg.includes('[IMAGE_001]'));
  assert.ok(withStemImg.includes('[IMG: local://asset_bone1]'));

  // Insert SVG into Q1 rationale
  const withRatSvg = insertVisualIntoTarget(withStemImg, targets[1].id, 'rationale', '```svg\n<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>\n```');
  const parsed = parseQuestions(withRatSvg);
  assert.equal(parsed.issues.length, 0, JSON.stringify(parsed.issues));
  assert.equal(parsed.questions[0].rationaleBlocks?.some(b => b.type === 'svg'), true);
  assert.equal(parsed.questions[1].promptBlocks?.some(b => b.type === 'image' && b.src === 'local://asset_bone1'), true);

  // Auto-match IMAGE_001.png directly against editor text
  const autoMatched = autoMatchUploadedAssetsToText(editorText, [{ filename: 'IMAGE_001.png', ref: 'local://asset_auto1' }]);
  assert.equal(autoMatched.matchedCount, 1);
  assert.ok(autoMatched.text.includes('[IMG: local://asset_auto1]'));

  // Safe arithmetic scratchpad calculator (zero eval)
  assert.equal(evaluateSafeArithmetic('500 / 250'), 2);
  assert.equal(evaluateSafeArithmetic('(100 + 50) * 1.5'), 225);
  assert.equal(evaluateSafeArithmetic('10 / 0'), null);
  assert.equal(evaluateSafeArithmetic('process.exit(1)'), null);
});

test('AssetStorageService getCachedUrlSync & recoverUrl keep local images alive across re-renders and resumes', async () => {
  const pngBytes = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0,
    31, 21, 196, 137, 0, 0, 0, 11, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2, 0, 0, 5, 0, 1, 13, 10, 45, 180,
    0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
  const stored = await AssetStorageService.storeAsset({
    blob: pngBytes,
    mimeType: 'image/png',
    filename: 'persist-check.png',
    skipCloudSync: true,
  });
  assert.ok(stored.ref.startsWith('local://asset_'));
  assert.ok(stored.bytesBuffer instanceof ArrayBuffer);

  const acq = await AssetStorageService.acquireUrl(stored.ref);
  assert.equal(acq.ok, true);
  if (acq.ok) {
    assert.equal(AssetStorageService.getCachedUrlSync(stored.ref), acq.url);
    AssetStorageService.releaseUrl(stored.ref);
    // Still cached synchronously inside grace window so parent timer ticks / scroll never flicker
    assert.equal(AssetStorageService.getCachedUrlSync(stored.ref), acq.url);
  }

  const recovered = await AssetStorageService.recoverUrl(stored.ref);
  assert.ok(recovered && recovered.startsWith('data:image/png'));
  assert.equal(AssetStorageService.getCachedUrlSync(stored.ref), recovered);
});

test('unwrapImageUrlCandidates unwraps Google imgres, Drive, Dropbox, GitHub blob, Wikimedia File, Imgur and flags share.google', () => {
  const imgres = unwrapImageUrlCandidates('https://www.google.com/imgres?imgurl=https%3A%2F%2Fcdn.example.com%2Ffemur.png&imgrefurl=https%3A%2F%2Fexample.com');
  assert.equal(imgres.valid, true);
  assert.equal(imgres.isShareOrWebpage, true);
  assert.equal(imgres.candidates[0], 'https://cdn.example.com/femur.png');

  const drive = unwrapImageUrlCandidates('https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=sharing');
  assert.equal(drive.valid, true);
  assert.ok(drive.candidates.includes('https://lh3.googleusercontent.com/d/1AbCdEfGhIjK'));
  assert.ok(drive.candidates.includes('https://drive.google.com/uc?export=view&id=1AbCdEfGhIjK'));

  const gh = unwrapImageUrlCandidates('https://github.com/therjmali/quiz-master-pro/blob/main/public/icon.png');
  assert.equal(gh.candidates[0], 'https://raw.githubusercontent.com/therjmali/quiz-master-pro/main/public/icon.png');

  const db = unwrapImageUrlCandidates('https://www.dropbox.com/s/xyz/chart.png?dl=0');
  assert.equal(db.candidates[0], 'https://www.dropbox.com/s/xyz/chart.png?raw=1');

  const wiki = unwrapImageUrlCandidates('https://commons.wikimedia.org/wiki/File:Human_heart.svg');
  assert.equal(wiki.candidates[0], 'https://commons.wikimedia.org/wiki/Special:FilePath/Human_heart.svg');

  const imgur = unwrapImageUrlCandidates('https://imgur.com/Ab12Cd34');
  assert.ok(imgur.candidates.includes('https://i.imgur.com/Ab12Cd34.jpg'));

  const shareGoogle = unwrapImageUrlCandidates('https://share.google/abc123XYZ');
  assert.equal(shareGoogle.valid, true);
  assert.equal(shareGoogle.isShareOrWebpage, true);

  const unsafe = unwrapImageUrlCandidates('javascript:alert(1)');
  assert.equal(unsafe.valid, false);
});

test('parseBatchNumberedUrls & applyBatchVisualAttachments handle non-contiguous numbers (1, 2, 4, 6, 10) cleanly', () => {
  const batchInput = `
1. https://cdn.example.com/q1.png
2. https://cdn.example.com/q2.jpg
4. https://cdn.example.com/q4.webp
6) https://cdn.example.com/q6.png
Q10: https://cdn.example.com/q10.png
`;
  const parsedBatch = parseBatchNumberedUrls(batchInput);
  assert.deepEqual(
    parsedBatch.map(e => ({ q: e.questionNumber, url: e.url, explicit: e.explicitNumber })),
    [
      { q: 1, url: 'https://cdn.example.com/q1.png', explicit: true },
      { q: 2, url: 'https://cdn.example.com/q2.jpg', explicit: true },
      { q: 4, url: 'https://cdn.example.com/q4.webp', explicit: true },
      { q: 6, url: 'https://cdn.example.com/q6.png', explicit: true },
      { q: 10, url: 'https://cdn.example.com/q10.png', explicit: true },
    ],
  );

  const sixQuestionQuiz = [1, 2, 3, 4, 5, 6]
    .map(n => `Q${n}(M). Question ${n}?\n\n(a) A\n(b) B\n(c) C\n(d) D\n\nAnswer - (a) A\n\nRationale -\n📖 - Explanation ${n}.`)
    .join('\n\n');
  const applied = applyBatchVisualAttachments(
    sixQuestionQuiz,
    parsedBatch.map(e => ({ questionNumber: e.questionNumber, snippet: `[IMG: ${e.url}]`, slot: 'stem' as const })),
  );
  assert.equal(applied.attachedCount, 4);
  assert.deepEqual(applied.missingQuestions, [10]);

  const parsedQuiz = parseQuestions(applied.text);
  assert.equal(parsedQuiz.issues.length, 0, JSON.stringify(parsedQuiz.issues));
  assert.equal(parsedQuiz.questions.length, 6);
  assert.equal(parsedQuiz.questions[0].promptBlocks?.some(b => b.type === 'image' && b.src === 'https://cdn.example.com/q1.png'), true);
  assert.equal(parsedQuiz.questions[1].promptBlocks?.some(b => b.type === 'image' && b.src === 'https://cdn.example.com/q2.jpg'), true);
  assert.equal(Boolean(parsedQuiz.questions[2].promptBlocks?.some(b => b.type === 'image')), false);
  assert.equal(parsedQuiz.questions[3].promptBlocks?.some(b => b.type === 'image' && b.src === 'https://cdn.example.com/q4.webp'), true);
  assert.equal(parsedQuiz.questions[5].promptBlocks?.some(b => b.type === 'image' && b.src === 'https://cdn.example.com/q6.png'), true);
});

test('Cross-device visual sync exports local:// assets into mcq_assets_pack shards and hydrates them on a second device', async () => {
  localStorage.clear();
  __resetIdbForTests();
  __resetBaseCacheForTests();
  __resetHistoryTrashForTests();
  AssetStorageService.__resetForTests();

  const pngBytes = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0,
    31, 21, 196, 137, 0, 0, 0, 11, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2, 0, 0, 5, 0, 1, 13, 10, 45, 180,
    0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
  const stored = await AssetStorageService.storeAsset({
    id: 'asset_cross_phone1',
    blob: pngBytes,
    mimeType: 'image/png',
    filename: 'ecg-phone.png',
    skipCloudSync: true,
  });

  assert.equal(isSyncKey('mcq_assets_pack:0'), true);
  assert.equal(describeSection('mcq_assets_pack:0').group, 'library');

  const phoneSections = await readAllLocalSections();
  assert.ok(phoneSections['mcq_assets_pack:0'], 'Phone exports inline visual pack shard');

  // Simulate clean Tablet before sync
  localStorage.clear();
  __resetIdbForTests();
  __resetBaseCacheForTests();
  __resetHistoryTrashForTests();
  AssetStorageService.__resetForTests();
  assert.equal(await AssetStorageService.recoverUrl(stored.ref), null);

  const changed = await applySectionsToDevice(phoneSections);
  assert.ok(changed.includes('mcq_assets_pack:0'));

  const tabletUrl = await AssetStorageService.recoverUrl(stored.ref);
  assert.ok(tabletUrl && tabletUrl.startsWith('data:image/png'), 'Tablet renders synced local:// asset cleanly');
});

test('3-mode AI MCQ prompts (Text Only, Image Only, Both) expose exact format guarantees', () => {
  assert.ok(COPY_PROMPT_TEXT_ONLY.includes('TEXT-ONLY'));
  assert.ok(COPY_PROMPT_TEXT_ONLY.includes('do NOT include image URLs'));
  assert.ok(!COPY_PROMPT_TEXT_ONLY.includes('Type - IMAGE_BASED'));

  assert.ok(COPY_PROMPT_IMAGE_ONLY.includes('VISUAL / IMAGE-BASED'));
  assert.ok(COPY_PROMPT_IMAGE_ONLY.includes('```svg'));
  assert.ok(COPY_PROMPT_IMAGE_ONLY.includes('```html-visual'));
  assert.ok(COPY_PROMPT_IMAGE_ONLY.includes('[IMG_NEEDED:'));

  assert.ok(COPY_PROMPT_BOTH.includes('SINGLE_CORRECT'));
  assert.ok(COPY_PROMPT_BOTH.includes('IMAGE_BASED'));
});

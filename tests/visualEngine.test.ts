import './setup';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { parseQuestions, toQuestionText } from '../src/question';
import { isAnswerCorrect, questionMarks } from '../src/question/answers';
import { scanBookImagePlaceholders } from '../src/question/visualParse';
import {
  buildSandboxedSrcDoc,
  sanitizeExternalUrl,
  sanitizeHtmlVisual,
  sanitizeSvg,
  setSanitizerWindowForTests,
} from '../src/visuals/sanitize';
import {
  inspectImageBytes,
  isAnimatedGifBytes,
  verifyExternalImageLoads,
} from '../src/visuals/imageProcessor';
import {
  healRelativeImageReferences,
  inspectHtmlImport,
  parseJsonQuizImport,
  processBatchUploadFiles,
} from '../src/visuals/importers';
import {
  AssetStorageService,
  __setAssetCloudBackendForTests,
} from '../src/storage/AssetStorageService';
import { applySectionsToDevice, readAllLocalSections } from '../src/platform/cloud/sections';
import { buildBackupPayload, parseBackupFile } from '../src/utils/backupUtils';
import { createBackup, deleteAllBackups, exportBackup, importBackupFile, parseBackupText, verifyBackup } from '../src/platform/backup/engine';
import { gunzipToString, looksGzipped } from '../src/platform/gzip';
import { wipeAllLocalStores } from '../src/utils/dataReset';
import { prepareQuiz } from '../src/utils/quizPrep';
import { addMistakesFromResult, getActiveMistakes, mistakesToQuizQuestions } from '../src/utils/globalMistakes';
import { flattenAttempts, orderAttemptItems } from '../src/utils/attemptStats';
import { buildQuestionDoc } from '../src/utils/reports/pdf/model';
import { DEFAULT_STYLE } from '../src/utils/reports/pdf/types';
import { docToMasterHtml } from '../src/utils/reports/pdf/masterHtml';
import { type QuizResult, type QuizSettings } from '../src/types/quiz';

const BASE_SETTINGS: QuizSettings = {
  difficulty: 'all',
  mode: 'submit',
  timerMode: 'off',
  timerEnabled: false,
  timerValue: 30,
  timerUnit: 'sec',
  totalTimerValue: 30,
  totalTimerUnit: 'min',
  instantFeedbackDelay: 0,
  marksPerQuestion: 1,
  negativeMarking: false,
  negativeMarks: 0.25,
  shuffleQuestions: false,
  shuffleOptions: false,
  quizTitle: 'Visual Quiz',
  passMark: 50,
  subject: 'Nursing',
};

// Minimal valid 1x1 PNG bytes for binary & magic-byte validation tests
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

// Animated GIF with 2 Graphic Control Extensions (`0x21 0xF9 0x04`)
const ANIMATED_GIF = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00,
  0x00, 0x00, 0x00, 0xff, 0xff, 0xff,
  0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00,
  0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00,
  0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00,
  0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x4c, 0x01, 0x00,
  0x3b,
]);

const QUICK_ACCEPTANCE_BLOCK = `Q1(E). Identify the anatomical structure shown below.

[IMG: https://example.com/femur.png]

(a) Humerus
(b) Femur
(c) Tibia
(d) Fibula

Answer - (b) Femur

Rationale -
📖 - The femur is the longest bone in the human body.
• It is located in the thigh.

Q2(M). Identify the highlighted chamber in this schematic heart diagram.

\`\`\`svg
<svg viewBox="0 0 220 140"
     xmlns="http://www.w3.org/2000/svg">
  <rect x="10" y="10" width="95" height="55"
        fill="#e2e8f0" stroke="#334155" stroke-width="2"/>
  <rect x="115" y="10" width="95" height="55"
        fill="#e2e8f0" stroke="#334155" stroke-width="2"/>
  <rect x="10" y="75" width="95" height="55"
        fill="#e2e8f0" stroke="#334155" stroke-width="2"/>
  <rect x="115" y="75" width="95" height="55"
        fill="#fca5a5" stroke="#dc2626" stroke-width="3"/>
  <text x="57" y="42" text-anchor="middle"
        font-size="13" fill="#0f172a">RA</text>
  <text x="162" y="42" text-anchor="middle"
        font-size="13" fill="#0f172a">LA</text>
  <text x="57" y="107" text-anchor="middle"
        font-size="13" fill="#0f172a">RV</text>
  <text x="162" y="107" text-anchor="middle"
        font-size="13" fill="#7f1d1d">LV</text>
</svg>

(a) Right Atrium
(b) Left Atrium
(c) Right Ventricle
(d) Left Ventricle

Answer - (d) Left Ventricle

Rationale -
📖 - The left ventricle pumps oxygenated blood into systemic circulation.

Q3(M). What is the antidote for heparin overdose?

(a) Vitamin K
(b) Protamine Sulfate
(c) Naloxone
(d) N-acetylcysteine

Answer - (b) Protamine Sulfate

Rationale -
📖 - Protamine sulfate neutralizes the anticoagulant effect of heparin.`;

function mountJsdom() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  setSanitizerWindowForTests(dom.window as never);
  (globalThis as Record<string, unknown>).DOMParser = dom.window.DOMParser;
  return dom;
}

function teardown() {
  setSanitizerWindowForTests(null);
  __setAssetCloudBackendForTests(null);
  AssetStorageService.__resetForTests();
  delete (globalThis as Record<string, unknown>).DOMParser;
  localStorage.clear();
}

test('Quick Acceptance Test Block parses all 3 questions cleanly (including unclosed svg fence & plain Q3)', () => {
  mountJsdom();
  try {
    const res = parseQuestions(QUICK_ACCEPTANCE_BLOCK);
    assert.equal(res.issues.length, 0, JSON.stringify(res.issues));
    assert.equal(res.questions.length, 3);

    const [q1, q2, q3] = res.questions;
    assert.equal(q1.kind, 'image');
    assert.equal(q1.promptBlocks?.some(b => b.type === 'image' && b.src === 'https://example.com/femur.png'), true);
    assert.equal(q1.correctAnswer, 'Femur');

    assert.equal(q2.kind, 'image');
    const svgBlock = q2.promptBlocks?.find(b => b.type === 'svg');
    assert.ok(svgBlock && svgBlock.type === 'svg');
    assert.match(svgBlock.svg, /viewBox="0 0 220 140"/);
    assert.equal(q2.correctAnswer, 'Left Ventricle');

    // Classic Q3 must remain completely untouched
    assert.equal(q3.kind, undefined);
    assert.equal(q3.promptBlocks, undefined);
    assert.equal(q3.optionBlocks, undefined);
    assert.equal(q3.rationaleBlocks, undefined);
    assert.equal(q3.correctAnswer, 'Protamine Sulfate');
  } finally {
    teardown();
  }
});

test('External image URLs: query params, markdown images, dangerous scheme rejection, and CORS/load verification', async () => {
  mountJsdom();
  try {
    assert.equal(sanitizeExternalUrl('javascript:alert(1)').ok, false);
    assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>').ok, false);
    assert.equal(sanitizeExternalUrl('https://cdn.example.com/ecg?id=99&fmt=png').ok, true);

    const txt = `Q1(M). Analyze ECG with query string URL.\n![ECG Strip](https://cdn.example.com/render?id=42&sig=abc123)\n(a) Normal\n(b) VT\n(c) VF\n(d) AF\nAnswer - (b) VT\n• Ventricular tachycardia.\n\nQ2(M). Bad link.\n[IMG: javascript:alert(1)]\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A\n• Reason.`;
    const res = parseQuestions(txt);
    assert.equal(res.questions.length, 1);
    assert.equal(res.issues.length, 1);
    assert.match(res.issues[0].reason, /unsafe URL scheme/i);
    const imgBlock = res.questions[0].promptBlocks?.find(b => b.type === 'image');
    assert.ok(imgBlock && imgBlock.type === 'image');
    assert.equal(imgBlock.src, 'https://cdn.example.com/render?id=42&sig=abc123');
    assert.equal(imgBlock.alt, 'ECG Strip');

    // Missing URL probe returns explicit error rather than fake ok
    assert.equal((await verifyExternalImageLoads('ftp://example.com/a.png')).ok, false);
  } finally {
    teardown();
  }
});

test('Option images (c) resolve canonically across all answer syntaxes and shuffled options', () => {
  mountJsdom();
  try {
    const mkQuiz = (ansLine: string) => `Q1(H). Which surgical position shown below is Trendelenburg position?

(a) Supine [IMG: local://asset_001]
(b) Lithotomy [IMG: local://asset_002]
(c) [IMG: local://asset_003]
(d) Prone [IMG: local://asset_004]

${ansLine}

Rationale -
📖 - Trendelenburg position lowers head below feet.`;

    for (const ans of ['Answer - (c)', 'Answer - (c) Correct option', 'Answer - (c) [IMG: local://asset_003]']) {
      const r = parseQuestions(mkQuiz(ans));
      assert.equal(r.issues.length, 0, `${ans}: ${JSON.stringify(r.issues)}`);
      assert.equal(r.questions[0].correctAnswer, '[IMG: local://asset_003]');
      assert.equal(r.questions[0].optionBlocks?.[2]?.[0]?.type, 'image');
      assert.deepEqual(r.questions[0].assets, ['asset_001', 'asset_002', 'asset_003', 'asset_004']);
      assert.equal(isAnswerCorrect(r.questions[0], r.questions[0].options[2]), true);
      assert.equal(questionMarks(r.questions[0], r.questions[0].options[1]).status, 'wrong');
    }

    // Wrong text with label still rejects, and mismatched asset tag on (c) rejects
    assert.equal(parseQuestions(mkQuiz('Answer - (a) Prone')).issues.length, 1);
    assert.equal(parseQuestions(mkQuiz('Answer - (c) [IMG: local://asset_999]')).issues.length, 1);

    // Shuffling options preserves canonical mapping between option string and optionBlocks index
    const prep = prepareQuiz(parseQuestions(mkQuiz('Answer - (c)')).questions, {
      ...BASE_SETTINGS,
      shuffleOptions: true,
    });
    const q = prep.ordered[0];
    const shown = q.shuffledOpts!;
    const idxInOrig = q.options.indexOf(shown[0]);
    assert.ok(idxInOrig >= 0 && q.optionBlocks?.[idxInOrig]);
  } finally {
    teardown();
  }
});

test('Rationale visuals and Case Passage visuals parse & round-trip cleanly', () => {
  mountJsdom();
  try {
    const src = `CASE 1 - ICU Monitoring
Patient telemetry snapshot: [IMG: local://asset_case1]

Q1(H). Identify intervention based on strip above.

(a) Observation
(b) Synchronized cardioversion
(c) Adenosine
(d) Magnesium

Answer - (b) Synchronized cardioversion

Rationale -
📖 - Unstable VT requires synchronized cardioversion.
[IMG: local://asset_rat1]

END CASE`;
    const r = parseQuestions(src);
    assert.equal(r.issues.length, 0, JSON.stringify(r.issues));
    const q = r.questions[0];
    assert.equal(q.passageBlocks?.some(b => b.type === 'image' && b.assetId === 'asset_case1'), true);
    assert.equal(q.rationaleBlocks?.some(b => b.type === 'image' && b.assetId === 'asset_rat1'), true);
    assert.ok(q.assets?.includes('asset_case1') && q.assets?.includes('asset_rat1'));

    // Round-trip via toQuestionText
    const roundTripped = parseQuestions(toQuestionText([q]));
    assert.equal(roundTripped.issues.length, 0, JSON.stringify(roundTripped.issues));
    assert.equal(roundTripped.questions[0].rationaleBlocks?.some(b => b.type === 'image'), true);
  } finally {
    teardown();
  }
});

test('Malicious SVG XSS is sanitized or rejected; valid viewBox preserved', () => {
  mountJsdom();
  try {
    const xssSvg = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>fetch('https://evil.test')</script><rect x="5" y="5" width="90" height="90" onclick="alert(2)" fill="#fff"/><a href="javascript:alert(3)"><circle cx="50" cy="50" r="20" fill="red"/></a></svg>`;
    const clean = sanitizeSvg(xssSvg);
    assert.equal(clean.ok, true);
    assert.equal(clean.removedUnsafe, true);
    assert.ok(clean.svg && !/<script/i.test(clean.svg) && !/onload/i.test(clean.svg) && !/onclick/i.test(clean.svg) && !/javascript:/i.test(clean.svg));
    assert.match(clean.svg!, /viewBox="0 0 100 100"/);

    // Pure-script or foreignObject SVG rejected
    const pureEvil = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><foreignObject><iframe src="https://evil.test"></iframe></foreignObject></svg>');
    assert.equal(pureEvil.removedUnsafe, true);
    assert.equal(pureEvil.svg?.includes('foreignObject'), false);
    assert.equal(pureEvil.svg?.includes('<iframe'), false);

    // Malformed XML rejected with readable error
    const broken = sanitizeSvg('<svg><rect width="10"</svg>');
    assert.equal(broken.ok, false);
    assert.ok(broken.error);
  } finally {
    teardown();
  }
});

test('HTML visual snippets run script-free in isolated sandboxed iframe (never allow-same-origin) & resolve local:// assets', async () => {
  mountJsdom();
  try {
    const htmlQ = `Q1(H). Analyze ABG values below.

\`\`\`html-visual
<div style="padding:12px;border:1px solid #cbd5e1">
  <strong>ABG Panel</strong>
  <p>pH: 7.28</p>
  <img src="local://asset_abg001" alt="ABG"/>
  <script>window.parent.location='https://evil.test'</script>
  <button onclick="alert(1)">Tap</button>
</div>
\`\`\`

(a) Respiratory Acidosis
(b) Metabolic Acidosis
(c) Respiratory Alkalosis
(d) Metabolic Alkalosis

Answer - (a) Respiratory Acidosis

• Low pH + elevated PaCO2.`;

    const parsed = parseQuestions(htmlQ);
    assert.equal(parsed.issues.length, 0, JSON.stringify(parsed.issues));
    const hb = parsed.questions[0].promptBlocks?.find(b => b.type === 'html');
    assert.ok(hb && hb.type === 'html');
    assert.equal(/<script/i.test(hb.html), false);
    assert.equal(/onclick/i.test(hb.html), false);
    // local:// reference MUST survive DOMPurify ALLOWED_URI_REGEXP
    assert.match(hb.html, /local:\/\/asset_abg001/);

    const staticSpec = buildSandboxedSrcDoc(hb.html, { theme: 'light', interactive: false });
    assert.equal(staticSpec.sandbox, '');
    assert.equal(staticSpec.sandbox.includes('allow-same-origin'), false);
    assert.match(staticSpec.csp, /script-src 'none'/);
    assert.match(staticSpec.csp, /connect-src 'none'/);
    assert.match(staticSpec.srcDoc, /Content-Security-Policy/);

    const interactiveSpec = buildSandboxedSrcDoc(hb.html, { theme: 'dark', interactive: true });
    assert.equal(interactiveSpec.sandbox, 'allow-scripts');
    assert.equal(interactiveSpec.sandbox.includes('allow-same-origin'), false);
    assert.match(interactiveSpec.csp, /form-action 'none'/);
  } finally {
    teardown();
  }
});

test('Smart Base64 cleanup, magic-byte validation, animated GIF preservation & deduplication', async () => {
  mountJsdom();
  try {
    // Reject spoofed file extension with wrong bytes
    const fakePngBytes = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    assert.equal(inspectImageBytes(fakePngBytes, 'image/png').ok, false);
    assert.equal(inspectImageBytes(TINY_PNG, 'image/png').ok, true);
    assert.equal(inspectImageBytes(ANIMATED_GIF, 'image/gif').ok, true);
    assert.equal(isAnimatedGifBytes(ANIMATED_GIF), true);

    // Base64 extraction + deduplication in cleanupBase64InText
    let bin = '';
    for (const b of TINY_PNG) bin += String.fromCharCode(b);
    const b64Url = `data:image/png;base64,${btoa(bin)}`;
    const dupText = `Q1(E). Pic 1\n[IMG: ${b64Url}]\nSame pic again:\n${b64Url}`;
    const cleaned = await AssetStorageService.cleanupBase64InText(dupText, { asImgTag: true });
    assert.equal(cleaned.replacedCount, 2);
    assert.equal(cleaned.text.includes('data:image/png;base64'), false);
    assert.equal(cleaned.assets.length, 1, 'Identical binary deduplicates to one asset record');
    assert.match(cleaned.text, /\[IMG: local:\/\/asset_/);
    const stored = await AssetStorageService.listAssets();
    assert.equal(stored.length, 1);
  } finally {
    teardown();
  }
});

test('Batch upload auto-heals relative local refs, prompts for missing refs, inspects HTML & validates JSON via Zod', async () => {
  mountJsdom();
  try {
    // 1) Mixed batch with quiz.html + femur.png heals <img src="femur.png">
    const pngFile = new File([TINY_PNG], 'femur.png', { type: 'image/png' });
    const htmlContent = `<div class="question"><p>Q1(E). Identify bone:</p><img src="./femur.png"><p>(a) Tibia</p><p>(b) Femur</p><p>(c) Fibula</p><p>(d) Radius</p><p>Answer - (b) Femur</p><p>• Femur is longest.</p></div>`;
    const htmlFile = new File([htmlContent], 'quiz.html', { type: 'text/html' });

    const healedBatch = await processBatchUploadFiles([htmlFile, pngFile]);
    assert.equal(healedBatch.healedCount, 1);
    assert.equal(healedBatch.missingRefs.length, 0);
    assert.equal(healedBatch.htmlPreviews.length, 1);
    assert.equal(healedBatch.htmlPreviews[0].questions.length, 1);
    assert.match(healedBatch.htmlPreviews[0].extractedText, /\[IMG: local:\/\/asset_/);

    // 2) Missing image detection when tibia.png is absent
    const missingOutcome = healRelativeImageReferences('<img src="tibia.png">', new Map(), 'broken.html');
    assert.equal(missingOutcome.missingRefs.length, 1);
    assert.equal(missingOutcome.missingRefs[0].basename, 'tibia.png');

    // 3) Inspect HTML reports unsupported / empty HTML clearly
    const badHtml = inspectHtmlImport('<script>alert(1)</script>', 'evil.html');
    assert.equal(badHtml.hasScriptsStripped, true);
    assert.equal(badHtml.questions.length, 0);
    assert.ok(badHtml.warnings.length >= 1);

    // 4) Zod JSON import: both Phase 5 rich schema and invalid JSON rejection
    const richJson = JSON.stringify([
      {
        number: 1,
        difficulty: 'M',
        prompt: [
          { type: 'text', content: 'Identify instrument.' },
          { type: 'image', assetId: healedBatch.storedAssets[0].id },
        ],
        options: [
          { id: 'a', label: 'a', content: [{ type: 'text', content: 'Scalpel' }] },
          { id: 'b', label: 'b', content: [{ type: 'text', content: 'Autoclave' }] },
          { id: 'c', label: 'c', content: [{ type: 'text', content: 'Forceps' }] },
          { id: 'd', label: 'd', content: [{ type: 'text', content: 'Clamp' }] },
        ],
        answer: { type: 'single', optionIds: ['b'] },
        rationale: [{ type: 'text', content: 'Uses saturated steam.' }],
      },
    ]);
    const jOk = await parseJsonQuizImport(richJson);
    assert.equal(jOk.ok, true);
    assert.equal(jOk.questions.length, 1);
    assert.equal(jOk.questions[0].correctAnswer, 'Autoclave');
    assert.equal(jOk.questions[0].promptBlocks?.[1]?.type, 'image');

    const jBad = await parseJsonQuizImport(JSON.stringify([{ options: ['only one'] }]));
    assert.equal(jBad.ok, false);
    assert.ok(jBad.error);
  } finally {
    teardown();
  }
});

test('Offline persistence across simulated restart, cloud failure/retry/expired auth & cross-device resolution', async () => {
  mountJsdom();
  try {
    const cloudStore = new Map<string, { blob: Blob; mimeType: string }>();
    let authValid = false;

    __setAssetCloudBackendForTests({
      isReady: () => (authValid ? { ok: true, userId: 'user-a' } : { ok: false }),
      async upload(path, blob, mimeType) {
        if (!authValid) throw new Error('JWT expired');
        cloudStore.set(path, { blob, mimeType });
      },
      async download(path) {
        if (!authValid) throw new Error('JWT expired');
        const hit = cloudStore.get(path);
        if (!hit) throw new Error('404 not found');
        return hit.blob;
      },
      async getSignedUrl() {
        return null;
      },
    });

    // Store offline while unauthenticated/offline -> queued as pending
    const rec = await AssetStorageService.storeAsset({
      blob: TINY_PNG,
      mimeType: 'image/png',
      filename: 'offline-ecg.png',
    });
    assert.equal(rec.syncStatus, 'pending');

    // Simulate interrupted / failed upload when cloud says ready momentarily then fails
    let flipFail = true;
    __setAssetCloudBackendForTests({
      isReady: () => ({ ok: true, userId: 'user-a' }),
      async upload(path, blob, mimeType) {
        if (flipFail) throw new Error('Network interrupted');
        cloudStore.set(path, { blob, mimeType });
      },
      async download(path) {
        const hit = cloudStore.get(path);
        if (!hit) throw new Error('missing');
        return hit.blob;
      },
      async getSignedUrl() { return null; },
    });

    const firstAttempt = await AssetStorageService.syncPendingAssets();
    assert.equal(firstAttempt.failed, 1);
    assert.equal((await AssetStorageService.getAsset(rec.id))?.syncStatus, 'failed');

    // Simulated app restart: snapshot local DB, wipe runtime memory, restore local DB
    const restartSnap = AssetStorageService.__snapshotForTests();
    AssetStorageService.__resetForTests();
    AssetStorageService.__restoreForTests(restartSnap);
    assert.ok(await AssetStorageService.getAsset(rec.id), 'Offline asset survives restart');

    // Network recovers -> retry sync succeeds -> section sync exports cloudPath
    flipFail = false;
    authValid = true;
    const retryAttempt = await AssetStorageService.syncPendingAssets();
    assert.equal(retryAttempt.uploaded, 1);
    const syncedRec = await AssetStorageService.getAsset(rec.id);
    assert.equal(syncedRec?.syncStatus, 'synced');
    assert.ok(syncedRec?.cloudPath);

    const sectionsA = await readAllLocalSections();
    assert.ok(sectionsA.mcq_assets_index);

    // Switch to Device B (empty local asset store) -> apply synced section index -> ensureLocalAsset downloads it
    AssetStorageService.__resetForTests();
    assert.equal(await AssetStorageService.getAsset(rec.id), null);
    await applySectionsToDevice(sectionsA);
    const resolvedOnB = await AssetStorageService.ensureLocalAsset(rec.ref);
    assert.ok(resolvedOnB, 'Device B downloads synced asset from private bucket');
    assert.equal(resolvedOnB!.size, TINY_PNG.byteLength);
  } finally {
    teardown();
  }
});

test('Physical book [IMG_NEEDED] scanning, Multiple Analysis compatibility, Backup/Restore & HTML Report generation', async () => {
  mountJsdom();
  try {
    const bookText = `Q1(M). Identify cannula.

[IMG_NEEDED: #1 - Page 84, IV cannula photo]

(a) 18G
(b) 20G
(c) 22G
(d) 16G

Answer - (b) 20G

• 20G pink cannula.`;

    const phs = scanBookImagePlaceholders(bookText);
    assert.equal(phs.length, 1);
    assert.equal(phs[0].placeholder.index, 1);
    assert.equal(phs[0].placeholder.page, '84');

    const beforeAssign = parseQuestions(bookText);
    assert.equal(beforeAssign.questions.length, 1);
    assert.equal(beforeAssign.bookImagePlaceholders?.length, 1);

    // Attach cropped asset replacing placeholder
    const croppedRec = await AssetStorageService.storeAsset({
      blob: TINY_PNG,
      mimeType: 'image/png',
      filename: 'book-p84.png',
    });
    const afterText = bookText.replace(phs[0].placeholder.raw, `[IMG: ${croppedRec.ref}]`);
    const afterAssign = parseQuestions(afterText);
    assert.equal(afterAssign.bookImagePlaceholders, undefined);
    assert.deepEqual(afterAssign.questions[0].assets, [croppedRec.id]);

    // Multiple Analysis, Global Mistakes & HTML Report preserve visual blocks & accurate scores
    const q = parseQuestions(QUICK_ACCEPTANCE_BLOCK).questions;
    const result: QuizResult = {
      id: 'res-visual-1',
      totalQuestions: 3,
      correct: 2,
      wrong: 1,
      skipped: 0,
      gain: 2,
      penalty: 0.25,
      netScore: 1.75,
      maxScore: 3,
      percentage: 58,
      accuracy: 67,
      score: 58,
      timeTaken: 90,
      timestamp: Date.now(),
      quizTitle: 'Visual Cardiac Test',
      subject: 'Anatomy',
      quizData: [
        afterAssign.questions[0],
        q[1],
        q[2],
      ],
      userAnswers: ['20G', 'Right Atrium', 'Protamine Sulfate'],
    };

    const flattened = orderAttemptItems(flattenAttempts([result]), 'original');
    assert.equal(flattened.length, 3);
    assert.equal(flattened[0].q.assets?.[0], croppedRec.id);
    assert.ok(flattened[1].q.promptBlocks?.some(b => b.type === 'svg'));

    addMistakesFromResult(result);
    const mistakeQs = mistakesToQuizQuestions(getActiveMistakes());
    assert.equal(mistakeQs.length, 1);
    assert.ok(mistakeQs[0].promptBlocks?.some(b => b.type === 'svg'), 'Mistakes keep SVG visual block');

    const htmlReport = docToMasterHtml(
      buildQuestionDoc([result], {
        kind: 'all',
        order: 'original',
        difficulty: 'all',
        rationale: { showBook: true, showAi: false, bookOpen: true, aiOpen: false } as never,
        rationaleCache: {},
        scope: 'quiz',
      }),
      DEFAULT_STYLE,
    );
    assert.match(htmlReport, /viewBox="0 0 220 140"/);

    // Full V5 Backup payload + restore round-trip of binary assets
    const exportedAssets = await AssetStorageService.exportAssetsForBackup();
    assert.equal(exportedAssets.length, 1);
    const v5 = buildBackupPayload({
      cloudRecords: [result],
      localData: {},
      userEmail: 'test@example.com',
      userName: 'Tester',
      visualAssets: exportedAssets,
    });
    const parsedBackup = parseBackupFile(JSON.stringify(v5), 2048);
    assert.equal('error' in parsedBackup, false);
    if (!('error' in parsedBackup)) {
      assert.equal(parsedBackup.visualAssets?.length, 1);
      AssetStorageService.__resetForTests();
      const restoredCount = await AssetStorageService.importAssetsFromBackup(parsedBackup.visualAssets!);
      assert.equal(restoredCount, 1);
      assert.ok(await AssetStorageService.getAsset(croppedRec.id));
    }

    // Schema-2 Backup Engine round-trips mcq_assets_backup & wipeAllLocalStores clears it cleanly
    localStorage.setItem('qmp_theme', 'dark');
    const snap = await createBackup('manual');
    assert.ok(snap);
    const ver = await verifyBackup(snap!.id);
    assert.equal(ver.ok, true);
    const exported = await exportBackup(snap!.id);
    const bytes = new Uint8Array(await exported.blob.arrayBuffer());
    const jsonText = looksGzipped(bytes) ? await gunzipToString(bytes) : new TextDecoder().decode(bytes);
    const parsedS2 = await parseBackupText(jsonText);
    assert.ok(parsedS2.sections.mcq_assets_backup);

    await wipeAllLocalStores();
    assert.equal(await AssetStorageService.getAsset(croppedRec.id), null);
    await importBackupFile(parsedS2, { skipSafety: true });
    assert.ok(await AssetStorageService.getAsset(croppedRec.id), 'Schema-2 backup restores visual assets');
    await deleteAllBackups();
  } finally {
    teardown();
  }
});

test('TXT, Markdown with SVG/HTML fences & large 10-file mixed batch upload work cleanly', async () => {
  mountJsdom();
  try {
    const mdContent = `# Cardiology\n\n${QUICK_ACCEPTANCE_BLOCK}`;
    const mdFile = new File([mdContent], 'cardiology.md', { type: 'text/markdown' });
    const txtFile = new File(['Q1(E). Plain TXT q?\n(a) A\n(b) B\n(c) C\n(d) D\nAnswer - (a) A\n• Reason.'], 'plain.txt', { type: 'text/plain' });
    const imgs = Array.from({ length: 8 }, (_, idx) => new File([TINY_PNG], `fig_${idx}.png`, { type: 'image/png' }));

    const batch = await processBatchUploadFiles([mdFile, txtFile, ...imgs]);
    assert.equal(batch.errors.length, 0);
    assert.equal(batch.textSnippets.length, 2);
    assert.equal(batch.storedAssets.length, 8);
    // Identical bytes deduplicate to 1 distinct content-hashed asset
    assert.equal((await AssetStorageService.listAssets()).length, 1);
    assert.match(batch.textSnippets[0], /```svg/);

    const mdParsed = parseQuestions(batch.textSnippets[0]);
    assert.equal(mdParsed.issues.length, 0, JSON.stringify(mdParsed.issues));
    assert.equal(mdParsed.questions.length, 3);
  } finally {
    teardown();
  }
});

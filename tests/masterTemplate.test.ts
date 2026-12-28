import './setup';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutMasterReport } from '../src/utils/reports/pdf/masterTemplate';
import { resolveReportPalette } from '../src/utils/reports/pdf/reportThemes';
import { docToMasterHtml } from '../src/utils/reports/pdf/masterHtml';
import { layoutFor } from '../src/utils/reports/pdf/generate';
import { measureText, type Face, type FontSet } from '../src/utils/reports/pdf/fontSet';
import { buildQuestionDoc, styleFor } from '../src/utils/reports/pdf/model';
import { docToHtml, docToText, docToWordHtml } from '../src/utils/reports/pdf/formats';
import { markdownToBlocks } from '../src/utils/reports/pdf/markdown';
import type { ReportItem, Page } from '../src/utils/reports/pdf/types';

/** Same fake metrics as the engine tests: every glyph is 0.5em wide. */
const mk = (id: string, bold: boolean): Face => ({ id, bold, covers: (cp: number) => cp >= 0x20 && cp < 0x250, width: (t, s) => [...t].length * s * 0.5 });
const set: FontSet = { regular: [mk('l', false)], bold: [mk('lb', true)] };

const item = (n: number, over: Partial<ReportItem> = {}): ReportItem => ({
  n, question: `Question ${n} asks about the mechanism of action in some detail`,
  options: ['Alpha', 'Beta', 'Gamma', 'Delta'], correct: ['Beta'], user: 'Beta', status: 'correct',
  book: 'Because the enzyme is inhibited irreversibly.', ai: 'Review unit 4.', ...over,
});

const doc = (items: ReportItem[], summary = true) => ({
  kind: 'all' as const, title: 'Full Report — TG 344 - 373', meta: ['13 Nov 2026', 'Pharmacology'],
  summary: summary ? { quizzes: 1, questions: items.length, correct: items.filter(i => i.status === 'correct').length, wrong: items.filter(i => i.status === 'wrong').length, skipped: items.filter(i => i.status === 'skipped').length, accuracy: 60, scorePct: 55, shown: items.length, scope: 'quiz' as const } : undefined,
  items,
});

const style = styleFor('all', { columns: 2, brand: 'RJ QUIZ' });
const flat = (pages: Page[], t: 'text' | 'rect' | 'circle') => pages.flatMap(p => p.ops).filter(o => o.t === t) as any[];

test('master template: draws both columns, keeps every question, and numbers pages', () => {
  const items = Array.from({ length: 12 }, (_, i) => item(i + 1, { status: ['correct', 'wrong', 'skipped'][i % 3] as ReportItem['status'] }));
  const report = layoutMasterReport(doc(items), style, set);
  assert.ok(report.pages.length >= 2, 'a dozen questions need more than one page');

  const numbers = flat(report.pages, 'text').map(o => o.text).filter((t: string) => /^Q\d+\.$/.test(t)).map(t => Number(t.slice(1, -1)));
  for (let n = 1; n <= items.length; n++) assert.ok(numbers.includes(n), `question ${n} was dropped`);

  report.pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${report.pages.length}`;
    assert.ok(p.ops.some(o => o.t === 'text' && o.text === label), `page ${i + 1} has no footer`);
  });

  // two columns actually used on the first page
  const cards = report.pages[0].ops.filter(o => o.t === 'rect' && o.r === 7 && o.h > 60 && o.w > 100) as any[];
  const left = cards.filter(c => c.x < report.pages[0].width / 2);
  const right = cards.filter(c => c.x >= report.pages[0].width / 2);
  assert.ok(left.length > 0 && right.length > 0, 'both columns should carry cards');
});

test('master template: uses circles for icons and keeps everything inside the page', () => {
  const report = layoutMasterReport(doc([item(1), item(2, { status: 'wrong' })]), style, set);
  assert.ok(flat(report.pages, 'circle').length >= 2, 'status icons are circles');

  for (const p of report.pages) {
    for (const op of p.ops) {
      const xs = op.t === 'rect' ? [op.x, op.x + op.w] : op.t === 'line' ? [op.x1, op.x2] : [op.x - (op.r ?? 0), op.x + (op.r ?? 0)];
      const ys = op.t === 'rect' ? [op.y, op.y + op.h] : op.t === 'line' ? [op.y1, op.y2] : [op.y - (op.r ?? 0), op.y + (op.r ?? 0)];
      assert.ok(Math.min(...xs) >= 29 && Math.max(...xs) <= p.width - 29, `op escapes the side margins on page ${p.number}`);
      assert.ok(Math.min(...ys) >= 29 && Math.max(...ys) <= p.height, `op escapes vertically on page ${p.number}`);
    }
  }
});

test('master template: text never overflows the card that holds it', () => {
  const long = item(1, { question: 'x'.repeat(400), options: ['y'.repeat(300), 'z'.repeat(120), 'Alpha', 'Delta'], book: 'w '.repeat(400) });
  const report = layoutMasterReport(doc([long]), style, set);
  for (const p of report.pages) {
    const rects = p.ops.filter(o => o.t === 'rect') as any[];
    for (const op of p.ops) {
      if (op.t !== 'text' || op.y > p.height - 60) continue;
      const w = measureText(op.text, op.bold, op.size, set);
      const owner = rects.filter(r => op.y >= r.y && op.y <= r.y + r.h && op.x >= r.x - 1 && op.x <= r.x + r.w).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      if (!owner) continue;
      assert.ok(op.x + w <= owner.x + owner.w + 0.8, `"${op.text.slice(0, 30)}" overflows by ${(op.x + w - owner.x - owner.w).toFixed(1)}pt`);
    }
  }
});

test('master template: a card taller than a column gets its own full-width page instead of looping or vanishing', () => {
  const giant = item(1, { question: 'Long question. '.repeat(120), book: 'Rationale text. '.repeat(900) });
  const report = layoutMasterReport(doc([giant, item(2)]), style, set);
  const wide = report.pages.flatMap(p => p.ops).filter(o => o.t === 'rect' && o.r === 7 && o.w > 500) as any[];
  assert.ok(wide.length >= 1, 'the oversized card should be laid out at full width');
  assert.ok(flat(report.pages, 'text').some(o => o.text === 'Q1.') && flat(report.pages, 'text').some(o => o.text === 'Q2.'));
});

test('master template: summary card closes the last page and carries the real numbers', () => {
  const items = [item(1, { status: 'correct' }), item(2, { status: 'wrong' }), item(3, { status: 'skipped' })];
  const report = layoutMasterReport(doc(items), style, set);
  const texts = flat(report.pages, 'text').map(o => o.text);
  assert.ok(texts.includes('Quiz Summary'));
  assert.ok(texts.includes('Correct') && texts.includes('Wrong') && texts.includes('Skipped'));
  assert.ok(texts.includes('55%'), 'score banner shows the score from the summary');
  const expectedHeroBg = resolveReportPalette(style.layoutTheme ?? 'theme').heroBg;
  const summary = report.pages[report.pages.length - 1].ops.filter(o => o.t === 'rect' && o.fill === expectedHeroBg && o.r === 7 && o.w > 200 && o.h > 100) as any[];
  assert.equal(summary.length, 1, 'exactly one summary card, on the final page');
});

test('master template: answer modes — inline prints answers, key prints a key, none prints neither', () => {
  const items = [item(1), item(2, { status: 'wrong', user: 'Gamma' })];
  const lines = (r: ReturnType<typeof layoutMasterReport>, color: string) => r.pages.flatMap(p => p.ops).filter(o => o.t === 'line' && o.color === color && o.cap === 'round' && o.x1 > 250).length;
  const inlineRep = layoutMasterReport(doc(items), style, set);
  const inline = flat(inlineRep.pages, 'text').map(o => o.text);
  assert.ok(inline.some(t => t.includes('Because the enzyme')), 'inline: the rationale bullets follow each question');
  assert.ok(!inline.some(t => /^Ans\. - /.test(t)), 'inline: no separate "Ans. -" line, the answer sits in its option');
  assert.ok(!inline.some(t => /^(Explanation|Rationale|Your answer):/.test(t)), 'no text labels in the card format');
  assert.equal(lines(inlineRep, '#16a34a'), 4, 'a green check (two strokes) on the answer of each of the 2 attempted questions');
  assert.equal(lines(inlineRep, '#dc2626'), 2, 'the wrong pick of question 2 is crossed');

  const keyRep = layoutMasterReport(doc(items), { ...style, answers: 'key' }, set);
  const keyOnly = flat(keyRep.pages, 'text').map(o => o.text);
  assert.ok(keyOnly.includes('Answer Key'));
  assert.ok(!keyOnly.some(t => t.includes('Because the enzyme')) && lines(keyRep, '#16a34a') === 0, 'answers move to the key: no bullets, no checks on the cards');

  const hiddenRep = layoutMasterReport(doc(items), { ...style, answers: 'none', showUserAnswer: false }, set);
  const hidden = flat(hiddenRep.pages, 'text').map(o => o.text);
  assert.ok(!hidden.some(t => t.includes('Because the enzyme')) && lines(hiddenRep, '#16a34a') === 0 && lines(hiddenRep, '#dc2626') === 0);
  assert.equal(hidden.length < inline.length, true);
});

test('master template: one column, small and large type all stay inside the page', () => {
  const items = Array.from({ length: 6 }, (_, i) => item(i + 1));
  for (const variant of [{ columns: 1 as const }, { fontSize: 'sm' as const }, { fontSize: 'lg' as const }, { paper: 'letter' as const }]) {
    const report = layoutMasterReport(doc(items), { ...style, ...variant }, set);
    for (const p of report.pages) {
      for (const op of p.ops) {
        const maxX = op.t === 'rect' ? op.x + op.w : op.t === 'line' ? Math.max(op.x1, op.x2) : op.x;
        assert.ok(maxX <= p.width - 29.5, `${JSON.stringify(variant)}: content escapes the right margin`);
      }
    }
  }
});

test('layoutFor dispatches on the template and keeps the classic engine intact', () => {
  const d = doc([item(1)]);
  assert.ok(flat(layoutFor(d, style, set).pages, 'circle').length > 0, 'master draws circles');
  assert.ok(!flat(layoutFor(d, { ...style, template: 'classic' }, set).pages, 'text').some(o => o.text === 'Quiz Summary'), 'classic has no master summary card');
  assert.ok(flat(layoutFor(d, style, set).pages, 'text').some(o => o.text === 'Quiz Summary'), 'master has the summary card');
  assert.ok(styleFor('exam').template === 'classic', 'exam papers stay on the classic template');
  assert.ok(styleFor('all').template === 'master', 'reports default to the master template');
});

test('HTML export: self-contained, no network, escapes content, and matches the report data', () => {
  const d = {
    ...doc([item(1, { question: 'Which <script>alert(1)</script> is "correct"?' }), item(2, { status: 'wrong', user: 'Gamma' })]),
  };
  const html = docToMasterHtml(d, style);
  assert.ok(html.startsWith('<!DOCTYPE html>'), 'a complete document');
  assert.ok(!/<script/i.test(html), 'no scripts, so nothing to sanitise and nothing to run');
  assert.ok(!/https?:\/\//i.test(html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), 'no external requests');
  assert.ok(!/@import|fonts\.googleapis/.test(html), 'no remote fonts');
  assert.ok(html.includes('&lt;script&gt;'), 'question text is escaped');
  assert.ok(html.includes('max-width:1000px'), 'the 1000px content column from the design');
  assert.ok(html.includes('grid-template-columns:1fr 1fr'), 'two-column grid');
  assert.ok(html.includes('📖') && html.includes('Because the enzyme'), 'the 📖 rationale bullets are printed');
  assert.ok(!/Ans\.1\.|>Explanation<|>Rationale</.test(html), 'no text labels');
  assert.ok(html.includes('class="card ok"') && html.includes('class="card no"') && html.includes('✅') && html.includes('❌'), 'status cards with status icons');
  assert.ok(html.includes('prefers-color-scheme:dark'), 'dark variant for the web-page export');
  assert.ok(html.includes('Quiz Summary') && html.includes('Saved on device'), 'summary and footer present');
  assert.ok((html.match(/<article class="card/g) ?? []).length === 2, 'one card per question');
  // the web-page export and the PDF now share one template
  assert.equal(docToHtml(d, style), html);
});

test('text export still works when the template is set to master', () => {
  const txt = docToText(doc([item(1)]), style);
  assert.ok(txt.includes('Q1.') && txt.includes('📖 • Because'));
});

test('buildQuestionDoc summary feeds the template (shown / maxScore / bookRange)', () => {
  const q = (question: string) => ({ question, options: ['Alpha', 'Beta', 'Gamma', 'Delta'], correctAnswer: 'Beta', difficulty: 'medium' as const });
  const result = { id: 'r', quizTitle: 'TG 344 - 373', subject: 'Pharmacology', timestamp: 1, quizData: [q('one'), q('two'), q('three')], userAnswers: ['Beta', 'Alpha', null], totalQuestions: 3, percentage: 66, correct: 1, wrong: 1, skipped: 1, timeTaken: 60 };
  const d = buildQuestionDoc([result] as never, { order: 'original', difficulty: 'all', rationale: { showBook: true, showAi: true }, rationaleCache: {}, scope: 'quiz' });
  assert.equal(d.summary?.shown, 3);
  assert.equal(d.summary?.maxScore, 33);
  assert.equal(d.summary?.bookRange, 'TG 344 - 373');
  assert.equal(d.summary?.quizzesDetail?.[0].title, 'TG 344 - 373');
});

test('master template: markdown documents (revision sheets, legacy HTML) lay out as full-width cards', () => {
  const md = ['# Revision Sheet', 'Intro paragraph that is long enough to wrap over a couple of lines in the column.', '- bullet one', '  - nested bullet', '- bullet two', '> a quoted note', '---', '## Section two', 'More text.'].join('\n');
  const d = { kind: 'revision' as const, title: 'Revision Sheet — Pharmacology', meta: ['13 Nov 2026'], blocks: markdownToBlocks(md) };
  for (const columns of [1, 2] as const) {
    const report = layoutMasterReport(d, { ...style, columns }, set);
    const texts = flat(report.pages, 'text').map(o => o.text);
    assert.ok(texts.some(t => t.includes('Revision Sheet')), 'title is in the masthead');
    assert.ok(texts.some(t => t.includes('Intro paragraph')), 'body text is printed');
    assert.ok(texts.some(t => t.includes('Section two')), 'headings are printed');
    assert.ok(texts.some(t => t.includes('nested bullet')), 'nested bullets are printed');
    const widest = Math.max(...report.pages.flatMap(p => p.ops).filter(o => o.t === 'rect').map(o => o.w));
    assert.ok(widest > 400, 'markdown cards use the full content width');
  }
});

test('Word export stays on the classic page (Word cannot lay out the dashboard grid)', () => {
  const d = doc([item(1)]);
  const word = docToWordHtml(d, style);
  assert.ok(word.includes('urn:schemas-microsoft-com:office:word'), 'Word namespaces present');
  assert.ok(!word.includes('class="summary"'), 'no dashboard markup in the Word file');
  assert.ok(!word.includes('grid-template-columns'), 'no CSS grid, which Word ignores');
  assert.ok(word.includes('@page'), 'print setup kept');
});

test('free-form documents keep the classic template; question reports use the dashboard', () => {
  const src = readFileSync('src/utils/reports/exportReport.ts', 'utf8');
  assert.ok(/exportLegacyHtml[\s\S]{0,600}template: 'classic'/.test(src), 'legacy HTML exports stay classic');
  assert.ok(/exportMarkdownReport[\s\S]{0,900}template: 'classic'/.test(src), 'revision sheets / notes stay classic');
  const fallbackStray = /prefs, columns: 1, answers: 'none', showUserAnswer: false };/.test(src);
  assert.equal(fallbackStray, false, 'every single-column fallback states its template explicitly');
});

test('master template: status cards - tints, icons, difficulty dots, ✓ on the answer, 📖 bullets without labels', () => {
  const items = [
    item(1, { status: 'correct', user: 'Beta', difficulty: 'easy', book: '• Point A\n• Point B', ai: '' }),
    item(2, { status: 'wrong', user: 'Alpha', difficulty: 'hard', book: 'One paragraph.', ai: '' }),
    item(3, { status: 'skipped', user: null, difficulty: undefined, book: 'Third question note', ai: '' }),
  ];
  const report = layoutMasterReport(doc(items), style, set);
  const ops = report.pages.flatMap(p => p.ops);
  const bgs = ops.filter(o => o.t === 'rect' && o.r === 7 && o.h > 40 && o.w > 100 && ['#F0FDF4', '#FEF2F2', '#FEFCE8'].includes(String(o.fill).toUpperCase())) as any[];
  assert.deepEqual(bgs.map(b => String(b.fill).toUpperCase()).sort(), ['#F0FDF4', '#FEF2F2', '#FEFCE8'], 'green / red / yellow cards');
  const fills = ops.filter(o => o.t === 'circle').map((o: any) => o.fill);
  for (const f of ['#16a34a', '#dc2626', '#ca8a04']) assert.ok(fills.includes(f), `status icon ${f}`);
  assert.equal(fills.filter(f => f === '#22c55e' || f === '#eab308' || f === '#ef4444').length, 2, 'dots for easy and hard only, none for the question without difficulty');
  const texts = ops.filter(o => o.t === 'text').map((o: any) => o.text as string);
  for (const q of ['Q1.', 'Q2.', 'Q3.']) assert.ok(texts.includes(q));
  assert.ok(texts.some(t => t.includes('Point A')) && texts.some(t => t.includes('Point B')) && texts.some(t => t.includes('One paragraph.')));
  assert.ok(!texts.some(t => /^Ans\. - /.test(t)), 'no separate answer line on the card: the answer is the bold green option');
  assert.ok(!texts.some(t => /^(Explanation|AI explanation|Rationale):/.test(t)), 'no explanation labels on the cards');
});

test('master template: a wrong answer never prints a "You answered" sentence (PDF text, preview HTML) - the red cross is the only signal', () => {
  const items = [item(1), item(2, { status: 'wrong', user: 'Gamma' }), item(3, { status: 'skipped', user: null })];
  const withUser = layoutMasterReport(doc(items), style, set);
  const texts = flat(withUser.pages, 'text').map(o => o.text);
  assert.ok(!texts.some((t: string) => /You answered|Your answer/i.test(t)), 'no sentence about the pick');
  assert.ok(!texts.some((t: string) => /^Ans\./.test(t)), 'no separate Ans. - line on any status');
  const optOps = (txt: string) => flat(withUser.pages, 'text').filter(o => o.text === txt);
  const betas = optOps('Beta');
  assert.equal(betas.length, 3, 'the answer option is drawn once per card');
  assert.ok(betas.every(o => o.bold === true && String(o.color).toLowerCase() === '#15803d'), 'the answer is bold green on correct, wrong AND skipped cards');
  const gammaRed = optOps('Gamma').filter(o => o.bold === true && String(o.color).toLowerCase() === '#b91c1c');
  assert.equal(gammaRed.length, 1, 'the wrong pick is bold red (only on the wrong card)');
  assert.ok(optOps('Alpha').every(o => !o.bold), 'other options stay regular');
  const crosses = withUser.pages.flatMap(p => p.ops).filter(o => o.t === 'line' && o.color === '#dc2626' && o.cap === 'round' && o.x1 > 250).length;
  assert.equal(crosses, 2, 'the wrong pick is still crossed (two strokes)');
  const html = docToMasterHtml(doc(items), style);
  assert.ok(!/You answered/.test(html), 'preview / print HTML has no "You answered" either');
  assert.ok(!/wrong-ans/.test(html) && !/ans-line/.test(html) && !/Ans\. - /.test(html), 'no separate answer line in the preview HTML');
  assert.equal((html.match(/class="opt is-ok"/g) || []).length, 3, 'preview HTML: the answer option is flagged on every card');
  assert.equal((html.match(/class="opt is-no"/g) || []).length, 1, 'preview HTML: only the wrong pick is flagged red');
});

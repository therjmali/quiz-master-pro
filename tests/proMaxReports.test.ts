import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { freshLocalStorage } from './setup';
import { contrastRatio } from '../src/utils/antigemThemes';
import { selectTheme } from '../src/utils/theme';
import { REPORT_THEME_LIST, getThemeSwatches, resolveReportPalette } from '../src/utils/reports/pdf/reportThemes';
import { buildQuestionDoc, styleFor } from '../src/utils/reports/pdf/model';
import { docToHtml } from '../src/utils/reports/pdf/formats';
import { generatePdf } from '../src/utils/reports/pdf/generate';
import { layoutMasterReport } from '../src/utils/reports/pdf/masterTemplate';
import type { FontSet } from '../src/utils/reports/pdf/fontSet';
import type { ReportLayoutTheme } from '../src/utils/reports/pdf/types';
import { nodeFontSource } from './helpers/nodeFonts';

const fakeSet: FontSet = {
  regular: [{ id: 'l', bold: false, covers: () => true, width: (t, s) => [...t].length * s * 0.5 }],
  bold: [{ id: 'lb', bold: true, covers: () => true, width: (t, s) => [...t].length * s * 0.5 }],
};

const sampleResult = (overrides: Record<string, unknown> = {}): any => ({
  id: 'pm-1',
  quizTitle: 'Cardiology Master Set',
  subject: 'Cardiology',
  timestamp: 1_700_000_000_000,
  quizData: [
    { question: 'First-line beta blocker in HFrEF?', options: ['Atenolol', 'Carvedilol', 'Propranolol', 'Labetalol'], correctAnswer: 'Carvedilol', difficulty: 'easy', rationale: 'Proven mortality benefit in HFrEF.' },
    { question: 'Target INR for mechanical mitral valve?', options: ['1.5-2.0', '2.0-3.0', '2.5-3.5', '3.5-4.5'], correctAnswer: '2.5-3.5', difficulty: 'hard', rationale: 'Higher thromboembolic risk in mitral position.' },
    { question: 'Classic ECG sign of hyperkalemia?', options: ['Delta wave', 'Peaked T waves', 'U waves', 'Osborn J wave'], correctAnswer: 'Peaked T waves', difficulty: 'medium' },
  ],
  userAnswers: ['Carvedilol', '2.0-3.0', null],
  totalQuestions: 3,
  percentage: 33,
  correct: 1,
  wrong: 1,
  skipped: 1,
  timeTaken: 145,
  ...overrides,
});

test('Pro Max reportThemes: all 6 editions have valid 6-hex colors and high WCAG masthead contrast', () => {
  freshLocalStorage();
  assert.equal(REPORT_THEME_LIST.length, 6);
  for (const meta of REPORT_THEME_LIST) {
    const p = resolveReportPalette(meta.id);
    for (const hex of [p.heroBg, p.heroTop, p.heroAccent, p.brandAccent, p.gold, p.paperBg, p.cardSurface, p.ink]) {
      assert.match(hex, /^#[0-9A-F]{6}$/i, `${meta.id} uses pure 6-hex color ${hex} for pdf-lib compatibility`);
    }
    assert.ok(contrastRatio(p.heroBg, '#FFFFFF') >= 6.5, `${meta.id} masthead passes high white contrast`);
    assert.ok(contrastRatio(p.brandAccent, '#FFFFFF') >= 4.5, `${meta.id} brand accent legible on paper`);
    const sw = getThemeSwatches(meta.id);
    assert.equal(sw.length, 3);
  }
});

test('Match App report theme dynamically tracks active AntiGem theme palette', () => {
  freshLocalStorage();
  selectTheme('emerald');
  const first = resolveReportPalette('theme');
  selectTheme('sapphire');
  const second = resolveReportPalette('theme');
  // Built-in dark Deep Ocean vs Amber Night yield genuinely distinct palettes
  selectTheme('ocean');
  const ocean = resolveReportPalette('theme');
  selectTheme('antigem_dark');
  const amber = resolveReportPalette('theme');
  assert.notEqual(ocean.heroBg, amber.heroBg);
  assert.notEqual(ocean.gold, amber.gold);
  assert.ok(first.heroBg && second.heroBg);
});

test('all 6 Pro Max styles produce valid PDFs & offline HTML without forbidden text labels', async () => {
  freshLocalStorage();
  const doc = buildQuestionDoc([sampleResult()], {
    kind: 'all',
    order: 'attempt',
    difficulty: 'all',
    rationale: { showBook: true, showAi: true },
    rationaleCache: {},
    scope: 'quiz',
  });

  const themes: ReportLayoutTheme[] = ['theme', 'obsidian', 'emerald', 'sapphire', 'ivory', 'purple'];
  for (const lt of themes) {
    const style = styleFor('all', { layoutTheme: lt });
    const rep = layoutMasterReport(doc, style, fakeSet);
    const allOps = rep.pages.flatMap(p => p.ops);
    const texts = allOps.filter(o => o.t === 'text').map(o => (o as any).text as string);

    // Status card fill contracts for QA
    const rects = allOps.filter((o): o is Extract<typeof o, { t: 'rect' }> => o.t === 'rect');
    assert.equal(rects.filter(r => r.fill?.toLowerCase() === '#f0fdf4').length, 1, `${lt}: 1 correct card`);
    assert.equal(rects.filter(r => r.fill?.toLowerCase() === '#fef2f2').length, 1, `${lt}: 1 wrong card`);
    assert.equal(rects.filter(r => r.fill?.toLowerCase() === '#fefce8').length, 1, `${lt}: 1 skipped card`);
    if (lt === 'ivory') {
      assert.ok(rects.some(r => r.fill === '#FFFDF8' && r.x === 0 && r.y === 0), 'ivory adds full-bleed warm paper');
    }

    assert.ok(!texts.some(t => /You answered|Ans\. -|Explanation:|Rationale:/i.test(t)), `${lt}: no forbidden labels`);
    assert.ok(texts.some(t => t.includes('Attempted 67%')), `${lt}: includes Pro Max diagnostic strip`);

    const html = docToHtml(doc, style);
    assert.ok(html.includes('Pro Max report engine'));
    assert.ok(html.includes('class="mast-meter"'));
    assert.ok(!/You answered|Ans\. -/.test(html));
  }

  // Real PDF binary check on Obsidian + Ivory editions
  for (const lt of ['obsidian', 'ivory'] as const) {
    const { bytes, pages } = await generatePdf(doc, styleFor('all', { layoutTheme: lt }), nodeFontSource);
    assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
    const parsed = await PDFDocument.load(bytes);
    assert.equal(parsed.getPageCount(), pages);
  }
});

test('ReportDownloadPanel & ReportPreviewPage keep all QA selectors & integrate Pro Max style controls', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const panel = fs.readFileSync(path.join(root, 'src/components/reports/ReportDownloadPanel.tsx'), 'utf8');
  const preview = fs.readFileSync(path.join(root, 'src/components/reports/ReportPreviewPage.tsx'), 'utf8');

  assert.match(panel, /data-testid="reports-subtitle"/);
  assert.match(panel, /data-testid="report-filters"/);
  assert.match(panel, /data-testid="report-grid"/);
  assert.match(panel, /data-testid="report-style-strip"/);
  assert.match(panel, /grid-cols-4/);
  assert.match(panel, /Preview \$\{c\.label\}/);
  assert.match(preview, /testId="popup-layout"/);
  assert.match(preview, /Document Style/);
  assert.match(preview, /data-testid="report-status-pill"/);
  assert.match(preview, /answers-eye/);
});

import { layoutReport } from './layout';
import { layoutMasterReport, layoutMasterReportAsync, type AsyncLayoutOptions } from './masterTemplate';
import { createPdfFontsForKeys, createPreviewFontSet, createReportFonts, type FaceKey, type FontSource, type PreviewFonts, type ReportFonts } from './reportFonts';
import { writePdf } from './pdfWriter';
import type { LaidOutReport, ReportDoc, ReportStyle } from './types';

function textsOf(doc: ReportDoc): string[] {
  const t: string[] = [doc.title, ...(doc.meta ?? [])];
  for (const i of doc.items ?? []) t.push(i.question, ...i.options, ...i.correct, i.user ?? '', i.book ?? '', i.ai ?? '', i.source ?? '');
  for (const b of doc.blocks ?? []) if ('text' in b) t.push(b.text);
  return t;
}

/** Picks the layouter for a style: the premium dashboard ("master", the default) or the classic exam paper. */
export function layoutFor(doc: ReportDoc, style: ReportStyle, set: import('./fontSet').FontSet): LaidOutReport {
  return (style.template === 'classic' ? layoutReport : layoutMasterReport)(doc, style, set);
}

/** Lays the document out without creating/subsetting a PDFDocument — used for ultra-fast interactive preview. */
export async function preparePreviewReport(
  doc: ReportDoc,
  style: ReportStyle,
  source: FontSource,
  opts?: AsyncLayoutOptions,
): Promise<{ report: LaidOutReport; fonts: PreviewFonts }> {
  const fonts = await createPreviewFontSet(textsOf(doc), source);
  if (opts?.signal?.aborted) {
    const { ReportAbortedError } = await import('./masterTemplate');
    throw new ReportAbortedError();
  }
  const report = style.template === 'classic'
    ? layoutReport(doc, style, fonts.set)
    : await layoutMasterReportAsync(doc, style, fonts.set, opts);
  return { report, fonts };
}

/** Lays the document out with embedded pdf-lib fonts (used by PDF export and engine verification tests). */
export async function prepareReport(doc: ReportDoc, style: ReportStyle, source: FontSource): Promise<{ report: LaidOutReport; fonts: ReportFonts }> {
  const fonts = await createReportFonts(textsOf(doc), source);
  return { report: layoutFor(doc, style, fonts.set), fonts };
}

/** Turns an already laid-out preview report directly into PDF bytes without re-running layout. */
export async function writePdfFromPreview(
  report: LaidOutReport,
  fonts: PreviewFonts,
  info: { title: string; brand: string },
  source: FontSource,
): Promise<{ bytes: Uint8Array; pages: number }> {
  const pdfFonts = await createPdfFontsForKeys(fonts.keys as FaceKey[], source, fonts.set);
  const bytes = await writePdf(report, pdfFonts, info);
  return { bytes, pages: report.pages.length };
}

export async function generatePdf(doc: ReportDoc, style: ReportStyle, source: FontSource): Promise<{ bytes: Uint8Array; pages: number }> {
  const { report, fonts } = await prepareReport(doc, style, source);
  const bytes = await writePdf(report, fonts, { title: doc.title, brand: style.brand });
  return { bytes, pages: report.pages.length };
}

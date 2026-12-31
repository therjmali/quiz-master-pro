/**
 * Layout engine for the offline report format (Elite-Quiz-Bot style): numbered questions, lettered options, a dashed
 * rule, a bold "Ans.N. : (X) text" line, optional rationale, in one or two columns, with a footer on every page.
 * Output is a list of drawing operations per page, drawn by BOTH the PDF writer and the on-screen preview, so what you
 * preview is exactly what you download. Pure (no DOM / pdf-lib): unit-tested with fake fonts.
 */
import { measureText, type FontSet } from './fontSet';
import { parseInline, type Block } from './markdown';
import type { LaidOutReport, Op, Page, ReportDoc, ReportItem, ReportKind, ReportStyle } from './types';
import { CARD_TONES, isCardItem, levelOf, markedOptions, rationaleBullets, type CardStatus } from './cardModel';
import { decorOps, type Decor } from './icons';
import { toMono } from './mono';

export interface Span { text: string; bold: boolean; color?: string; size?: number }
/** A tinted rounded card drawn behind consecutive rows that share the same tone object. */
interface CardTone { fill: string; line: string }
interface InlineCell { x: number; w: number; text: string; bold: boolean; color: string; size: number; fill?: string; stroke?: string }
interface OmrDot { cx: number; r: number; fill?: string; stroke?: string; inner?: string }
interface InkCheck { cx: number; r: number; kind: 'ok' | 'no' }
interface TextRow {
  kind: 'text';
  spans: Span[];
  x: number;
  size: number;
  lh: number;
  bar?: string;
  card?: CardTone;
  decor?: Decor[];
  pill?: { x: number; w: number; fill: string; stroke?: string; r?: number };
  omr?: OmrDot[];
  checks?: InkCheck[];
  cells?: InlineCell[];
}
interface RuleRow { kind: 'rule'; h: number; color: string; dash?: [number, number]; x?: number; w?: number; sw?: number; card?: CardTone }
interface GapRow { kind: 'gap'; h: number; card?: CardTone }
type Row = TextRow | RuleRow | GapRow;
interface Group { rows: Row[]; keep: boolean; keepNext?: boolean }

export const PAPER = { a4: { w: 595.28, h: 841.89 }, letter: { w: 612, h: 792 } } as const;
const BASE = { sm: 8.6, md: 9.8, lg: 11.4 } as const;
const MARGIN = { l: 36, r: 36, t: 42, b: 52 };
const GUTTER = 24;
const LH = 1.4;

export const C = {
  ink: '#111827', text: '#1f2937', muted: '#6b7280', faint: '#9ca3af', rule: '#cbd2dc', accent: '#4f46e5',
  good: '#0f6b3f', bad: '#b42318', warn: '#b45309', book: '#6d28d9', ai: '#0e7490', divider: '#e5e7eb', chip: '#f8fafc', chipLine: '#e2e8f0',
};

/* ───────────────────────────── wrapping ───────────────────────────── */

/** Wraps styled spans into lines that fit `maxW`; continuation lines are shortened by `hang` (hanging indent). */
export function wrapSpans(spans: Span[], maxW: number, size: number, set: FontSet, hang = 0): Span[][] {
  const lines: Span[][] = [];
  let line: Span[] = [];
  let width = 0;
  const limit = () => maxW - (lines.length > 0 ? hang : 0);
  const push = (s: Span, text: string) => {
    const last = line[line.length - 1];
    if (last && last.bold === s.bold && last.color === s.color && last.size === s.size) last.text += text; else line.push({ ...s, text });
  };
  const newLine = () => { while (line.length && /^\s*$/.test(line[line.length - 1].text)) line.pop(); if (line.length) { const l = line[line.length - 1]; l.text = l.text.replace(/\s+$/, ''); } lines.push(line); line = []; width = 0; };
  for (const s of spans) {
    const sz = s.size ?? size;
    for (const part of s.text.replace(/\t/g, '  ').split(/(\n)/)) {
      if (part === '\n') { newLine(); continue; }
      for (const tok of part.split(/(\s+)/)) {
        if (tok === '') continue;
        const isSpace = /^\s+$/.test(tok);
        if (isSpace && width === 0) continue; // no leading spaces on a line
        const w = measureText(tok, s.bold, sz, set);
        if (!isSpace && width + w > limit() && width > 0) newLine();
        if (!isSpace && w > limit()) { // a single token longer than the line: split by characters
          let chunk = '';
          for (const ch of tok) {
            if (measureText(chunk + ch, s.bold, sz, set) > limit() && chunk) { push(s, chunk); newLine(); chunk = ''; }
            chunk += ch;
          }
          if (chunk) { push(s, chunk); width += measureText(chunk, s.bold, sz, set); }
          continue;
        }
        push(s, tok); width += w;
      }
    }
  }
  if (line.length || lines.length === 0) newLine();
  return lines;
}

const rowsFor = (spans: Span[], o: { colW: number; size: number; set: FontSet; indent?: number; hang?: number; lh?: number; bar?: string }): TextRow[] => {
  const indent = o.indent ?? 0;
  return wrapSpans(spans, o.colW - indent, o.size, o.set, o.hang ?? 0).map((l, i): TextRow => ({
    kind: 'text', spans: l, x: indent + (i > 0 ? (o.hang ?? 0) : 0), size: o.size, lh: o.size * (o.lh ?? LH), bar: o.bar,
  }));
};
const gap = (h: number): GapRow => ({ kind: 'gap', h });
const rowH = (r: Row) => (r.kind === 'text' ? r.lh : r.h);
const sumH = (rows: Row[]) => rows.reduce((a, r) => a + rowH(r), 0);
const fitText = (set: FontSet, s: string, maxW: number, bold: boolean, size: number): string => {
  if (maxW <= 0) return '';
  if (measureText(s, bold, size, set) <= maxW) return s;
  let out = s;
  while (out.length > 1 && measureText(out + '…', bold, size, set) > maxW) out = out.slice(0, -1);
  return out.length ? out + '…' : '';
};

/* ───────────────────────────── groups ───────────────────────────── */

const letter = (i: number) => String.fromCharCode(65 + (i % 26));
const trimGapEdges = (rows: Row[]) => { while (rows.length && rows[0].kind === 'gap' && !rows[0].card) rows.shift(); return rows; };

type ItemCtx = { colW: number; size: number; set: FontSet; style: ReportStyle; multiSource: boolean; maxKeep: number; kind: ReportKind };

function itemGroups(it: ReportItem, ctx: ItemCtx): Group[] {
  if (isCardItem(it, ctx.kind)) return cardGroups(it, ctx);
  const { colW, size, set, style } = ctx;
  const rows: Row[] = [];
  // Always prefix the question text with the question number in all reports and exam papers
  const exam = ctx.kind === 'exam';
  const showBookAns = style.showBookAnswer ?? !exam;
  const showExamBook = exam ? (style.answers === 'inline' || style.showBookAnswer === true) : (style.answers === 'inline' && showBookAns);
  const showExamRat = exam ? (style.answers === 'inline' || style.showBookAnswer === true) : style.answers === 'inline';
  const qText = it.question.trim() || '(no question text)';
  const idxOf = (txt: string) => it.options.findIndex(o => o.trim() === txt.trim());

  if (exam) {
    // Ultra-premium Pro Max Exam Paper question block (strictly monochrome grayscale)
    const qLbl = `Q${it.n}.`;
    const qLblW = measureText(qLbl, true, size, set);
    const pillW = qLblW + 7;
    const pillPad = 3.5;
    const headHang = pillW + 5;
    const spaceW = Math.max(0.1, measureText(' ', false, size, set));
    const spacer = ' '.repeat(Math.max(2, Math.ceil((pillPad * 2 + 5) / spaceW)));
    const qRows = rowsFor(
      [{ text: qLbl, bold: true, color: '#111111' }, { text: spacer + qText, bold: false, color: '#111111' }],
      { colW, size, set, indent: 0, hang: headHang, lh: 1.42 },
    );
    qRows[0].x = pillPad;
    qRows[0].pill = { x: 0, w: pillW, fill: '#EFEFEF', stroke: '#CCCCCC', r: 3 };
    rows.push(...qRows);
    rows.push(gap(size * 0.44));

    const optIndent = 16;
    const omrR = size * 0.35;
    const omrCx = 8.5;
    const hangW = measureText('(A) ', true, size, set);
    const anyMarkRight = showExamBook || (style.showUserAnswer && it.status === 'wrong');
    const markR = size * 0.46;
    const rightReserve = anyMarkRight ? markR * 2 + 8 : 2;
    const canGrid = style.columns === 1 && it.options.length > 0 && it.options.length <= 4
      && it.options.every(o => !/\n/.test(o) && measureText(`(${letter(0)}) ${o}`, true, size, set) < (colW - 14) * 0.38);

    if (canGrid) {
      const cellGap = 12;
      const cellW = (colW - cellGap) / 2;
      const rowHVal = size * 1.48;
      for (let i = 0; i < it.options.length; i += 2) {
        const pairIndices = i + 1 < it.options.length ? [i, i + 1] : [i];
        const cells: InlineCell[] = [];
        const omrs: OmrDot[] = [];
        const checks: InkCheck[] = [];
        for (let ci = 0; ci < pairIndices.length; ci++) {
          const oi = pairIndices[ci];
          const opt = it.options[oi];
          const isOk = showExamBook && it.correct.some(c => c.trim() === opt.trim());
          const isWrongUser = !isOk && style.showUserAnswer && it.status === 'wrong' && it.user !== null && String(it.user).trim() === opt.trim();
          const cx0 = ci * (cellW + cellGap);
          omrs.push({ cx: cx0 + omrCx, r: omrR, fill: isOk ? '#111111' : '#FFFFFF', stroke: isOk ? '#111111' : '#666666', inner: isOk ? '#FFFFFF' : undefined });
          if (isOk) cells.push({ x: cx0, w: cellW, text: '', bold: false, color: '#111111', size, fill: '#EFEFEF', stroke: '#CCCCCC' });
          const lbl = `(${letter(oi)})`;
          cells.push({ x: cx0 + optIndent, w: measureText(lbl, true, size, set) + 2, text: lbl, bold: true, color: '#111111', size });
          const optMaxW = cellW - optIndent - hangW - (isOk || isWrongUser ? 14 : 4);
          cells.push({ x: cx0 + optIndent + hangW, w: optMaxW, text: fitText(set, opt, optMaxW, isOk || isWrongUser, size), bold: isOk || isWrongUser, color: isOk || isWrongUser ? '#111111' : '#262626', size });
          if (isOk) checks.push({ kind: 'ok', cx: cx0 + cellW - 7, r: markR });
          else if (isWrongUser) checks.push({ kind: 'no', cx: cx0 + cellW - 7, r: markR });
        }
        rows.push({ kind: 'text', spans: [], x: 0, size, lh: rowHVal, cells, omr: omrs, checks: checks.length ? checks : undefined });
        rows.push(gap(size * 0.16));
      }
    } else {
      it.options.forEach((opt, i) => {
        const isOk = showExamBook && it.correct.some(c => c.trim() === opt.trim());
        const isWrongUser = !isOk && style.showUserAnswer && it.status === 'wrong' && it.user !== null && String(it.user).trim() === opt.trim();
        const optRows = rowsFor(
          [{ text: `(${letter(i)})`, bold: true, color: '#111111' }, { text: ' ' + opt, bold: isOk || isWrongUser, color: isOk || isWrongUser ? '#111111' : '#262626' }],
          { colW: colW - rightReserve, size, set, indent: optIndent, hang: hangW, lh: 1.42 },
        );
        if (isOk) {
          optRows.forEach(r => { r.pill = { x: 1, w: colW - 2, fill: '#EFEFEF', stroke: '#CCCCCC', r: 3 }; });
        }
        optRows[0].omr = [{ cx: omrCx, r: omrR, fill: isOk ? '#111111' : '#FFFFFF', stroke: isOk ? '#111111' : '#666666', inner: isOk ? '#FFFFFF' : undefined }];
        if (isOk) optRows[0].checks = [{ kind: 'ok', cx: colW - markR - 3, r: markR }];
        else if (isWrongUser) optRows[0].checks = [{ kind: 'no', cx: colW - markR - 3, r: markR }];
        rows.push(...optRows);
        rows.push(gap(size * 0.14));
      });
    }

    const answerText = it.correct.map(c => { const i = idxOf(c); return i >= 0 ? `(${letter(i)}) ${c}` : c; }).join(',  ');
    if (showExamBook) {
      const ansTone: CardTone = { fill: '#F4F4F4', line: '#D4D4D4' };
      const lab = 'Ans. - ';
      const ansFormatted = answerText ? `${answerText}.` : '-';
      const ansRows = rowsFor(
        [{ text: lab + ansFormatted, bold: true, color: '#111111' }],
        { colW: colW - 14, size, set, indent: 8, hang: measureText(lab, true, size, set), lh: 1.36, bar: '#111111' },
      ).map(r => ({ ...r, card: ansTone }));
      rows.push(
        gap(size * 0.35),
        { kind: 'gap', h: size * 0.25, card: ansTone },
        ...ansRows,
        { kind: 'gap', h: size * 0.25, card: ansTone },
      );
    }

    if (style.showUserAnswer && it.status !== 'unknown' && (showExamBook || style.answers !== 'none')) {
      const ui = it.user ? idxOf(it.user) : -1;
      const label = it.status === 'skipped' ? 'Not attempted' : `Picked: ${ui >= 0 ? `(${letter(ui)}) ` : ''}${it.user ?? ''}`;
      rows.push(gap(size * 0.2), ...rowsFor([{ text: label, bold: false, color: '#525252', size: size * 0.88 }], { colW, size, set, indent: 4 }));
    }
    if (ctx.multiSource && it.source) rows.push(gap(size * 0.2), ...rowsFor([{ text: it.source, bold: false, color: '#737373', size: size * 0.82 }], { colW, size, set }));

    const groups: Group[] = [{ rows, keep: true }];
    if (showExamRat) {
      const rat = rationaleRows(it, { ...ctx, emoji: true });
      if (rat.length) {
        if (sumH(rows) + sumH(rat) <= ctx.maxKeep) groups[0] = { rows: [...rows, ...rat], keep: true };
        else groups.push({ rows: rat, keep: false });
      }
    }
    groups.push({ rows: [gap(size * 0.45), { kind: 'rule', h: 1, color: '#E0E0E0' }, gap(size * 0.75)], keep: false });
    return groups;
  }

  rows.push(...rowsFor([{ text: `Q${it.n}.`, bold: true, color: C.ink }, { text: ' ' + qText, bold: false, color: C.text }], { colW, size, set }));
  rows.push(gap(size * 0.35));
  const hangW = measureText('(A) ', false, size, set);
  it.options.forEach((opt, i) => {
    rows.push(...rowsFor([{ text: `(${letter(i)})`, bold: true, color: C.ink }, { text: ' ' + opt, bold: false, color: C.text }], { colW, size, set, indent: 3, hang: hangW }));
  });

  const answerText = it.correct.map(c => { const i = idxOf(c); return i >= 0 ? `(${letter(i)}) ${c}` : c; }).join(',  ');
  if (style.answers === 'inline' && (style.showBookAnswer ?? true)) {
    rows.push(gap(size * 0.4), { kind: 'rule', h: 1, color: C.rule, dash: [3, 3] }, gap(size * 0.4));
    const ansColor = it.status === 'correct' ? C.good : it.status === 'wrong' ? C.bad : C.good;
    const lab = 'Ans. - ';
    const ansFormatted = answerText ? `${answerText}.` : '-';
    rows.push(...rowsFor([{ text: lab + ansFormatted, bold: true, color: ansColor }], { colW, size, set, hang: measureText(lab, true, size, set) }));

    if (style.showUserAnswer && it.status !== 'unknown') {
      const ui = it.user ? idxOf(it.user) : -1;
      const label = it.status === 'skipped' ? 'Not attempted' : `Your answer: ${ui >= 0 ? `(${letter(ui)}) ` : ''}${it.user ?? ''}`;
      const color = it.status === 'correct' ? C.good : it.status === 'wrong' ? C.bad : C.warn;
      const mark = it.status === 'correct' ? '  - Correct' : it.status === 'wrong' ? '  - Incorrect' : '';
      rows.push(gap(size * 0.2), ...rowsFor([{ text: label + mark, bold: false, color, size: size * 0.92 }], { colW, size, set }));
    }
  }
  if (ctx.multiSource && it.source) rows.push(gap(size * 0.2), ...rowsFor([{ text: it.source, bold: false, color: C.faint, size: size * 0.82 }], { colW, size, set }));

  const groups: Group[] = [{ rows, keep: true }];
  if (style.answers === 'inline') {
    const rat = rationaleRows(it, { ...ctx, emoji: false });
    if (rat.length) {
      // Keep a short explanation together with its question; only long ones may flow into the next column.
      if (sumH(rows) + sumH(rat) <= ctx.maxKeep) groups[0] = { rows: [...rows, ...rat], keep: true };
      else groups.push({ rows: rat, keep: false });
    }
  }
  groups.push({ rows: [gap(size * 1.1)], keep: false });
  return groups;
}


/* ───────────────────────── status cards ───────────────────────── */

const CARD_PAD = 7;

/**
 * One question as a status-tinted card (green = correct, red = incorrect, yellow = skipped):
 *   [status icon] Q1. [difficulty dot] question text
 *   (A) option            (B) option  ✓
 *   ── divider ──
 *   📖 • bullet 1 / • bullet 2     (original rationale; no text label)
 */
function cardGroups(it: ReportItem & { status: CardStatus }, ctx: ItemCtx): Group[] {
  const { colW, size, set, style } = ctx;
  const tone: CardTone = { fill: CARD_TONES[it.status].fill, line: CARD_TONES[it.status].line };
  const inner = colW - CARD_PAD * 2;
  const R = size * 0.62;                         // status icon radius
  const iconW = R * 2 + 5;                       // icon column
  const textX = CARD_PAD + iconW;
  const inline = style.answers === 'inline';
  const withCard = <T extends Row>(rs: T[]): T[] => rs.map(r => ({ ...r, card: tone }));
  const padRow = (h = CARD_PAD * 0.9): GapRow => ({ kind: 'gap', h, card: tone });

  /* header: [status] Q1. [difficulty] question */
  const lvl = levelOf(it.difficulty);
  const label = `Q${it.n}.`;
  const labelW = measureText(label, true, size, set);
  const dotR = size * 0.3, dotGap = size * 0.32;
  const spaceW = Math.max(0.1, measureText(' ', false, size, set));
  const spacer = ' '.repeat(lvl ? Math.max(1, Math.ceil((dotR * 2 + dotGap * 2) / spaceW)) : 1);
  const head = rowsFor(
    [{ text: label, bold: true, color: C.ink }, { text: spacer + (it.question.trim() || '(no question text)'), bold: false, color: C.text }],
    { colW: inner, size, set, indent: textX - CARD_PAD },
  ).map(r => ({ ...r, x: r.x + CARD_PAD }));
  const decor: Decor[] = [{ k: 'status', status: it.status, cx: CARD_PAD + R, r: R }];
  if (lvl) decor.push({ k: 'diff', level: lvl, cx: textX + labelW + dotGap + dotR, r: dotR });
  head[0].decor = decor;

  /* options (a green check on the right of the answer) */
  const marks = markedOptions(it, { inlineAnswers: inline, showUserAnswer: style.showUserAnswer, showBookAnswer: style.showBookAnswer !== false });
  const markR = size * 0.5, markW = (marks.ok.some(Boolean) || marks.no.some(Boolean)) ? markR * 2 + 8 : 0;
  const hangW = measureText('(A) ', false, size, set);
  const optRows: Row[] = [];
  it.options.forEach((opt, i) => {
    const rs = rowsFor([{ text: `(${letter(i)})`, bold: true, color: C.ink }, { text: ' ' + opt, bold: false, color: C.text }],
      { colW: inner - markW, size, set, indent: textX - CARD_PAD + 3, hang: hangW }).map(r => ({ ...r, x: r.x + CARD_PAD }));
    if (marks.ok[i] || marks.no[i]) rs[0].decor = [{ k: 'mark', mark: marks.ok[i] ? 'ok' : 'no', cx: colW - CARD_PAD - markR, r: markR }];
    optRows.push(...rs);
  });

  const top: Row[] = [padRow(), ...head, { kind: 'gap', h: size * 0.4 }, ...optRows];
  if (ctx.multiSource && it.source) top.push({ kind: 'gap', h: size * 0.25 }, ...rowsFor([{ text: it.source, bold: false, color: C.faint, size: size * 0.82 }], { colW: inner, size, set, indent: textX }));

  /* rationale: icon + the original bullets, nothing else */
  const rat: Row[] = [];
  const addBullets = (k: 'book' | 'robot', bullets: string[]) => {
    if (!bullets.length) return;
    const bs = size * 0.95, bw = measureText('• ', false, bs, set);
    rat.push({ kind: 'gap', h: size * 0.3 });
    bullets.forEach((b, i) => {
      const rs = rowsFor([{ text: '• ', bold: false, color: C.accent }, { text: b, bold: false, color: '#374151' }],
        { colW: inner, size: bs, set, indent: textX - CARD_PAD, hang: bw, lh: 1.38 }).map(r => ({ ...r, x: r.x + CARD_PAD }));
      if (i === 0) rs[0].decor = [{ k, cx: CARD_PAD + R, r: R * 0.9 }];
      rat.push(...rs);
      if (i < bullets.length - 1) rat.push({ kind: 'gap', h: size * 0.12 });
    });
  };
  if (inline) { addBullets('book', rationaleBullets(it.book)); addBullets('robot', rationaleBullets(it.ai)); }
  const divider: Row[] = rat.length ? [{ kind: 'gap', h: size * 0.45 }, { kind: 'rule', h: 1, color: tone.line, x: CARD_PAD, w: colW - CARD_PAD * 2 }] : [];

  const whole = withCard([...top, ...divider, ...rat, padRow()]);
  const groups: Group[] = [];
  if (sumH(whole) <= ctx.maxKeep || !rat.length) groups.push({ rows: whole, keep: true });
  else {
    groups.push({ rows: withCard([...top, padRow()]), keep: true });
    groups.push({ rows: withCard([padRow(CARD_PAD * 0.5), ...divider, ...rat, padRow()]), keep: false });
  }
  groups.push({ rows: [gap(size * 0.8)], keep: false });
  return groups;
}

/** 📖 / 🤖 + the original bullets, no text label (the icon is drawn, the bundled fonts have no emoji). */
function iconBulletRows(kind: 'book' | 'robot', text: string | undefined, ctx: { colW: number; size: number; set: FontSet }): Row[] {
  const { colW, size, set } = ctx;
  const bullets = rationaleBullets(text);
  const bs = size * 0.92, R = bs * 0.62, iconW = R * 2 + 5;
  const bw = measureText('• ', false, bs, set);
  const rows: Row[] = [];
  bullets.forEach((b, i) => {
    const rs = rowsFor([{ text: '• ', bold: false, color: C.accent }, { text: b, bold: false, color: '#374151' }], { colW, size: bs, set, indent: iconW, hang: bw, lh: 1.36 });
    if (i === 0) rs[0].decor = [{ k: kind, cx: R, r: R * 0.9 }];
    rows.push(gap(i === 0 ? size * 0.3 : size * 0.12), ...rs);
  });
  return rows;
}

function rationaleRows(it: ReportItem, ctx: { colW: number; size: number; set: FontSet; emoji?: boolean }): Row[] {
  const { colW, size, set } = ctx;
  if (ctx.emoji) return [...iconBulletRows('book', it.book, ctx), ...iconBulletRows('robot', it.ai, ctx)];
  const rows: Row[] = [];
  const add = (label: string, color: string, body: string) => {
    const paras = body.replace(/\r/g, '').split('\n').map(p => p.trim()).filter(Boolean);
    paras.forEach((p, i) => {
      const spans: Span[] = i === 0 ? [{ text: label, bold: true, color, size: size * 0.92 }, { text: ' ' + p, bold: false, color: C.muted, size: size * 0.92 }] : [{ text: p, bold: false, color: C.muted, size: size * 0.92 }];
      rows.push(gap(i === 0 ? size * 0.3 : size * 0.12), ...rowsFor(spans, { colW, size: size * 0.92, set, indent: i === 0 ? 0 : 6, hang: 0, lh: 1.36 }));
    });
  };
  if (it.book?.trim()) add('Explanation:', C.book, it.book);
  if (it.ai?.trim()) add('AI explanation:', C.ai, it.ai);
  return rows;
}

function keyGroups(items: ReportItem[], ctx: { colW: number; size: number; set: FontSet; style: ReportStyle }): Group[] {
  const { colW, size, set } = ctx;
  const groups: Group[] = [];
  const idxOf = (it: ReportItem, txt: string) => it.options.findIndex(o => o.trim() === txt.trim());
  const mono = ctx.style.mono === true;

  if (mono) {
    groups.push({
      rows: [
        gap(size * 0.6),
        { kind: 'rule', h: 2, color: '#111111', sw: 1.5 },
        { kind: 'rule', h: 2, color: '#999999', sw: 0.5 },
        gap(size * 0.45),
        {
          kind: 'text',
          spans: [],
          x: 0,
          size: size * 1.4,
          lh: size * 1.8,
          cells: [
            { x: 0, w: colW * 0.65, text: 'Answer Key', bold: true, color: '#111111', size: size * 1.4 },
            { x: colW - measureText(`${items.length} Questions`, true, size * 0.85, set), w: colW * 0.35, text: `${items.length} Questions`, bold: true, color: '#555555', size: size * 0.85 },
          ],
        },
        gap(size * 0.45),
      ],
      keep: true,
      keepNext: true,
    });
    const keyCols = colW >= 340 ? 4 : 2;
    const cellGap = 5;
    const cellW = (colW - cellGap * (keyCols - 1)) / keyCols;
    const cellLH = size * 1.65;
    for (let rIdx = 0; rIdx < items.length; rIdx += keyCols) {
      const slice = items.slice(rIdx, rIdx + keyCols);
      const shaded = (rIdx / keyCols) % 2 === 0;
      const cells: InlineCell[] = slice.map((it, ci) => {
        const l = it.correct.map(c => { const i = idxOf(it, c); return i >= 0 ? letter(i) : '?'; }).join('/');
        const label = `Ans. ${it.n} (${l})`;
        const cx = ci * (cellW + cellGap);
        return { x: cx + 6, w: cellW - 10, text: label, bold: true, color: '#111111', size: size * 0.92, fill: shaded ? '#F5F5F5' : '#FFFFFF', stroke: '#DCDCDC' };
      });
      groups.push({ rows: [{ kind: 'text', spans: [], x: 0, size: size * 0.92, lh: cellLH, cells }, gap(2.5)], keep: true });
    }
    const alreadyPrintedInline = ctx.style.showBookAnswer === true;
    const withRat = items.filter(it => (it.book?.trim() || it.ai?.trim()));
    if (withRat.length && !alreadyPrintedInline) {
      groups.push({ rows: [gap(size * 1.0), { kind: 'rule', h: 1.5, color: '#111111', sw: 1.0 }, gap(size * 0.6)], keep: true, keepNext: true });
      for (const it of withRat) {
        const rat = rationaleRows(it, { colW, size, set, emoji: true });
        const lab = 'Ans. - ';
        const ansVal = it.correct.map(c => { const i = idxOf(it, c); return i >= 0 ? `(${letter(i)}) ${c}` : c; }).join(',  ');
        const head = rowsFor([{ text: lab + ansVal + '.', bold: true, color: '#111111' }], { colW: colW - 10, size, set, indent: 6, hang: measureText(lab, true, size, set), bar: '#111111' });
        const tone: CardTone = { fill: '#F6F6F6', line: '#DEDEDE' };
        groups.push({
          rows: [
            { kind: 'gap', h: size * 0.25, card: tone },
            ...head.map(r => ({ ...r, card: tone })),
            { kind: 'gap', h: size * 0.25, card: tone },
            ...rat,
            gap(size * 0.85),
          ],
          keep: false,
        });
      }
    }
    return groups;
  }

  groups.push({ rows: [gap(size * 0.8), ...rowsFor([{ text: 'Answer Key', bold: true, color: C.ink, size: size * 1.5 }], { colW, size: size * 1.5, set }), gap(size * 0.5)], keep: true, keepNext: true });
  const spans: Span[] = [];
  items.forEach(it => {
    const l = it.correct.map(c => { const i = idxOf(it, c); return i >= 0 ? letter(i) : '?'; }).join('/');
    spans.push({ text: `${it.n}-`, bold: false, color: C.muted }, { text: l, bold: true, color: C.good }, { text: '    ', bold: false });
  });
  groups.push({ rows: rowsFor(spans, { colW, size, set, lh: 1.9 }), keep: false });
  const withRat = items.filter(it => (it.book?.trim() || it.ai?.trim()));
  if (withRat.length) {
    groups.push({ rows: [gap(size * 1.2), ...rowsFor([{ text: 'Explanations', bold: true, color: C.ink, size: size * 1.5 }], { colW, size: size * 1.5, set }), gap(size * 0.4)], keep: true, keepNext: true });
    for (const it of withRat) {
      const rat = rationaleRows(it, { colW, size, set });
      const head = rowsFor([{ text: `Q${it.n}.`, bold: true, color: C.ink }, { text: ' ' + it.correct.map(c => { const i = idxOf(it, c); return i >= 0 ? `(${letter(i)}) ${c}` : c; }).join(', '), bold: true, color: C.good }], { colW, size, set, hang: measureText(`Q${it.n}. `, true, size, set) });
      groups.push({ rows: [...head, ...rat, gap(size * 0.9)], keep: false });
    }
  }
  return groups;
}

function blockGroups(blocks: Block[], ctx: { colW: number; size: number; set: FontSet }): Group[] {
  const { colW, size, set } = ctx;
  const groups: Group[] = [];
  const spansOf = (text: string, color: string, bold = false, sz?: number): Span[] => parseInline(text).map(s => ({ text: s.text, bold: bold || s.bold, color, size: sz }));
  for (const b of blocks) {
    if (b.type === 'hr') { groups.push({ rows: [gap(size * 0.5), { kind: 'rule', h: 1, color: C.rule }, gap(size * 0.7)], keep: true }); continue; }
    if (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') {
      const sz = size * (b.type === 'h1' ? 1.7 : b.type === 'h2' ? 1.38 : 1.12);
      groups.push({ rows: [gap(size * (b.type === 'h3' ? 0.7 : 1.1)), ...rowsFor(spansOf(b.text, b.type === 'h3' ? '#374151' : C.ink, true, sz), { colW, size: sz, set, lh: 1.3 }), gap(size * 0.35)], keep: true, keepNext: true });
    } else if (b.type === 'li') {
      const indent = 8 + b.level * 12;
      const mw = measureText(b.marker + ' ', false, size, set);
      groups.push({ rows: [...rowsFor([{ text: b.marker + ' ', bold: false, color: C.accent }, ...spansOf(b.text, C.text)], { colW, size, set, indent, hang: mw }), gap(size * 0.3)], keep: true });
    } else if (b.type === 'quote') {
      groups.push({ rows: [...rowsFor(spansOf(b.text, '#4b5563'), { colW, size, set, indent: 10, bar: C.accent }), gap(size * 0.5)], keep: true });
    } else {
      groups.push({ rows: [...rowsFor(spansOf(b.text, C.text), { colW, size, set }), gap(size * 0.55)], keep: false });
    }
  }
  return groups;
}

/* ───────────────────────────── header ───────────────────────────── */

function headerOps(doc: ReportDoc, style: ReportStyle, set: FontSet, pageW: number): { ops: Op[]; height: number } {
  const ops: Op[] = [];
  const x0 = MARGIN.l, w = pageW - MARGIN.l - MARGIN.r;
  if (doc.kind === 'exam') {
    // Ultra-premium Pro Max Monochrome Examination Masthead
    ops.push({ t: 'rect', x: 0, y: 0, w: pageW, h: 3.5, fill: '#111111' });
    ops.push({ t: 'line', x1: x0, y1: 6.5, x2: x0 + w, y2: 6.5, w: 0.6, color: '#888888' });
    let y = 16;

    const titleLines = wrapSpans([{ text: doc.title || 'Exam Paper', bold: true }], w - 30, 15.5, set).slice(0, 2);
    const metaStr = doc.meta.filter(Boolean).join('   ·   ');
    const metaLines = metaStr ? wrapSpans([{ text: metaStr, bold: false }], w - 26, 7.8, set).slice(0, 2) : [];
    const mastH = 30 + titleLines.length * 19.5 + (doc.subtitle ? 13 : 0) + metaLines.length * 11 + 8;

    ops.push({ t: 'rect', x: x0, y, w, h: mastH, fill: '#FAFAFA', stroke: '#D4D4D4', sw: 0.7, r: 7 });
    ops.push({ t: 'rect', x: x0, y, w: 4, h: mastH, fill: '#111111', r: 2 });

    const kicker = `${style.brand.toUpperCase()}  ·  EXAM PAPER`;
    const kw = measureText(kicker, true, 6.2, set) + 12;
    ops.push({ t: 'rect', x: x0 + 13, y: y + 9, w: kw, h: 13.5, fill: '#111111', r: 3 });
    ops.push({ t: 'text', x: x0 + 19, y: y + 18, text: kicker, bold: true, size: 6.2, color: '#FFFFFF' });

    const modeBadge = `${style.columns === 1 ? '1-COL' : '2-COL'}  ·  ${style.paper.toUpperCase()}`;
    const mw = measureText(modeBadge, true, 5.8, set) + 11;
    ops.push({ t: 'rect', x: x0 + w - mw - 10, y: y + 9, w: mw, h: 13.5, fill: '#FFFFFF', stroke: '#CCCCCC', sw: 0.55, r: 3 });
    ops.push({ t: 'text', x: x0 + w - mw - 4.5, y: y + 18, text: modeBadge, bold: true, size: 5.8, color: '#444444' });

    let ty = y + 37;
    for (const l of titleLines) {
      ops.push({ t: 'text', x: x0 + 13, y: ty, text: l.map(sp => sp.text).join(''), bold: true, size: 15.5, color: '#111111' });
      ty += 19.5;
    }
    if (doc.subtitle) {
      ops.push({ t: 'text', x: x0 + 13, y: ty - 4, text: fitText(set, doc.subtitle, w - 26, false, 8.8), bold: false, size: 8.8, color: '#555555' });
      ty += 13;
    }
    for (const l of metaLines) {
      ops.push({ t: 'text', x: x0 + 13, y: ty - 3, text: l.map(sp => sp.text).join(''), bold: false, size: 7.8, color: '#666666' });
      ty += 11;
    }
    y += mastH + 7;

    // Structured Exam Specification Strip (4 crisp monochrome cards)
    const count = doc.items?.length ?? 0;
    const orderTag = doc.meta.find(m => /order/i.test(m))?.replace(/ order/i, '') || 'Book';
    const bookAnsOn = style.answers === 'inline' ? style.showBookAnswer !== false : style.showBookAnswer === true;
    const keyVal = style.answers === 'key' ? (bookAnsOn ? 'Inline + Key' : 'At End') : style.answers === 'inline' ? (bookAnsOn ? 'Inline' : 'Notes Only') : 'Blank';
    const specs = [
      { l: 'QUESTIONS', v: String(count) },
      { l: 'MAX MARKS', v: String(count) },
      { l: 'ORDER', v: orderTag },
      { l: 'ANSWER KEY', v: keyVal },
    ];
    const sGap = 6, swCell = (w - sGap * (specs.length - 1)) / specs.length, sh = 27;
    specs.forEach((sp, idx) => {
      const cx = x0 + idx * (swCell + sGap);
      ops.push({ t: 'rect', x: cx, y, w: swCell, h: sh, fill: '#FFFFFF', stroke: '#D4D4D4', sw: 0.55, r: 4.5 });
      ops.push({ t: 'rect', x: cx + 6, y: y + 1.2, w: Math.max(12, swCell - 12), h: 1.5, fill: '#111111', r: 0.75 });
      ops.push({ t: 'text', x: cx + 8, y: y + 12.5, text: fitText(set, sp.v, swCell - 14, true, 9.8), bold: true, size: 9.8, color: '#111111' });
      ops.push({ t: 'text', x: cx + 8, y: y + 22.0, text: sp.l, bold: true, size: 5.5, color: '#666666' });
    });
    y += sh + 6;

    // Printable Candidate Name / Roll No / Score Write-in Bar
    const cfH = 21;
    ops.push({ t: 'rect', x: x0, y, w, h: cfH, fill: '#FFFFFF', stroke: '#D4D4D4', sw: 0.55, r: 4.5 });
    const cfBaseline = y + 13.8;
    const cfLineY = y + 15.5;
    ops.push({ t: 'text', x: x0 + 9, y: cfBaseline, text: 'Name:', bold: true, size: 7.4, color: '#333333' });
    const nameLineStart = x0 + 9 + measureText('Name:', true, 7.4, set) + 5;
    const rollStart = x0 + w * 0.49;
    ops.push({ t: 'line', x1: nameLineStart, y1: cfLineY, x2: rollStart - 12, y2: cfLineY, w: 0.65, color: '#999999' });
    ops.push({ t: 'text', x: rollStart, y: cfBaseline, text: 'Roll / ID:', bold: true, size: 7.4, color: '#333333' });
    const rollLineStart = rollStart + measureText('Roll / ID:', true, 7.4, set) + 5;
    const scoreStart = x0 + w * 0.77;
    ops.push({ t: 'line', x1: rollLineStart, y1: cfLineY, x2: scoreStart - 12, y2: cfLineY, w: 0.65, color: '#999999' });
    ops.push({ t: 'text', x: scoreStart, y: cfBaseline, text: 'Score:', bold: true, size: 7.4, color: '#333333' });
    const denom = `/ ${count}`;
    const denomW = measureText(denom, true, 7.4, set);
    ops.push({ t: 'text', x: x0 + w - 9 - denomW, y: cfBaseline, text: denom, bold: true, size: 7.4, color: '#333333' });
    const scoreLineStart = scoreStart + measureText('Score:', true, 7.4, set) + 5;
    ops.push({ t: 'line', x1: scoreLineStart, y1: cfLineY, x2: x0 + w - 13 - denomW, y2: cfLineY, w: 0.65, color: '#999999' });
    y += cfH + 6;

    // General Instructions Box (concise, ink-saver)
    const instH = 18;
    const instHint = style.answers === 'key' && !bookAnsOn
      ? 'GENERAL INSTRUCTIONS:  All questions are compulsory. Shade one option; check Key at end.'
      : bookAnsOn
        ? 'GENERAL INSTRUCTIONS:  Study edition with marked responses and verified solutions.'
        : 'GENERAL INSTRUCTIONS:  All questions are compulsory. Mark the single best choice.';
    ops.push({ t: 'rect', x: x0, y, w, h: instH, fill: '#F3F3F3', stroke: '#D4D4D4', sw: 0.5, r: 4 });
    ops.push({ t: 'rect', x: x0 + 2, y: y + 3, w: 2.2, h: instH - 6, fill: '#111111', r: 1 });
    ops.push({ t: 'text', x: x0 + 10, y: y + 11.8, text: fitText(set, instHint, w - 18, false, 6.9), bold: false, size: 6.9, color: '#333333' });
    y += instH + 10;
    ops.push({ t: 'line', x1: x0, y1: y, x2: x0 + w, y2: y, w: 0.75, color: '#D4D4D4' });
    return { ops, height: y + 8 };
  }

  ops.push({ t: 'rect', x: 0, y: 0, w: pageW, h: 7, fill: C.accent });
  let y = 26;
  ops.push({ t: 'text', x: x0, y: y + 6, text: `${style.brand.toUpperCase()}  ·  ${doc.kind === 'revision' ? 'REVISION SHEET' : doc.kind === 'notes' ? 'STUDY NOTES' : 'QUIZ REPORT'}`, bold: true, size: 7.5, color: C.accent });
  y += 14;
  const titleLines = wrapSpans([{ text: doc.title, bold: true }], w, 19, set).slice(0, 2);
  for (const l of titleLines) { ops.push({ t: 'text', x: x0, y: y + 15, text: l.map(s => s.text).join(''), bold: true, size: 19, color: C.ink }); y += 23; }
  if (doc.subtitle) { ops.push({ t: 'text', x: x0, y: y + 8, text: doc.subtitle, bold: false, size: 10, color: C.muted }); y += 15; }
  if (doc.meta.length) {
    for (const l of wrapSpans([{ text: doc.meta.join('   ·   '), bold: false }], w, 8.6, set)) { ops.push({ t: 'text', x: x0, y: y + 8, text: l.map(s => s.text).join(''), bold: false, size: 8.6, color: C.faint }); y += 12; }
  }
  const s = doc.summary;
  if (s && doc.items) {
    y += 6;
    const chips: { v: string; l: string; c: string }[] = [
      { v: String(doc.items.length), l: doc.kind === 'all' ? 'QUESTIONS' : 'SHOWN', c: C.ink },
      { v: String(s.correct), l: 'CORRECT', c: C.good }, { v: String(s.wrong), l: 'WRONG', c: C.bad }, { v: String(s.skipped), l: 'SKIPPED', c: C.warn },
      { v: `${s.accuracy}%`, l: 'ACCURACY', c: C.accent },
    ];
    if (s.scorePct !== undefined) chips.push({ v: `${s.scorePct}%`, l: 'SCORE', c: C.accent });
    const gapW = 6, cw = (w - gapW * (chips.length - 1)) / chips.length;
    chips.forEach((c, i) => {
      const cx = x0 + i * (cw + gapW);
      ops.push({ t: 'rect', x: cx, y, w: cw, h: 34, fill: C.chip, stroke: C.chipLine, sw: 0.6, r: 5 });
      ops.push({ t: 'text', x: cx + 8, y: y + 17, text: c.v, bold: true, size: 13, color: c.c });
      ops.push({ t: 'text', x: cx + 8, y: y + 28, text: c.l, bold: true, size: 6.4, color: C.faint });
    });
    y += 34;
  }
  y += 10;
  ops.push({ t: 'line', x1: x0, y1: y, x2: x0 + w, y2: y, w: 0.8, color: C.divider });
  return { ops, height: y + 8 };
}

/* ───────────────────────────── flow ───────────────────────────── */

export function layoutReport(doc: ReportDoc, style: ReportStyle, set: FontSet): LaidOutReport {
  const paper = PAPER[style.paper] ?? PAPER.a4;
  const cols = style.columns === 1 ? 1 : 2;
  const size = BASE[style.fontSize] ?? BASE.md;
  const contentW = paper.w - MARGIN.l - MARGIN.r;
  const colW = (contentW - GUTTER * (cols - 1)) / cols;
  const colBottom = paper.h - MARGIN.b;

  const multiSource = new Set((doc.items ?? []).map(i => i.source).filter(Boolean)).size > 1;
  const ctx: ItemCtx = { colW, size, set, style, multiSource, maxKeep: (colBottom - MARGIN.t) * 0.42, kind: doc.kind };
  const groups: Group[] = [];
  if (doc.items) {
    for (const it of doc.items) groups.push(...itemGroups(it, ctx));
    if (style.answers === 'key' && doc.items.length) groups.push(...keyGroups(doc.items, ctx));
  }
  if (doc.blocks) groups.push(...blockGroups(doc.blocks, ctx));

  const isExam = doc.kind === 'exam';
  const nextTop = isExam && style.header ? MARGIN.t + 4 : MARGIN.t;
  const pages: Page[] = [];
  const colTops: number[] = [];
  const newPage = (continuation = false): Page => {
    const p: Page = { width: paper.w, height: paper.h, number: pages.length + 1, ops: [] };
    if (continuation && isExam && style.header) {
      const x0 = MARGIN.l, w = paper.w - MARGIN.l - MARGIN.r;
      p.ops.push({ t: 'rect', x: x0, y: 18, w: 12, h: 2, fill: '#111111', r: 1 });
      p.ops.push({ t: 'text', x: x0 + 17, y: 24, text: `EXAM PAPER  ·  ${fitText(set, doc.title, w * 0.56, false, 6.4)}`, bold: true, size: 6.4, color: '#333333' });
      const bw = measureText(style.brand.toUpperCase(), true, 6.2, set);
      p.ops.push({ t: 'text', x: paper.w - MARGIN.r - bw, y: 24, text: style.brand.toUpperCase(), bold: true, size: 6.2, color: '#555555' });
      p.ops.push({ t: 'line', x1: x0, y1: 31, x2: paper.w - MARGIN.r, y2: 31, w: 0.55, color: '#D4D4D4' });
    }
    pages.push(p);
    return p;
  };
  let page = newPage(false);
  let headerH = MARGIN.t;
  if (style.header) { const h = headerOps(doc, style, set, paper.w); page.ops.push(...h.ops); headerH = h.height + 4; }
  colTops.push(headerH);
  let col = 0, y = headerH;
  const atTop = () => y === colTops[pages.length - 1];

  const nextSlot = () => {
    if (cols === 2 && col === 0) { col = 1; y = colTops[pages.length - 1]; return; }
    page = newPage(true); colTops.push(nextTop); col = 0; y = nextTop;
  };
  const draw = (rows: Row[]) => {
    const x0 = MARGIN.l + col * (colW + GUTTER);
    // card backgrounds first (one rounded rect per run of rows with the same tone)
    let yy = y, runStart = -1, runTone: CardTone | undefined;
    const flush = (end: number) => { if (runTone && end > runStart) page.ops.push({ t: 'rect', x: x0, y: runStart, w: colW, h: end - runStart, fill: runTone.fill, stroke: runTone.line, sw: 0.7, r: 6 }); runTone = undefined; };
    for (const r of rows) {
      if (r.card !== runTone) { flush(yy); if (r.card) { runTone = r.card; runStart = yy; } }
      yy += rowH(r);
    }
    flush(yy);
    for (const r of rows) {
      if (r.kind === 'text') {
        const base = y + (r.lh - r.size) / 2 + r.size * 0.8;
        const cy = y + r.lh / 2;
        if (r.bar) page.ops.push({ t: 'rect', x: x0 + 2, y: y + 1, w: 2.2, h: r.lh - 2, fill: r.bar });
        if (r.pill) {
          page.ops.push({ t: 'rect', x: x0 + r.pill.x, y: y + 0.2, w: r.pill.w, h: r.lh - 0.4, fill: r.pill.fill, stroke: r.pill.stroke, sw: r.pill.stroke ? 0.5 : 0, r: r.pill.r ?? 3 });
        }
        if (r.cells) {
          for (const c of r.cells) {
            if (c.fill || c.stroke) {
              const bx = c.text ? c.x - 6 : c.x;
              const bw = c.text ? c.w + 10 : c.w;
              page.ops.push({ t: 'rect', x: x0 + bx, y: y + 0.2, w: bw, h: r.lh - 0.4, fill: c.fill, stroke: c.stroke, sw: c.stroke ? 0.5 : 0, r: 3 });
            }
            if (c.text) {
              page.ops.push({ t: 'text', x: x0 + c.x, y: base, text: fitText(set, c.text, c.w, c.bold, c.size), bold: c.bold, size: c.size, color: c.color });
            }
          }
        }
        if (r.omr) {
          for (const o of r.omr) {
            page.ops.push({ t: 'circle', x: x0 + o.cx, y: cy, r: o.r, fill: o.fill, stroke: o.stroke, sw: o.stroke ? 0.75 : 0 });
            if (o.inner) page.ops.push({ t: 'circle', x: x0 + o.cx, y: cy, r: Math.max(1.2, o.r * 0.38), fill: o.inner });
          }
        }
        let x = x0 + r.x;
        for (const s of r.spans) {
          if (s.text === '') continue;
          const sz = s.size ?? r.size;
          page.ops.push({ t: 'text', x, y: base, text: s.text, bold: s.bold, size: sz, color: s.color ?? C.text });
          x += measureText(s.text, s.bold, sz, set);
        }
        if (r.checks) {
          for (const chk of r.checks) {
            const cx = x0 + chk.cx, cr = chk.r, sw = Math.max(1.3, cr * 0.3);
            if (chk.kind === 'ok') {
              page.ops.push(
                { t: 'line', x1: cx - 0.5 * cr, y1: cy + 0.02 * cr, x2: cx - 0.12 * cr, y2: cy + 0.42 * cr, w: sw, color: '#111111', cap: 'round' },
                { t: 'line', x1: cx - 0.12 * cr, y1: cy + 0.42 * cr, x2: cx + 0.55 * cr, y2: cy - 0.4 * cr, w: sw, color: '#111111', cap: 'round' },
              );
            } else {
              page.ops.push(
                { t: 'line', x1: cx - 0.42 * cr, y1: cy - 0.42 * cr, x2: cx + 0.42 * cr, y2: cy + 0.42 * cr, w: sw, color: '#444444', cap: 'round' },
                { t: 'line', x1: cx + 0.42 * cr, y1: cy - 0.42 * cr, x2: cx - 0.42 * cr, y2: cy + 0.42 * cr, w: sw, color: '#444444', cap: 'round' },
              );
            }
          }
        }
        if (r.decor) for (const d of r.decor) page.ops.push(...decorOps(d, x0, cy));
      } else if (r.kind === 'rule') {
        const rx = x0 + (r.x ?? 0), rw = r.w ?? colW;
        page.ops.push({ t: 'line', x1: rx, y1: y + r.h / 2, x2: rx + rw, y2: y + r.h / 2, w: r.sw ?? 0.7, color: r.color, dash: r.dash });
      }
      y += rowH(r);
    }
  };

  const minRows = (rows: Row[], n: number): number => { let h = 0, c = 0; for (const r of rows) { h += rowH(r); if (r.kind === 'text' && ++c >= n) break; } return h; };

  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    let rows = g.rows.slice();
    if (atTop()) rows = trimGapEdges(rows);
    if (!rows.length) continue;
    const next = groups[gi + 1];
    let guard = 0;
    while (rows.length && guard++ < 500) {
      const h = sumH(rows);
      const remaining = colBottom - y;
      const fullH = colBottom - colTops[pages.length - 1];
      const nextNeeds = g.keepNext && next ? minRows(next.rows, 2) : 0;
      if (h + nextNeeds <= remaining) { draw(rows); rows = []; break; }
      if (g.keep && h + nextNeeds <= fullH && !atTop()) { nextSlot(); rows = trimGapEdges(rows); continue; }
      // split by rows, keeping at least 2 text rows on each side (no widows / orphans)
      const texts = rows.filter(r => r.kind === 'text').length;
      let used = 0, cut = 0, seen = 0;
      for (let i = 0; i < rows.length; i++) {
        const rh = rowH(rows[i]);
        if (used + rh > remaining) break;
        used += rh; cut = i + 1; if (rows[i].kind === 'text') seen++;
      }
      const tail = texts - seen;
      if (seen >= 2 && (tail >= 2 || tail === 0) && cut > 0 && cut < rows.length) {
        draw(rows.slice(0, cut)); rows = trimGapEdges(rows.slice(cut)); nextSlot(); continue;
      }
      if (!atTop()) { nextSlot(); rows = trimGapEdges(rows); continue; }
      // already at the top of an empty column and still too tall: force-cut so we always make progress
      const force = Math.max(1, cut);
      draw(rows.slice(0, force)); rows = trimGapEdges(rows.slice(force)); if (rows.length) nextSlot();
    }
  }

  // chrome: column divider + footer on every page
  const total = pages.length;
  pages.forEach((p, i) => {
    if (cols === 2) { const x = MARGIN.l + colW + GUTTER / 2; p.ops.push({ t: 'line', x1: x, y1: colTops[i], x2: x, y2: colBottom, w: 0.6, color: C.divider }); }
    p.ops.push({ t: 'line', x1: MARGIN.l, y1: paper.h - MARGIN.b + 12, x2: paper.w - MARGIN.r, y2: paper.h - MARGIN.b + 12, w: 0.5, color: C.divider });
    const fy = paper.h - MARGIN.b + 27;
    const label = `Page ${p.number} of ${total}`;
    p.ops.push({ t: 'text', x: MARGIN.l, y: fy, text: truncate(doc.title, 46, set), bold: false, size: 7.6, color: C.faint });
    p.ops.push({ t: 'text', x: paper.w / 2 - measureText(label, false, 8, set) / 2, y: fy, text: label, bold: false, size: 8, color: C.muted });
    p.ops.push({ t: 'text', x: paper.w - MARGIN.r - measureText(style.brand, true, 8, set), y: fy, text: style.brand, bold: true, size: 8, color: C.muted });
  });
  if (style.mono) for (const p of pages) p.ops = toMono(p.ops);
  return { pages, style, title: doc.title };
}

function truncate(s: string, max: number, set: FontSet): string {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  void set;
  return t.slice(0, max - 1).trimEnd() + '…';
}

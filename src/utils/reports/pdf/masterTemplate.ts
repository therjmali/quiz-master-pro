/**
 * PRO MAX MASTER REPORT TEMPLATE (v12.0.0)
 *
 * Driven by the 6 cohesive palettes in `reportThemes.ts` (Theme-Synced default + Executive Obsidian,
 * Clinical Emerald, Royal Sapphire, Editorial Ivory, Classic Purple), so every vector PDF and
 * SVG screen preview match cleanly and run 100% offline.
 *
 * Preserves all cardModel rules:
 *   • Status-tinted cards (#F0FDF4 / #FEF2F2 / #FEFCE8), `decorOps` status/difficulty/marks/icons
 *   • `emphasisOptions` for bold green/red options (no separate answer line)
 *   • `rationaleBullets` with 📖/🤖 icons (colour + icon only, no prose status labels)
 */
import { measureText, type FontSet } from './fontSet';
import { PAPER, wrapSpans, type Span } from './layout';
import type { Block } from './markdown';
import type { LaidOutReport, Op, Page, ReportDoc, ReportItem, ReportStyle } from './types';
import { levelOf, markedOptions, emphasisOptions, rationaleBullets } from './cardModel';
import { decorOps } from './icons';
import { resolveReportPalette, type ReportPalette } from './reportThemes';

const M = { l: 30, r: 30, t: 30, b: 44 };
const GUT = 16;
const PAD = 13;
const RADIUS = 7;
const CARD_GAP = 10;

type Scale = number;

const LETTER = (i: number) => String.fromCharCode(65 + (i % 26));
const pct = (v: number | undefined, fallback = 0) => Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? (v as number) : fallback)));

/* ───────────────────────────── measurement ───────────────────────────── */

const wOf = (set: FontSet, s: string, bold: boolean, size: number) => measureText(s, bold, size, set);

/** Truncate to fit, with an ellipsis. Never returns a string wider than `maxW`. */
function fit(set: FontSet, s: string, maxW: number, bold: boolean, size: number): string {
  if (maxW <= 0) return '';
  if (wOf(set, s, bold, size) <= maxW) return s;
  let out = s;
  while (out.length > 1 && wOf(set, out + '…', bold, size) > maxW) out = out.slice(0, -1);
  return out.length ? out + '…' : '';
}

/** Word-wrap plain text into lines that each fit `maxW`. A cut short is marked with an ellipsis. */
function wrap(set: FontSet, s: string, maxW: number, size: number, bold = false, maxLines = 400): string[] {
  const clean = String(s ?? '').replace(/[\u200B\uFEFF]/g, '');
  if (!clean.trim()) return [];
  const spans: Span[] = [{ text: clean, bold }];
  const all = wrapSpans(spans, Math.max(12, maxW), size, set).map(line => line.map(sp => sp.text).join(''));
  if (all.length <= maxLines) return all;
  const kept = all.slice(0, maxLines);
  kept[kept.length - 1] = kept[kept.length - 1] + '…';
  return kept;
}

/* ───────────────────────────── op builders ───────────────────────────── */

const txt = (x: number, y: number, text: string, color: string, o: { bold?: boolean; size?: number; opacity?: number } = {}): Op =>
  ({ t: 'text', x, y, text, bold: o.bold ?? false, size: o.size ?? 8, color, opacity: o.opacity });

const box = (x: number, y: number, w: number, h: number, o: { fill?: string; stroke?: string; sw?: number; r?: number; opacity?: number } = {}): Op =>
  ({ t: 'rect', x, y, w, h, ...o });

const rule = (x1: number, y1: number, x2: number, y2: number, color: string, o: { w?: number; dash?: [number, number]; opacity?: number } = {}): Op =>
  ({ t: 'line', x1, y1, x2, y2, w: o.w ?? 0.6, color, dash: o.dash });

const dot = (x: number, y: number, r: number, o: { fill?: string; stroke?: string; sw?: number; opacity?: number } = {}): Op =>
  ({ t: 'circle', x, y, r, ...o });

/** Hero checkmark without `cap: 'round'` so status question-mark selectors stay distinct. */
function heroCheck(x: number, y: number, s: number, color: string, weight = 1.1): Op[] {
  return [
    { t: 'line', x1: x, y1: y + s * 0.52, x2: x + s * 0.38, y2: y + s * 0.9, w: weight, color },
    { t: 'line', x1: x + s * 0.38, y1: y + s * 0.9, x2: x + s, y2: y + s * 0.08, w: weight, color },
  ];
}

/** Three ascending bars — vector telemetry motif crisp at every zoom level. */
function bars(x: number, baselineY: number, h: number, color: string): Op[] {
  const w = 2.6, gap = 2.8;
  return [0.42, 0.70, 1].map((f, i) => box(x + i * (w + gap), baselineY - h * f, w, h * f, { fill: color, r: 1 }));
}

function statusPalette(p: ReportPalette) {
  return {
    correct: { bg: p.okBg, bd: p.okBd, ink: p.okInk, bar: p.okBar },
    wrong: { bg: p.noBg, bd: p.noBd, ink: p.noInk, bar: p.noBar },
    skipped: { bg: p.skBg, bd: p.skBd, ink: p.skInk, bar: p.skBar },
    unknown: { bg: '#F8FAFC', bd: '#E2E8F0', ink: p.mute, bar: p.mute },
  } as const;
}

/* ───────────────────────────── masthead ───────────────────────────── */

function masthead(doc: ReportDoc, style: ReportStyle, p: ReportPalette, set: FontSet, pageW: number): { ops: Op[]; h: number } {
  const s = doc.summary;
  const ops: Op[] = [];
  const x0 = M.l;
  const w = pageW - M.l - M.r;
  const h = 104;

  // Architectural layered hero backdrop (all solid 6-hex colors + explicit opacity for PDF fidelity)
  ops.push(box(x0, M.t, w, h, { fill: p.heroBg, r: 12 }));
  ops.push(box(x0, M.t, w, h * 0.56, { fill: p.heroTop, r: 12, opacity: 0.78 }));
  ops.push(box(x0, M.t, w * 0.72, h, { fill: p.heroAccent, r: 12, opacity: 0.28 }));
  ops.push(box(x0 + 18, M.t, w - 36, 2.2, { fill: p.gold, r: 1.1, opacity: 0.92 }));
  ops.push(dot(x0 + w - 58, M.t + 36, 30, { fill: '#FFFFFF', opacity: 0.05 }));
  ops.push(dot(x0 + w - 28, M.t + h - 30, 18, { fill: p.gold, opacity: 0.09 }));

  // Emblem plate: sculpted trophy motif
  const tx = x0 + 18, ty = M.t + 22;
  ops.push(box(tx - 6, ty - 6, 28, 28, { fill: '#FFFFFF', opacity: 0.12, r: 9 }));
  ops.push(box(tx - 6, ty - 6, 28, 28, { stroke: '#FFFFFF', sw: 0.5, opacity: 0.22, r: 9 }));
  ops.push(dot(tx - 0.6, ty + 3.6, 2.9, { stroke: p.gold, sw: 1.2 }));
  ops.push(dot(tx + 15.8, ty + 3.6, 2.9, { stroke: p.gold, sw: 1.2 }));
  ops.push(box(tx + 2.2, ty + 0.6, 10.8, 8.6, { fill: p.gold, r: 2.2 }));
  ops.push(box(tx + 6.7, ty + 9.2, 2.8, 3.4, { fill: p.gold }));
  ops.push(box(tx + 4.0, ty + 12.4, 8.2, 2.1, { fill: p.gold, r: 1.05 }));

  const bx = tx + 32;
  const kindLabel = doc.kind === 'exam' ? 'EXAM PAPER' : doc.kind === 'revision' ? 'REVISION SHEET' : doc.kind === 'notes' ? 'STUDY NOTES' : 'PRO MAX REPORT';
  ops.push(txt(bx, M.t + 20, `${style.brand.toUpperCase()}   ·   ${kindLabel}`, '#FFFFFF', { bold: true, size: 6.2, opacity: 0.78 }));
  ops.push(txt(bx, M.t + 40, fit(set, doc.title || 'Report', w * 0.54, true, 14.5), '#FFFFFF', { bold: true, size: 14.5 }));

  const meta = (doc.meta ?? []).filter(Boolean).slice(0, 4);
  if (meta.length) {
    let mx = bx;
    meta.forEach((m, i) => {
      if (i > 0) {
        ops.push(dot(mx + 3, M.t + 51.5, 1.1, { fill: '#FFFFFF', opacity: 0.36 }));
        mx += 9;
      }
      ops.push(txt(mx, M.t + 54, fit(set, m, w * 0.54, false, 6.3), '#FFFFFF', { size: 6.3, opacity: 0.72 }));
      mx += wOf(set, m, false, 6.3) + 2;
    });
  }

  const shown = s?.shown ?? doc.items?.length ?? 0;
  const facts = [
    `${shown} item${shown === 1 ? '' : 's'}`,
    s?.timeSec ? `${Math.floor(s.timeSec / 60)}m ${pct(s.timeSec % 60)}s` : null,
    p.name,
  ].filter(Boolean).join('   ·   ');
  if (facts) ops.push(txt(bx, M.t + 67, fit(set, facts, w * 0.54, false, 5.7), '#FFFFFF', { size: 5.7, opacity: 0.55 }));

  // Right Performance Ring + Verdict Pill
  const verdict = !s ? 'Ready' : s.accuracy >= 85 ? 'Distinction' : s.accuracy >= 70 ? 'Great Attempt' : s.accuracy >= 45 ? 'Good Effort' : 'Keep Building';
  const badgeW = 138, badgeH = 34, badgeX = x0 + w - badgeW - 16, badgeY = M.t + 16;
  ops.push(box(badgeX, badgeY, badgeW, badgeH, { fill: '#FFFFFF', opacity: 0.12, r: 10 }));
  ops.push(box(badgeX, badgeY, badgeW, badgeH, { stroke: '#FFFFFF', sw: 0.55, opacity: 0.24, r: 10 }));
  ops.push(dot(badgeX + 16, badgeY + badgeH / 2, 7.2, { fill: '#22C55E' }));
  ops.push(...heroCheck(badgeX + 12.6, badgeY + badgeH / 2 - 3.6, 6.8, '#FFFFFF', 1.15));
  ops.push(txt(badgeX + 29, badgeY + 13.5, verdict, '#FFFFFF', { bold: true, size: 7.0 }));
  ops.push(txt(badgeX + 29, badgeY + 23.5, s ? `${pct(s.accuracy)}% accuracy` : 'Offline ready', '#FFFFFF', { size: 5.7, opacity: 0.78 }));
  ops.push(...bars(badgeX + badgeW - 24, badgeY + badgeH - 11, 13, p.gold));

  // Mastery Breakdown Progress Bar at base of hero banner
  if (s && s.questions > 0) {
    const barX = x0 + 18, barY = M.t + h - 18, barW = w - 36, barH = 5;
    ops.push(box(barX, barY, barW, barH, { fill: '#FFFFFF', opacity: 0.16, r: 2.5 }));
    const totalQ = Math.max(1, s.questions);
    const okW = (s.correct / totalQ) * barW;
    const noW = (s.wrong / totalQ) * barW;
    const skW = Math.max(0, barW - okW - noW);
    let cx = barX;
    if (okW > 1) { ops.push(box(cx, barY, okW, barH, { fill: '#22C55E', r: 2.2 })); cx += okW; }
    if (noW > 1) { ops.push(box(cx, barY, noW, barH, { fill: '#EF4444', r: 2.2 })); cx += noW; }
    if (skW > 1) { ops.push(box(cx, barY, skW, barH, { fill: '#F59E0B', r: 2.2 })); }
  }

  ops.push(rule(x0, M.t + h + 9, x0 + w, M.t + h + 9, p.hair, { w: 0.5 }));
  return { ops, h: h + 18 };
}

/** Header for pages 2+: sleek architectural crown bar. */
function slimHeader(doc: ReportDoc, style: ReportStyle, p: ReportPalette, set: FontSet, pageW: number): { ops: Op[]; h: number } {
  const w = pageW - M.l - M.r;
  const title = fit(set, doc.title, w * 0.56, true, 6.2);
  return {
    ops: [
      box(M.l, M.t + 2, 16, 2, { fill: p.brandAccent, r: 1 }),
      txt(M.l + 21, M.t + 6, style.brand.toUpperCase(), p.brandAccent, { bold: true, size: 6 }),
      txt(M.l + w - wOf(set, title, true, 6.2), M.t + 6, title, p.faint, { bold: true, size: 6.2 }),
      rule(M.l, M.t + 12, M.l + w, M.t + 12, p.hair, { w: 0.5 }),
    ],
    h: 12,
  };
}

/* ───────────────────────────── telemetry stats bar ───────────────────────────── */

function statsBar(doc: ReportDoc, p: ReportPalette, set: FontSet, pageW: number, y: number): { ops: Op[]; h: number } {
  const s = doc.summary;
  const ops: Op[] = [];
  const w = pageW - M.l - M.r;
  const gap = 6;
  const h = 32;
  const shown = s?.shown ?? doc.items?.length ?? 0;
  const cells = [
    { v: String(shown), l: 'Shown', c: p.brandAccent, icon: 'bars' },
    { v: String(s?.correct ?? 0), l: 'Correct', c: p.okInk, icon: 'ok' },
    { v: String(s?.wrong ?? 0), l: 'Wrong', c: p.noInk, icon: 'no' },
    { v: String(s?.skipped ?? 0), l: 'Skipped', c: p.skInk, icon: 'skip' },
    { v: `${pct(s?.accuracy)}%`, l: 'Accuracy', c: p.brandAccent, icon: 'ring' },
    { v: `${pct(s?.scorePct ?? s?.maxScore)}%`, l: 'Score', c: p.gold, icon: 'star' },
  ];
  const cw = (w - gap * (cells.length - 1)) / cells.length;
  const textX = 24;

  cells.forEach((cell, i) => {
    const x = M.l + i * (cw + gap);
    ops.push(box(x, y, cw, h, { fill: p.cardSurface, stroke: p.hair, sw: 0.55, r: 6.5 }));
    ops.push(box(x + 8, y + 1.5, Math.max(12, cw - 16), 1.6, { fill: cell.c, r: 0.8, opacity: 0.85 }));
    const ix = x + 8, iy = y + h / 2 + 1;
    switch (cell.icon) {
      case 'ok':
        ops.push(dot(ix + 3, iy, 4.8, { stroke: cell.c, sw: 0.85 }));
        ops.push(...heroCheck(ix + 0.9, iy - 2.6, 4.4, cell.c, 0.95));
        break;
      case 'no':
        ops.push(dot(ix + 3, iy, 4.8, { stroke: cell.c, sw: 0.85 }));
        ops.push({ t: 'line', x1: ix + 1.3, y1: iy - 1.7, x2: ix + 4.7, y2: iy + 1.7, w: 0.9, color: cell.c });
        ops.push({ t: 'line', x1: ix + 4.7, y1: iy - 1.7, x2: ix + 1.3, y2: iy + 1.7, w: 0.9, color: cell.c });
        break;
      case 'skip':
        ops.push(dot(ix + 3, iy, 4.8, { stroke: cell.c, sw: 0.85 }));
        ops.push({ t: 'line', x1: ix + 1.4, y1: iy, x2: ix + 4.6, y2: iy, w: 0.9, color: cell.c });
        break;
      case 'ring':
        ops.push(dot(ix + 3, iy, 4.6, { stroke: cell.c, sw: 1.1 }));
        ops.push(dot(ix + 3, iy, 1.9, { fill: cell.c }));
        break;
      case 'star':
        ops.push(dot(ix + 3, iy, 4.6, { fill: cell.c, opacity: 0.16 }));
        ops.push(dot(ix + 3, iy, 2.1, { fill: cell.c }));
        break;
      default:
        ops.push(...bars(ix + 0.6, iy + 4, 8.2, cell.c));
    }
    ops.push(txt(x + textX, y + 15.2, fit(set, cell.v, cw - textX - 5, true, 9.6), p.ink, { bold: true, size: 9.6 }));
    ops.push(txt(x + textX, y + 24.4, fit(set, cell.l, cw - textX - 5, false, 5.5), p.faint, { size: 5.5 }));
  });

  // Compact diagnostic insights strip below stats bar
  if (s && s.questions > 0) {
    const sy = y + h + 6;
    const sh = 18;
    const attemptedPct = Math.round(((s.correct + s.wrong) / Math.max(1, s.questions)) * 100);
    const pace = s.timeSec ? `${Math.max(1, Math.round(s.timeSec / Math.max(1, s.questions)))}s/Q pace` : `${s.quizzes} set${s.quizzes === 1 ? '' : 's'}`;
    const subjectStr = s.subjects?.length ? s.subjects.slice(0, 2).join(', ') : (s.bookRange || 'General');
    const summaryText = `Attempted ${attemptedPct}%   ·   ${pace}   ·   Scope: ${subjectStr}`;
    ops.push(box(M.l, sy, w, sh, { fill: p.exBg, stroke: p.hair, sw: 0.45, r: 5 }));
    ops.push(dot(M.l + 9, sy + sh / 2, 2.2, { fill: p.brandAccent }));
    ops.push(txt(M.l + 16, sy + sh / 2 + 2.1, fit(set, summaryText, w * 0.72, false, 5.9), p.ink2, { bold: true, size: 5.9 }));
    const tag = fit(set, p.name, w * 0.24, true, 5.6);
    ops.push(txt(M.l + w - wOf(set, tag, true, 5.6) - 9, sy + sh / 2 + 2.1, tag, p.brandAccent, { bold: true, size: 5.6 }));
    return { ops, h: h + sh + 6 };
  }

  return { ops, h };
}

/* ───────────────────────────── question card ───────────────────────────── */

function questionCard(it: ReportItem, style: ReportStyle, p: ReportPalette, set: FontSet, colW: number, sc: Scale, maxH = Infinity, attempt = 0): { ops: Op[]; h: number } {
  const ST = statusPalette(p);
  const st = ST[it.status] ?? ST.unknown;
  const ops: Op[] = [];
  const fQ = 7.7 * sc, fOpt = 6.9 * sc, fEx = 6.5 * sc;
  const inline = style.answers === 'inline';
  const hasIcon = it.status === 'correct' || it.status === 'wrong' || it.status === 'skipped';
  const R = fQ * 0.62;
  const textX = PAD + (hasIcon ? R * 2 + 5 * sc : 0);
  const rightEdge = colW - PAD;

  /* head */
  const lvl = levelOf(it.difficulty);
  const label = `Q${it.n}.`;
  const labelW = wOf(set, label, true, fQ);
  const dotR = fQ * 0.3, dotGap = fQ * 0.32;
  const spaceW = Math.max(0.1, wOf(set, ' ', false, fQ));
  const spacer = ' '.repeat(lvl ? Math.max(1, Math.ceil((dotR * 2 + dotGap * 2) / spaceW)) : 1);
  const spans: Span[] = [{ text: label, bold: true, color: p.ink }, { text: spacer + ((it.question || '').trim() || '(no question text)'), bold: false, color: p.ink }];
  let qLines = wrapSpans(spans, Math.max(20, rightEdge - textX), fQ, set);
  if (qLines.length > 60) { qLines = qLines.slice(0, 60); const last = qLines[59]; if (last.length) last[last.length - 1] = { ...last[last.length - 1], text: last[last.length - 1].text + '…' }; }
  const headTop = PAD * 0.85;
  const base0 = headTop + fQ * 0.95;
  qLines.forEach((line, li) => {
    let x = textX;
    const by = base0 + li * fQ * 1.32;
    for (const sp of line) {
      if (sp.text === '') continue;
      ops.push(txt(x, by, sp.text, sp.color ?? p.ink, { bold: sp.bold, size: fQ }));
      x += wOf(set, sp.text, sp.bold, fQ);
    }
  });
  const cy0 = base0 - fQ * 0.36;
  if (hasIcon) ops.push(...decorOps({ k: 'status', status: it.status as 'correct' | 'wrong' | 'skipped', cx: PAD + R, r: R }, 0, cy0));
  if (lvl) ops.push(...decorOps({ k: 'diff', level: lvl, cx: textX + labelW + dotGap + dotR, r: dotR }, 0, cy0));
  let y = base0 + (qLines.length - 1) * fQ * 1.32 + fQ * 0.5 + 6 * sc;

  /* options: list with green/red answer emphasis (no separate "Ans. -" line) */
  const opts = it.options ?? [];
  const showBookAns = style.showBookAnswer !== false;
  const marks = markedOptions(it, { inlineAnswers: inline, showUserAnswer: style.showUserAnswer, showBookAnswer: showBookAns });
  const emph = emphasisOptions(it, { inlineAnswers: inline, showUserAnswer: style.showUserAnswer, showBookAnswer: showBookAns });
  const markR = fOpt * 0.5;
  const markW = marks.ok.some(Boolean) || marks.no.some(Boolean) ? markR * 2 + 8 : 0;
  const optX = textX + 3;
  const hang = wOf(set, '(A) ', true, fOpt);
  const optLH = fOpt * 1.34;
  opts.forEach((o, i) => {
    const bold = emph.ok[i] || emph.no[i];
    const ink = emph.ok[i] ? p.okInk : emph.no[i] ? p.noInk : p.ink2;
    const lines = wrap(set, o || '—', Math.max(20, rightEdge - optX - hang - markW), fOpt, bold, 24);
    const optRows = Math.max(1, lines.length);
    if (emph.ok[i] || emph.no[i]) {
      ops.push(box(optX - 4, y - 0.5, rightEdge - (optX - 4), optRows * optLH + 1, {
        fill: emph.ok[i] ? '#DCFCE7' : '#FEE2E2',
        r: 3.5,
        opacity: emph.ok[i] ? 0.72 : 0.6,
      }));
    }
    const base = y + fOpt * 0.95;
    ops.push(txt(optX, base, `(${LETTER(i)})`, bold ? ink : p.ink, { bold: true, size: fOpt }));
    lines.forEach((ln, li) => ops.push(txt(optX + hang, base + li * optLH, ln, ink, { bold, size: fOpt })));
    if (marks.ok[i] || marks.no[i]) ops.push(...decorOps({ k: 'mark', mark: marks.ok[i] ? 'ok' : 'no', cx: rightEdge - markR, r: markR }, 0, base - fOpt * 0.36));
    y += optRows * optLH + 2.0 * sc;
  });

  if (inline && showBookAns && (it.correct?.length ?? 0) > 0 && !emph.ok.some(Boolean)) {
    const ansText = it.correct.join(', ');
    const lines = wrap(set, ansText, Math.max(20, rightEdge - optX - (markR * 2 + 12)), fOpt, true, 12);
    const optRows = Math.max(1, lines.length);
    ops.push(box(optX - 4, y - 0.5, rightEdge - (optX - 4), optRows * optLH + 1, { fill: '#DCFCE7', r: 3.5, opacity: 0.75 }));
    const base = y + fOpt * 0.95;
    lines.forEach((ln, li) => ops.push(txt(optX, base + li * optLH, ln, p.okInk, { bold: true, size: fOpt })));
    ops.push(...decorOps({ k: 'mark', mark: 'ok', cx: rightEdge - markR, r: markR }, 0, base - fOpt * 0.36));
    y += optRows * optLH + 2.2 * sc;
  }

  /* rationale: divider + 📖 (and 🤖) bullets, no text labels */
  if (inline) {
    const groups: { k: 'book' | 'robot'; bullets: string[] }[] = [{ k: 'book', bullets: rationaleBullets(it.book) }, { k: 'robot', bullets: rationaleBullets(it.ai) }];
    if (groups.some(g => g.bullets.length)) {
      y += 3 * sc;
      ops.push(rule(PAD, y, rightEdge, y, st.bd, { w: 0.7 }));
      y += 7 * sc;
      const bw = wOf(set, '• ', false, fEx);
      const exLH = fEx * 1.38;
      const bulletX = PAD + R * 2 + 5 * sc;
      for (const g of groups) {
        g.bullets.forEach((b, bi) => {
          const lines = wrap(set, b, Math.max(20, rightEdge - bulletX - bw), fEx, false, 400);
          const base = y + fEx * 0.95;
          ops.push(txt(bulletX, base, '•', g.k === 'robot' ? p.aiInk : p.exInk, { bold: true, size: fEx }));
          lines.forEach((ln, li) => ops.push(txt(bulletX + bw, base + li * exLH, ln, p.exText, { size: fEx })));
          if (bi === 0) ops.push(...decorOps({ k: g.k, cx: PAD + R, r: R * 0.9 }, 0, base - fEx * 0.36));
          y += Math.max(1, lines.length) * exLH + 1.8 * sc;
        });
      }
    }
  }

  const cardH = Math.max(y + PAD * 0.75, 42 * sc);
  if (cardH > maxH && attempt < 2) return questionCard(it, style, p, set, colW, sc * 0.82, maxH, attempt + 1);
  // Status-tinted backdrop (#f0fdf4 / #fef2f2 / #fefce8) + crisp left accent rail
  const accentRail = hasIcon ? [box(2.5, 7, 2.5, Math.max(14, cardH - 14), { fill: st.bar, r: 1.25, opacity: 0.78 })] : [];
  return { ops: [box(0, 0, colW, cardH, { fill: st.bg, stroke: st.bd, sw: 0.85, r: RADIUS }), ...accentRail, ...ops], h: cardH };
}

/* ───────────────────────────── summary card ───────────────────────────── */

function summaryCard(doc: ReportDoc, p: ReportPalette, set: FontSet, colW: number, sc: Scale, avail = Infinity): { ops: Op[]; h: number } | null {
  const s = doc.summary;
  const ops: Op[] = [];
  const innerW = colW - PAD * 2;
  const tight = avail < 150 * sc;
  const title = (tight ? 30 : 38) * sc + 8;
  const mini = (tight ? 15.5 : 21) * sc;
  const gap = (tight ? 3.5 : 5) * sc;
  const minBanner = (tight ? 24 : 32) * sc;
  let banner = (tight ? 32 : 46) * sc;
  let h = title + 2 * (mini + gap) + banner + 6 * sc;
  if (h > avail) {
    banner = Math.max(minBanner, banner - (h - avail));
    h = title + 2 * (mini + gap) + banner + 6 * sc;
  }
  if (h > avail) return null;

  ops.push(box(0, 0, colW, h, { fill: p.heroBg, r: RADIUS }));
  ops.push(box(0, 0, colW, h * 0.46, { fill: p.heroTop, r: RADIUS, opacity: 0.6 }));
  ops.push(box(14, 0, Math.max(20, colW - 28), 2, { fill: p.gold, r: 1, opacity: 0.9 }));

  const ty = (tight ? 9 : 12) * sc;
  ops.push(box(PAD, ty, 10, 8, { fill: p.gold, r: 2 }));
  ops.push(box(PAD + 3.4, ty + 8, 3.2, 3, { fill: p.gold }));
  ops.push(box(PAD + 1.4, ty + 11, 7.2, 1.9, { fill: p.gold, r: 0.9 }));
  ops.push(txt(PAD + 15, ty + 7.4, 'Quiz Summary', '#FFFFFF', { bold: true, size: 9 * sc }));
  ops.push(txt(PAD + 15, ty + 15.5, s?.scope === 'profile' ? `All quizzes · ${p.name}` : `This attempt · ${p.name}`, '#FFFFFF', { size: 5.5, opacity: 0.62 }));

  const cells = [
    { v: String(s?.correct ?? 0), l: 'Correct', c: '#6EE7B7' },
    { v: String(s?.wrong ?? 0), l: 'Wrong', c: '#FCA5A5' },
    { v: String(s?.skipped ?? 0), l: 'Skipped', c: '#FCD34D' },
    { v: `${pct(s?.accuracy)}%`, l: 'Accuracy', c: p.gold },
  ];
  const cw = (innerW - gap) / 2;
  const miniTop = title;
  cells.forEach((c, i) => {
    const cx = PAD + (i % 2) * (cw + gap);
    const cy = miniTop + Math.floor(i / 2) * (mini + gap);
    ops.push(box(cx, cy, cw, mini, { fill: '#FFFFFF', opacity: 0.10, r: 4.5 }));
    ops.push(box(cx, cy, cw, mini, { stroke: '#FFFFFF', sw: 0.4, opacity: 0.18, r: 4.5 }));
    ops.push(dot(cx + 8, cy + mini / 2, 2.1, { fill: c.c }));
    ops.push(txt(cx + 13, cy + mini / 2 + 2, fit(set, c.l, cw - 46, false, 5.8), '#FFFFFF', { size: 5.8, opacity: 0.76 }));
    ops.push(txt(cx + cw - wOf(set, c.v, true, 7.4) - 7, cy + mini / 2 + 2.4, c.v, c.c, { bold: true, size: 7.4 }));
  });

  const by = miniTop + 2 * (mini + gap);
  const score = pct(s?.scorePct ?? s?.maxScore);
  const big = Math.min(15 * sc, Math.max(8, banner * 0.36));
  ops.push(box(PAD, by, innerW, banner, { fill: '#000000', opacity: 0.24, r: 5 }));
  ops.push(box(PAD, by, innerW, banner, { stroke: '#FFFFFF', sw: 0.4, opacity: 0.12, r: 5 }));
  ops.push(txt(PAD + 9, by + big * 0.72, 'Final Score', '#FFFFFF', { size: 5.6, opacity: 0.62 }));
  ops.push(txt(PAD + 9, by + big * 0.72 + big + 1.5, `${score}%`, '#FFFFFF', { bold: true, size: big }));
  if (banner >= 38 * sc) ops.push(txt(PAD + 9, by + banner - 5.5, score >= 75 ? 'Outstanding mastery!' : score >= 55 ? 'Solid progress — keep refining!' : 'Review mistakes to boost your score', '#FFFFFF', { size: 5.2, opacity: 0.68 }));
  const chartH = Math.min(banner - 12, 17 * sc);
  if (chartH > 6) ops.push(...bars(PAD + innerW - 32, by + banner - 6, chartH, p.gold));

  return { ops, h };
}

/** Answer key card — used instead of per-question explanations when `answers === 'key'`. */
function answerKeyCard(items: ReportItem[], p: ReportPalette, set: FontSet, colW: number, sc: Scale): { ops: Op[]; h: number } {
  const ops: Op[] = [];
  const innerW = colW - PAD * 2;
  const f = 6.8 * sc;
  const rows = items.map(it => {
    const ans = (it.correct ?? []).map(c => {
      const i = (it.options ?? []).findIndex(o => o.trim() === String(c).trim());
      return i >= 0 ? `(${LETTER(i)})` : String(c);
    }).join(', ') || '—';
    const q = it.question.trim() || '(no question)';
    return { n: `${it.n}.`, q, ans };
  });
  const ansW = Math.max(...rows.map(r => wOf(set, r.ans, true, f)), 20) + 6;
  const qW = innerW - 22 - ansW;
  const laid = rows.map(r => ({ ...r, lines: wrap(set, r.q, qW, f, false, 4) }));
  const h = PAD * 1.4 + laid.reduce((a, r) => a + Math.max(r.lines.length * f * 1.32, f + 2), 0) + laid.length * 2.6 + PAD * 0.6;

  ops.push(box(0, 0, colW, h, { fill: p.cardSurface, stroke: p.hair, sw: 0.55, r: RADIUS }));
  ops.push(box(PAD, PAD * 0.7, 24, 1.8, { fill: p.brandAccent, r: 0.9 }));
  ops.push(txt(PAD, PAD * 1.1 + f * 0.85, 'Answer Key', p.brandAccent, { bold: true, size: 8.6 * sc }));
  let y = PAD * 1.1 + f + 8.5 * sc;
  laid.forEach(r => {
    const lh = Math.max(r.lines.length * f * 1.32, f + 2);
    ops.push(txt(PAD, y + f * 0.9, r.n, p.mute, { bold: true, size: f }));
    r.lines.forEach((ln, i) => ops.push(txt(PAD + 18, y + f * 0.9 + i * f * 1.32, ln, p.ink2, { size: f })));
    ops.push(txt(colW - PAD - wOf(set, r.ans, true, f), y + f * 0.9, r.ans, p.okInk, { bold: true, size: f }));
    y += lh + 2.6;
  });
  return { ops, h };
}

/* ───────────────────────────── markdown blocks ───────────────────────────── */

function blockCard(b: Block, p: ReportPalette, set: FontSet, colW: number, sc: Scale): { ops: Op[]; h: number } {
  const innerW = colW - PAD * 2;
  if (b.type === 'hr') return { ops: [rule(0, 2, colW, 2, p.hair)], h: 6 };

  const heading = b.type === 'h1' || b.type === 'h2' || b.type === 'h3';
  const size = (b.type === 'h1' ? 11.4 : b.type === 'h2' ? 9.6 : b.type === 'h3' ? 8.2 : 7.1) * sc;
  const indent = b.type === 'li' ? 10 + Math.min(3, b.level) * 9 : b.type === 'quote' ? 12 : 4;
  const prefix = b.type === 'li' ? `${b.marker}  ` : '';
  const lines = wrap(set, prefix + b.text, innerW - indent * 2, size, heading, 60);
  const bodyH = Math.max(lines.length * size * 1.36, size * 1.2);
  const top = PAD * 0.8;
  const h = bodyH + top + PAD * 0.7 + (heading ? 2 : 0);
  const ops: Op[] = [];

  if (b.type === 'quote') ops.push(box(PAD * 0.45, top - 2, 2.2, bodyH + 2, { fill: p.exBd, r: 1.1 }));
  lines.forEach((ln, i) => ops.push(txt(PAD + indent, top + size * 0.95 + i * size * 1.36, ln, heading ? p.brandAccent : p.ink2, { bold: heading, size })));
  if (b.type === 'h1' || b.type === 'h2') ops.push(rule(PAD + 2, h - 4, Math.min(colW - PAD, PAD + 2 + innerW * 0.32), h - 4, p.okBd, { w: 0.7 }));

  return { ops: [box(0, 0, colW, h, { fill: p.cardSurface, stroke: p.hair, sw: 0.5, r: RADIUS }), ...ops], h };
}

/* ───────────────────────────── flow ───────────────────────────── */

function shift(op: Op, dx: number, dy: number): Op {
  switch (op.t) {
    case 'text': return { ...op, x: op.x + dx, y: op.y + dy };
    case 'line': return { ...op, x1: op.x1 + dx, y1: op.y1 + dy, x2: op.x2 + dx, y2: op.y2 + dy };
    case 'rect': return { ...op, x: op.x + dx, y: op.y + dy };
    case 'circle': return { ...op, x: op.x + dx, y: op.y + dy };
    default: return op;
  }
}

interface Card { ops: Op[]; h: number }

export interface AsyncLayoutOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const yieldMain = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

export class ReportAbortedError extends Error {
  constructor() { super('Report layout cancelled'); this.name = 'ReportAbortedError'; }
}

function finalizeMasterReport(
  doc: ReportDoc,
  style: ReportStyle,
  p: ReportPalette,
  set: FontSet,
  sc: Scale,
  cols: number,
  colW: number,
  contentW: number,
  paper: { w: number; h: number },
  queue: Card[],
  items: ReportItem[],
): LaidOutReport {
  const colBottom = paper.h - M.b;
  const pages: Page[] = [];
  const fills: number[][] = [];
  const tops: number[] = [];

  const addPage = (header: 'full' | 'slim' | 'none'): number => {
    const page: Page = { width: paper.w, height: paper.h, number: pages.length + 1, ops: [] };
    if (p.paperBg !== '#FFFFFF') {
      page.ops.push(box(0, 0, paper.w, paper.h, { fill: p.paperBg }));
    }
    pages.push(page);
    let top = M.t;
    if (style.header && header === 'full') {
      const hd = masthead(doc, style, p, set, paper.w);
      page.ops.push(...hd.ops);
      const st = statsBar(doc, p, set, paper.w, M.t + hd.h);
      page.ops.push(...st.ops);
      top = M.t + hd.h + st.h + 12;
    } else if (style.header && header === 'slim') {
      const hd = slimHeader(doc, style, p, set, paper.w);
      page.ops.push(...hd.ops);
      top = M.t + hd.h + 10;
    }
    fills.push(new Array(cols).fill(top));
    tops.push(top);
    return pages.length - 1;
  };

  const place = (card: Card, col: number, top: number) => {
    const x = M.l + col * (colW + GUT);
    for (const op of card.ops) pages[pages.length - 1].ops.push(shift(op, x, top));
  };

  const placeFullWidth = (card: Card, top: number) => {
    for (const op of card.ops) pages[pages.length - 1].ops.push(shift(op, M.l, top));
  };

  const firstColumnWithRoom = (h: number): number => {
    const f = fills[fills.length - 1];
    for (let c = 0; c < cols; c++) if (colBottom - f[c] >= h) return c;
    return -1;
  };

  let pageIdx = addPage('full');

  let guard = 0;
  while (queue.length && guard++ < 4000) {
    const card = queue[0];
    const col = firstColumnWithRoom(card.h);
    if (col >= 0) {
      place(card, col, fills[pageIdx][col]);
      fills[pageIdx][col] += card.h + CARD_GAP;
      queue.shift();
      continue;
    }
    const emptyColumn = colBottom - tops[pageIdx];
    if (card.h > emptyColumn) {
      pageIdx = addPage('slim');
      const hero = questionCard(items[items.length - queue.length], style, p, set, contentW, sc);
      placeFullWidth(hero, fills[pageIdx][0]);
      for (let c = 0; c < cols; c++) fills[pageIdx][c] = fills[pageIdx][0] + hero.h + CARD_GAP;
      queue.shift();
      continue;
    }
    pageIdx = addPage('slim');
  }

  if (style.answers === 'key' && items.length) {
    const key = answerKeyCard(items, p, set, colW, sc);
    const col = firstColumnWithRoom(key.h);
    if (col >= 0) {
      place(key, col, fills[pageIdx][col]);
      fills[pageIdx][col] += key.h + CARD_GAP;
    } else {
      pageIdx = addPage('slim');
      const wide = answerKeyCard(items, p, set, contentW, sc);
      placeFullWidth(wide, fills[pageIdx][0]);
      fills[pageIdx][0] += wide.h + CARD_GAP;
    }
  }

  if (doc.summary) {
    const free = (): number => Math.max(...fills[pageIdx].map(f => colBottom - f));
    const roomiest = (): number => {
      const f = fills[pageIdx];
      let best = cols - 1;
      for (let c = cols - 1; c >= 0; c--) if (colBottom - f[c] > colBottom - f[best]) best = c;
      return best;
    };
    let card = summaryCard(doc, p, set, colW, sc, free());
    if (!card) {
      pageIdx = addPage('slim');
      card = summaryCard(doc, p, set, colW, sc, free());
    }
    if (card) {
      const col = roomiest();
      place(card, col, fills[pageIdx][col] + 2);
      fills[pageIdx][col] += card.h + CARD_GAP;
    }
  }

  const blocks = doc.blocks ?? [];
  if (blocks.length) {
    const cards = blocks.map(b => blockCard(b, p, set, contentW, sc));
    let y = Math.max(...fills[pageIdx]);
    if (y > colBottom - 60) { pageIdx = addPage('slim'); y = fills[pageIdx][0]; }
    for (const card of cards) {
      if (y + card.h > colBottom) {
        pageIdx = addPage('slim');
        y = fills[pageIdx][0];
      }
      placeFullWidth(card, y);
      y += card.h + 7;
    }
    for (let c = 0; c < cols; c++) fills[pageIdx][c] = Math.max(fills[pageIdx][c], y);
  }

  const total = pages.length;
  pages.forEach((page, i) => {
    if (cols === 2) {
      const x = M.l + colW + GUT / 2;
      page.ops.push(rule(x, tops[i] - 8, x, colBottom - 2, p.rail, { w: 0.45 }));
    }
    const fy = paper.h - M.b + 24;
    page.ops.push(rule(M.l, fy - 12, paper.w - M.r, fy - 12, p.hair, { w: 0.5 }));
    page.ops.push(...bars(M.l, fy + 2.4, 7.2, p.brandAccent));
    page.ops.push(txt(M.l + 13, fy + 2, fit(set, doc.title, contentW * 0.46, true, 6.4), p.ink2, { bold: true, size: 6.4 }));
    const label = `Page ${page.number} of ${total}`;
    page.ops.push(txt(paper.w / 2 - wOf(set, label, false, 6.4) / 2, fy + 2, label, p.mute, { size: 6.4 }));
    const brandW = wOf(set, style.brand, true, 6.6);
    page.ops.push(txt(paper.w - M.r - brandW, fy + 2, style.brand, p.brandAccent, { bold: true, size: 6.6 }));
    page.ops.push(txt(paper.w - M.r - wOf(set, 'Saved on device', false, 4.7), fy + 8.4, 'Saved on device', p.faint, { size: 4.7 }));
  });

  return { pages, style, title: doc.title };
}

function layoutParams(style: ReportStyle) {
  const paper = PAPER[style.paper] ?? PAPER.a4;
  const sc: Scale = style.fontSize === 'sm' ? 0.94 : style.fontSize === 'lg' ? 1.09 : 1;
  const cols = style.columns === 2 ? 2 : 1;
  const contentW = paper.w - M.l - M.r;
  const colW = (contentW - GUT * (cols - 1)) / cols;
  const maxCard = paper.h - M.b - M.t - 20;
  const palette = resolveReportPalette(style.layoutTheme ?? 'theme');
  return { paper, sc, cols, contentW, colW, maxCard, palette };
}

export function layoutMasterReport(doc: ReportDoc, style: ReportStyle, set: FontSet): LaidOutReport {
  const { paper, sc, cols, contentW, colW, maxCard, palette } = layoutParams(style);
  const items = doc.items ?? [];
  const queue: Card[] = items.map(it => questionCard(it, style, palette, set, colW, sc, maxCard));
  return finalizeMasterReport(doc, style, palette, set, sc, cols, colW, contentW, paper, queue, items);
}

/** Time-sliced async version so huge reports stay responsive and cancel cleanly when switching tabs. */
export async function layoutMasterReportAsync(
  doc: ReportDoc,
  style: ReportStyle,
  set: FontSet,
  opts: AsyncLayoutOptions = {},
): Promise<LaidOutReport> {
  const { paper, sc, cols, contentW, colW, maxCard, palette } = layoutParams(style);
  const items = doc.items ?? [];
  const queue: Card[] = new Array(items.length);
  let sliceStart = typeof performance !== 'undefined' ? performance.now() : 0;

  for (let i = 0; i < items.length; i++) {
    if (opts.signal?.aborted) throw new ReportAbortedError();
    queue[i] = questionCard(items[i], style, palette, set, colW, sc, maxCard);
    if ((i & 31) === 31 && typeof performance !== 'undefined' && performance.now() - sliceStart >= 14) {
      opts.onProgress?.(i + 1, items.length);
      await yieldMain();
      if (opts.signal?.aborted) throw new ReportAbortedError();
      sliceStart = performance.now();
    }
  }
  opts.onProgress?.(items.length, items.length);
  return finalizeMasterReport(doc, style, palette, set, sc, cols, colW, contentW, paper, queue, items);
}

/** The same ReportDoc as plain text and as Word-friendly HTML, so every format follows the same settings. */
import { parseInline } from './markdown';
import { docToMasterHtml } from './masterHtml';
import { AI_EMOJI, BOOK_EMOJI, CARD_TONES, DIFF_EMOJI, STATUS_EMOJI, isCardItem, levelOf, markedOptions, rationaleBullets } from './cardModel';
import type { ReportDoc, ReportItem, ReportStyle } from './types';

const L = (i: number) => String.fromCharCode(65 + (i % 26));
const idx = (it: ReportItem, t: string) => it.options.findIndex(o => o.trim() === t.trim());
const ansText = (it: ReportItem) => it.correct.map(c => { const i = idx(it, c); return i >= 0 ? `(${L(i)}) ${c}` : c; }).join(', ');
const userText = (it: ReportItem) => it.status === 'skipped' ? 'Not attempted' : `Your answer: ${it.user && idx(it, it.user) >= 0 ? `(${L(idx(it, it.user))}) ` : ''}${it.user ?? ''} - ${it.status === 'correct' ? 'Correct' : 'Incorrect'}`;
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function docToText(doc: ReportDoc, style: ReportStyle): string {
  const exam = doc.kind === 'exam';
  const showBookAns = exam ? (style.answers === 'inline' || style.showBookAnswer === true) : (style.answers === 'inline' && (style.showBookAnswer ?? true));
  const showExamRat = exam ? (style.answers === 'inline' || style.showBookAnswer === true) : style.answers === 'inline';
  const out: string[] = [`${style.brand} - ${doc.title}`, doc.meta.join('  |  '), '='.repeat(60)];
  if (exam && doc.items?.length) {
    out.push(`Questions: ${doc.items.length}   |   Max Marks: ${doc.items.length}`);
    out.push(`Candidate Name: ______________________   Roll / ID: ____________   Score: ____ / ${doc.items.length}`);
    out.push('General Instructions: All questions are compulsory. Select the single best option.');
    out.push('='.repeat(60), '');
  } else {
    out.push('');
  }
  if (doc.summary && doc.items) {
    const s = doc.summary;
    out.push(`Questions: ${s.questions}   Correct: ${s.correct}   Wrong: ${s.wrong}   Skipped: ${s.skipped}   Accuracy: ${s.accuracy}%${s.scorePct !== undefined ? `   Score: ${s.scorePct}%` : ''}`, '');
  }
  for (const it of doc.items ?? []) {
    if (isCardItem(it, doc.kind)) {
      // status card: `✅ Q1. 🟡 question`, options with a ✓, then 📖 + the original bullets (no text labels)
      const lvl = levelOf(it.difficulty);
      out.push(`${STATUS_EMOJI[it.status]} Q${it.n}. ${lvl ? DIFF_EMOJI[lvl] + ' ' : ''}${it.question}`);
      const m = markedOptions(it, { inlineAnswers: style.answers === 'inline', showUserAnswer: style.showUserAnswer, showBookAnswer: style.showBookAnswer !== false });
      it.options.forEach((o, i) => out.push(`  (${L(i)}) ${o}${m.ok[i] ? '  ✓' : m.no[i] ? '  ✗' : ''}`));
      if (style.answers === 'inline') {
        const lines = [[BOOK_EMOJI, rationaleBullets(it.book)], [AI_EMOJI, rationaleBullets(it.ai)]] as const;
        const any = lines.some(([, b]) => b.length);
        if (any) out.push('  ' + '-'.repeat(30));
        for (const [icon, bullets] of lines) bullets.forEach((b, i) => out.push(i === 0 ? `  ${icon} • ${b}` : `     • ${b}`));
      }
      out.push('', '');
      continue;
    }
    if (exam) {
      // Black & white Pro Max exam paper: structured question, OMR bubble indicators, "Ans. - (C) text.", 📖 bullets
      out.push(`Q${it.n}. ${it.question}`);
      it.options.forEach((o, i) => {
        const isOk = showBookAns && it.correct.some(c => c.trim() === o.trim());
        out.push(`  ${isOk ? '[✓]' : '( )'} (${L(i)}) ${o}`);
      });
      if (showBookAns) {
        out.push(`Ans. - ${ansText(it)}.`);
      }
      if (style.showUserAnswer && it.status !== 'unknown' && (showBookAns || style.answers !== 'none')) {
        out.push(`  ${userText(it)}`);
      }
      if (showExamRat) {
        for (const [icon, bullets] of [[BOOK_EMOJI, rationaleBullets(it.book)], [AI_EMOJI, rationaleBullets(it.ai)]] as const) bullets.forEach((b, i) => out.push(i === 0 ? `  ${icon} • ${b}` : `     • ${b}`));
      }
      out.push('-'.repeat(40), '');
      continue;
    }
    out.push(`Q${it.n}. ${it.question}`);
    it.options.forEach((o, i) => out.push(`  (${L(i)}) ${o}`));
    if (style.answers === 'inline' && (style.showBookAnswer ?? true)) {
      out.push(`Ans. - ${ansText(it)}.`);
      if (style.showUserAnswer && it.status !== 'unknown') out.push(`  ${userText(it)}`);
      if (it.book) out.push(`  Explanation: ${it.book}`);
      if (it.ai) out.push(`  AI explanation: ${it.ai}`);
    }
    out.push('-'.repeat(40), '');
  }
  if (style.answers === 'key' && doc.items?.length) {
    out.push('ANSWER KEY');
    if (exam) {
      out.push((doc.items).map(it => `Ans. ${it.n} (${it.correct.map(c => (idx(it, c) >= 0 ? L(idx(it, c)) : '?')).join('/')})`).join('   '), '');
      if (style.showBookAnswer !== true) {
        for (const it of doc.items) if (it.book || it.ai) {
          out.push(`Ans. - ${ansText(it)}.`);
          for (const [icon, bullets] of [[BOOK_EMOJI, rationaleBullets(it.book)], [AI_EMOJI, rationaleBullets(it.ai)]] as const) bullets.forEach((b, i) => out.push(i === 0 ? `  ${icon} • ${b}` : `     • ${b}`));
          out.push('');
        }
      }
    } else out.push((doc.items).map(it => `${it.n}-${it.correct.map(c => (idx(it, c) >= 0 ? L(idx(it, c)) : '?')).join('/')}`).join('   '), '');
    if (!exam) for (const it of doc.items) { if (it.book || it.ai) out.push(`Q${it.n}. ${ansText(it)}`, ...(it.book ? [`  Explanation: ${it.book}`] : []), ...(it.ai ? [`  AI explanation: ${it.ai}`] : []), ''); }
  }
  for (const b of doc.blocks ?? []) {
    if (b.type === 'hr') out.push('-'.repeat(40));
    else if (b.type === 'li') out.push(`${'  '.repeat(b.level)}${b.marker} ${parseInline(b.text).map(s => s.text).join('')}`);
    else out.push(parseInline(b.text).map(s => s.text).join(''), b.type.startsWith('h') ? '' : '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function docToHtml(doc: ReportDoc, style: ReportStyle): string {
  // The web-page export is the same premium dashboard as the PDF, so the file matches what was previewed.
  if ((style.template ?? 'master') === 'master') return docToMasterHtml(doc, style);
  return docToClassicHtml(doc, style, false);
}

/** The plain, classic HTML page or Pro Max Monochrome Exam Paper (`exam && !forWord`). Word shares the block/table flow. */
function docToClassicHtml(doc: ReportDoc, style: ReportStyle, forWord = false): string {
  const exam = doc.kind === 'exam';
  const showBookAns = exam ? (style.answers === 'inline' || style.showBookAnswer === true) : (style.answers === 'inline' && (style.showBookAnswer ?? true));
  const showExamRat = exam ? (style.answers === 'inline' || style.showBookAnswer === true) : style.answers === 'inline';

  if (exam && !forWord) {
    const count = doc.items?.length ?? 0;
    const cols = style.columns === 1 ? 1 : 2;
    const orderTag = doc.meta.find(m => /order/i.test(m))?.replace(/ order/i, '') || 'Book';
    const keyModeLabel = style.answers === 'key' ? (showBookAns ? 'Inline + Key' : 'At End') : style.answers === 'inline' ? (showBookAns ? 'Inline' : 'Notes Only') : 'Blank';
    const css = `*{box-sizing:border-box}
body{margin:0;background:#F2F2F2;color:#111111;font-family:Inter,'Segoe UI',system-ui,-apple-system,Arial,sans-serif;font-size:10.5pt;line-height:1.45}
.sheet{max-width:960px;margin:0 auto;background:#FFFFFF;padding:24px 26px 32px;border-top:5px solid #111111;box-shadow:0 8px 30px rgba(0,0,0,.07)}
.mast{border:1px solid #D4D4D4;border-left:5px solid #111111;border-radius:10px;background:#FAFAFA;padding:16px 18px}
.mast-top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.kicker{background:#111111;color:#FFFFFF;font-size:8.5pt;font-weight:800;letter-spacing:.12em;text-transform:uppercase;padding:3px 9px;border-radius:4px}
.badge{border:1px solid #CCCCCC;background:#FFFFFF;color:#444444;font-size:8pt;font-weight:700;padding:3px 8px;border-radius:4px;letter-spacing:.08em;text-transform:uppercase}
h1{margin:0;font-size:18pt;line-height:1.22;font-weight:900;color:#111111}
.meta{color:#555555;font-size:9pt;margin-top:5px}
.specs{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 8px}
.spec{flex:1 1 110px;border:1px solid #D4D4D4;border-top:3px solid #111111;border-radius:7px;background:#FFFFFF;padding:7px 10px}
.spec b{display:block;font-size:12pt;font-weight:900;color:#111111}
.spec small{display:block;font-size:7pt;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#666666;margin-top:1px}
.cand{display:flex;flex-wrap:wrap;gap:14px;border:1px solid #D4D4D4;border-radius:7px;padding:8px 12px;margin-bottom:8px;font-size:9.5pt;font-weight:700;color:#333333;background:#FFFFFF}
.cand span{display:inline-flex;align-items:flex-end;gap:6px;flex:1 1 150px}
.cand i{flex:1;border-bottom:1px solid #888888;min-width:60px;height:11px;display:inline-block}
.inst{border:1px solid #D4D4D4;border-left:4px solid #111111;background:#F3F3F3;border-radius:6px;padding:7px 12px;font-size:9pt;color:#333333;margin-bottom:16px}
.paper-body{column-count:${cols};column-gap:26px;column-rule:1px solid #E5E5E5}
.eq{break-inside:avoid;page-break-inside:avoid;padding:0 0 12px;margin:0 0 12px;border-bottom:1px dashed #DCDCDC}
.qh{font-size:10.5pt;line-height:1.45;margin-bottom:7px;color:#111111}
.qpill{display:inline-block;background:#EFEFEF;border:1px solid #CCCCCC;border-radius:4px;padding:1px 6px;font-weight:900;font-size:9.5pt;margin-right:6px;color:#111111}
.eopt{display:flex;align-items:flex-start;gap:7px;margin:3px 0;padding:3px 7px;border-radius:5px;font-size:9.8pt;color:#262626}
.eopt.is-ok{background:#F0F0F0;border:1px solid #CCCCCC;font-weight:800;color:#111111}
.omr-dot{flex:none;width:11px;height:11px;margin-top:3px;border-radius:50%;border:1.5px solid #555555;background:#FFFFFF;display:inline-block;position:relative}
.omr-dot.is-ok{background:#111111;border-color:#111111;box-shadow:inset 0 0 0 3px #FFFFFF}
.ans-box{margin-top:7px;background:#F4F4F4;border:1px solid #D4D4D4;border-left:3.5px solid #111111;border-radius:5px;padding:5px 9px;font-weight:800;font-size:9.5pt;color:#111111}
.you{font-size:8.8pt;color:#525252;margin-top:3px}
.rat2.x{font-size:9pt;color:#333333;margin:4px 0 0 22px;position:relative}.rat2.x .ic{position:absolute;left:-22px}
.key-sec{margin-top:18px;border-top:2px solid #111111;padding-top:12px}
.key-hd{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px}
.key-hd h2{margin:0;font-size:13.5pt;font-weight:900;color:#111111}
.exam-key-grid{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
.exam-key-cell{flex:1 1 115px;max-width:160px;border:1px solid #DCDCDC;background:#FAFAFA;border-radius:5px;padding:5px 8px;font-size:9.5pt;font-weight:800;color:#111111}
.foot{margin-top:20px;padding-top:10px;border-top:1px solid #DCDCDC;display:flex;justify-content:space-between;font-size:8.5pt;color:#666666}
@media(max-width:740px){.paper-body{column-count:1}.sheet{padding:16px 14px 24px}}
@media print{body{background:#fff}.sheet{box-shadow:none;max-width:none;padding:0}.paper-body{column-count:${cols}}}`;

    const examRatHtml = (it: ReportItem): string => ([[BOOK_EMOJI, rationaleBullets(it.book)], [AI_EMOJI, rationaleBullets(it.ai)]] as const)
      .flatMap(([icon, bullets]) => bullets.map((b, bi) => `<div class="rat2 x">${bi === 0 ? `<span class="ic">${icon}</span>` : ''}• ${esc(b)}</div>`))
      .join('');

    const qParts: string[] = [];
    for (const it of doc.items ?? []) {
      const opts = it.options.map((o, i) => {
        const isOk = showBookAns && it.correct.some(c => c.trim() === o.trim());
        return `<div class="eopt${isOk ? ' is-ok' : ''}"><span class="omr-dot${isOk ? ' is-ok' : ''}" aria-hidden="true"></span><span><b>(${L(i)})</b> ${esc(o)}</span>${isOk ? '<span style="margin-left:auto;font-weight:900" aria-label="Correct answer">✓</span>' : ''}</div>`;
      }).join('');
      const ans = showBookAns ? `<div class="ans-box">Ans. - ${esc(ansText(it))}.</div>` : '';
      const yours = style.showUserAnswer && it.status !== 'unknown' && (showBookAns || style.answers !== 'none')
        ? `<div class="you">${esc(userText(it))}</div>` : '';
      const rats = showExamRat ? examRatHtml(it) : '';
      qParts.push(`<article class="eq"><div class="qh"><span class="qpill">Q${it.n}.</span><span>${esc(it.question)}</span></div>${opts}${ans}${yours}${rats}</article>`);
    }

    let keyHtml = '';
    if (style.answers === 'key' && doc.items?.length) {
      const keyCells = doc.items.map(it => `<span class="exam-key-cell">Ans. ${it.n} (${esc(it.correct.map(c => (idx(it, c) >= 0 ? L(idx(it, c)) : '?')).join('/'))})</span>`).join('');
      const solHtml = style.showBookAnswer !== true
        ? doc.items.filter(it => it.book || it.ai).map(it => `<div style="margin:8px 0 10px"><div class="ans-box">Ans. - ${esc(ansText(it))}.</div>${examRatHtml(it)}</div>`).join('')
        : '';
      keyHtml = `<section class="key-sec"><div class="key-hd"><h2>Answer Key</h2><span style="font-size:8.5pt;font-weight:700;color:#555">${count} Questions</span></div><div class="exam-key-grid">${keyCells}</div>${solHtml}</section>`;
    }

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.title)}</title><style>${css}</style></head><body class="mono"><main class="sheet">
<header class="mast"><div class="mast-top"><span class="kicker">${esc(style.brand)} &middot; EXAM PAPER</span><span class="badge">${cols}-COL &middot; ${esc(style.paper.toUpperCase())}</span></div><h1>${esc(doc.title)}</h1><div class="meta">${esc(doc.meta.join(' · '))}</div></header>
<div class="specs"><div class="spec"><b>${count}</b><small>Questions</small></div><div class="spec"><b>${count}</b><small>Max Marks</small></div><div class="spec"><b>${esc(orderTag)}</b><small>Order</small></div><div class="spec"><b>${esc(keyModeLabel)}</b><small>Answer Key</small></div></div>
<div class="cand"><span>Name: <i></i></span><span>Roll / ID: <i></i></span><span>Score: <i></i> / ${count}</span></div>
<div class="inst"><strong>GENERAL INSTRUCTIONS:</strong> All questions are compulsory. Select the most appropriate option from the choices given.</div>
<section class="paper-body">${qParts.join('\n')}</section>
${keyHtml}
<footer class="foot"><span>${esc(style.brand)} &middot; Exam Paper</span><span>${esc(doc.meta[0] || '')}</span></footer>
</main></body></html>`;
  }

  const css = `body{font-family:Inter,Arial,'Segoe UI',sans-serif;color:#1f2937;font-size:11pt;line-height:1.5;margin:0}
.wrap{max-width:780px;margin:0 auto;padding:24px 20px}h1{font-size:20pt;margin:0 0 4px;color:#111827}.meta{color:#6b7280;font-size:9pt;margin-bottom:14px}
.chips span{display:inline-block;border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;padding:4px 10px;margin:0 6px 6px 0;font-size:9pt}
.cand-tbl{width:100%;border-collapse:collapse;margin:8px 0 12px;font-size:9.5pt}.cand-tbl td{border:1px solid #cbd5e1;padding:6px 10px}
.q{margin:14px 0 4px}.q b{color:#111827}.opt{margin:2px 0 2px 10px}.rule{border-top:1px dashed #cbd2dc;margin:8px 0 6px}
.ans{font-weight:700;color:#0f6b3f}.you{font-size:9.5pt}.ok{color:#0f6b3f}.no{color:#b42318}.sk{color:#b45309}.rat{color:#6b7280;font-size:9.5pt;margin:4px 0}
.rat b{color:#6d28d9}.rat.ai b{color:#0e7490}h2{font-size:14pt;margin:18px 0 6px}h3{font-size:11.5pt;margin:12px 0 4px}li{margin:2px 0}blockquote{border-left:3px solid #4f46e5;margin:8px 0;padding-left:10px;color:#4b5563}
.foot{margin-top:24px;color:#9ca3af;font-size:8pt;text-align:center}
.card{border:1px solid;border-radius:12px;padding:10px 12px;margin:12px 0;break-inside:avoid}
.card .qh{font-weight:400}.card .qh b{margin-right:2px}.card .opt{display:flex;justify-content:space-between;gap:10px;margin:3px 0 3px 22px}
.card .opt .tick{color:#16a34a;font-weight:700}.card .opt .cross{color:#dc2626;font-weight:700}
.card hr.div{border:0;border-top:1px solid;margin:8px 0 6px;opacity:.9}.card .rat2{font-size:9.5pt;color:#374151;margin:2px 0 2px 22px;position:relative}.card .rat2 .ic{position:absolute;left:-22px}
.card.correct{background:${CARD_TONES.correct.fill};border-color:${CARD_TONES.correct.line}}.card.wrong{background:${CARD_TONES.wrong.fill};border-color:${CARD_TONES.wrong.line}}.card.skipped{background:${CARD_TONES.skipped.fill};border-color:${CARD_TONES.skipped.line}}
@media (prefers-color-scheme:dark){body{background:#0b0b10;color:#e5e7eb}h1,.q b{color:#f3f4f6}.chips span{background:#15151c;border-color:#2a2a35}.card .rat2{color:#d1d5db}
.card.correct{background:${CARD_TONES.correct.darkFill};border-color:${CARD_TONES.correct.darkLine}}.card.wrong{background:${CARD_TONES.wrong.darkFill};border-color:${CARD_TONES.wrong.darkLine}}.card.skipped{background:${CARD_TONES.skipped.darkFill};border-color:${CARD_TONES.skipped.darkLine}}}
.rat2.x{font-size:9.5pt;color:#374151;margin:2px 0 2px 22px;position:relative}.rat2.x .ic{position:absolute;left:-22px}
body.mono,body.mono *{color:#111 !important;border-color:#888 !important}body.mono{background:#fff !important}body.mono .chips span{background:#fff !important}body.mono .rat2.x{color:#333 !important}`;
  const parts: string[] = [];
  parts.push(`<h1>${esc(doc.title)}</h1><div class="meta">${esc(style.brand)} · ${esc(doc.meta.join(' · '))}</div>`);
  if (exam && doc.items?.length) {
    parts.push(`<table class="cand-tbl"><tr><td><b>Name:</b> ____________________</td><td><b>Roll / ID:</b> __________</td><td><b>Score:</b> ____ / ${doc.items.length}</td></tr></table>`);
  }
  if (doc.summary && doc.items) {
    const s = doc.summary;
    parts.push(`<div class="chips"><span>Questions <b>${s.questions}</b></span><span>Correct <b>${s.correct}</b></span><span>Wrong <b>${s.wrong}</b></span><span>Skipped <b>${s.skipped}</b></span><span>Accuracy <b>${s.accuracy}%</b></span></div>`);
  }
  for (const it of doc.items ?? []) {
    if (isCardItem(it, doc.kind)) {
      const lvl = levelOf(it.difficulty);
      const m = markedOptions(it, { inlineAnswers: style.answers === 'inline', showUserAnswer: style.showUserAnswer, showBookAnswer: style.showBookAnswer !== false });
      const rows: string[] = [`<div class="qh">${STATUS_EMOJI[it.status]} <b>Q${it.n}.</b> ${lvl ? DIFF_EMOJI[lvl] + ' ' : ''}${esc(it.question)}</div>`];
      it.options.forEach((o, i) => rows.push(`<div class="opt"><span><b>(${L(i)})</b> ${esc(o)}</span>${m.ok[i] ? '<span class="tick" aria-label="Correct answer">✓</span>' : m.no[i] ? '<span class="cross" aria-label="Your answer">✗</span>' : ''}</div>`));
      if (style.answers === 'inline') {
        const groups = [[BOOK_EMOJI, rationaleBullets(it.book)], [AI_EMOJI, rationaleBullets(it.ai)]] as const;
        if (groups.some(([, b]) => b.length)) rows.push('<hr class="div">');
        for (const [icon, bullets] of groups) bullets.forEach((b, i) => rows.push(`<div class="rat2">${i === 0 ? `<span class="ic">${icon}</span>` : ''}• ${esc(b)}</div>`));
      }
      parts.push(`<div class="card ${it.status}">${rows.join('')}</div>`);
      continue;
    }
    if (exam) {
      parts.push(`<div class="q"><b>Q${it.n}.</b> ${esc(it.question)}</div>`);
      it.options.forEach((o, i) => parts.push(`<div class="opt"><b>(${L(i)})</b> ${esc(o)}</div>`));
      if (showBookAns) {
        parts.push(`<div class="rule"></div><div><span class="ans" style="font-weight:700">Ans. - ${esc(ansText(it))}.</span></div>`);
      }
      if (showExamRat) {
        for (const [icon, bullets] of [[BOOK_EMOJI, rationaleBullets(it.book)], [AI_EMOJI, rationaleBullets(it.ai)]] as const) bullets.forEach((b, i) => parts.push(`<div class="rat2 x">${i === 0 ? `<span class="ic">${icon}</span>` : ''}• ${esc(b)}</div>`));
      }
      continue;
    }
    parts.push(`<div class="q"><b>Q${it.n}.</b> ${esc(it.question)}</div>`);
    it.options.forEach((o, i) => parts.push(`<div class="opt"><b>(${L(i)})</b> ${esc(o)}</div>`));
    if (style.answers === 'inline' && (style.showBookAnswer ?? true)) {
      const color = '#16a34a';
      parts.push(`<div class="rule"></div><div><span class="ans" style="font-weight:700;color:${color}"><b style="color:${color}">Ans. - </b> ${esc(ansText(it))}.</span></div>`);
      if (style.showUserAnswer && it.status !== 'unknown') parts.push(`<div class="you ${it.status === 'correct' ? 'ok' : it.status === 'wrong' ? 'no' : 'sk'}">${esc(userText(it))}</div>`);
      if (it.book) parts.push(`<div class="rat"><b>Explanation:</b> ${esc(it.book).replace(/\n/g, '<br>')}</div>`);
      if (it.ai) parts.push(`<div class="rat ai"><b>AI explanation:</b> ${esc(it.ai).replace(/\n/g, '<br>')}</div>`);
    }
  }
  if (style.answers === 'key' && doc.items?.length) {
    if (exam) {
      parts.push(`<h2>Answer Key</h2><p>${doc.items.map(it => `<b>Ans. ${it.n} (${esc(it.correct.map(c => (idx(it, c) >= 0 ? L(idx(it, c)) : '?')).join('/'))})</b>`).join(' &nbsp; ')}</p><hr>`);
      if (style.showBookAnswer !== true) {
        for (const it of doc.items) if (it.book || it.ai) {
          parts.push(`<div class="q"><span class="ans" style="font-weight:700">Ans. - ${esc(ansText(it))}.</span></div>`);
          for (const [icon, bullets] of [[BOOK_EMOJI, rationaleBullets(it.book)], [AI_EMOJI, rationaleBullets(it.ai)]] as const) bullets.forEach((b, i) => parts.push(`<div class="rat2 x">${i === 0 ? `<span class="ic">${icon}</span>` : ''}• ${esc(b)}</div>`));
        }
      }
    } else {
    parts.push(`<h2>Answer Key</h2><p>${doc.items.map(it => `${it.n}-<b>${esc(it.correct.map(c => (idx(it, c) >= 0 ? L(idx(it, c)) : '?')).join('/'))}</b>`).join(' &nbsp; ')}</p>`);
    for (const it of doc.items) if (it.book || it.ai) parts.push(`<div class="q"><b>Q${it.n}.</b> <span class="ans">${esc(ansText(it))}</span></div>${it.book ? `<div class="rat"><b>Explanation:</b> ${esc(it.book)}</div>` : ''}${it.ai ? `<div class="rat ai"><b>AI explanation:</b> ${esc(it.ai)}</div>` : ''}`);
    }
  }
  for (const b of doc.blocks ?? []) {
    const t = parseInline(b.type === 'hr' ? '' : b.text).map(s => (s.bold ? `<b>${esc(s.text)}</b>` : esc(s.text))).join('');
    if (b.type === 'hr') parts.push('<hr>');
    else if (b.type === 'h1' || b.type === 'h2') parts.push(`<h2>${t}</h2>`);
    else if (b.type === 'h3') parts.push(`<h3>${t}</h3>`);
    else if (b.type === 'li') parts.push(`<div style="margin-left:${12 + b.level * 14}px">${esc(b.marker)} ${t}</div>`);
    else if (b.type === 'quote') parts.push(`<blockquote>${t}</blockquote>`);
    else parts.push(`<p>${t}</p>`);
  }
  parts.push(`<div class="foot">${esc(style.brand)}</div>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>${css}</style></head><body class="${style.mono ? 'mono' : ''}"><div class="wrap">${parts.join('\n')}</div></body></html>`;
}

/** Word opens HTML saved as .doc; this adds the Office namespaces and page setup. */
export function docToWordHtml(doc: ReportDoc, style: ReportStyle): string {
  // Always the classic page: Word cannot lay out flexbox/grid, so the dashboard would open as a jumble.
  const html = docToClassicHtml(doc, style, true);
  return html.replace('<html>', "<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>")
    .replace('</style>', '@page{size:A4;margin:.75in}</style>');
}

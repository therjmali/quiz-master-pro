/** Turn questions back into the text format (export / copy). Reading the result gives the same questions. */
import type { QuizQuestion } from '../types/quiz';
import { cleanExplanationText } from '../lib/rationaleFormat';
import { KIND_META } from './kinds';
import { decodeSet } from './answers';
import { isImageUrl } from './images';
import { serializeVisualBlocks } from './visualParse';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

export function toQuestionText(questions: QuizQuestion[]): string {
  const code = (d?: string): string => (d === 'easy' ? 'E' : d === 'hard' ? 'H' : 'M');
  const out: string[] = [];
  let openGroup: string | null = null;
  let groupNo = 0; let imageNo = 0;

  const close = (): void => { if (openGroup) { out.push('END CASE'); openGroup = null; } };

  questions.forEach((q, i) => {
    const grouped = !!(q.caseId && (q.passage !== undefined || q.passageBlocks?.length));
    if (grouped && q.caseId !== openGroup) {
      close();
      groupNo++;
      openGroup = q.caseId!;
      const isEmq = q.kind === 'emq';
      const title = (q.caseTitle || '').replace(/^(?:Case|Extended matching)\s+\d+\s*·?\s*/i, '').trim();
      out.push(`${isEmq ? 'EMQ' : 'CASE'} ${groupNo} - ${title || (isEmq ? 'Theme' : 'Clinical scenario')}`);
      if (q.passageBlocks?.length) out.push(serializeVisualBlocks(q.passageBlocks));
      else if (q.passage) out.push(...q.passage.split('\n'));
      if (isEmq) q.options.forEach((o, k) => out.push(`(${LETTERS[k]}) ${o}`));
    } else if (!grouped) close();

    const kind = q.kind ?? 'single';
    if (q.promptBlocks?.length) {
      const first = q.promptBlocks[0];
      if (first.type === 'text') {
        const lines = first.text.split('\n').map(l => l.trim()).filter(Boolean);
        out.push(`Q${i + 1}(${code(q.difficulty)}). ${lines[0] ?? ''}`.trimEnd());
        out.push(...lines.slice(1));
        if (q.promptBlocks.length > 1) out.push(serializeVisualBlocks(q.promptBlocks.slice(1)));
      } else {
        out.push(`Q${i + 1}(${code(q.difficulty)}).`);
        out.push(serializeVisualBlocks(q.promptBlocks));
      }
    } else {
      const lines = q.question.split('\n').map(l => l.trim()).filter(Boolean);
      out.push(`Q${i + 1}(${code(q.difficulty)}). ${lines[0] ?? ''}`.trimEnd());
      out.push(...lines.slice(1));
    }
    if (kind !== 'single' && !(grouped && (kind === 'case' || kind === 'emq')) && !(kind === 'image' && (q.promptBlocks?.length || q.optionBlocks?.length))) {
      out.push(`Type - ${KIND_META[kind].id}`);
    }
    if (q.imageUrl && !q.promptBlocks?.some(b => b.type === 'image' && b.src === q.imageUrl)) {
      out.push(`Image - ${isImageUrl(q.imageUrl) && !q.imageUrl.startsWith('data:') ? q.imageUrl : `[IMAGE_${String(++imageNo).padStart(3, '0')}]`}`);
    }

    const emqShared = grouped && kind === 'emq';
    if (!emqShared && !q.directAnswerMode) {
      q.options.forEach((o, k) => {
        if (o.includes('\n')) out.push(`(${LETTERS[k]})\n${o}`);
        else out.push(`(${LETTERS[k]}) ${o}`);
      });
    }

    if (kind === 'multiple') {
      const set = q.correctSet && q.correctSet.length ? q.correctSet : decodeSet(q.correctAnswer);
      const idx = set.map(s => q.options.findIndex(o => o.trim() === s.trim())).filter(k => k >= 0).sort((a, b) => a - b);
      out.push(`Answer - ${idx.map(k => `(${LETTERS[k]})`).join(', ')}`);
    } else if (q.directAnswerMode) {
      if (kind === 'numerical' && q.numericSpec) {
        const tol = q.numericSpec.tolerance > 0 ? ` (Tolerance: ±${q.numericSpec.tolerance})` : '';
        out.push(`Answer - ${q.correctAnswer}${tol}`);
      } else {
        out.push(`Answer - ${q.correctAnswer}`);
      }
    } else {
      const k = Math.max(0, q.options.findIndex(o => o === q.correctAnswer));
      const opt = q.options[k] ?? '';
      if (opt.includes('\n')) out.push(`Answer - (${LETTERS[k]})`);
      else out.push(`Answer - (${LETTERS[k]}) ${opt}`);
    }
    if (q.rationaleBlocks?.length) {
      if (q.rationaleBlocks[0]?.type !== 'text') out.push('Rationale -');
      for (const b of q.rationaleBlocks) {
        if (b.type === 'text') {
          const clean = cleanExplanationText(b.text);
          if (clean) out.push(`• ${clean}`);
        } else {
          out.push(serializeVisualBlocks([b]));
        }
      }
    } else {
      const bullets = (q.rationaleBullets?.length ? q.rationaleBullets : (q.rationale || '').split('\n')).map(l => cleanExplanationText(l)).filter(Boolean).slice(0, 40);
      bullets.forEach(b => out.push(`• ${b}`));
    }
  });
  close();
  return out.join('\n\n');
}

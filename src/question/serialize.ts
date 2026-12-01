/** Turn questions back into the text format (export / copy). Reading the result gives the same questions. */
import type { QuizQuestion } from '../types/quiz';
import { cleanExplanationText } from '../lib/rationaleFormat';
import { KIND_META } from './kinds';
import { decodeSet } from './answers';
import { isImageUrl } from './images';

const LETTERS = 'abcdefghij';

export function toQuestionText(questions: QuizQuestion[]): string {
  const code = (d?: string): string => (d === 'easy' ? 'E' : d === 'hard' ? 'H' : 'M');
  const out: string[] = [];
  let openGroup: string | null = null;
  let groupNo = 0; let imageNo = 0;

  const close = (): void => { if (openGroup) { out.push('END CASE'); openGroup = null; } };

  questions.forEach((q, i) => {
    const grouped = !!(q.caseId && q.passage !== undefined);
    if (grouped && q.caseId !== openGroup) {
      close();
      groupNo++;
      openGroup = q.caseId!;
      const isEmq = q.kind === 'emq';
      const title = (q.caseTitle || '').replace(/^(?:Case|Extended matching)\s+\d+\s*·?\s*/i, '').trim();
      out.push(`${isEmq ? 'EMQ' : 'CASE'} ${groupNo} - ${title || (isEmq ? 'Theme' : 'Clinical scenario')}`);
      if (q.passage) out.push(...q.passage.split('\n'));
      if (isEmq) q.options.forEach((o, k) => out.push(`(${LETTERS[k]}) ${o}`));
    } else if (!grouped) close();

    const kind = q.kind ?? 'single';
    const lines = q.question.split('\n').map(l => l.trim()).filter(Boolean);
    out.push(`Q${i + 1}(${code(q.difficulty)}). ${lines[0] ?? ''}`.trimEnd());
    out.push(...lines.slice(1));
    if (kind !== 'single' && !(grouped && (kind === 'case' || kind === 'emq'))) out.push(`Type - ${KIND_META[kind].id}`);
    if (q.imageUrl) out.push(`Image - ${isImageUrl(q.imageUrl) && !q.imageUrl.startsWith('data:') ? q.imageUrl : `[IMAGE_${String(++imageNo).padStart(3, '0')}]`}`);

    const emqShared = grouped && kind === 'emq';
    if (!emqShared) q.options.forEach((o, k) => out.push(`(${LETTERS[k]}) ${o}`));

    if (kind === 'multiple') {
      const set = q.correctSet && q.correctSet.length ? q.correctSet : decodeSet(q.correctAnswer);
      const idx = set.map(s => q.options.findIndex(o => o.trim() === s.trim())).filter(k => k >= 0).sort((a, b) => a - b);
      out.push(`Answer - ${idx.map(k => `(${LETTERS[k]})`).join(', ')}`);
    } else {
      const k = Math.max(0, q.options.findIndex(o => o === q.correctAnswer));
      out.push(`Answer - (${LETTERS[k]}) ${q.options[k] ?? ''}`);
    }
    const bullets = (q.rationaleBullets?.length ? q.rationaleBullets : (q.rationale || '').split('\n')).map(l => cleanExplanationText(l)).filter(Boolean).slice(0, 6);
    bullets.forEach(b => out.push(`• ${b}`));
  });
  close();
  return out.join('\n\n');
}

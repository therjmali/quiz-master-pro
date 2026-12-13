/**
 * The second line of a Subject Mastery widget row, e.g.  "✅255 ❌92 ⏭️81 · 347/428 Qs · ⏱ 3h 57m".
 * The Android widget (SubjectWidgetProvider.java) builds the same text; tests keep the two in step.
 *  - below 300 dp wide the "Qs" word and the time are dropped so the counts always fit;
 *  - a row without a breakdown (an old payload) falls back to "attempted/total Qs" or just the %.
 */
import { formatMinutesShort } from './widgetConfig';

export interface SubjectMetaInput {
  percent: number;
  solvedQuestions: number;
  totalQuestions: number;
  totalMinutes?: number;
  correct?: number;
  wrong?: number;
  skipped?: number;
}

export const SUBJECT_META_WIDE_DP = 300;

export function subjectMetaLine(x: SubjectMetaInput, o: { showTime: boolean; widthDp: number }): string {
  const wide = o.widthDp >= SUBJECT_META_WIDE_DP;
  const hasBreakdown = typeof x.correct === 'number' && typeof x.wrong === 'number' && typeof x.skipped === 'number';
  const out: string[] = [];
  if (hasBreakdown) out.push(`✅${x.correct} ❌${x.wrong} ⏭️${x.skipped}`);
  if (x.totalQuestions > 0) out.push(`${x.solvedQuestions}/${x.totalQuestions}${wide ? ' Qs' : ''}`);
  else if (!hasBreakdown) out.push(`${x.percent}%`);
  if (wide && o.showTime && (x.totalMinutes ?? 0) > 0) out.push(`⏱ ${formatMinutesShort(x.totalMinutes as number)}`);
  return out.join(' · ');
}

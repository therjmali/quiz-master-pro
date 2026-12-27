import { memo, useMemo } from 'react';

/** More segments than this are grouped, so every block stays a readable width on a phone. */
export const MAX_SEGMENTS = 60;

export interface Segment { state: 'none' | 'part' | 'done'; fill: number; current: boolean }

export interface RichSegment extends Segment {
  tone: 'none' | 'done' | 'correct' | 'wrong' | 'mixed';
  bookmarked: boolean;
}

/**
 * One block per question (grouped when there are more than MAX_SEGMENTS):
 * unattempted = neutral, attempted = primary, a group that is only partly answered fills proportionally.
 * Pure function so it can be unit-tested.
 */
export function buildSegments(answered: readonly boolean[], current: number, max = MAX_SEGMENTS): Segment[] {
  const n = answered.length;
  if (n === 0) return [];
  const size = n <= max ? 1 : Math.ceil(n / max);
  const out: Segment[] = [];
  for (let start = 0; start < n; start += size) {
    const end = Math.min(n, start + size);
    let done = 0;
    for (let i = start; i < end; i++) if (answered[i]) done++;
    const count = end - start;
    out.push({
      state: done === 0 ? 'none' : done === count ? 'done' : 'part',
      fill: Math.round((done / count) * 100),
      current: current >= start && current < end,
    });
  }
  return out;
}

/**
 * Mode-aware segmented progress with bookmark pips so the top bar reflects ✅/❌ in Live mode,
 * neutral attempted state in Exam mode, and top-bar bookmark markers without blocking questions.
 */
export function buildRichSegments(
  answered: readonly boolean[],
  current: number,
  max = MAX_SEGMENTS,
  opts?: {
    mode?: 'live' | 'submit';
    correctnessMap?: (boolean | null)[] | null;
    bookmarked?: readonly boolean[];
  },
): RichSegment[] {
  const n = answered.length;
  if (n === 0) return [];
  const size = n <= max ? 1 : Math.ceil(n / max);
  const isLive = opts?.mode === 'live' && !!opts?.correctnessMap;
  const corr = opts?.correctnessMap;
  const bm = opts?.bookmarked;
  const out: RichSegment[] = [];

  for (let start = 0; start < n; start += size) {
    const end = Math.min(n, start + size);
    let done = 0;
    let okCount = 0;
    let badCount = 0;
    let hasBm = false;
    for (let i = start; i < end; i++) {
      if (answered[i]) done++;
      if (bm?.[i]) hasBm = true;
      if (isLive && corr) {
        if (corr[i] === true) okCount++;
        else if (corr[i] === false) badCount++;
      }
    }
    const count = end - start;
    const state: Segment['state'] = done === 0 ? 'none' : done === count ? 'done' : 'part';
    let tone: RichSegment['tone'] = done > 0 ? 'done' : 'none';
    if (isLive) {
      if (okCount > 0 && badCount === 0) tone = 'correct';
      else if (badCount > 0 && okCount === 0) tone = 'wrong';
      else if (okCount > 0 && badCount > 0) tone = 'mixed';
    }
    out.push({
      state,
      fill: Math.round((done / count) * 100),
      current: current >= start && current < end,
      tone,
      bookmarked: hasBm,
    });
  }
  return out;
}

interface Props {
  /** answered[i] is true when question i has an answer */
  answered: readonly boolean[];
  currentIndex: number;
  mode?: 'live' | 'submit';
  correctnessMap?: (boolean | null)[] | null;
  bookmarked?: readonly boolean[];
}

function SegmentedProgress({ answered, currentIndex, mode, correctnessMap, bookmarked }: Props) {
  const segs = useMemo(
    () => buildRichSegments(answered, currentIndex, MAX_SEGMENTS, { mode, correctnessMap, bookmarked }),
    [answered, currentIndex, mode, correctnessMap, bookmarked],
  );
  const answeredCount = useMemo(() => answered.filter(Boolean).length, [answered]);
  return (
    <div
      className={`qh-seg-track ${segs.length > 40 ? 'is-dense' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={answered.length}
      aria-valuenow={answeredCount}
      aria-label="Questions answered"
      data-testid="quiz-progress"
    >
      {segs.map((s, i) => (
        <div
          key={i}
          data-seg={s.state}
          data-tone={s.tone}
          data-bookmarked={s.bookmarked ? 'true' : undefined}
          data-current={s.current ? 'true' : undefined}
          className={`qh-seg ${s.state === 'done' ? 'is-done' : s.state === 'part' ? 'is-part' : ''} ${
            s.tone === 'correct' ? 'is-correct' : s.tone === 'wrong' ? 'is-wrong' : s.tone === 'mixed' ? 'is-mixed' : ''
          } ${s.bookmarked ? 'is-bookmarked' : ''} ${s.current ? 'is-cur' : ''}`}
          style={s.state === 'part' ? ({ ['--fill' as string]: `${s.fill}%` } as React.CSSProperties) : undefined}
        />
      ))}
    </div>
  );
}

export default memo(SegmentedProgress);

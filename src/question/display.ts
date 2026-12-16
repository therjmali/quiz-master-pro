/** Small text helpers for drawing questions (pure, so they can be unit-tested). */

export interface Segment { text: string; hit: boolean }

function split(text: string, re: RegExp): Segment[] {
  const out: Segment[] = [];
  let last = 0; let m: RegExpExecArray | null;
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = g.exec(text))) {
    if (m[0] === '') { g.lastIndex++; continue; }
    if (m.index > last) out.push({ text: text.slice(last, m.index), hit: false });
    out.push({ text: m[0], hit: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false });
  return out.length ? out : [{ text, hit: false }];
}

/** Words that flip a question around (NOT / EXCEPT / INCORRECT ...), found case-insensitively when highlighting. */
export const NEGATION_RE = /\b(?:NOT|EXCEPT|INCORRECT|INCORRECTLY|FALSE\s+REGARDING|FALSE|LEAST|NEVER|UNLIKELY|WRONG|CONTRAINDICATED)\b/i;
export const negationSegments = (text: string): Segment[] => split(text, new RegExp(NEGATION_RE.source, 'gi'));

/** Words a priority question turns on, matched in capitals (and clear nursing priority phrases) so ordinary lowercase words stay plain. */
export const PRIORITY_RE = /\b(?:FIRST|PRIORITY|IMMEDIATELY|IMMEDIATE|BEST|NEXT|MOST)\b|\b(?:INITIAL\s+action|IMMEDIATE\s+priority|MOST\s+appropriate)\b/;
export const prioritySegments = (text: string): Segment[] => split(text, new RegExp(PRIORITY_RE.source, 'g'));

/** `_____` marks the missing word of a fill-in-the-blank question. */
export const BLANK_RE = /_{3,}/;
export const blankSegments = (text: string): Segment[] => split(text, /_{3,}/g);

export const hasNegation = (text: string): boolean => /\b(?:NOT|EXCEPT|INCORRECT|FALSE\s+REGARDING|CONTRAINDICATED|LEAST)\b/.test(text);
export const hasPriorityCue = (text: string): boolean => /\b(?:FIRST|PRIORITY|IMMEDIATE\s+priority|INITIAL\s+action|MOST\s+appropriate\s+(?:nursing\s+)?intervention|nurse\s+do\s+FIRST)\b/.test(text);

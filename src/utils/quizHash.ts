/**
 * Canonical, order-insensitive content identity for a quiz question set.
 * Used across Drafts, Library History, and Organizer folders so multiple attempts of
 * the same quiz share folder membership and duplicate detection checks ALL questions.
 */

export function normalizeQuestionStem(text: unknown): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * 53-bit order-insensitive hash (`cyrb53`) over every normalized question stem.
 * Returns `''` for empty inputs.
 */
export function quizHashFor(questions: readonly { question?: string }[]): string {
  if (!Array.isArray(questions) || questions.length === 0) return '';
  const str = questions
    .map(q => normalizeQuestionStem(q?.question))
    .sort()
    .join('\u241f');
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `q${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}_${questions.length}`;
}

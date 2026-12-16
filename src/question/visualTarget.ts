/**
 * Pure editor scanner & slot injector for Targeted Visual Attachment ("Attach to Q# / Case / Rationale / Option").
 * Never touches DOM so it is 100% unit-testable.
 */
import { normalizeImageRef } from './images';

export type VisualTargetSlot = 'stem' | 'rationale' | 'case' | 'option';

export interface EditorVisualTarget {
  id: string;
  kind: 'case' | 'emq' | 'question';
  label: string;
  title: string;
  startLine: number;
  endLine: number;
  hasPendingImage: boolean;
  pendingTags: string[];
  optionKeys: string[];
}

const Q_START_RE = /^Q\s*[.:]?\s*(\d+)(?:\s*\([EMH]\))?\.\s*(.*)$/i;
const CASE_START_RE = /^CASE\s+(\d+)\s*(?:[-–—:]\s*(.*))?$/i;
const EMQ_START_RE = /^EMQ\s+(\d+)\s*(?:[-–—:]\s*(.*))?$/i;
const END_GROUP_RE = /^END(?:_|\s+)(?:CASE|EMQ|GROUP)\s*$/i;
const PENDING_LINE_RE = /^(?:Image\s*[-–—:]\s*\[?(?!IMG:)[^\]]+\]?|\[IMG_NEEDED:\s*[^\]]+\])$/i;
const PENDING_INLINE_RE = /\[IMG_NEEDED:\s*[^\]]+\]|Image\s*[-–—:]\s*(?!https?:|data:|local:\/\/)\[?[A-Za-z0-9_-]+\]?/gi;

export function scanEditorVisualTargets(rawText: string): EditorVisualTarget[] {
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  const targets: EditorVisualTarget[] = [];

  interface DraftBlock {
    id: string;
    kind: 'case' | 'emq' | 'question';
    label: string;
    title: string;
    startLine: number;
    lines: string[];
  }

  let cur: DraftBlock | null = null;
  let seqIdx = 0;

  const flush = (endLine: number) => {
    if (!cur) return;
    const body = cur.lines.join('\n');
    const pendingMatches = body.match(PENDING_INLINE_RE) ?? [];
    const optionKeys: string[] = [];
    for (const l of cur.lines) {
      const om = l.trim().match(/^\(([a-z])\)/);
      if (om && !optionKeys.includes(om[1])) optionKeys.push(om[1]);
    }
    const fallbackTitle = cur.lines.slice(1).map(l => l.trim()).find(Boolean) || cur.label;
    targets.push({
      id: cur.id,
      kind: cur.kind,
      label: cur.label,
      title: (cur.title || fallbackTitle).slice(0, 80),
      startLine: cur.startLine,
      endLine,
      hasPendingImage: pendingMatches.length > 0,
      pendingTags: [...new Set(pendingMatches)],
      optionKeys,
    });
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const qm = trimmed.match(Q_START_RE);
    if (qm) {
      flush(i - 1);
      seqIdx++;
      cur = {
        id: `q-${qm[1]}-${seqIdx}`,
        kind: 'question',
        label: `Q${qm[1]}`,
        title: qm[2]?.trim() || '',
        startLine: i,
        lines: [lines[i]],
      };
      continue;
    }
    const cm = trimmed.match(CASE_START_RE);
    if (cm) {
      flush(i - 1);
      seqIdx++;
      cur = {
        id: `case-${cm[1]}-${seqIdx}`,
        kind: 'case',
        label: `CASE ${cm[1]}`,
        title: cm[2]?.trim() || 'Clinical Scenario',
        startLine: i,
        lines: [lines[i]],
      };
      continue;
    }
    const em = trimmed.match(EMQ_START_RE);
    if (em) {
      flush(i - 1);
      seqIdx++;
      cur = {
        id: `emq-${em[1]}-${seqIdx}`,
        kind: 'emq',
        label: `EMQ ${em[1]}`,
        title: em[2]?.trim() || 'Extended Matching',
        startLine: i,
        lines: [lines[i]],
      };
      continue;
    }
    if (END_GROUP_RE.test(trimmed)) {
      flush(i - 1);
      continue;
    }
    if (cur) cur.lines.push(lines[i]);
  }
  flush(lines.length - 1);

  return targets;
}

/**
 * Insert or attach `visualSnippet` (e.g. `[IMG: local://asset_...]`, `[IMG: https://...]`,
 * or fenced ```svg / ```html-visual) into a chosen question/case slot.
 * If the target block contains a pending placeholder (`Image - [IMAGE_001]` or `[IMG_NEEDED: ...]`)
 * and `slot` is `stem` or `case`, the placeholder is seamlessly replaced.
 */
export function insertVisualIntoTarget(
  rawText: string,
  targetId: string,
  slot: VisualTargetSlot,
  visualSnippet: string,
  optionKey?: string,
): string {
  const cleanSnippet = visualSnippet.trim();
  if (!cleanSnippet) return rawText;

  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  const targets = scanEditorVisualTargets(rawText);
  const target = targets.find(t => t.id === targetId);
  if (!target) {
    return rawText.trim() ? `${rawText.trimEnd()}\n\n${cleanSnippet}` : cleanSnippet;
  }

  const blockLines = lines.slice(target.startLine, target.endLine + 1);
  const before = lines.slice(0, target.startLine);
  const after = lines.slice(target.endLine + 1);

  const isMultiLine = cleanSnippet.includes('\n');

  // 1) Replace pending `Image - [IMAGE_XXX]` or `[IMG_NEEDED: ...]` when targeting stem / case
  if (slot === 'stem' || slot === 'case') {
    for (let k = 0; k < blockLines.length; k++) {
      const trimmed = blockLines[k].trim();
      if (PENDING_LINE_RE.test(trimmed) || /\[IMG_NEEDED:\s*[^\]]+\]/i.test(trimmed) || /^Image\s*[-–—:]\s*\[?[A-Za-z0-9_-]+\]?$/i.test(trimmed)) {
        if (/^Image\s*[-–—:]/i.test(trimmed)) {
          // Rewrite `Image - [IMAGE_001]` into persistent visual syntax `[IMG: ...]` or code fence
          blockLines[k] = cleanSnippet;
        } else {
          blockLines[k] = blockLines[k].replace(/\[IMG_NEEDED:\s*[^\]]+\]/i, cleanSnippet);
        }
        return [...before, ...blockLines, ...after].join('\n');
      }
    }
  }

  // 2) Slot = option (a..z)
  if (slot === 'option' && optionKey) {
    const keyLower = optionKey.toLowerCase();
    for (let k = 0; k < blockLines.length; k++) {
      if (new RegExp(`^\\(${keyLower}\\)\\s*`, 'i').test(blockLines[k].trim())) {
        blockLines[k] = isMultiLine
          ? `${blockLines[k].trimEnd()}\n${cleanSnippet}`
          : `${blockLines[k].trimEnd()} ${cleanSnippet}`;
        return [...before, ...blockLines, ...after].join('\n');
      }
    }
  }

  // 3) Slot = rationale
  if (slot === 'rationale') {
    const ratIdx = blockLines.findIndex(l => /^(?:Rationale|Explanation)\s*[-–—:]|^(?:•|📖)/i.test(l.trim()));
    if (ratIdx >= 0) {
      // Append right after last non-empty rationale line inside block
      let lastNonEmpty = blockLines.length - 1;
      while (lastNonEmpty > ratIdx && !blockLines[lastNonEmpty].trim()) lastNonEmpty--;
      blockLines.splice(lastNonEmpty + 1, 0, isMultiLine ? cleanSnippet : `• ${cleanSnippet}`);
      return [...before, ...blockLines, ...after].join('\n');
    }
    let endNonEmpty = blockLines.length - 1;
    while (endNonEmpty > 0 && !blockLines[endNonEmpty].trim()) endNonEmpty--;
    blockLines.splice(endNonEmpty + 1, 0, '', 'Rationale -', cleanSnippet);
    return [...before, ...blockLines, ...after].join('\n');
  }

  // 4) Slot = case passage
  if (slot === 'case') {
    let insertAt = blockLines.length;
    while (insertAt > 1 && !blockLines[insertAt - 1].trim()) insertAt--;
    blockLines.splice(insertAt, 0, '', cleanSnippet);
    return [...before, ...blockLines, ...after].join('\n');
  }

  // 5) Slot = stem (default): place before Type / Image / first (a) / Answer / Rationale
  let insertAt = blockLines.findIndex((l, idx) =>
    idx > 0 && /^(?:Type\s*[-–—:]|\(a\)\s+|Answer\s*[-–—:]|Rationale\s*[-–—:])/i.test(l.trim()),
  );
  if (insertAt < 0) {
    insertAt = blockLines.length;
    while (insertAt > 1 && !blockLines[insertAt - 1].trim()) insertAt--;
  }
  blockLines.splice(insertAt, 0, cleanSnippet, '');
  return [...before, ...blockLines, ...after].join('\n');
}

/**
 * Automatically replace `Image - [IMAGE_001]` or `[IMG: femur.png]` when an uploaded asset's
 * filename stem/basename matches the pending placeholder inside the editor text.
 */
export function autoMatchUploadedAssetsToText(
  rawText: string,
  assets: readonly { filename: string; ref: string }[],
): { text: string; matchedCount: number } {
  let out = rawText;
  let matchedCount = 0;

  for (const asset of assets) {
    const stemNorm = normalizeImageRef(asset.filename.replace(/\.[^.]+$/, ''));
    const fullBase = asset.filename.split(/[\\/]/).pop()?.trim() || asset.filename;
    const replacement = `[IMG: ${asset.ref}]`;

    // Match `Image - [IMAGE_001]` or `Image - IMAGE_001`
    const imgLineRe = /^([ \t]*)Image\s*[-–—:]\s*(\[?([A-Za-z0-9_-]+)\]?)[ \t]*$/gim;
    out = out.replace(imgLineRe, (full, indent, _spec, idToken) => {
      if (normalizeImageRef(idToken) === stemNorm) {
        matchedCount++;
        return `${indent}${replacement}`;
      }
      return full;
    });

    // Match `[IMG_NEEDED: #IMAGE_001 ...]` if named explicitly
    const escBase = fullBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const neededByFile = new RegExp(`\\[IMG:\\s*${escBase}\\s*\\]`, 'gi');
    if (neededByFile.test(out)) {
      out = out.replace(neededByFile, replacement);
      matchedCount++;
    }
  }

  return { text: out, matchedCount };
}

export interface ParsedBatchUrlEntry {
  questionNumber: number;
  url: string;
  rawLine: string;
  explicitNumber: boolean;
}

/**
 * Parse multi-line numbered URL lists pasted by users:
 *   1. https://example.com/a.png
 *   2. https://example.com/b.jpg
 *   4. https://example.com/c.webp
 *   6) https://example.com/d.png
 *   Q10: https://example.com/e.png
 * Unnumbered URL lines are assigned 1, 2, 3... sequentially.
 */
export function parseBatchNumberedUrls(rawInput: string): ParsedBatchUrlEntry[] {
  const lines = String(rawInput || '').replace(/\r\n?/g, '\n').split('\n');
  const out: ParsedBatchUrlEntry[] = [];
  let fallbackSeq = 1;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Pattern 1: `Q10. url`, `Q10: url`, `10. url`, `10) url`, `10 - url`, `[10] url`
    const numbered = trimmed.match(/^(?:Q\s*[.:]?\s*|#)?(\d{1,4})\s*(?:\)|\.|:|[-–—]|\]|\s)+\s*(https?:\/\/\S+|local:\/\/asset_[A-Za-z0-9_-]{2,64})/i);
    if (numbered) {
      const qNum = Number(numbered[1]);
      const url = numbered[2].replace(/[),.;]+$/, '');
      if (Number.isFinite(qNum) && qNum > 0) {
        out.push({ questionNumber: qNum, url, rawLine: trimmed, explicitNumber: true });
        fallbackSeq = qNum + 1;
        continue;
      }
    }

    // Pattern 2: standalone URL (possibly after bullet)
    const bare = trimmed.match(/(https?:\/\/\S+|local:\/\/asset_[A-Za-z0-9_-]{2,64})/i);
    if (bare) {
      const url = bare[1].replace(/[),.;]+$/, '');
      out.push({ questionNumber: fallbackSeq, url, rawLine: trimmed, explicitNumber: false });
      fallbackSeq++;
    }
  }

  return out;
}

/**
 * Attach multiple question-numbered snippets (`[IMG: ...]`) into matching `Q#` blocks cleanly in one pass.
 */
export function applyBatchVisualAttachments(
  rawText: string,
  entries: readonly { questionNumber: number; snippet: string; slot?: VisualTargetSlot }[],
): { text: string; attachedCount: number; missingQuestions: number[] } {
  let out = rawText;
  let attachedCount = 0;
  const missingQuestions: number[] = [];

  for (const entry of entries) {
    const targets = scanEditorVisualTargets(out);
    const match = targets.find(t => t.kind === 'question' && t.label.toUpperCase() === `Q${entry.questionNumber}`);
    if (!match) {
      missingQuestions.push(entry.questionNumber);
      continue;
    }
    const next = insertVisualIntoTarget(out, match.id, entry.slot ?? 'stem', entry.snippet);
    if (next !== out) {
      out = next;
      attachedCount++;
    }
  }

  return { text: out, attachedCount, missingQuestions };
}

/**
 * In-page search highlight + auto-scroll engine.
 *
 * After navigating from Global Search or Settings Search into a screen, card,
 * review question, library folder, or setting row, highlights matched search
 * tokens in crisp yellow <mark class="rj-search-hit">, expands collapsed
 * accordions/details if needed, flashes the target section, and smoothly
 * scrolls dead-center onto the first highlighted word.
 */

const MARK_CLASS = 'rj-search-hit';
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SVG', 'CANVAS', 'MARK', 'CODE', 'PRE']);

let activeCleanup: (() => void) | null = null;
let activeTimer: number | null = null;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractSearchTerms(query: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const part of (query || '').trim().split(/\s+/)) {
    const clean = part.trim();
    const low = clean.toLowerCase();
    if (clean.length >= 1 && !seen.has(low)) {
      seen.add(low);
      terms.push(clean);
      if (terms.length >= 8) break;
    }
  }
  return terms.sort((a, b) => b.length - a.length);
}

/** Remove any temporary <mark class="rj-search-hit"> elements and restore clean TextNodes. */
export function clearDomSearchHighlights(): void {
  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
    return;
  }
  if (typeof document === 'undefined') return;
  document.querySelectorAll(`mark.${MARK_CLASS}`).forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
    parent.normalize();
  });
}

function expandDetailsAncestorsAndDescendants(target: HTMLElement): void {
  let cur: HTMLElement | null = target;
  while (cur) {
    if (cur instanceof HTMLDetailsElement && !cur.open) cur.open = true;
    cur = cur.parentElement;
  }
  target.querySelectorAll('details:not([open])').forEach((d) => {
    (d as HTMLDetailsElement).open = true;
  });
}

function applyMarksInsideContainer(container: HTMLElement, query: string): HTMLElement | null {
  const terms = extractSearchTerms(query);
  if (!terms.length) return null;

  const pattern = new RegExp(`(${terms.map(escapeRegex).join('|')})`, 'gi');
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node.nodeValue || '';
      if (!text.trim()) return NodeFilter.FILTER_REJECT;
      const el = node.parentElement;
      if (!el || SKIP_TAGS.has(el.tagName)) return NodeFilter.FILTER_REJECT;
      if (el.closest('mark, [aria-hidden="true"]')) return NodeFilter.FILTER_REJECT;
      return pattern.test(text) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });

  const nodes: Text[] = [];
  let n: Node | null;
  while ((n = walker.nextNode())) {
    pattern.lastIndex = 0;
    nodes.push(n as Text);
  }

  let firstMark: HTMLElement | null = null;
  const createdMarks: HTMLElement[] = [];

  for (const textNode of nodes) {
    const value = textNode.nodeValue || '';
    pattern.lastIndex = 0;
    let last = 0;
    let match: RegExpExecArray | null;
    const frag = document.createDocumentFragment();
    let changed = false;

    while ((match = pattern.exec(value)) !== null) {
      changed = true;
      if (match.index > last) {
        frag.appendChild(document.createTextNode(value.slice(last, match.index)));
      }
      const mark = document.createElement('mark');
      mark.className = MARK_CLASS;
      mark.textContent = match[0];
      frag.appendChild(mark);
      createdMarks.push(mark);
      if (!firstMark) firstMark = mark;
      last = match.index + match[0].length;
    }

    if (changed) {
      if (last < value.length) {
        frag.appendChild(document.createTextNode(value.slice(last)));
      }
      textNode.parentNode?.replaceChild(frag, textNode);
    }
  }

  activeCleanup = () => {
    for (const mark of createdMarks) {
      const parent = mark.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    }
  };

  return firstMark;
}

export interface ScrollHighlightOptions {
  targetSelector?: string;
  root?: HTMLElement | null;
  query: string;
  expandClosedAccordions?: boolean;
  flashClass?: string;
  durationMs?: number;
}

/**
 * Waits briefly for a lazily mounted destination/sub-section, expands any closed
 * accordions, scrolls directly to the target (and exact highlighted word), and
 * illuminates every matching token in bright yellow.
 */
export function scrollAndHighlightMatches({
  targetSelector,
  root = null,
  query,
  expandClosedAccordions = true,
  flashClass = 'settings-flash',
  durationMs = 6500,
}: ScrollHighlightOptions): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  clearDomSearchHighlights();

  let cancelled = false;
  let attempts = 0;
  let settleTimer: number | null = null;

  const centerTarget = (el: HTMLElement, behavior: ScrollBehavior) => {
    try {
      el.scrollIntoView({ behavior, block: 'center' });
    } catch {
      el.scrollIntoView();
    }
  };

  const run = () => {
    if (cancelled) return;
    const target = targetSelector
      ? (document.querySelector(targetSelector) as HTMLElement | null)
      : root;

    if (!target || target.getBoundingClientRect().height === 0) {
      attempts++;
      if (attempts < 24) {
        window.setTimeout(() => requestAnimationFrame(run), 45);
      }
      return;
    }

    if (expandClosedAccordions) {
      expandDetailsAncestorsAndDescendants(target);
    }

    const firstMark = applyMarksInsideContainer(target, query);
    const scrollTarget = firstMark || target;
    centerTarget(scrollTarget, 'smooth');

    settleTimer = window.setTimeout(() => {
      if (cancelled || !document.body.contains(scrollTarget)) return;
      const rect = scrollTarget.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      if (rect.top < 72 || rect.bottom > vh - 72) {
        centerTarget(scrollTarget, 'smooth');
      }
    }, 240);

    if (flashClass) {
      target.classList.remove(flashClass);
      void target.offsetWidth;
      target.classList.add(flashClass);
      window.setTimeout(() => target.classList.remove(flashClass), 2000);
    }

    if (durationMs > 0) {
      activeTimer = window.setTimeout(() => clearDomSearchHighlights(), durationMs);
    }
  };

  requestAnimationFrame(() => requestAnimationFrame(run));
  return () => {
    cancelled = true;
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    clearDomSearchHighlights();
  };
}

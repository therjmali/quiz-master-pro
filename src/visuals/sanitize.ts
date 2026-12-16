/**
 * Security & sanitization layer for visual MCQs:
 * - External URL validation (rejects javascript:, vbscript:, data:text/html, file:, etc.)
 * - Proven DOM-based SVG validation & sanitization via DOMPurify (no regex-only filtering)
 * - HTML visual sanitization & CSP-hardened sandboxed srcDoc builder (never allow-same-origin)
 */
import DOMPurify, { type DOMPurify as DOMPurifyInstance, type WindowLike } from 'dompurify';

const LOCAL_ASSET_RE = /^local:\/\/(asset_[A-Za-z0-9_-]{2,64})$/;
const SAFE_RASTER_DATA_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const DANGEROUS_SCHEME_RE = /^(?:javascript|vbscript|file|filesystem|blob|data:text\/html|data:image\/svg\+xml)/i;
const SAFE_FRAGMENT_RE = /^#[A-Za-z_][\w:.-]*$/;

let testWindow: WindowLike | null = null;
let cachedPurifier: DOMPurifyInstance | null = null;
let cachedWinRef: unknown = null;

/** Test hook: supply a JSDOM window in Node unit tests so DOMPurify runs against real DOM nodes. */
export function setSanitizerWindowForTests(win: WindowLike | null): void {
  testWindow = win;
  cachedPurifier = null;
  cachedWinRef = null;
}

function getDOMEnv(): { purifier: DOMPurifyInstance; DOMParserCtor: typeof DOMParser } | null {
  const win = (testWindow ?? (typeof window !== 'undefined' ? window : null)) as (WindowLike & { DOMParser?: typeof DOMParser }) | null;
  if (!win || typeof win.DOMParser !== 'function') return null;

  if (!cachedPurifier || cachedWinRef !== win) {
    const factory = DOMPurify as unknown as ((w: WindowLike) => DOMPurifyInstance) & DOMPurifyInstance;
    cachedPurifier = typeof factory === 'function' ? factory(win) : factory;
    cachedWinRef = win;
  }
  if (!cachedPurifier || typeof cachedPurifier.sanitize !== 'function') return null;
  return { purifier: cachedPurifier, DOMParserCtor: win.DOMParser };
}

export function isLocalAssetRef(value: string): boolean {
  return LOCAL_ASSET_RE.test(String(value || '').trim());
}

export function extractAssetIdFromRef(value: string): string | null {
  const m = String(value || '').trim().match(LOCAL_ASSET_RE);
  return m ? m[1] : null;
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed || DANGEROUS_SCHEME_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeImageSource(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  return isLocalAssetRef(s) || isSafeHttpUrl(s) || SAFE_RASTER_DATA_RE.test(s);
}

export function sanitizeExternalUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const cleaned = String(raw || '').replace(/[\u0000-\u001F\u007F]/g, '').replace(/^["'<\s]+|["'>\s]+$/g, '').trim();
  if (!cleaned) return { ok: false, error: 'Please enter an image URL.' };
  if (/^(?:javascript|vbscript|data|file|blob):/i.test(cleaned)) {
    return { ok: false, error: 'Only HTTP(S) image URLs are allowed.' };
  }
  try {
    const u = new URL(cleaned);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      return { ok: false, error: 'Only http:// and https:// URLs are supported.' };
    }
    if (!u.hostname) return { ok: false, error: 'Invalid URL hostname.' };
    return { ok: true, url: u.toString() };
  } catch {
    return { ok: false, error: 'Enter a valid URL starting with https:// or http://' };
  }
}

/**
 * Derive direct-image candidate URLs from common share/wrapper links
 * (Google Images `imgres`, Google Drive, Dropbox, GitHub `blob/`, Wikimedia Commons `File:`, Imgur).
 * Never throws; returns ordered unique candidates starting with highest-confidence direct URL.
 */
export function unwrapImageUrlCandidates(raw: string): { valid: boolean; error?: string; candidates: string[]; original?: string; isShareOrWebpage?: boolean } {
  const checked = sanitizeExternalUrl(raw);
  if (!checked.ok) return { valid: false, error: checked.error, candidates: [] };
  const original = checked.url;
  const out: string[] = [];
  const push = (u?: string | null) => {
    if (u && isSafeHttpUrl(u) && !out.includes(u)) out.push(u);
  };
  let isShareOrWebpage = false;

  try {
    const u = new URL(original);
    const host = u.hostname.toLowerCase();

    // Google Images redirect / imgres?imgurl=...
    if (host.includes('google.') && (u.pathname.includes('/imgres') || u.pathname === '/url')) {
      isShareOrWebpage = true;
      push(u.searchParams.get('imgurl') || u.searchParams.get('url') || u.searchParams.get('q'));
    }

    // share.google / goo.gl / pin.it / t.co / bit.ly short share links
    if (host === 'share.google' || host.endsWith('.share.google') || host === 'images.app.goo.gl' || host === 'pin.it') {
      isShareOrWebpage = true;
    }

    // Google Drive file links -> direct CDN & view links
    if (host === 'drive.google.com') {
      isShareOrWebpage = true;
      const m = u.pathname.match(/\/file\/d\/([^/?#]+)/);
      const id = m?.[1] || u.searchParams.get('id');
      if (id) {
        push(`https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}`);
        push(`https://drive.google.com/uc?export=view&id=${encodeURIComponent(id)}`);
      }
    }

    // Dropbox share links -> raw=1
    if (host.endsWith('dropbox.com')) {
      const next = new URL(original);
      next.searchParams.delete('dl');
      next.searchParams.set('raw', '1');
      push(next.toString());
    }

    // GitHub blob page -> raw.githubusercontent.com
    if (host === 'github.com') {
      const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
      if (m) {
        isShareOrWebpage = true;
        push(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`);
      }
    }

    // Wikimedia Commons page -> Special:FilePath redirect
    if (host.endsWith('wikimedia.org') && /\/wiki\/File:(.+)$/i.test(u.pathname)) {
      isShareOrWebpage = true;
      const fname = u.pathname.replace(/^.*\/wiki\/File:/i, '');
      if (fname) push(`https://commons.wikimedia.org/wiki/Special:FilePath/${fname}`);
    }

    // Imgur single post (not /a/ album or /gallery/) -> i.imgur.com candidates
    if ((host === 'imgur.com' || host === 'm.imgur.com') && !/^\/(?:a|gallery)\//i.test(u.pathname) && !/\.[a-z0-9]{3,4}$/i.test(u.pathname)) {
      isShareOrWebpage = true;
      const id = u.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
      if (id && /^[A-Za-z0-9]{4,16}$/.test(id)) {
        push(`https://i.imgur.com/${id}.jpg`);
        push(`https://i.imgur.com/${id}.png`);
        push(`https://i.imgur.com/${id}.webp`);
      }
    }
  } catch { /* ignore */ }

  push(original);
  return { valid: true, candidates: out, original, isShareOrWebpage };
}

function scrubDangerousCssText(css: string): string {
  return css
    .replace(/@import\b[^;]*(?:;|$)/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/behavior\s*:[^;]*(?:;|$)/gi, '')
    .replace(/-moz-binding\s*:[^;]*(?:;|$)/gi, '')
    .replace(/url\s*\(\s*(['"]?)\s*(?!#)([^'")]+)\1\s*\)/gi, (full, _q, inner) => {
      const target = String(inner || '').trim();
      return SAFE_RASTER_DATA_RE.test(target) ? full : 'none';
    });
}

export interface SvgSanitizeResult {
  ok: boolean;
  svg?: string;
  error?: string;
  removedUnsafe?: boolean;
}

const SVG_FORBID_TAGS = [
  'script', 'foreignobject', 'iframe', 'object', 'embed', 'applet',
  'frame', 'frameset', 'meta', 'link', 'base', 'audio', 'video',
  'form', 'input', 'textarea', 'button', 'select',
];

function isSafeSvgHref(val: string, tagName: string): boolean {
  const s = val.trim();
  if (!s) return false;
  if (SAFE_FRAGMENT_RE.test(s)) return true;
  if (tagName.toLowerCase() === 'image' && SAFE_RASTER_DATA_RE.test(s)) return true;
  return false;
}

/**
 * Validate and sanitize an untrusted SVG string using DOMParser + DOMPurify.
 * Rejects malformed XML or non-SVG content with a descriptive error.
 */
export function sanitizeSvg(raw: string): SvgSanitizeResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { ok: false, error: 'SVG content is empty.' };
  if (!/<svg[\s>]/i.test(trimmed)) return { ok: false, error: 'Missing <svg> root element.' };

  const env = getDOMEnv();
  if (!env) {
    return { ok: false, error: 'SVG sanitizer is unavailable in this environment.' };
  }

  const { purifier, DOMParserCtor } = env;

  // 1. Strict XML parse check to reject malformed SVG files before sanitization
  let xmlDoc: Document;
  try {
    xmlDoc = new DOMParserCtor().parseFromString(trimmed, 'image/svg+xml');
  } catch {
    return { ok: false, error: 'Invalid SVG XML markup.' };
  }
  const parserError = xmlDoc.querySelector('parsererror');
  if (parserError || !xmlDoc.documentElement || xmlDoc.documentElement.localName.toLowerCase() !== 'svg') {
    return { ok: false, error: 'Malformed SVG file: XML syntax error or missing <svg> root.' };
  }

  let removedUnsafe = false;

  const elementHook = (node: Element) => {
    const tag = (node.tagName || '').toLowerCase();
    if (tag === 'style' && node.textContent) {
      const cleanedCss = scrubDangerousCssText(node.textContent);
      if (cleanedCss !== node.textContent) {
        removedUnsafe = true;
        node.textContent = cleanedCss;
      }
    }
  };

  const attrHook = (node: Element, data: { attrName: string; attrValue: string; keepAttr: boolean }) => {
    const name = data.attrName.toLowerCase();
    const val = String(data.attrValue || '').trim();
    if (name.startsWith('on')) {
      data.keepAttr = false;
      removedUnsafe = true;
      return;
    }
    if (name === 'href' || name === 'xlink:href' || name === 'src') {
      if (!isSafeSvgHref(val, node.tagName || '')) {
        data.keepAttr = false;
        removedUnsafe = true;
      }
      return;
    }
    if (name === 'style') {
      const cleaned = scrubDangerousCssText(val);
      if (cleaned !== val) {
        removedUnsafe = true;
        data.attrValue = cleaned;
      }
    }
    if (DANGEROUS_SCHEME_RE.test(val) || /url\s*\(\s*['"]?\s*(?:https?:|javascript:|data:text)/i.test(val)) {
      data.keepAttr = false;
      removedUnsafe = true;
    }
  };

  purifier.addHook('afterSanitizeElements', elementHook);
  purifier.addHook('uponSanitizeAttribute', attrHook);
  let cleaned = '';
  try {
    cleaned = purifier.sanitize(trimmed, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: SVG_FORBID_TAGS,
      FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'onmouseenter', 'onanimationstart'],
      ADD_ATTR: ['viewBox', 'preserveAspectRatio', 'xmlns', 'xmlns:xlink'],
      ALLOW_UNKNOWN_PROTOCOLS: false,
    });
  } finally {
    purifier.removeHook('afterSanitizeElements', elementHook);
    purifier.removeHook('uponSanitizeAttribute', attrHook);
  }

  if (purifier.removed && purifier.removed.length > 0) {
    removedUnsafe = true;
  }

  if (!cleaned || !/<svg[\s>]/i.test(cleaned)) {
    return { ok: false, error: 'SVG contained only unsafe or unsupported elements.' };
  }

  // Normalize root SVG attributes for responsive rendering while preserving viewBox & aspect ratio
  try {
    const doc = new DOMParserCtor().parseFromString(cleaned, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.localName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
      return { ok: false, error: 'Sanitized SVG could not be parsed.' };
    }
    const vb = root.getAttribute('viewBox');
    const wAttr = root.getAttribute('width');
    const hAttr = root.getAttribute('height');
    if (!vb && wAttr && hAttr) {
      const w = parseFloat(wAttr);
      const h = parseFloat(hAttr);
      if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        root.setAttribute('viewBox', `0 0 ${w} ${h}`);
      }
    }
    if (!root.getAttribute('xmlns')) {
      root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!root.getAttribute('preserveAspectRatio')) {
      root.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }
    cleaned = root.outerHTML;
  } catch {
    return { ok: false, error: 'Failed to finalize sanitized SVG.' };
  }

  return { ok: true, svg: cleaned, removedUnsafe };
}

export interface HtmlSanitizeResult {
  ok: boolean;
  html?: string;
  error?: string;
  hasScripts: boolean;
  strippedDangerous: boolean;
}

const HTML_FORBID_TAGS = ['iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'meta', 'link'];

/**
 * Sanitize untrusted HTML visual snippets before putting them into an isolated sandboxed iframe.
 * By default strips all scripts and event handlers (`allowScripts: false`).
 * Even when `allowScripts: true` is opted in for interactive diagrams, dangerous external refs and DOM leaks are stripped
 * and the iframe NEVER gets `allow-same-origin`.
 */
export function sanitizeHtmlVisual(raw: string, opts?: { allowScripts?: boolean }): HtmlSanitizeResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { ok: false, error: 'HTML visual content is empty.', hasScripts: false, strippedDangerous: false };

  const env = getDOMEnv();
  if (!env) {
    return { ok: false, error: 'HTML sanitizer is unavailable in this environment.', hasScripts: false, strippedDangerous: false };
  }
  const { purifier } = env;
  const allowScripts = Boolean(opts?.allowScripts);
  const hadScriptOrHandler = /<script[\s>]/i.test(trimmed) || /\son[a-z]+\s*=/i.test(trimmed) || /javascript:/i.test(trimmed);

  let strippedDangerous = false;
  const forbidTags = allowScripts ? HTML_FORBID_TAGS : [...HTML_FORBID_TAGS, 'script', 'noscript'];

  const elHook = (node: Element) => {
    const tag = (node.tagName || '').toLowerCase();
    if (tag === 'style' && node.textContent) {
      const next = scrubDangerousCssText(node.textContent);
      if (next !== node.textContent) {
        strippedDangerous = true;
        node.textContent = next;
      }
    }
    if (tag === 'script') {
      const src = node.getAttribute('src');
      if (src) {
        strippedDangerous = true;
        node.remove();
      }
    }
  };

  const attrHook = (_node: Element, data: { attrName: string; attrValue: string; keepAttr: boolean }) => {
    const name = data.attrName.toLowerCase();
    const val = String(data.attrValue || '').trim();
    if (name.startsWith('on')) {
      data.keepAttr = false;
      strippedDangerous = true;
      return;
    }
    if (name === 'href' || name === 'src' || name === 'action' || name === 'formaction') {
      const ok = isLocalAssetRef(val) || SAFE_RASTER_DATA_RE.test(val) || SAFE_FRAGMENT_RE.test(val) || (name === 'href' && isSafeHttpUrl(val));
      if (!ok) {
        data.keepAttr = false;
        strippedDangerous = true;
      }
      return;
    }
    if (name === 'style') {
      const cleaned = scrubDangerousCssText(val);
      if (cleaned !== val) {
        strippedDangerous = true;
        data.attrValue = cleaned;
      }
    }
  };

  purifier.addHook('afterSanitizeElements', elHook);
  purifier.addHook('uponSanitizeAttribute', attrHook);
  let html = '';
  try {
    html = purifier.sanitize(trimmed, {
      USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
      FORCE_BODY: true,
      ADD_TAGS: allowScripts ? ['style', 'script'] : ['style'],
      FORBID_TAGS: forbidTags,
      ALLOW_UNKNOWN_PROTOCOLS: false,
      ALLOWED_URI_REGEXP: /^(?:https?:|local:\/\/|data:image\/(?:png|jpeg|jpg|webp|gif);base64,|#)/i,
    });
  } finally {
    purifier.removeHook('afterSanitizeElements', elHook);
    purifier.removeHook('uponSanitizeAttribute', attrHook);
  }

  if (purifier.removed && purifier.removed.length > 0) strippedDangerous = true;
  if (!html.trim()) {
    return { ok: false, error: 'HTML visual contained no safe renderable markup.', hasScripts: hadScriptOrHandler, strippedDangerous };
  }
  return { ok: true, html: html.trim(), hasScripts: hadScriptOrHandler, strippedDangerous };
}

export interface SandboxedHtmlSpec {
  srcDoc: string;
  sandbox: string;
  csp: string;
}

/**
 * Wrap already-sanitized HTML in an isolated HTML document with strict CSP.
 * - Static visuals run script-free (`sandbox=""`, `script-src 'none'`).
 * - Interactive visuals run with `sandbox="allow-scripts"` ONLY (never `allow-same-origin`).
 */
export function buildSandboxedSrcDoc(
  cleanHtml: string,
  opts: { theme: 'light' | 'dark'; interactive?: boolean; channelId?: string },
): SandboxedHtmlSpec {
  const interactive = Boolean(opts.interactive);
  const csp = interactive
    ? "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none';"
    : "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; script-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none';";

  const sandbox = interactive ? 'allow-scripts' : '';
  const channelId = JSON.stringify(String(opts.channelId || ''));
  const isDark = opts.theme === 'dark';

  const baseCss = `
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      color: ${isDark ? '#e2e8f0' : '#0f172a'};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      overflow-x: auto;
    }
    .rj-visual-root {
      width: 100%;
      padding: 4px;
    }
    img, svg { max-width: 100%; height: auto; }
    table { max-width: 100%; border-collapse: collapse; }
  `;

  const heightScript = interactive
    ? `<script>(function(){
        var id=${channelId};
        function send(){
          var h=Math.max(document.documentElement.scrollHeight||0, document.body.scrollHeight||0);
          window.parent.postMessage({type:'rj-visual-height',id:id,height:Math.min(640,Math.max(80,h))},'*');
        }
        window.addEventListener('load',send);
        if(typeof ResizeObserver!=='undefined'){new ResizeObserver(send).observe(document.body);}
        setTimeout(send,40);setTimeout(send,220);
      })();</script>`
    : '';

  const srcDoc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>${baseCss}</style>
</head>
<body>
<div class="rj-visual-root">${cleanHtml}</div>
${heightScript}
</body>
</html>`;

  return { srcDoc, sandbox, csp };
}

/**
 * Estimate a safe initial height (px) for script-free static HTML visuals using detached DOMParser
 * (never mounts untrusted HTML in the main DOM). Clamped to [96, 440].
 */
export function estimateHtmlVisualHeight(cleanHtml: string): number {
  const env = getDOMEnv();
  if (!env) {
    const lineCount = Math.max(2, cleanHtml.split(/<\/(?:p|div|tr|li|h[1-6])>|<br\s*\/?>|\n/i).length);
    return Math.min(440, Math.max(110, 44 + lineCount * 28));
  }
  try {
    const doc = new env.DOMParserCtor().parseFromString(cleanHtml, 'text/html');
    const body = doc.body;
    const blockCount = body.querySelectorAll('p, tr, li, h1, h2, h3, h4, h5, h6, pre, blockquote').length;
    const imgs = body.querySelectorAll('img, svg').length;
    const textLen = (body.textContent || '').trim().length;
    const textLines = Math.ceil(textLen / 46);
    let est = 56 + Math.max(blockCount * 26, textLines * 22) + imgs * 140;
    const styledEls = body.querySelectorAll('[style*="height"], svg[height], svg[viewBox]');
    styledEls.forEach(el => {
      const vb = el.getAttribute('viewBox');
      if (vb) {
        const parts = vb.trim().split(/[\s,]+/).map(Number);
        if (parts.length === 4 && Number.isFinite(parts[3]) && parts[3] > 0) {
          est = Math.max(est, Math.min(360, parts[3] + 48));
        }
      }
      const style = el.getAttribute('style') || '';
      const mh = style.match(/(?:min-)?height\s*:\s*(\d{2,3})px/i);
      if (mh) est = Math.max(est, Number(mh[1]) + 40);
    });
    return Math.min(440, Math.max(96, Math.round(est)));
  } catch {
    return 180;
  }
}

import { Capacitor, registerPlugin } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { dataUrlToBlob } from '../visuals/imageProcessor';

interface QmClipboardPluginType {
  readClipboardRich(): Promise<{
    kind?: 'image' | 'html' | 'text' | 'empty';
    dataUrl?: string;
    mimeType?: string;
    html?: string;
    text?: string;
  }>;
  resolveImageUrl(options: { url: string; includeDataUrl?: boolean }): Promise<{
    ok: boolean;
    resolvedUrl?: string;
    contentType?: string;
    unwrapped?: boolean;
    dataUrl?: string;
    error?: string;
  }>;
}

const QmNativeClip = registerPlugin<QmClipboardPluginType>('QmNative');

export async function resolveImageUrlNatively(url: string, includeDataUrl = true) {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await QmNativeClip.resolveImageUrl({ url, includeDataUrl });
  } catch {
    return null;
  }
}

interface NativeClipboardBridge {
  readClipboard?: () => string;
  writeClipboard?: (text: string) => boolean;
}

const getNativeBridge = (): NativeClipboardBridge | undefined => {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { QmNative?: NativeClipboardBridge; RJNative?: NativeClipboardBridge };
  return w.QmNative || w.RJNative;
};

/**
 * Reads plain text from the system clipboard.
 * On Capacitor native apps (Android/iOS), uses native bridge or `@capacitor/clipboard`
 * which bypasses WebView clipboard permission restrictions that cause "Clipboard blocked" errors.
 * On Web / PWA, uses standard `navigator.clipboard.readText()`.
 */
export async function readClipboardText(): Promise<string> {
  const native = Capacitor.isNativePlatform();

  // 1. Android JavascriptInterface bridge (direct ClipboardManager, no WebView permission involved).
  //    An empty string may just mean "timed out", so it is not final: the next method gets a try.
  const bridge = getNativeBridge();
  if (bridge?.readClipboard) {
    try {
      const val = bridge.readClipboard();
      if (typeof val === 'string' && val !== '') return val;
    } catch (e) {
      console.warn('NativeBridge readClipboard error:', e);
    }
  }

  // 2. @capacitor/clipboard (native plugin; also falls back to the web API inside the plugin on web)
  if (native || Capacitor.isPluginAvailable('Clipboard')) {
    try {
      const res = await Clipboard.read();
      // an image on the clipboard comes back as a data: URL; only plain text can be pasted into the box
      if (res && typeof res.value === 'string' && !String(res.type || '').startsWith('image')) return res.value;
      return '';
    } catch (e) {
      console.warn('Native Clipboard.read error:', e);
      if (native) return '';
    }
  }

  // 3. Web / PWA: navigator.clipboard (needs a user gesture and permission; may throw)
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      return await navigator.clipboard.readText();
    } catch (e) {
      if (native || bridge?.readClipboard) return '';
      throw e;
    }
  }

  return '';
}

/**
 * Writes plain text to the system clipboard across native Capacitor and Web.
 */
export async function writeClipboardText(text: string): Promise<void> {
  const bridge = getNativeBridge();
  if (bridge?.writeClipboard) {
    try {
      if (bridge.writeClipboard(text)) return;
    } catch (e) {
      console.warn('NativeBridge writeClipboard error:', e);
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await Clipboard.write({ string: text });
      return;
    } catch (e) {
      console.warn('Native Clipboard.write error, falling back to navigator.clipboard:', e);
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  // Fallback for older browsers
  if (typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand('copy');
      document.body.removeChild(ta);
      return;
    } catch {
      document.body.removeChild(ta);
    }
  }

  throw new Error('Clipboard write unavailable');
}

export type RichClipboardResult =
  | { kind: 'image'; blob: Blob; filename: string }
  | { kind: 'html'; html: string; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'empty' };

/**
 * Rich clipboard reader supporting screenshots/images across Capacitor native + Web Clipboard API,
 * plus HTML snippets and plain text fallback.
 */
export async function readClipboardRich(): Promise<RichClipboardResult> {
  const native = Capacitor.isNativePlatform();

  // 0) Native Android ContentResolver bridge: handles image content:// URIs from Android/MIUI screenshots
  if (native) {
    try {
      const nres = await QmNativeClip.readClipboardRich();
      if (nres?.kind === 'image' && nres.dataUrl) {
        const parsed = dataUrlToBlob(nres.dataUrl);
        if (parsed) {
          const ext = (nres.mimeType || 'image/png').split('/')[1]?.split('+')[0] || 'png';
          return { kind: 'image', blob: parsed.blob, filename: `clipboard-${Date.now()}.${ext}` };
        }
      }
      if (nres?.kind === 'html' && nres.html) {
        return { kind: 'html', html: nres.html, text: nres.text || '' };
      }
      if (nres?.kind === 'text' && nres.text) {
        return { kind: 'text', text: nres.text };
      }
    } catch {
      // fall through to Capacitor / Web Clipboard API
    }
  }

  // 1) Capacitor Clipboard (can return base64 data: URLs when image was copied)
  if (native || Capacitor.isPluginAvailable('Clipboard')) {
    try {
      const res = await Clipboard.read();
      const val = typeof res?.value === 'string' ? res.value : '';
      const type = String(res?.type || '');
      if (val && (type.startsWith('image') || val.startsWith('data:image/'))) {
        const parsed = dataUrlToBlob(val.startsWith('data:') ? val : `data:${type || 'image/png'};base64,${val}`);
        if (parsed) {
          return { kind: 'image', blob: parsed.blob, filename: 'clipboard-image.png' };
        }
      }
      if (val) return { kind: 'text', text: val };
    } catch {
      // fall through to Web Clipboard API / native bridge
    }
  }

  // 2) Web Clipboard API read() supporting image blobs & HTML snippets
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function') {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find(t => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split('/')[1]?.split(';')[0] || 'png';
          return { kind: 'image', blob, filename: `clipboard.${ext}` };
        }
      }
      let html = '';
      let text = '';
      for (const item of items) {
        if (!html && item.types.includes('text/html')) {
          html = await (await item.getType('text/html')).text();
        }
        if (!text && item.types.includes('text/plain')) {
          text = await (await item.getType('text/plain')).text();
        }
      }
      if (html && /<(?:img|svg|div|table|p)\b/i.test(html)) {
        return { kind: 'html', html, text };
      }
      if (text) return { kind: 'text', text };
    } catch {
      // fallback to plain readClipboardText below
    }
  }

  // 3) Plain text fallback (Android bridge / readText)
  const plain = await readClipboardText();
  if (plain) return { kind: 'text', text: plain };
  return { kind: 'empty' };
}

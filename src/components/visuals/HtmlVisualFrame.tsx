import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Maximize2 } from 'lucide-react';
import { buildSandboxedSrcDoc, estimateHtmlVisualHeight, sanitizeHtmlVisual } from '../../visuals/sanitize';
import { AssetStorageService } from '../../storage/AssetStorageService';
import Overlay from '../ui/Overlay';
import { X } from 'lucide-react';

interface HtmlVisualFrameProps {
  html: string;
  interactive?: boolean;
  maxHeight?: number;
  compact?: boolean;
  className?: string;
}

function useIsDarkTheme(): boolean {
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const obs = new MutationObserver(() => {
      setDark(document.documentElement.classList.contains('dark'));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

export default function HtmlVisualFrame({
  html,
  interactive = false,
  maxHeight = 420,
  compact = false,
  className = '',
}: HtmlVisualFrameProps) {
  const dark = useIsDarkTheme();
  const channelId = useId();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [resolvedHtml, setResolvedHtml] = useState<string>(html);
  const [frameHeight, setFrameHeight] = useState<number>(() =>
    Math.min(maxHeight, compact ? 150 : estimateHtmlVisualHeight(html)),
  );
  const [expanded, setExpanded] = useState(false);

  const sanitized = useMemo(
    () => sanitizeHtmlVisual(html, { allowScripts: interactive }),
    [html, interactive],
  );

  // Resolve local://asset_* images referenced inside HTML into in-memory data URIs for the null-origin iframe
  useEffect(() => {
    if (!sanitized.ok || !sanitized.html) return;
    let active = true;
    const clean = sanitized.html;
    const matches = [...new Set(clean.match(/local:\/\/asset_[A-Za-z0-9_-]{2,64}/g) || [])];
    if (matches.length === 0) {
      setResolvedHtml(clean);
      return;
    }
    Promise.all(
      matches.map(async (ref) => [ref, await AssetStorageService.resolveForSandboxedHtml(ref)] as const),
    ).then((pairs) => {
      if (!active) return;
      let out = clean;
      for (const [ref, dataUri] of pairs) {
        if (dataUri) out = out.split(ref).join(dataUri);
      }
      setResolvedHtml(out);
    });
    return () => { active = false; };
  }, [sanitized]);

  const spec = useMemo(() => {
    if (!sanitized.ok) return null;
    return buildSandboxedSrcDoc(resolvedHtml, {
      theme: dark ? 'dark' : 'light',
      interactive: interactive && sanitized.hasScripts,
      channelId,
    });
  }, [resolvedHtml, dark, interactive, sanitized.ok, sanitized.hasScripts, channelId]);

  useEffect(() => {
    if (!interactive) return;
    const onMsg = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const data = e.data as { type?: string; channelId?: string; height?: number } | null;
      if (!data || data.type !== 'qmp-visual-height' || data.channelId !== channelId) return;
      const h = Number(data.height);
      if (Number.isFinite(h)) setFrameHeight(Math.max(80, Math.min(maxHeight, h + 10)));
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [interactive, channelId, maxHeight]);

  if (!sanitized.ok || !spec) {
    return (
      <div
        data-testid="html-visual-invalid"
        className={`flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/[0.08] px-3 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>{sanitized.error || 'Unsafe or invalid HTML visual snippet'}</span>
      </div>
    );
  }

  return (
    <div
      data-testid="html-visual-frame"
      className={`relative w-full overflow-hidden rounded-xl border border-border/50 bg-card/80 shadow-sm ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <iframe
        ref={iframeRef}
        title="Visual MCQ Diagram"
        sandbox={spec.sandbox}
        srcDoc={spec.srcDoc}
        referrerPolicy="no-referrer"
        className="block w-full border-0 bg-transparent"
        style={{ height: `${frameHeight}px`, maxHeight: `${maxHeight}px` }}
      />
      <button
        type="button"
        aria-label="Expand HTML visual"
        onClick={(e) => {
          e.stopPropagation();
          setExpanded(true);
        }}
        className="absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75"
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </button>

      <Overlay open={expanded} onClose={() => setExpanded(false)} kind="full" layer="panel" label="HTML Diagram" hideClose className="bg-background">
        <div className="flex h-full min-h-0 flex-col bg-background">
          <div className="flex shrink-0 items-center justify-between border-b border-border/40 px-4 py-3 pt-[max(0.75rem,var(--qmp-inset-top,0px))]">
            <span className="text-xs font-black uppercase tracking-wider text-foreground/70">Visual Diagram</span>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="grid h-9 w-9 place-items-center rounded-full bg-foreground/10 text-foreground"
              aria-label="Close diagram"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 p-4">
            <iframe
              title="Expanded Visual MCQ Diagram"
              sandbox={spec.sandbox}
              srcDoc={spec.srcDoc}
              referrerPolicy="no-referrer"
              className="h-full w-full rounded-xl border border-border/40 bg-transparent"
            />
          </div>
        </div>
      </Overlay>
    </div>
  );
}

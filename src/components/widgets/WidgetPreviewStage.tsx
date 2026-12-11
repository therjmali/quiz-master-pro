import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { WidgetCustomizationConfig, WidgetThemeMeta } from '../../utils/widgetConfig';
import {
  DEFAULT_WIDGET_SIZE_ID,
  WIDGET_SIZE_OPTIONS,
  type WidgetKind,
  type WidgetSizeOption,
} from '../../utils/widgetLayoutModel';
import { statsToPreviewData } from '../../utils/widgetPreviewData';
import { buildWidgetPayload, renderNativeWidgetPreview, type WidgetStats } from '../../platform/widgetSync';
import WidgetHtmlPreview from './WidgetHtmlPreview';

interface Props {
  kind: WidgetKind;
  config: WidgetCustomizationConfig;
  theme: WidgetThemeMeta;
  /** the very payload the home-screen widgets get (data + live settings) */
  stats: WidgetStats;
  bgImage?: string;
  /** size of the widget already placed on the home screen, when there is one */
  placed?: { widthDp: number; heightDp: number } | null;
  /** true inside the Android app: the real widget is drawn by the phone */
  nativeAvailable: boolean;
}

type NativeState =
  | { status: 'idle' }
  | { status: 'loading'; kind: WidgetKind }
  | { status: 'ok'; kind: WidgetKind; png: string; widthDp: number; heightDp: number }
  | { status: 'error'; kind: WidgetKind; error: string };

const PLACED_ID = 'placed';

/**
 * The live preview. On the phone it shows the real widget, drawn by the same Android code the launcher uses
 * (so corners, sizes, fonts and what fits are identical); in a browser it shows an HTML replica laid out
 * with the same numbers. The size chips let you see how it looks when resized on the home screen.
 */
export default function WidgetPreviewStage({ kind, config, theme, stats, bgImage, placed, nativeAvailable }: Props) {
  const [chosen, setChosen] = useState<Partial<Record<WidgetKind, string>>>({});
  const [native, setNative] = useState<NativeState>({ status: 'idle' });
  const [retry, setRetry] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameW, setFrameW] = useState(320);

  const options: WidgetSizeOption[] = useMemo(() => {
    const base = WIDGET_SIZE_OPTIONS[kind];
    return placed
      ? [{ id: PLACED_ID, label: 'My widget', widthDp: placed.widthDp, heightDp: placed.heightDp }, ...base]
      : base;
  }, [kind, placed]);

  const sizeId = chosen[kind] && options.some(o => o.id === chosen[kind])
    ? (chosen[kind] as string)
    : placed ? PLACED_ID : DEFAULT_WIDGET_SIZE_ID[kind];
  const size = options.find(o => o.id === sizeId) || options[0];

  const data = useMemo(() => statsToPreviewData(stats, config, theme.light), [stats, config, theme.light]);

  // draw the real widget on the phone (debounced; stale answers are dropped)
  const payloadKey = useMemo(() => buildWidgetPayload(stats, 0), [stats]);
  const statsRef = useRef(stats);
  statsRef.current = stats;
  useEffect(() => {
    if (!nativeAvailable) return;
    let cancelled = false;
    setNative(prev => (prev.status === 'ok' && prev.kind === kind ? prev : { status: 'loading', kind }));
    const timer = window.setTimeout(async () => {
      const res = await renderNativeWidgetPreview(kind, statsRef.current, sizeId === PLACED_ID ? { widthDp: 0, heightDp: 0 } : { widthDp: size.widthDp, heightDp: size.heightDp });
      if (cancelled) return;
      if (res.ok && res.png) {
        setNative({ status: 'ok', kind, png: res.png, widthDp: res.widthDp ?? size.widthDp, heightDp: res.heightDp ?? size.heightDp });
      } else {
        setNative({ status: 'error', kind, error: res.error || 'Unknown error' });
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeAvailable, kind, payloadKey, sizeId, size.widthDp, size.heightDp, retry]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => setFrameW(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const showNative = nativeAvailable && native.status === 'ok' && native.kind === kind;
  const widthDp = showNative ? native.widthDp : size.widthDp;
  const heightDp = showNative ? native.heightDp : size.heightDp;
  const innerW = Math.max(120, frameW - 28);
  const scale = Math.min(1, innerW / widthDp);
  const boxW = Math.round(widthDp * scale);
  const boxH = Math.round(heightDp * scale);

  const source: 'native' | 'drawing' | 'fallback' | 'web' = !nativeAvailable
    ? 'web'
    : showNative ? 'native' : native.status === 'error' ? 'fallback' : 'drawing';
  const chip = {
    native: { text: 'Exact · drawn on this phone', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
    drawing: { text: 'Drawing on your phone…', cls: 'bg-muted/40 text-muted-foreground border-border/30' },
    fallback: { text: 'Fallback preview', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30' },
    web: { text: 'Web preview · exact on your phone', cls: 'bg-muted/40 text-muted-foreground border-border/30' },
  }[source];

  return (
    <div data-testid="widget-stage" data-kind={kind} data-source={source} data-size={sizeId} data-w={widthDp} data-h={heightDp} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span data-testid="stage-source" className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${chip.cls}`}>
          {source === 'drawing' && <Loader2 className="h-3 w-3 animate-spin" />}
          {chip.text}
        </span>
        <div role="radiogroup" aria-label="Preview size" className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-muted/30 p-1">
          {options.map(o => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={o.id === sizeId}
              data-testid={`stage-size-${o.id}`}
              onClick={() => setChosen(prev => ({ ...prev, [kind]: o.id }))}
              style={{ minHeight: 0, minWidth: 0 }}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold transition-all ${
                o.id === sizeId ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={frameRef}
        data-testid="stage-frame"
        className="rounded-2xl border border-border/20 p-3.5"
        style={{ background: 'linear-gradient(135deg, #6b7fb8 0%, #b58bb0 48%, #eeb48a 100%)' }}
      >
        <div data-testid="stage-box" className="mx-auto" style={{ width: boxW, height: boxH }}>
          {showNative ? (
            <img data-testid="stage-native-image" src={native.png} alt={`${kind} widget preview`} draggable={false} style={{ display: 'block', width: boxW, height: boxH }} />
          ) : (
            <div style={{ width: widthDp, height: heightDp, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              <WidgetHtmlPreview kind={kind} widthDp={widthDp} heightDp={heightDp} config={config} theme={theme} data={data} bgImage={bgImage} />
            </div>
          )}
        </div>
      </div>

      <p data-testid="stage-caption" className="text-center text-[10px] font-medium text-muted-foreground">
        {Math.round(widthDp)} × {Math.round(heightDp)} dp{sizeId === PLACED_ID ? ' · your widget on the home screen' : ` · ${size.label} cells on a typical phone`}
      </p>

      {nativeAvailable && native.status === 'error' && (
        <div role="alert" data-testid="stage-native-error" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[10.5px] font-medium text-amber-800 dark:text-amber-300">
          <p className="font-bold">The phone could not draw this widget.</p>
          <p className="mt-0.5 break-words">{native.error}</p>
          <button type="button" onClick={() => setRetry(n => n + 1)} style={{ minHeight: 0, minWidth: 0 }} className="mt-1.5 rounded-lg bg-amber-500/20 px-2.5 py-1 text-[10px] font-bold">Try again</button>
        </div>
      )}
    </div>
  );
}

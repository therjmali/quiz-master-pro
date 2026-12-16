import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { ImageOff, Loader2, RefreshCw } from 'lucide-react';
import { AssetStorageService } from '../../storage/AssetStorageService';
import { isLocalAssetRef, isSafeHttpUrl, isSafeImageSource } from '../../visuals/sanitize';

const QmNativeAssetUrl = registerPlugin<{
  resolveImageUrl(options: { url: string; includeDataUrl?: boolean }): Promise<{ ok: boolean; resolvedUrl?: string; dataUrl?: string }>;
}>('QmNative');

/** Tracks decoded URLs & aspect ratios across question switches / paper scrolling to avoid shimmer/layout shift. */
const decodedUrlCache = new Set<string>();
const aspectRatioCache = new Map<string, number>();

interface AssetImageProps {
  src: string;
  alt?: string;
  maxHeight?: number | string;
  className?: string;
  compact?: boolean;
  /** Called once a resolved display URL (Object URL or external URL) is ready for lightbox */
  onResolvedUrl?: (url: string | null) => void;
}

function AssetImageInner({
  src,
  alt = 'Question visual',
  maxHeight = 300,
  className = '',
  compact = false,
  onResolvedUrl,
}: AssetImageProps) {
  const getInitialUrl = (s: string): string | null => {
    if (!s || !isSafeImageSource(s)) return null;
    if (isLocalAssetRef(s)) return AssetStorageService.getCachedUrlSync(s);
    return s;
  };

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => getInitialUrl(src));
  const [loading, setLoading] = useState<boolean>(() => {
    const init = getInitialUrl(src);
    return !(init && decodedUrlCache.has(init));
  });
  const [failed, setFailed] = useState<boolean>(false);
  const [retrySeq, setRetrySeq] = useState(0);
  const [referrerMode, setReferrerMode] = useState<'no-referrer' | 'default'>('no-referrer');

  // Keep latest callback in a ref so parent re-renders (e.g. 1s quiz timer) NEVER tear down Object URLs!
  const onResolvedRef = useRef(onResolvedUrl);
  onResolvedRef.current = onResolvedUrl;
  const imgRef = useRef<HTMLImageElement>(null);
  const recoveredRef = useRef(false);

  // Auto-recover live if missing/synced local:// asset finishes downloading into mcq_assets_db
  useEffect(() => {
    if (!isLocalAssetRef(src)) return;
    if (resolvedUrl && !failed) return;
    return AssetStorageService.subscribe(() => {
      void AssetStorageService.getAsset(src).then((hit) => {
        if (hit) {
          recoveredRef.current = false;
          setRetrySeq((s) => s + 1);
        }
      });
    });
  }, [src, resolvedUrl, failed]);

  useEffect(() => {
    let active = true;
    let acquired = false;
    recoveredRef.current = false;
    setReferrerMode('no-referrer');
    setFailed(false);

    if (!src || !isSafeImageSource(src)) {
      setResolvedUrl(null);
      onResolvedRef.current?.(null);
      setFailed(true);
      setLoading(false);
      return;
    }

    if (!isLocalAssetRef(src)) {
      setResolvedUrl(src);
      setLoading(!decodedUrlCache.has(src));
      onResolvedRef.current?.(src);
      return;
    }

    const syncUrl = AssetStorageService.getCachedUrlSync(src);
    if (syncUrl) {
      setResolvedUrl(syncUrl);
      if (decodedUrlCache.has(syncUrl)) setLoading(false);
      onResolvedRef.current?.(syncUrl);
    }

    AssetStorageService.acquireUrl(src)
      .then((res) => {
        if (!active) {
          if (res.ok) AssetStorageService.releaseUrl(src);
          return;
        }
        if (res.ok) {
          acquired = true;
          setResolvedUrl((prev) => {
            if (prev === res.url && decodedUrlCache.has(res.url)) {
              setLoading(false);
            } else if (!decodedUrlCache.has(res.url)) {
              setLoading(true);
            }
            return res.url;
          });
          onResolvedRef.current?.(res.url);
        } else {
          setResolvedUrl(null);
          onResolvedRef.current?.(null);
          setFailed(true);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!active) return;
        setResolvedUrl(null);
        onResolvedRef.current?.(null);
        setFailed(true);
        setLoading(false);
      });

    return () => {
      active = false;
      if (acquired) AssetStorageService.releaseUrl(src);
    };
  }, [src, retrySeq]);

  // Immediately clear loading spinner if the browser already holds the decoded image in cache
  useLayoutEffect(() => {
    const el = imgRef.current;
    if (resolvedUrl && el && el.complete && el.naturalWidth > 0) {
      decodedUrlCache.add(resolvedUrl);
      if (el.naturalHeight > 0 && aspectRatioCache.size < 250) {
        aspectRatioCache.set(src, el.naturalWidth / el.naturalHeight);
      }
      setLoading(false);
    }
  }, [resolvedUrl, src]);

  const maxH = typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight;
  const knownRatio = aspectRatioCache.get(src);

  if (failed || (!loading && !resolvedUrl)) {
    return (
      <div
        data-testid="image-unavailable"
        className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/[0.06] px-3 text-center text-foreground/65 ${compact ? 'py-3' : 'py-6'} ${className}`}
        style={{ minHeight: compact ? '68px' : '110px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <ImageOff className="h-5 w-5 text-amber-500/80" />
        <span className="text-[11px] font-bold">Image Unavailable</span>
        <span className="max-w-full truncate text-[10px] text-foreground/45">{alt || src}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            recoveredRef.current = false;
            setRetrySeq((s) => s + 1);
          }}
          className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-border/50 bg-background/80 px-2.5 py-0.5 text-[10px] font-bold text-foreground/75 hover:bg-background"
          style={{ minHeight: 0, minWidth: 0 }}
        >
          <RefreshCw className="h-2.5 w-2.5" /> Retry
        </button>
      </div>
    );
  }

  return (
    <div
      className={`relative flex w-full items-center justify-center ${className}`}
      style={{
        minHeight: compact ? '64px' : '96px',
        touchAction: 'pan-y pinch-zoom',
      }}
    >
      {loading && (
        <div
          className="flex w-full items-center justify-center rounded-xl border border-border/25 bg-foreground/[0.03] animate-pulse"
          style={{
            height: knownRatio ? undefined : compact ? '84px' : '148px',
            aspectRatio: knownRatio ? String(knownRatio) : undefined,
            maxHeight: maxH,
          }}
        >
          <Loader2 className="h-5 w-5 animate-spin text-foreground/30" />
        </div>
      )}
      {resolvedUrl && (
        <img
          ref={imgRef}
          src={resolvedUrl}
          alt={alt}
          referrerPolicy={referrerMode === 'no-referrer' ? 'no-referrer' : undefined}
          decoding="async"
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (resolvedUrl) decodedUrlCache.add(resolvedUrl);
            if (img.naturalWidth > 0 && img.naturalHeight > 0 && aspectRatioCache.size < 250) {
              aspectRatioCache.set(src, img.naturalWidth / img.naturalHeight);
            }
            setLoading(false);
          }}
          onError={() => {
            if (resolvedUrl) decodedUrlCache.delete(resolvedUrl);
            if (isLocalAssetRef(src) && !recoveredRef.current) {
              recoveredRef.current = true;
              void AssetStorageService.recoverUrl(src).then((recovered) => {
                if (recovered) {
                  setResolvedUrl(recovered);
                  onResolvedRef.current?.(recovered);
                } else {
                  setFailed(true);
                  setLoading(false);
                }
              });
              return;
            }
            if (!isLocalAssetRef(src) && referrerMode === 'no-referrer' && isSafeHttpUrl(src)) {
              setReferrerMode('default');
              return;
            }
            if (!isLocalAssetRef(src) && !recoveredRef.current && Capacitor.isNativePlatform() && isSafeHttpUrl(src)) {
              recoveredRef.current = true;
              void QmNativeAssetUrl.resolveImageUrl({ url: src, includeDataUrl: true }).then((r) => {
                const next = r?.ok ? (r.dataUrl || r.resolvedUrl) : null;
                if (next) {
                  setResolvedUrl(next);
                  onResolvedRef.current?.(next);
                } else {
                  setFailed(true);
                  setLoading(false);
                }
              }).catch(() => {
                setFailed(true);
                setLoading(false);
              });
              return;
            }
            setFailed(true);
            setLoading(false);
          }}
          className={`mx-auto rounded-xl border border-border/25 bg-white/85 dark:bg-black/20 object-contain shadow-sm transition-opacity duration-200 select-none ${
            loading ? 'pointer-events-none absolute inset-0 m-auto opacity-0' : 'opacity-100'
          }`}
          style={{ maxHeight: maxH, maxWidth: '100%', width: 'auto', touchAction: 'pan-y pinch-zoom' }}
        />
      )}
    </div>
  );
}

const AssetImage = memo(AssetImageInner);
export default AssetImage;

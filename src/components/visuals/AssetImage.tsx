import { useEffect, useState } from 'react';
import { ImageOff, Loader2, RefreshCw } from 'lucide-react';
import { AssetStorageService } from '../../storage/AssetStorageService';
import { isLocalAssetRef, isSafeImageSource } from '../../visuals/sanitize';

interface AssetImageProps {
  src: string;
  alt?: string;
  maxHeight?: number | string;
  className?: string;
  compact?: boolean;
  /** Called once a resolved display URL (Object URL or external URL) is ready for lightbox */
  onResolvedUrl?: (url: string | null) => void;
}

export default function AssetImage({
  src,
  alt = 'Question visual',
  maxHeight = 300,
  className = '',
  compact = false,
  onResolvedUrl,
}: AssetImageProps) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    isLocalAssetRef(src) ? null : (isSafeImageSource(src) ? src : null),
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [failed, setFailed] = useState<boolean>(false);
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    let active = true;
    let acquired = false;
    setFailed(false);
    setLoading(true);

    if (!src || !isSafeImageSource(src)) {
      setResolvedUrl(null);
      onResolvedUrl?.(null);
      setFailed(true);
      setLoading(false);
      return;
    }

    if (!isLocalAssetRef(src)) {
      setResolvedUrl(src);
      onResolvedUrl?.(src);
      return;
    }

    AssetStorageService.acquireUrl(src)
      .then((res) => {
        if (!active) {
          if (res.ok) AssetStorageService.releaseUrl(src);
          return;
        }
        if (res.ok) {
          acquired = true;
          setResolvedUrl(res.url);
          onResolvedUrl?.(res.url);
        } else {
          setResolvedUrl(null);
          onResolvedUrl?.(null);
          setFailed(true);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!active) return;
        setResolvedUrl(null);
        onResolvedUrl?.(null);
        setFailed(true);
        setLoading(false);
      });

    return () => {
      active = false;
      if (acquired) AssetStorageService.releaseUrl(src);
    };
  }, [src, retrySeq, onResolvedUrl]);

  const maxH = typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight;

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
            setRetrySeq((s) => s + 1);
          }}
          className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-border/50 bg-background/80 px-2.5 py-0.5 text-[10px] font-bold text-foreground/75 hover:bg-background"
        >
          <RefreshCw className="h-2.5 w-2.5" /> Retry
        </button>
      </div>
    );
  }

  return (
    <div className={`relative flex items-center justify-center ${className}`} style={{ minHeight: compact ? '64px' : '96px' }}>
      {loading && (
        <div
          className="flex w-full items-center justify-center rounded-xl border border-border/30 bg-foreground/[0.04]"
          style={{ height: compact ? '84px' : '150px', maxHeight: maxH }}
        >
          <Loader2 className="h-5 w-5 animate-spin text-foreground/35" />
        </div>
      )}
      {resolvedUrl && (
        <img
          src={resolvedUrl}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setLoading(false)}
          onError={() => {
            setFailed(true);
            setLoading(false);
          }}
          className={`mx-auto rounded-xl border border-border/30 bg-white/80 dark:bg-black/20 object-contain shadow-sm transition-opacity duration-150 ${
            loading ? 'pointer-events-none absolute inset-0 opacity-0' : 'opacity-100'
          }`}
          style={{ maxHeight: maxH, maxWidth: '100%', width: 'auto' }}
        />
      )}
    </div>
  );
}

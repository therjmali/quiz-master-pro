import { memo, useCallback, useState } from 'react';
import { BookOpen } from 'lucide-react';
import type { VisualContentBlock } from '../../types/quiz';
import ImageViewer from '../ImageViewer';
import AssetImage from './AssetImage';
import SvgVisual from './SvgVisual';
import HtmlVisualFrame from './HtmlVisualFrame';

interface VisualContentProps {
  blocks: readonly VisualContentBlock[];
  /** Hide plain text blocks when the parent component already renders formatted question stem */
  visualsOnly?: boolean;
  compact?: boolean;
  maxImageHeight?: number;
  textClassName?: string;
  className?: string;
}

const ImageBlockCard = memo(function ImageBlockCard({
  src,
  alt,
  maxImageHeight,
  compact,
}: {
  src: string;
  alt?: string;
  maxImageHeight?: number;
  compact?: boolean;
}) {
  const [lightboxUrl, setLightboxUrl] = useState<string>(src);
  const handleResolved = useCallback((u: string | null) => setLightboxUrl(u || src), [src]);
  return (
    <div className="w-full" onClick={(e) => e.stopPropagation()}>
      <ImageViewer url={lightboxUrl || src}>
        <AssetImage
          src={src}
          alt={alt}
          compact={compact}
          maxHeight={maxImageHeight ?? (compact ? 140 : 300)}
          onResolvedUrl={handleResolved}
        />
      </ImageViewer>
    </div>
  );
});

export default function VisualContent({
  blocks,
  visualsOnly = false,
  compact = false,
  maxImageHeight,
  textClassName = 'text-sm font-medium leading-relaxed text-foreground whitespace-pre-line',
  className = '',
}: VisualContentProps) {
  const visible = visualsOnly ? blocks.filter((b) => b.type !== 'text') : blocks;
  if (visible.length === 0) return null;

  return (
    <div data-testid="visual-content" className={`space-y-2.5 ${className}`}>
      {visible.map((b, i) => {
        if (b.type === 'text') {
          return (
            <p key={i} className={textClassName}>
              {b.text}
            </p>
          );
        }
        if (b.type === 'image') {
          return (
            <ImageBlockCard
              key={i}
              src={b.src}
              alt={b.alt}
              compact={compact}
              maxImageHeight={maxImageHeight}
            />
          );
        }
        if (b.type === 'svg') {
          return <SvgVisual key={i} svg={b.svg} compact={compact} maxHeight={compact ? 150 : 280} />;
        }
        if (b.type === 'html') {
          return (
            <HtmlVisualFrame
              key={i}
              html={b.html}
              interactive={Boolean(b.interactive)}
              compact={compact}
              maxHeight={compact ? 160 : 420}
            />
          );
        }
        if (b.type === 'placeholder') {
          return (
            <div
              key={i}
              data-testid="img-needed-badge"
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-2 rounded-xl border border-dashed border-amber-500/45 bg-amber-500/[0.08] px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300"
            >
              <BookOpen className="h-4 w-4 shrink-0" />
              <span>
                Book Image #{b.placeholder.index}
                {b.placeholder.page ? ` (Page ${b.placeholder.page})` : ''}: {b.placeholder.description} — Missing
              </span>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}

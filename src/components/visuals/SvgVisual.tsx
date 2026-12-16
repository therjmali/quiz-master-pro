import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { sanitizeSvg } from '../../visuals/sanitize';
import ImageViewer from '../ImageViewer';

interface SvgVisualProps {
  svg: string;
  maxHeight?: number;
  compact?: boolean;
  className?: string;
}

export default function SvgVisual({ svg, maxHeight = 280, compact = false, className = '' }: SvgVisualProps) {
  const result = useMemo(() => sanitizeSvg(svg), [svg]);

  if (!result.ok || !result.svg) {
    return (
      <div
        data-testid="svg-invalid"
        className={`flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/[0.08] px-3 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>{result.error || 'Malformed SVG diagram rejected'}</span>
      </div>
    );
  }

  return (
    <div className={`w-full ${className}`}>
      <ImageViewer svg={result.svg}>
        <div
          data-testid="svg-visual"
          className={`flex w-full items-center justify-center overflow-hidden rounded-xl border border-border/40 bg-white dark:bg-slate-900/90 shadow-sm [&>svg]:h-auto [&>svg]:w-full [&>svg]:max-w-full ${
            compact ? 'p-2' : 'p-3'
          }`}
          style={{ maxHeight: `${maxHeight}px` }}
          // Sanitized exclusively by DOMPurify SVG profile + DOMParser XML validation above
          dangerouslySetInnerHTML={{ __html: result.svg }}
        />
      </ImageViewer>
    </div>
  );
}

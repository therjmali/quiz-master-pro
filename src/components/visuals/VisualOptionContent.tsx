import type { VisualContentBlock } from '../../types/quiz';
import VisualContent from './VisualContent';

interface VisualOptionContentProps {
  text: string;
  blocks?: readonly VisualContentBlock[];
  textClassName?: string;
  compact?: boolean;
}

/**
 * Renders an option choice's text alongside any inline images, SVG diagrams, or HTML panels.
 * Visual triggers stop propagation so opening the lightbox never accidentally selects the option.
 */
export default function VisualOptionContent({
  text,
  blocks,
  textClassName = '',
  compact = false,
}: VisualOptionContentProps) {
  const hasVisuals = Boolean(blocks?.some(b => b.type !== 'text'));
  if (!hasVisuals || !blocks) {
    return <span className={textClassName}>{text}</span>;
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2 text-left">
      <VisualContent
        blocks={blocks}
        compact={compact}
        maxImageHeight={compact ? 110 : 165}
        textClassName={textClassName || 'text-sm font-semibold leading-snug text-foreground'}
      />
    </div>
  );
}

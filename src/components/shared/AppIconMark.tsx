import { GraduationCap } from 'lucide-react';
import { useAppIconArt } from '../../platform/appIcon';

/**
 * The ONE app icon as it is drawn inside the app (header brand mark). It shows what is chosen in Settings > App icon
 * (the student's picture or an icon style) and the built-in graduation cap when nothing is chosen, so changing the
 * icon changes it everywhere at once. The parent supplies the rounded, clipped tile.
 */
export function AppIconMark({ className = 'w-4 h-4 text-primary-foreground' }: { className?: string }) {
  const art = useAppIconArt();
  if (art) {
    return <img src={art.src} alt="" data-testid="app-icon-img" data-kind={art.kind} draggable={false} className="w-full h-full object-cover" />;
  }
  return <GraduationCap data-testid="app-icon-default" className={className} aria-hidden="true" />;
}

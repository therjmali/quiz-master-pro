import { useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { useAppIconArt } from '../../platform/appIcon';

/**
 * The ONE app icon as it is drawn inside the app (header brand mark). It shows what is chosen in Settings > App icon
 * (the student's picture or an icon style), otherwise the default app icon (the graduation cap only if that file cannot load), so changing the
 * icon changes it everywhere at once. The parent supplies the rounded, clipped tile.
 */
export function AppIconMark({ className = 'w-4 h-4 text-primary-foreground' }: { className?: string }) {
  const art = useAppIconArt();
  const [broken, setBroken] = useState(false);
  if (art) {
    return <img src={art.src} alt="" data-testid="app-icon-img" data-kind={art.kind} draggable={false} className="w-full h-full object-cover" />;
  }
  if (!broken) {
    const src = `${import.meta.env?.BASE_URL || '/'}icons/icon-192.png`;
    return <img src={src} alt="" data-testid="app-icon-default" draggable={false} onError={() => setBroken(true)} className="w-full h-full object-cover" />;
  }
  return <GraduationCap data-testid="app-icon-default" className={className} aria-hidden="true" />;
}

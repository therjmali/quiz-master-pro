import ThemeGallery from '../theme/ThemeGallery';
import ThemeQuickPanel from '../theme/ThemeQuickPanel';

/**
 * Compatibility wrapper rendering the full AntiGem Theme & Wallpaper Gallery
 * inside Setup, Quiz Settings, and Appearance sections.
 */
export default function SkinPicker({
  onPicked,
}: {
  onPicked?: () => void;
  showAutoToggle?: boolean;
}) {
  return <ThemeGallery compactWallpaper onThemePicked={onPicked} />;
}

/**
 * Quick theme switcher sheet during a quiz (`<Overlay kind="sheet">`), powered by ThemeQuickPanel.
 */
export function SkinSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <ThemeQuickPanel open={open} onClose={onClose} testId="skin-sheet" />;
}

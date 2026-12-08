import { Check, Shuffle } from 'lucide-react';
import { toast } from 'sonner';
import Overlay, { OverlayHeader, OverlayBody, OverlayFooter } from '../ui/Overlay';
import {
  QUIZ_SKIN_DEFS, setQuizSkin, skinVars, useQuizSkin,
  useSkinAutoRotate, setSkinAutoRotate, type QuizSkinDef,
} from '../../utils/quizSkinStore';

/** One tile: a miniature UI card painted with the skin's own colours (light or dark, following the app mode). */
function SkinTile({ def, active, onPick }: { def: QuizSkinDef; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button" role="radio" aria-checked={active} aria-label={`${def.name} skin. ${def.desc}`}
      data-testid={`skin-${def.id}`} data-active={active}
      data-qskin={def.id === 'classic' ? undefined : def.id}
      style={skinVars(def.id) as React.CSSProperties}
      onClick={onPick}
      className={`qs-tile ${active ? 'is-active' : ''} ${def.serif ? 'qs-serif' : ''}`}
    >
      <span className="qs-mini" aria-hidden="true">
        <span className="qs-mini-bar" />
        <span className="qs-mini-line" /><span className="qs-mini-line is-short" />
        <span className="qs-mini-opt" /><span className="qs-mini-opt is-sel" />
      </span>
      <span className="qs-tile-name"><span aria-hidden="true">{def.emoji}</span> {def.name}</span>
      <span className="qs-tile-desc">{def.desc}</span>
      {active && <span className="qs-tile-check" aria-hidden="true"><Check className="h-3 w-3" strokeWidth={3.5} /></span>}
    </button>
  );
}

/** Toggle row for changing skin automatically on every launch. */
export function SkinAutoRotateToggle() {
  const autoRotate = useSkinAutoRotate();
  return (
    <div id="setting-skinAutoRotate" className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card/60 px-3.5 py-2.5">
      <div className="min-w-0 flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
          <Shuffle className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-foreground leading-snug">Auto-change skin on open</p>
          <p className="text-[11px] text-foreground/45 leading-snug">Pick a fresh skin automatically each time the app launches (follows Light/Dark mode)</p>
        </div>
      </div>
      <button
        type="button" role="switch" aria-checked={autoRotate} aria-label="Auto-change skin on every open"
        data-testid="skin-auto-rotate"
        onClick={() => {
          const next = !autoRotate;
          setSkinAutoRotate(next);
          toast.success(next ? 'Auto skin rotation turned ON' : 'Auto skin rotation turned OFF');
        }}
        className={`relative w-11 h-6 rounded-full flex-shrink-0 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${autoRotate ? 'bg-[#34c759]' : 'bg-foreground/15'}`}
      >
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${autoRotate ? 'translate-x-5' : 'translate-x-0'}`} />
      </button>
    </div>
  );
}

/** The skin choices as a grid. Picking one applies immediately across the entire app and quiz screens. */
export default function SkinPicker({ onPicked, showAutoToggle = true }: { onPicked?: () => void; showAutoToggle?: boolean }) {
  const skin = useQuizSkin();
  return (
    <div>
      <div role="radiogroup" aria-label="App skin" data-testid="skin-picker" className="qs-grid">
        {QUIZ_SKIN_DEFS.map(def => (
          <SkinTile key={def.id} def={def} active={skin === def.id} onPick={() => { setQuizSkin(def.id); onPicked?.(); }} />
        ))}
      </div>
      {showAutoToggle && <SkinAutoRotateToggle />}
    </div>
  );
}

/** Pop-up used from the quiz's ⋯ menu: try skins across the app and quiz screen, then Done. */
export function SkinSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Overlay open={open} onClose={onClose} kind="sheet" layer="sheet" className="max-w-xl" labelledBy="skin-sheet-title" hideClose>
      <OverlayHeader title="App & Quiz skin" subtitle="Applies across the whole app & quiz · Light & Dark" icon={<span aria-hidden="true">🎨</span>} onClose={onClose} titleId="skin-sheet-title" />
      <OverlayBody>
        <div data-testid="skin-sheet"><SkinPicker showAutoToggle /></div>
      </OverlayBody>
      <OverlayFooter>
        <button type="button" onClick={onClose} data-testid="skin-done"
          className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-black text-primary-foreground transition-all active:scale-[0.98]">Done</button>
      </OverlayFooter>
    </Overlay>
  );
}

import { Check } from 'lucide-react';
import Overlay, { OverlayHeader, OverlayBody, OverlayFooter } from '../ui/Overlay';
import { QUIZ_SKIN_DEFS, setQuizSkin, skinVars, useQuizSkin, type QuizSkinDef } from '../../utils/quizSkinStore';

/** One tile: a miniature quiz card painted with the skin's own colours (light or dark, following the app mode). */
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

/** The skin choices as a grid. Picking one applies at once, everywhere (it is one look for the quiz screen). */
export default function SkinPicker({ onPicked }: { onPicked?: () => void }) {
  const skin = useQuizSkin();
  return (
    <div role="radiogroup" aria-label="Quiz skin" data-testid="skin-picker" className="qs-grid">
      {QUIZ_SKIN_DEFS.map(def => (
        <SkinTile key={def.id} def={def} active={skin === def.id} onPick={() => { setQuizSkin(def.id); onPicked?.(); }} />
      ))}
    </div>
  );
}

/** Pop-up used from the quiz's ⋯ menu: try skins on the running quiz, then Done. */
export function SkinSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Overlay open={open} onClose={onClose} kind="sheet" layer="sheet" className="max-w-xl" labelledBy="skin-sheet-title" hideClose>
      <OverlayHeader title="Quiz skin" subtitle="Look of the quiz screen · Light & Dark" icon={<span aria-hidden="true">🎨</span>} onClose={onClose} titleId="skin-sheet-title" />
      <OverlayBody>
        <div data-testid="skin-sheet"><SkinPicker /></div>
      </OverlayBody>
      <OverlayFooter>
        <button type="button" onClick={onClose} data-testid="skin-done"
          className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-black text-primary-foreground transition-all active:scale-[0.98]">Done</button>
      </OverlayFooter>
    </Overlay>
  );
}

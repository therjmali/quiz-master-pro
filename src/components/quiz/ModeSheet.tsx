import { useMemo, useState } from 'react';
import Overlay, { OverlayHeader, OverlayBody, OverlayFooter } from '../ui/Overlay';
import { QuizSettings } from '../../types/quiz';
import { describeChanges, normalizeSettings, reconfigure, type ClockPolicy, type RunningState } from '../../utils/quizReconfig';
import { applyTemplateToSettings, getTemplates, templateDescription, isTemplateActive, type QuizTemplate } from '../../utils/quizTemplates';
import { ChangeList, SheetSection } from './sheetControls';

interface Props {
  settings: QuizSettings;
  run: Omit<RunningState, 'settings'>;
  answeredCount: number;
  onClose: () => void;
  onApply: (next: QuizSettings, policy: ClockPolicy) => void;
}

/**
 * Switch the mode of the quiz while it is running: flip only the feedback style, or load one of your
 * templates (Default, Practice, Exam, your own). The list of what will change is shown before anything
 * happens; the quiz keeps its answers, flags, position and drafts.
 */
export default function ModeSheet({ settings, run, answeredCount, onClose, onApply }: Props) {
  const templates = useMemo(() => getTemplates(), []);
  const [draft, setDraft] = useState<QuizSettings>(() => normalizeSettings(settings));
  const changes = useMemo(() => describeChanges(settings, draft, run.questionCount), [settings, draft, run.questionCount]);
  const notes = useMemo(() => reconfigure({ ...run, settings }, draft, 'keep').notes, [run, settings, draft]);

  const pickStyle = (mode: 'live' | 'submit') => setDraft(d => normalizeSettings({ ...d, mode, templateId: undefined, practiceMode: undefined }));
  const pickTemplate = (t: QuizTemplate) => setDraft(normalizeSettings(applyTemplateToSettings(settings, t)));
  const activeTemplate = templates.find(t => isTemplateActive(t, draft)) ?? null;

  const styleBtn = (mode: 'live' | 'submit', emoji: string, title: string, sub: string) => {
    const on = draft.mode === mode;
    return (
      <button type="button" role="radio" aria-checked={on} data-testid={`mode-style-${mode}`} onClick={() => pickStyle(mode)}
        className={`flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-all active:scale-[0.98] ${on ? 'border-primary bg-primary/12 shadow-[0_0_0_3px_hsl(var(--primary)/0.15)]' : 'border-border bg-foreground/[0.03]'}`}>
        <span className="text-xl leading-none" aria-hidden="true">{emoji}</span>
        <span className="text-sm font-black text-foreground">{title}</span>
        <span className="text-[11px] font-medium leading-snug text-foreground/50">{sub}</span>
      </button>
    );
  };

  return (
    <Overlay open onClose={onClose} kind="sheet" layer="sheet" className="max-w-xl" labelledBy="mode-sheet-title" hideClose>
      <OverlayHeader title="Switch mode" subtitle={`${answeredCount} answered · nothing is lost`} icon={<span aria-hidden="true">⚡</span>} onClose={onClose} titleId="mode-sheet-title" />
      <OverlayBody>
        <div className="space-y-3" data-testid="mode-sheet">
          <SheetSection icon="🎯" title="Feedback style" hint="Only this changes — timer and marks stay as they are." testId="mode-style">
            <div role="radiogroup" aria-label="Feedback style" className="grid grid-cols-2 gap-2.5">
              {styleBtn('live', '⚡', 'Instant feedback', 'Answer shown after every question')}
              {styleBtn('submit', '📋', 'Exam', 'Hidden until you submit')}
            </div>
          </SheetSection>

          <SheetSection icon="🧩" title="Or load a template" hint="Sets style, timer, marks and pass mark together." testId="mode-templates">
            <div className="grid gap-2" role="radiogroup" aria-label="Templates">
              {templates.map(t => {
                const on = activeTemplate?.id === t.id;
                return (
                  <button key={t.id} type="button" role="radio" aria-checked={on} data-testid={`mode-template-${t.id}`} onClick={() => pickTemplate(t)}
                    className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition-all active:scale-[0.99] ${on ? 'border-primary bg-primary/12' : 'border-border bg-foreground/[0.03]'}`}>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-foreground/[0.06] text-xl" aria-hidden="true">{t.emoji}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-black text-foreground">{t.name}</span>
                      <span className="block truncate text-[11px] font-medium text-foreground/50">{templateDescription(t)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </SheetSection>

          {changes.length > 0 ? (
            <div className="space-y-2" data-testid="mode-preview">
              <p className="px-1 text-[10px] font-black uppercase tracking-widest text-foreground/40">What will change</p>
              <ChangeList rows={changes} testId="mode-changes" />
              {notes.length > 0 && (
                <ul className="space-y-0.5 px-1 text-[11px] font-semibold leading-snug text-foreground/55">{notes.map(n => <li key={n}>• {n}</li>)}</ul>
              )}
              {draft.mode !== settings.mode && (
                <p className="px-1 text-[11px] font-semibold leading-snug text-foreground/55" data-testid="mode-note">
                  {draft.mode === 'live'
                    ? 'Questions you already answered will show their answer when you go back to them.'
                    : 'Answers stay hidden from now on. Ones you already saw can not be hidden again.'}
                </p>
              )}
            </div>
          ) : (
            <p className="px-1 text-center text-[12px] font-semibold text-foreground/45" data-testid="mode-nochange">Pick a style or a template to see what would change.</p>
          )}
        </div>
      </OverlayBody>
      <OverlayFooter>
        <div className="flex w-full gap-2">
          <button type="button" onClick={onClose} data-testid="mode-cancel"
            className="flex-1 rounded-xl border border-border bg-foreground/5 py-3 text-sm font-bold text-foreground/60 transition-all hover:bg-foreground/10">Cancel</button>
          <button type="button" onClick={() => onApply(draft, 'keep')} disabled={!changes.length} data-testid="mode-apply"
            className="flex-[1.6] rounded-xl bg-primary py-3 text-sm font-black text-primary-foreground transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed">
            {changes.length ? 'Switch & continue' : 'No changes'}
          </button>
        </div>
      </OverlayFooter>
    </Overlay>
  );
}

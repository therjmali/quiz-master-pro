import { useMemo, useState } from 'react';
import Overlay, { OverlayHeader, OverlayBody, OverlayFooter } from '../ui/Overlay';
import { Segmented } from '../profile/settings/controls';
import { QuizSettings } from '../../types/quiz';
import {
  describeChanges, normalizeSettings, reconfigure, type ClockPolicy, type RunningState,
} from '../../utils/quizReconfig';
import { Chips, ChangeList, Row, SheetSection, Stepper, Switch } from './sheetControls';
import SkinPicker from './SkinPicker';
import { formatNegMarks } from '../../utils/scoring';

interface Props {
  /** The quiz's current settings. */
  settings: QuizSettings;
  /** Clocks and question count (everything `reconfigure` needs besides the settings). */
  run: Omit<RunningState, 'settings'>;
  answeredCount: number;
  onClose: () => void;
  onApply: (next: QuizSettings, policy: ClockPolicy) => void;
}

const DELAYS = [0, 2, 3, 5, 8] as const;
const NEG_CHIPS = [0.25, 1 / 3, 0.5, 1] as const;
const MARK_CHIPS = [1, 2, 3, 4] as const;
const QSEC_CHIPS = [30, 45, 60, 90, 120] as const;
const TOTAL_CHIPS = [15, 30, 60, 90, 120] as const;

const secLabel = (s: number) => (s % 60 === 0 && s >= 60 ? `${s / 60} min` : `${s}s`);

/**
 * Edit the settings of the quiz that is running, right on top of it, then carry on.
 * Nothing changes until "Apply & continue"; the clocks are re-seeded by utils/quizReconfig.ts and the
 * quiz keeps its answers, flags, position and drafts.
 */
export default function QuizSettingsSheet({ settings, run, answeredCount, onClose, onApply }: Props) {
  const [draft, setDraft] = useState<QuizSettings>(() => normalizeSettings(settings));
  const [policy, setPolicy] = useState<ClockPolicy>('keep');
  const set = (patch: Partial<QuizSettings>) => setDraft(d => normalizeSettings({ ...d, ...patch }));

  const changes = useMemo(() => describeChanges(settings, draft, run.questionCount), [settings, draft, run.questionCount]);
  const timerChanged = changes.some(c => c.key === 'timer');
  const preview = useMemo(
    () => reconfigure({ ...run, settings }, draft, policy),
    [run, settings, draft, policy],
  );

  const perQSecs = draft.timerUnit === 'min' ? draft.timerValue * 60 : draft.timerValue;
  const totalMins = draft.totalTimerUnit === 'min' ? draft.totalTimerValue : Math.max(1, Math.round(draft.totalTimerValue / 60));
  const scaled = draft.timerMode === 'total' && (draft.totalMinutesPerQuestion ?? 0) > 0;

  const negIsPreset = (NEG_CHIPS as readonly number[]).some(v => Math.abs(v - draft.negativeMarks) < 1e-4);
  const marksIsPreset = (MARK_CHIPS as readonly number[]).includes(draft.marksPerQuestion);

  return (
    <Overlay open onClose={onClose} kind="sheet" layer="sheet" className="max-w-2xl" labelledBy="quiz-settings-title" hideClose>
      <OverlayHeader
        title="Quiz settings" subtitle={`${run.questionCount} questions · ${answeredCount} answered · your progress is kept`}
        icon={<span aria-hidden="true">⚙️</span>} onClose={onClose} titleId="quiz-settings-title"
      />
      <OverlayBody>
        <div className="space-y-3" data-testid="quiz-settings-sheet">
          {/* ── what will change ── */}
          <ChangeList rows={changes} testId="qs-changes" />

          {/* ── feedback ── */}
          <SheetSection icon="⚡" title="Feedback" hint="Instant feedback shows the answer after every question; exam keeps everything hidden until you submit." testId="qs-feedback">
            <Segmented
              label="Feedback style" value={draft.mode}
              options={[{ value: 'live', label: '⚡ Instant' }, { value: 'submit', label: '📋 Submit at end' }]}
              onChange={v => set({ mode: v })}
            />
            {draft.mode === 'live' ? (
              <Row label="Auto-next" hint={(draft.instantFeedbackDelay ?? 0) === 0 ? 'You tap Next yourself' : `Moves on after ${draft.instantFeedbackDelay}s`}>
                <Chips label="Auto-next delay" testId="qs-delay" value={draft.instantFeedbackDelay ?? 0} options={DELAYS} onChange={v => set({ instantFeedbackDelay: v })} format={v => (v === 0 ? 'Manual' : `${v}s`)} />
              </Row>
            ) : (
              <Row label="No going back" hint="Mock exam: earlier questions are locked once you leave them">
                <Switch label="No going back (mock exam)" testId="qs-mock" checked={!!draft.mockExamMode} onChange={v => set({ mockExamMode: v })} />
              </Row>
            )}
            {draft.mode !== settings.mode && (
              <p className="text-[11px] font-semibold leading-snug text-foreground/55" data-testid="qs-mode-note">
                {draft.mode === 'live'
                  ? `${answeredCount ? `The ${answeredCount} question${answeredCount > 1 ? 's' : ''} you already answered will show their answer when you go back to them. ` : ''}New answers are checked at once.`
                  : 'From now on answers stay hidden until you submit. Answers you already saw can not be hidden again.'}
              </p>
            )}
          </SheetSection>

          {/* ── timer ── */}
          <SheetSection icon="⏱️" title="Timer" hint="Change it any time. Questions that already ran out of time stay locked." testId="qs-timer">
            <Segmented
              label="Timer" value={draft.timerMode}
              options={[{ value: 'off', label: 'Off' }, { value: 'per-question', label: 'Each question' }, { value: 'total', label: 'Whole quiz' }]}
              onChange={v => set({ timerMode: v })}
            />
            {draft.timerMode === 'per-question' && (
              <>
                <Row label="Time per question" hint={`${secLabel(perQSecs)} for each question`}>
                  <Stepper label="seconds per question" testId="qs-perq" value={draft.timerValue} unit={draft.timerUnit === 'min' ? 'min' : 's'}
                    min={draft.timerUnit === 'min' ? 1 : 5} max={draft.timerUnit === 'min' ? 30 : 600} step={draft.timerUnit === 'min' ? 1 : 5}
                    onChange={v => set({ timerValue: v })} />
                </Row>
                <Chips label="Quick time per question" testId="qs-perq-chip" value={perQSecs} options={QSEC_CHIPS} format={secLabel}
                  onChange={v => set(v % 60 === 0 && v >= 60 ? { timerUnit: 'min', timerValue: v / 60 } : { timerUnit: 'sec', timerValue: v })} />
              </>
            )}
            {draft.timerMode === 'total' && (
              <>
                <Row label="Quiz time" hint={scaled ? `${draft.totalMinutesPerQuestion} min × questions — edit to set a fixed time` : `${totalMins} minutes for the whole quiz`}>
                  <Stepper label="minutes for the quiz" testId="qs-total" value={totalMins} unit="min" min={1} max={600} step={5}
                    onChange={v => set({ totalTimerUnit: 'min', totalTimerValue: v, totalMinutesPerQuestion: undefined })} />
                </Row>
                <Chips label="Quick quiz time" testId="qs-total-chip" value={scaled ? -1 : totalMins} options={TOTAL_CHIPS} format={v => (v >= 60 && v % 60 === 0 ? `${v / 60} h` : `${v} min`)}
                  onChange={v => set({ totalTimerUnit: 'min', totalTimerValue: v, totalMinutesPerQuestion: undefined })} />
              </>
            )}
            {timerChanged && draft.timerMode !== 'off' && (
              <div className="space-y-2 rounded-xl border border-border bg-foreground/[0.03] p-3" data-testid="qs-clock">
                <Segmented label="Clock after the change" value={policy} onChange={v => setPolicy(v as ClockPolicy)}
                  options={[{ value: 'keep', label: 'Keep time used' }, { value: 'restart', label: 'Restart clocks' }]} />
                <ul className="space-y-0.5 text-[11px] font-semibold leading-snug text-foreground/60" data-testid="qs-clock-notes">
                  {preview.notes.map(n => <li key={n}>• {n}</li>)}
                </ul>
              </div>
            )}
          </SheetSection>

          {/* ── marking ── */}
          <SheetSection icon="🧮" title="Marking" hint="Applied to the whole quiz when you submit." testId="qs-marking">
            <Row label="Marks per correct answer">
              <Chips label="Marks per question" testId="qs-marks" value={draft.marksPerQuestion} options={marksIsPreset ? MARK_CHIPS : [...MARK_CHIPS, draft.marksPerQuestion]} onChange={v => set({ marksPerQuestion: v })} />
            </Row>
            <Row label="Negative marking" hint={draft.negativeMarking ? `−${formatNegMarks(draft.negativeMarks)} for each wrong answer` : 'Wrong answers cost nothing'}>
              <Switch label="Negative marking" testId="qs-neg" checked={draft.negativeMarking} onChange={v => set({ negativeMarking: v })} />
            </Row>
            {draft.negativeMarking && (
              <Chips label="Marks lost per wrong answer" testId="qs-neg-chip" value={draft.negativeMarks} options={negIsPreset ? NEG_CHIPS : [...NEG_CHIPS, draft.negativeMarks]} format={v => `−${formatNegMarks(v)}`} onChange={v => set({ negativeMarks: v })} />
            )}
            <Row label="Part marks" hint="Multiple-answer, match and sequence questions">
              <Switch label="Part marks" testId="qs-partial" checked={!!draft.partialMarking} onChange={v => set({ partialMarking: v })} />
            </Row>
            <Row label="Pass mark" hint={`${draft.passMark}% needed to pass`}>
              <Stepper label="pass mark percent" testId="qs-pass" value={draft.passMark} unit="%" min={0} max={100} step={5} onChange={v => set({ passMark: v })} />
            </Row>
          </SheetSection>

          {/* ── details ── */}
          <SheetSection icon="🏷️" title="Details" hint="Shown in History and reports." testId="qs-details">
            <label className="block">
              <span className="mb-1 block text-[10px] font-black uppercase tracking-widest text-foreground/40">Quiz name</span>
              <input data-testid="qs-title" value={draft.quizTitle} maxLength={120} onChange={e => set({ quizTitle: e.target.value })}
                className="w-full rounded-xl border border-border bg-foreground/[0.04] px-3 py-2.5 text-sm font-bold text-foreground outline-none focus:border-primary/60" />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-black uppercase tracking-widest text-foreground/40">Subject</span>
              <input data-testid="qs-subject" value={draft.subject} maxLength={80} onChange={e => set({ subject: e.target.value })}
                className="w-full rounded-xl border border-border bg-foreground/[0.04] px-3 py-2.5 text-sm font-bold text-foreground outline-none focus:border-primary/60" />
            </label>
          </SheetSection>

          {/* ── look ── */}
          <SheetSection icon="🎨" title="Quiz skin" hint="The look of the quiz screen. Applies at once, in Light and Dark." testId="qs-look">
            <SkinPicker />
          </SheetSection>
        </div>
      </OverlayBody>
      <OverlayFooter>
        <div className="flex w-full items-center gap-2">
          <button type="button" onClick={() => { setDraft(normalizeSettings(settings)); setPolicy('keep'); }} disabled={!changes.length} data-testid="qs-reset"
            className="rounded-xl px-3 py-3 text-xs font-black text-foreground/50 transition-all hover:text-foreground disabled:opacity-30">Reset</button>
          <button type="button" onClick={onClose} data-testid="qs-cancel"
            className="flex-1 rounded-xl border border-border bg-foreground/5 py-3 text-sm font-bold text-foreground/60 transition-all hover:bg-foreground/10">Cancel</button>
          <button type="button" onClick={() => onApply(draft, policy)} disabled={!changes.length} data-testid="qs-apply"
            className="flex-[1.6] rounded-xl bg-primary py-3 text-sm font-black text-primary-foreground transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed">
            {changes.length ? `Apply & continue · ${changes.length} change${changes.length > 1 ? 's' : ''}` : 'No changes'}
          </button>
        </div>
      </OverlayFooter>
    </Overlay>
  );
}

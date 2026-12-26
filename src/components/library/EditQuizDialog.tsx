import { useMemo, useState } from 'react';
import { ChevronDown, FolderOpen, Tag } from 'lucide-react';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';
import { DmyDateInput } from '../ui/DmyDateInput';
import type { QuizResult } from '../../types/quiz';
import { getSubjectColors } from '../../utils/subjects';
import type { FolderOption, FolderRef } from '../../utils/quizFolders';

export type FolderChoice =
  | { kind: 'keep' }
  | { kind: 'existing'; id: string }
  | { kind: 'new'; name: string; /** '' = at the top level (Home) */ parentId: string };

export interface EditQuizValues {
  title: string;
  /** final subject text ('' = none) */
  subject: string;
  /** true when the subject was typed as a new one (the caller remembers it for the other pickers) */
  subjectIsNew: boolean;
  notes: string;
  /** YYYY-MM-DD and HH:MM, local time */
  date: string;
  time: string;
  folder: FolderChoice;
}

interface Props {
  result: QuizResult;
  /** every subject that already exists (history + the ones created in Create), sorted */
  subjects: readonly string[];
  /** every folder of the Organizer, in tree order */
  folders: readonly FolderOption[];
  /** where the quiz sits right now (folders it is filed in; first = the one this window moves) */
  current: readonly FolderRef[];
  /** which field the person tapped to open the window */
  focus?: 'subject' | 'folder';
  onClose: () => void;
  onSave: (values: EditQuizValues) => void;
}

const NEW = '__new__';
const NONE = '__none__';
const pad = (n: number) => String(n).padStart(2, '0');

const fieldCls = 'w-full rounded-xl border border-border bg-muted px-3 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:border-primary/60 focus:outline-none';
const labelCls = 'mb-1 flex items-center gap-1 text-xs font-bold text-muted-foreground';

/**
 * Edit window of a Library quiz. Subject and Folder are dropdowns of what already exists, with "New …" at the bottom for a
 * custom one. Nothing is changed until Save; Cancel / the backdrop throw the edits away.
 */
export default function EditQuizDialog({ result, subjects, folders, current, focus, onClose, onSave }: Props) {
  const d = new Date(result.timestamp);
  const [title, setTitle] = useState(result.quizTitle || '');
  const [notes, setNotes] = useState(result.notes || '');
  const [date, setDate] = useState(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  const [time, setTime] = useState(`${pad(d.getHours())}:${pad(d.getMinutes())}`);

  // subject: an existing one (the quiz's own is always offered, even if it is no longer in the list), or a new name
  const options = useMemo(() => {
    const set = new Map<string, string>();
    for (const s of subjects) if (s.trim()) set.set(s.trim().toLowerCase(), s.trim());
    const own = (result.subject || '').trim();
    if (own && !set.has(own.toLowerCase())) set.set(own.toLowerCase(), own);
    return [...set.values()].sort((a, b) => a.localeCompare(b));
  }, [subjects, result.subject]);
  const [subjectSel, setSubjectSel] = useState<string>((result.subject || '').trim() || NONE);
  const [newSubject, setNewSubject] = useState('');

  // folder
  const primary = current[0]?.id ?? '';
  const [folderSel, setFolderSel] = useState<string>(primary || NONE);
  const [newFolder, setNewFolder] = useState('');
  const [parentSel, setParentSel] = useState<string>('');

  const subjectName = subjectSel === NEW ? newSubject.trim() : subjectSel === NONE ? '' : subjectSel;
  const subjectExisting = subjectSel === NEW ? options.find(o => o.toLowerCase() === newSubject.trim().toLowerCase()) : undefined;
  const finalSubject = subjectExisting ?? subjectName;
  const colors = getSubjectColors(finalSubject || 'General');
  const folderOk = folderSel !== NEW || newFolder.trim().length > 0;
  const canSave = folderOk && (subjectSel !== NEW || newSubject.trim().length > 0);

  const save = () => {
    if (!canSave) return;
    const folder: FolderChoice = folderSel === NEW
      ? { kind: 'new', name: newFolder.trim(), parentId: parentSel }
      : folderSel === NONE || folderSel === primary ? { kind: 'keep' } : { kind: 'existing', id: folderSel };
    onSave({ title, subject: finalSubject, subjectIsNew: subjectSel === NEW && !subjectExisting && finalSubject.length > 0, notes, date, time, folder });
  };

  return (
    <Overlay open onClose={onClose} kind="center" layer="dialog" label="Edit quiz details" hideClose className="qmp-edit-dialog">
      <div className="flex min-h-0 flex-1 flex-col" data-testid="edit-dialog">
        <OverlayHeader title="Edit Quiz Details" subtitle={result.quizTitle || 'Quiz'} onClose={onClose} />
        <OverlayBody className="space-y-3">
          <div>
            <label className={labelCls} htmlFor="edit-title">Quiz Title</label>
            <input id="edit-title" data-testid="edit-title" value={title} onChange={e => setTitle(e.target.value.slice(0, 60))} placeholder="Enter title…" className={fieldCls} />
          </div>

          <div className="grid gap-3">
            <div>
              <label className={labelCls} htmlFor="edit-subject"><Tag className="h-3 w-3" aria-hidden /> Subject</label>
              <div className="relative">
                <span className={`pointer-events-none absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full ${finalSubject ? colors.dot : 'bg-foreground/20'}`} aria-hidden />
                <select id="edit-subject" data-testid="edit-subject" value={subjectSel} onChange={e => setSubjectSel(e.target.value)}
                  data-overlay-autofocus={focus === 'subject' ? '' : undefined} className={`${fieldCls} appearance-none pl-8 pr-9`}>
                  <option value={NONE}>No subject</option>
                  {options.map(s => <option key={s} value={s}>{s}</option>)}
                  <option value={NEW}>➕ New subject…</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/45" aria-hidden />
              </div>
              {subjectSel === NEW && (
                <input data-testid="edit-subject-new" autoFocus value={newSubject} onChange={e => setNewSubject(e.target.value.slice(0, 30))} placeholder="Type the new subject…" className={`${fieldCls} mt-2`} />
              )}
              {subjectExisting && <p className="mt-1 text-[10.5px] font-semibold text-foreground/50">“{subjectExisting}” already exists, it will be used.</p>}
            </div>

            <div>
              <label className={labelCls} htmlFor="edit-folder"><FolderOpen className="h-3 w-3" aria-hidden /> Folder</label>
              <div className="relative">
                <select id="edit-folder" data-testid="edit-folder" value={folderSel} onChange={e => setFolderSel(e.target.value)}
                  data-overlay-autofocus={focus === 'folder' ? '' : undefined} className={`${fieldCls} appearance-none pr-9`}>
                  {!primary && <option value={NONE}>No folder</option>}
                  {folders.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                  <option value={NEW}>➕ New folder…</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/45" aria-hidden />
              </div>
              {folderSel === NEW && (
                <div className="mt-2 grid gap-2">
                  <input data-testid="edit-folder-new" autoFocus value={newFolder} onChange={e => setNewFolder(e.target.value.slice(0, 40))} placeholder="Type the new folder name…" className={fieldCls} />
                  <div className="relative">
                    <select data-testid="edit-folder-parent" aria-label="Create the folder inside" value={parentSel} onChange={e => setParentSel(e.target.value)} className={`${fieldCls} appearance-none pr-9`}>
                      <option value="">Inside: top level (Home)</option>
                      {folders.map(f => <option key={f.id} value={f.id}>Inside: {f.label}</option>)}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground/45" aria-hidden />
                  </div>
                </div>
              )}
              {current.length > 1 && <p className="mt-1 text-[10.5px] font-semibold text-foreground/50" data-testid="edit-folder-also">Also filed in: {current.slice(1).map(f => f.name).join(', ')}. Only “{current[0].name}” moves.</p>}
              {primary && folderSel === primary && <p className="mt-1 text-[10.5px] font-semibold text-foreground/40">To take it out of a folder, use the Organizer.</p>}
            </div>
          </div>

          <div>
            <label className={labelCls} htmlFor="edit-notes">Notes</label>
            <textarea id="edit-notes" data-testid="edit-notes" value={notes} onChange={e => setNotes(e.target.value.slice(0, 500))} placeholder="Add notes about this quiz…" rows={3} className={`${fieldCls} resize-none`} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls} htmlFor="edit-date">Date</label>
              <DmyDateInput id="edit-date" value={date} onChange={e => setDate(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="edit-time">Time</label>
              <input id="edit-time" type="time" value={time} onChange={e => setTime(e.target.value)} className={fieldCls} />
            </div>
          </div>
        </OverlayBody>
        <OverlayFooter className="justify-end gap-2">
          <button type="button" data-testid="edit-cancel" onClick={onClose} className="rounded-xl border border-border px-4 py-2 text-sm font-bold text-muted-foreground">Cancel</button>
          <button type="button" data-testid="edit-save" onClick={save} disabled={!canSave} className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-40">Save</button>
        </OverlayFooter>
      </div>
    </Overlay>
  );
}

import { useState, useMemo, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@project/components/ui/dialog';
import { ChevronRight, ChevronLeft, FolderPlus, Plus, Home, Check, Folder } from 'lucide-react';
import { loadQuizQuestions } from '../../utils/ensureQuestions';
import { toast } from 'sonner';
import { FileNode, loadFileTree, findNode, isBookmarksFolder, ROOT_ID } from '../../utils/fileTree';
import { addFolder, fileQuizInFolder, getQuizFolders } from '../../utils/quizFolders';
import { QuizQuestion, QuizResult } from '../../types/quiz';

interface Props {
  open: boolean;
  onClose: () => void;
  questions: QuizQuestion[];
  defaultName?: string;
  tags?: string[];
  sourceResultId?: string;
  sourceTimestamp?: number;
  /** Optional full record (carrying quizHash, stats, etc.) when invoked from History or Dashboard. */
  quiz?: QuizResult | null;
  onSaved?: () => void;
}

export default function FolderPickerSheet({
  open, onClose, questions, defaultName = '', tags = [], sourceResultId, sourceTimestamp, quiz, onSaved,
}: Props) {
  const [root, setRoot] = useState<FileNode>(() => loadFileTree());
  const [browsing, setBrowsing] = useState(ROOT_ID);
  const [fileName, setFileName] = useState(defaultName);
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRoot(loadFileTree());
    setBrowsing(ROOT_ID);
    setFileName(defaultName || quiz?.quizTitle || '');
    setCreating(false);
    setNewFolderName('');
  }, [open, defaultName, quiz]);

  const currentFolder = useMemo(() => findNode(root, browsing), [root, browsing]);
  const subfolders = useMemo(
    () => (currentFolder?.children || []).filter(c => c.type === 'folder' && !isBookmarksFolder(c)),
    [currentFolder],
  );

  const syntheticResult: QuizResult = useMemo(() => quiz ?? ({
    id: sourceResultId,
    timestamp: sourceTimestamp ?? Date.now(),
    quizTitle: defaultName || 'Quiz',
    subject: tags[0],
    quizData: questions,
    userAnswers: [],
    totalQuestions: questions.length,
    correct: 0, wrong: 0, skipped: questions.length,
    gain: 0, penalty: 0, netScore: 0, maxScore: questions.length,
    score: 0, percentage: 0, accuracy: 0, timeTaken: 0,
  }), [quiz, sourceResultId, sourceTimestamp, defaultName, tags, questions]);

  const currentFiled = useMemo(() => getQuizFolders(syntheticResult, root), [syntheticResult, root]);
  const isAtRoot = browsing === ROOT_ID;
  const alreadyInHere = !isAtRoot && currentFiled.some(f => f.id === browsing);

  const handleSave = async () => {
    if (isAtRoot) {
      toast.info('Open or create a folder first — Home is Unfiled');
      return;
    }
    if (!fileName.trim()) { toast.error('Enter a name'); return; }
    if (saving) return;
    setSaving(true);
    try {
      const targetRef = quiz ?? { id: sourceResultId, timestamp: sourceTimestamp ?? 0, quizData: questions };
      const qs = questions.length > 0 ? questions : await loadQuizQuestions(targetRef);
      const live = loadFileTree();
      const folderName = findNode(live, browsing)?.name || currentFolder?.name || 'folder';
      const res = fileQuizInFolder(live, syntheticResult, browsing, qs, fileName.trim());
      setRoot({ ...res.tree });

      if (res.action === 'added') {
        if (qs.length === 0) toast.warning(`Filed in “${folderName}”, but its questions could not be loaded (offline?). They will fill in automatically.`);
        else toast.success(`📁 Filed in “${folderName}”`);
        onSaved?.();
        onClose();
      } else if (res.action === 'moved') {
        toast.success(`📁 Moved to “${folderName}”`);
        onSaved?.();
        onClose();
      } else if (res.action === 'same') {
        toast.info(`Already in “${folderName}”`);
        onSaved?.();
        onClose();
      } else {
        toast.error('Could not file quiz in this folder');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFolder = () => {
    if (!newFolderName.trim()) return;
    const live = loadFileTree();
    const createdId = addFolder(live, browsing, newFolderName.trim());
    if (!createdId) {
      toast.error('Enter a valid folder name');
      return;
    }
    setRoot({ ...live });
    setBrowsing(createdId);
    setCreating(false);
    setNewFolderName('');
    toast.success(`📁 Created “${findNode(live, createdId)?.name || newFolderName.trim()}”`);
  };

  const navigateUp = () => {
    if (browsing === ROOT_ID) return;
    function findParent(node: FileNode, id: string): string | null {
      if (node.children) {
        for (const c of node.children) {
          if (c.id === id) return node.id;
          const f = findParent(c, id);
          if (f) return f;
        }
      }
      return null;
    }
    const parentId = findParent(root, browsing);
    setBrowsing(parentId || ROOT_ID);
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="bg-card border-border text-foreground rounded-2xl max-w-sm max-h-[80vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border flex-shrink-0">
          <DialogTitle className="text-foreground font-bold flex items-center gap-2">
            <FolderPlus className="w-5 h-5 text-primary" />
            {currentFiled.length > 0 ? 'Move to Folder' : 'File in Folder'}
          </DialogTitle>
          {currentFiled.length > 0 && (
            <p className="text-[11px] font-semibold text-emerald-500 flex items-center gap-1 mt-1">
              <Folder className="w-3 h-3" /> Currently in: {currentFiled[0].path.join(' / ')}
            </p>
          )}
        </DialogHeader>

        {/* File name input */}
        <div className="px-5 pt-3">
          <label className="text-[10px] font-black text-foreground/40 uppercase tracking-widest mb-1.5 block">File Name</label>
          <input
            value={fileName}
            onChange={e => setFileName(e.target.value.slice(0, 60))}
            placeholder="Quiz name…"
            autoFocus
            className="w-full bg-muted/30 border border-border focus:border-primary/40 rounded-xl px-3 py-2.5 text-sm text-foreground placeholder-foreground/25 focus:outline-none transition-colors"
          />
          <p className="text-[10px] text-foreground/35 mt-1">
            {quiz?.totalQuestions ?? questions.length} questions
          </p>
        </div>

        {/* Folder browser */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-1.5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 min-w-0">
              {!isAtRoot && (
                <button type="button" onClick={navigateUp}
                  className="w-7 h-7 rounded-lg bg-foreground/5 border border-border flex items-center justify-center text-foreground/40 hover:text-foreground transition-all active:scale-90">
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
              <div className="flex items-center gap-1.5 min-w-0">
                <Home className="w-3.5 h-3.5 text-foreground/30 shrink-0" />
                <span className="text-xs font-bold text-foreground/60 truncate">
                  {isAtRoot ? 'Home (Unfiled)' : currentFolder?.name}
                </span>
              </div>
            </div>
            <button type="button" onClick={() => setCreating(true)}
              className="flex items-center gap-1 text-[10px] font-bold text-primary/80 hover:text-primary bg-primary/10 border border-primary/20 px-2.5 py-1.5 rounded-lg transition-all active:scale-95 shrink-0">
              <Plus className="w-3 h-3" /> New Folder
            </button>
          </div>

          {creating && (
            <div className="flex gap-2 mb-2 animate-fade-in">
              <input
                value={newFolderName}
                onChange={e => setNewFolderName(e.target.value.slice(0, 40))}
                placeholder="Folder name…"
                autoFocus
                onKeyDown={e => e.key === 'Enter' && handleCreateFolder()}
                className="flex-1 bg-muted/30 border border-border focus:border-primary/40 rounded-lg px-3 py-2 text-xs text-foreground placeholder-foreground/25 focus:outline-none"
              />
              <button type="button" onClick={handleCreateFolder} disabled={!newFolderName.trim()}
                className="text-xs font-bold text-primary bg-primary/10 border border-primary/20 px-3 rounded-lg disabled:opacity-30">
                Create
              </button>
              <button type="button" onClick={() => { setCreating(false); setNewFolderName(''); }}
                className="text-xs text-foreground/40 px-2">✕</button>
            </div>
          )}

          {/* File here (only inside real folders, never root Home) */}
          {isAtRoot ? (
            <div className="w-full flex items-center gap-2 px-3.5 py-2.5 text-[11px] font-semibold text-foreground/50 bg-foreground/[0.03] border border-dashed border-border rounded-xl">
              Select a folder below or tap <strong className="text-primary">+ New Folder</strong>
            </div>
          ) : (
            <button type="button" onClick={handleSave} disabled={!fileName.trim() || saving}
              className={`w-full flex items-center gap-2.5 px-3.5 py-3 text-xs font-bold rounded-xl border transition-all active:scale-[0.98] disabled:opacity-30 ${
                alreadyInHere
                  ? 'text-emerald-500 bg-emerald-500/10 border-emerald-500/25'
                  : 'text-primary bg-primary/10 border-primary/20 hover:bg-primary/15'
              }`}>
              <Check className="w-4 h-4" />
              {alreadyInHere ? `Already in ${currentFolder?.name}` : currentFiled.length > 0 ? `Move to ${currentFolder?.name}` : `File in ${currentFolder?.name}`}
            </button>
          )}

          {subfolders.length > 0 && (
            <p className="text-[9px] font-black text-foreground/25 uppercase tracking-widest mt-3 mb-1">Folders</p>
          )}
          {subfolders.map(f => {
            const isCurrent = currentFiled.some(cf => cf.id === f.id);
            return (
              <button type="button" key={f.id} onClick={() => setBrowsing(f.id)}
                className="w-full flex items-center gap-2.5 px-3.5 py-3 text-xs font-semibold text-foreground/75 hover:bg-foreground/5 rounded-xl border border-transparent hover:border-border transition-all">
                <span className="text-base">{f.icon || '📁'}</span>
                <span className="flex-1 text-left truncate">{f.name}</span>
                {isCurrent && <span className="text-[9px] font-black text-emerald-500 bg-emerald-500/10 px-1.5 py-0.5 rounded">Current</span>}
                <span className="text-[9px] text-foreground/30">{(f.children?.length || 0)} items</span>
                <ChevronRight className="w-3.5 h-3.5 text-foreground/25" />
              </button>
            );
          })}
          {subfolders.length === 0 && !creating && (
            <p className="text-center text-[10px] text-foreground/30 py-3">No subfolders here — {isAtRoot ? 'create one above' : 'file here or create a subfolder'}</p>
          )}
        </div>

        <DialogFooter className="px-5 py-3 border-t border-border flex-shrink-0">
          <button type="button" onClick={onClose} className="text-xs font-bold text-foreground/50 hover:text-foreground px-4 py-2 rounded-xl border border-border transition-all">Cancel</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

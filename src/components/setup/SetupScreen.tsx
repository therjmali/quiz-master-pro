import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import QuizPreview from './QuizPreview';
import ImageAttachPanel from './ImageAttachPanel';
import { KIND_META, COPY_PROMPT_ALL_TYPES, COPY_PROMPT_IMAGE_ONLY, COPY_PROMPT_TEXT_ONLY, questionImageVersion, subscribeQuestionImages } from '../../question';
import { scanBookImagePlaceholders } from '../../question/visualParse';
import { Clipboard, Upload, X, Rocket, Play, BookOpen, Loader2, FileText, FileSpreadsheet, ChevronDown, ChevronRight, Camera, Check, Sparkles, ArrowRight, SlidersHorizontal, Image as ImageIcon, Link2, Scissors, AlertTriangle, Maximize2, Minimize2, FileCode, RotateCcw, Wand2, Trash2, Pencil, Eye } from 'lucide-react';
import { idbGet, idbSet, idbDelete } from '../../utils/indexedDB';
import { toast } from 'sonner';
import { usePersistedState } from '../../hooks/usePersistedState';
import { hapticTap } from '../../utils/haptics';
import { QuizQuestion, QuizSettings, UploadedFile, QuizResult, AIPrefs, RationalePrefs, AIMode, type QuestionKind } from '../../types/quiz';
import { localOfflineParser, looksLikeMCQ, hasMcqMarkers, preprocessRawQuizInput, parseMcqText, MCQ_SAMPLE } from '../../utils/quizParser';
import { applyBatchVisualAttachments, scanEditorVisualTargets, insertVisualIntoTarget, autoMatchUploadedAssetsToText } from '../../question/visualTarget';
import TargetedVisualModal, { type VisualCandidate } from './TargetedVisualModal';
import { getUserApiKeys } from '../../utils/apiKeys';
import { loadFileTree, createFile, ROOT_ID, saveFileTree, findNode, FileNode } from '../../utils/fileTree';
import { getHistorySync, setHistory } from '../../utils/historyStore';
import SettingsPanel from './SettingsPanel';
import SubjectManager from './SubjectManager';
import { syncSubjectsFromHistory, getUserSubjects } from '../../utils/subjects';
import ShuffleControlsButton from '../ShuffleControlsButton';
import AISourceControls from '../AISourceControls';
import { readClipboardRich, writeClipboardText } from '../../platform/clipboard';
import { AssetStorageService } from '../../storage/AssetStorageService';
import { processBatchUploadFiles, ACCEPTED_UPLOAD_EXTENSIONS, type HtmlExtractionPreview, type MissingLocalRef } from '../../visuals/importers';
import AddUrlPopover from './AddUrlPopover';
import HtmlImportModal from './HtmlImportModal';
import MissingAssetFixModal from './MissingAssetFixModal';
import BookImageQueueBar, { type BookQueueItem } from './BookImageQueueBar';
import BookCropperModal from './BookCropperModal';
import Overlay, { OverlayBody, OverlayFooter, OverlayHeader } from '../ui/Overlay';

import BulkImportModal from './BulkImportModal';
import PhotoQuizModal from './PhotoQuizModal';
import QuizExportImportModal from '../QuizExportImportModal';
import HighlighterView from './HighlighterView';
import GenerationErrorCard from './GenerationErrorCard';
import FormatGuideModal from './FormatGuideModal';
import { generateQuiz } from 'zitejs/api';
import { TEMPLATES_EVENT, applyTemplateToSettings, getDefaultTemplate, getTemplates, isTemplateActive, loadTemplateStore, templateDescription, templateRationale, type QuizTemplate } from '../../utils/quizTemplates';
import { FeatureVisibility } from '../../hooks/useProfileStore';

interface Props {
  /** opens Settings -> Templates (add, edit, delete, set the default) */
  onOpenTemplates?: () => void;
  settings: QuizSettings;
  onSettingsChange: (s: QuizSettings) => void;
  onStartQuiz: (questions: QuizQuestion[], targetFolderId?: string | null) => void;
  history: QuizResult[];
  hasSavedSession?: boolean;
  onResumeSession?: () => void;
  onDiscardSession?: () => void;
  aiPrefs: AIPrefs;
  onAiPrefsChange: (p: AIPrefs) => void;
  rationalePrefs: RationalePrefs;
  onRationalePrefsChange: (p: RationalePrefs) => void;
  onReportHelperChange: (m: AIMode) => void;
  /** True when user came here from an active quiz to edit settings */
  isEditingActiveQuiz?: boolean;
  /** Callback to go back to the active quiz with updated settings */
  onReturnToQuiz?: () => void;
  /** Feature visibility toggles from settings */
  featureVisibility?: FeatureVisibility;
  /** Opens Profile → API Keys */
  onOpenApiKeys?: () => void;
}

const QUIZ_TYPES = [
  { emoji: '🎯', label: 'Daily Practice' },
  { emoji: '📚', label: 'Chapter Review' },
  { emoji: '📝', label: 'Mock Exam' },
  { emoji: '✏️', label: 'Class Test' },
  { emoji: '🔁', label: 'Revision Quiz' },
];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-black text-foreground/40 uppercase tracking-[0.12em] mb-2.5 flex items-center gap-1.5">
      {children}
    </p>
  );
}

/**
 * Quick templates: Default · Practice · Exam (and any you add in Settings -> Templates). One tap applies the whole
 * set of rules. The default one is applied by itself when you paste questions, so a plain Start just works.
 */
function TemplateSlider({ settings, onApply, rationalePrefs, onManage }: {
  settings: QuizSettings;
  onApply: (t: QuizTemplate) => void;
  rationalePrefs: RationalePrefs;
  onManage?: () => void;
}) {
  const [open, setOpen] = usePersistedState<boolean>('templates_open', true);
  const [, bump] = useState(0);
  useEffect(() => {
    const on = () => bump(n => n + 1);
    window.addEventListener(TEMPLATES_EVENT, on);
    return () => window.removeEventListener(TEMPLATES_EVENT, on);
  }, []);
  const templates = getTemplates();
  const defaultId = loadTemplateStore().defaultId;
  const active = templates.find(t => isTemplateActive(t, settings, rationalePrefs));

  return (
    <div data-testid="template-slider">
      <div className="flex items-center justify-between mb-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1.5">
          <ChevronDown className={`w-3.5 h-3.5 text-foreground/40 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden />
          <span className="text-[10px] font-black text-foreground/40 uppercase tracking-[0.12em]">🎮 Quick Mode</span>
          <span className="text-[10px] font-black text-primary/70 bg-primary/10 px-1.5 py-0.5 rounded-full">{templates.length}</span>
        </button>
        <div className="flex items-center gap-2">
          {active && <span className="text-[10px] font-bold text-foreground/45" data-testid="template-active-name">{active.emoji} {active.name}</span>}
          {onManage && <button type="button" onClick={onManage} data-testid="template-manage" className="rounded-full border border-border px-2.5 py-1 text-[10px] font-bold text-foreground/60 active:scale-95">Manage</button>}
        </div>
      </div>
      {open && (
        <div className={`grid gap-2 ${templates.length <= 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'}`} role="radiogroup" aria-label="Quick mode templates">
          {templates.map(t => {
            const on = active?.id === t.id;
            return (
              <button key={t.id} type="button" role="radio" aria-checked={on} data-testid={`template-${t.id}`} data-active={on}
                onClick={() => { hapticTap(); onApply(t); }}
                className={`relative flex min-w-0 flex-col items-center gap-1 rounded-2xl border px-2 py-3 text-center transition-all active:scale-[0.97] ${on ? 'border-primary/60 bg-primary/12 ring-2 ring-primary/25' : 'border-border bg-foreground/[0.04] hover:bg-foreground/[0.07]'}`}>
                {t.id === defaultId && <span className="absolute right-1.5 top-1.5 rounded-full bg-primary/15 px-1.5 py-px text-[8px] font-black uppercase tracking-wider text-primary" data-testid={`template-default-${t.id}`}>★ Default</span>}
                <span className="text-2xl leading-none" aria-hidden>{t.emoji}</span>
                <span className="max-w-full truncate text-[0.8rem] font-black text-foreground">{t.name}</span>
                <span className="line-clamp-2 text-[10px] font-semibold leading-tight text-foreground/50">{templateDescription(t)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Compact horizontal folder selector grid */
function FolderSelector({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string | null) => void }) {
  const tree = loadFileTree();
  const rootFolders = (tree.children || []).filter(c => c.type === 'folder');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (rootFolders.length === 0) return null;

  const expandedNode = expandedId ? findNode(tree, expandedId) : null;
  const subfolders = expandedNode?.children?.filter(c => c.type === 'folder') || [];

  return (
    <div>
      <SectionLabel>📁 Save to Folder <span className="text-foreground/20 normal-case font-normal tracking-normal">— optional</span></SectionLabel>
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
        <button
          onClick={() => { onSelect(null); setExpandedId(null); }}
          className={`flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold px-3 py-2 rounded-xl border transition-all active:scale-95 ${
            !selectedId ? 'bg-primary/15 border-primary/35 text-foreground' : 'bg-foreground/[0.04] border-border text-foreground/45 hover:text-foreground/65'
          }`}
        >
          <span className="text-sm">🏠</span> None
        </button>
        {rootFolders.map(f => {
          const isSelected = selectedId === f.id;
          const hasChildren = (f.children || []).some(c => c.type === 'folder');
          return (
            <button
              key={f.id}
              onClick={() => {
                if (hasChildren) {
                  setExpandedId(prev => prev === f.id ? null : f.id);
                }
                onSelect(f.id);
              }}
              className={`flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold px-3 py-2 rounded-xl border transition-all active:scale-95 ${
                isSelected ? 'bg-primary/15 border-primary/35 text-foreground' : 'bg-foreground/[0.04] border-border text-foreground/45 hover:text-foreground/65'
              }`}
            >
              <span className="text-sm">{f.icon || '📁'}</span>
              <span className="max-w-[80px] truncate">{f.name}</span>
              {hasChildren && <ChevronDown className={`w-3 h-3 transition-transform ${expandedId === f.id ? 'rotate-180' : ''}`} />}
            </button>
          );
        })}
      </div>
      {expandedId && subfolders.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 mt-2 ml-4 -mx-1 px-1 animate-fade-in">
          {subfolders.map(sf => (
            <button
              key={sf.id}
              onClick={() => onSelect(sf.id)}
              className={`flex-shrink-0 flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1.5 rounded-lg border transition-all active:scale-95 ${
                selectedId === sf.id ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' : 'bg-foreground/[0.03] border-border text-foreground/40 hover:text-foreground/60'
              }`}
            >
              <span className="text-xs">{sf.icon || '📂'}</span>
              <span className="max-w-[70px] truncate">{sf.name}</span>
            </button>
          ))}
        </div>
      )}
      {selectedId && (() => {
        const node = findNode(tree, selectedId);
        return node ? (
          <p className="text-[10px] text-emerald-400/70 mt-1.5 ml-1 font-semibold">
            ✓ Quiz will be saved to &ldquo;{node.name}&rdquo;
          </p>
        ) : null;
      })()}
    </div>
  );
}

/** Interactive Prompt Suite picker: Text Only, Image / Visual Only, or Both (15 Types). */
function CopyPromptButton() {
  const [open, setOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<'text' | 'visual' | 'both' | null>(null);

  const copyMode = (mode: 'text' | 'visual' | 'both') => {
    const payload =
      mode === 'text' ? COPY_PROMPT_TEXT_ONLY
        : mode === 'visual' ? COPY_PROMPT_IMAGE_ONLY
          : COPY_PROMPT_ALL_TYPES;
    const label = mode === 'text' ? 'Text-Only' : mode === 'visual' ? 'Image / Visual' : 'Both (Text + Visual)';
    writeClipboardText(payload).then(() => {
      setCopiedId(mode);
      toast.success(`📋 ${label} MCQ prompt copied!`);
      setTimeout(() => { setCopiedId(null); setOpen(false); }, 900);
    }).catch(() => toast.error('Copy failed'));
  };

  return (
    <div className="relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className={`flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold px-3 py-2 rounded-xl transition-all active:scale-95 shadow-sm border relative overflow-hidden whitespace-nowrap ${
          copiedId
            ? 'bg-emerald-600 border-emerald-500/40 text-white shadow-emerald-500/20'
            : 'text-primary-foreground bg-gradient-to-r from-primary to-primary/85 border-primary/35 shadow-primary/25 hover:shadow-md'
        }`}
        style={{ minHeight: 0, minWidth: 0 }}
        title="Copy tailored MCQ prompts (Text only, Image only, or Both)"
      >
        {copiedId ? (
          <>
            <Check className="w-3.5 h-3.5" />
            <span>Copied!</span>
          </>
        ) : (
          <>
            <span className="relative z-10">📋</span>
            <span className="relative z-10">AI Prompt</span>
            <ChevronDown className={`w-3 h-3 relative z-10 transition-transform ${open ? 'rotate-180' : ''}`} />
          </>
        )}
      </button>

      {open && (
        <Overlay open={open} onClose={() => setOpen(false)} kind="center" layer="dialog" className="max-w-sm" label="Choose MCQ Prompt Type">
          <OverlayHeader
            title="Copy MCQ Generator Prompt"
            subtitle="Tailored for ChatGPT, Claude & Gemini"
            icon={<Sparkles className="h-4 w-4 text-primary" />}
            onClose={() => setOpen(false)}
          />
          <OverlayBody className="space-y-2">
            {([
              { id: 'text' as const, emoji: '📝', title: 'Text Only MCQs', desc: 'Clean plain-text & clinical reasoning questions (zero image tags)', tone: 'border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300' },
              { id: 'visual' as const, emoji: '🖼️', title: 'Image / Visual MCQs Only', desc: 'Inline SVG diagrams, HTML clinical lab panels, [IMG:] & visual options', tone: 'border-sky-500/35 bg-sky-500/[0.08] text-sky-700 dark:text-sky-300' },
              { id: 'both' as const, emoji: '⚡', title: 'Both (Text + Visual · 15 Types)', desc: 'Complete exam generator covering all 15 formats and visuals', tone: 'border-primary/35 bg-primary/[0.08] text-primary' },
            ]).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => copyMode(opt.id)}
                className={`flex w-full items-start gap-2.5 rounded-2xl border p-3 text-left transition-all active:scale-[0.98] ${opt.tone}`}
              >
                <span className="text-lg leading-none mt-0.5">{opt.emoji}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black">{opt.title}</p>
                  <p className="mt-0.5 text-[10.5px] opacity-80 leading-snug">{opt.desc}</p>
                </div>
                {copiedId === opt.id ? <Check className="h-4 w-4 shrink-0 mt-1" /> : <ArrowRight className="h-3.5 w-3.5 shrink-0 mt-1 opacity-60" />}
              </button>
            ))}
          </OverlayBody>
        </Overlay>
      )}
    </div>
  );
}

export default function SetupScreen({
  settings, onSettingsChange, onStartQuiz, history,
  hasSavedSession, onResumeSession, onDiscardSession,
  aiPrefs, onAiPrefsChange,
  rationalePrefs, onRationalePrefsChange, onReportHelperChange,
  isEditingActiveQuiz, onReturnToQuiz, featureVisibility, onOpenApiKeys,
  onOpenTemplates,
}: Props) {
  const [text, setText] = useState(() => {
    try {
      const saved = localStorage.getItem('qmp_input') || '';
      return saved === '__IDB__' ? '' : saved;
    } catch { return ''; }
  });
  const hasSavedDraft = !text.trim() && (() => {
    try { const raw = localStorage.getItem('qmp_input'); return !!raw && raw !== '__IDB__' && !!raw.trim(); } catch { return false; }
  })();
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [showPhotoQuiz, setShowPhotoQuiz] = useState(false);
  const [showExportImport, setShowExportImport] = useState(false);
  const [showHighlighter, setShowHighlighter] = useState(false);
  const [showFormatGuide, setShowFormatGuide] = useState(false);
  const [formatGuideSection, setFormatGuideSection] = useState<'format' | 'types'>('format');
  const [showAddUrl, setShowAddUrl] = useState(false);
  const [showCropper, setShowCropper] = useState(false);
  const [cropTargetId, setCropTargetId] = useState<string | undefined>(undefined);
  const [htmlPreviews, setHtmlPreviews] = useState<HtmlExtractionPreview[]>([]);
  const [missingRefs, setMissingRefs] = useState<MissingLocalRef[]>([]);
  const [attachedBookItems, setAttachedBookItems] = useState<Record<string, BookQueueItem>>({});
  const [showBookWarning, setShowBookWarning] = useState(false);
  const [expandedEditor, setExpandedEditor] = useState(false);
  const [targetVisualOpen, setTargetVisualOpen] = useState(false);
  const [targetVisualMode, setTargetVisualMode] = useState<'image' | 'url' | 'visual_file'>('image');
  const [targetVisualCandidate, setTargetVisualCandidate] = useState<VisualCandidate | null>(null);
  const [inspectFilter, setInspectFilter] = useState<QuestionKind | 'issues' | 'all' | null>(null);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  // Track whether user manually selected subject/folder (never override manual)
  const manualSubjectRef = useRef(false);
  const manualFolderRef = useRef(false);
  const [autoMatchedFolderName, setAutoMatchedFolderName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const visualFileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const zenTextareaRef = useRef<HTMLTextAreaElement>(null);
  const quizTitleInputRef = useRef<HTMLInputElement>(null);

  // Hydrate oversized (10k-question) draft from IndexedDB if stored there
  useEffect(() => {
    try {
      if (localStorage.getItem('qmp_input') === '__IDB__') {
        idbGet<string>('qmp_input_idb').then(v => { if (v) setText(v); }).catch(() => {});
      }
    } catch { /* ignore */ }
  }, []);

  // Suggest "Daily Practice" only on fresh initial creation if user didn't explicitly clear Quiz Name
  useEffect(() => {
    let cleared = false;
    try { cleared = sessionStorage.getItem('qmp_title_cleared') === '1'; } catch {}
    if (!settings.quizTitle && !isEditingActiveQuiz && !cleared) {
      onSettingsChange({ ...settings, quizTitle: 'Daily Practice' });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-focus textarea on mount (only if no active quiz editing)
  useEffect(() => {
    if (!isEditingActiveQuiz && !hasSavedSession) {
      const t = setTimeout(() => textareaRef.current?.focus(), 300);
      return () => clearTimeout(t);
    }
  }, []); // eslint-disable-line

  useEffect(() => {
    try {
      if (!text) {
        localStorage.removeItem('qmp_input');
        idbDelete('qmp_input_idb').catch(() => {});
      } else if (text.length > 400_000) {
        localStorage.setItem('qmp_input', '__IDB__');
        idbSet('qmp_input_idb', text).catch(() => {});
      } else {
        localStorage.setItem('qmp_input', text);
      }
    } catch {
      idbSet('qmp_input_idb', text).catch(() => {});
    }
  }, [text]);

  const clearQuestionsOnly = useCallback((recordUndo = false) => {
    if (recordUndo && text) setUndoStack(s => [...s.slice(-9), text]);
    setText('');
    setFiles([]);
    setAttachedBookItems({});
    setError('');
    setShowPreviewModal(false);
    try { localStorage.removeItem('qmp_input'); } catch {}
    idbDelete('qmp_input_idb').catch(() => {});
  }, [text]);

  const launchCreatedQuiz = useCallback((questions: QuizQuestion[], folderId?: string | null) => {
    clearQuestionsOnly(false);
    onStartQuiz(questions, folderId);
  }, [clearQuestionsOnly, onStartQuiz]);

  // ── Sync subjects from history on mount ──
  useEffect(() => {
    try {
      const raw = getHistorySync();
      if (raw) {
        const parsed = raw;
        if (Array.isArray(parsed)) {
          syncSubjectsFromHistory(parsed);
        }
      }
    } catch { /* ignore */ }
  }, []);

  // ── Smart auto-select Subject & Folder from quiz title ──
  const prevAutoMatchTitle = useRef('');
  useEffect(() => {
    const title = settings.quizTitle?.trim();
    if (!title || title.length < 2) {
      setAutoMatchedFolderName(null);
      return;
    }
    if (prevAutoMatchTitle.current === title) return;
    prevAutoMatchTitle.current = title;

    // Normalize: split title into tokens (letters/digits), lowercase
    const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/gi, ' ').trim();
    const titleNorm = normalize(title);
    const titleTokens = titleNorm.split(/\s+/).filter(t => t.length >= 2);

    // Match against subjects
    if (!manualSubjectRef.current && !settings.subject) {
      const subjects = getUserSubjects();
      for (const subj of subjects) {
        const subjNorm = normalize(subj);
        // Exact token match — a subject token must appear in the title
        if (titleTokens.some(t => t === subjNorm || subjNorm.includes(t) && t.length >= 3) || titleNorm.includes(subjNorm)) {
          set({ subject: subj });
          toast.success(`🎯 Auto-detected subject: ${subj}`, { duration: 2000, id: 'auto-subject' });
          break;
        }
      }
    }

    // Match against top-level folders
    if (!manualFolderRef.current && !targetFolderId) {
      try {
        const tree = loadFileTree();
        const rootFolders = (tree.children || []).filter(c => c.type === 'folder');
        for (const folder of rootFolders) {
          const folderNorm = normalize(folder.name);
          if (folderNorm.length < 2) continue;
          // Check if any title token exactly matches folder name (or vice versa)
          const match = titleTokens.some(t => t === folderNorm || (t.length >= 3 && folderNorm === t)) || titleNorm.includes(folderNorm);
          if (match) {
            setTargetFolderId(folder.id);
            setAutoMatchedFolderName(folder.name);
            toast.success(`📁 Auto-selected folder: ${folder.name}`, { duration: 2000, id: 'auto-folder' });
            break;
          }
          // Also check subfolders (one level deep)
          for (const sub of (folder.children || []).filter(c => c.type === 'folder')) {
            const subNorm = normalize(sub.name);
            if (subNorm.length < 2) continue;
            if (titleTokens.some(t => t === subNorm || (t.length >= 3 && subNorm === t)) || titleNorm.includes(subNorm)) {
              setTargetFolderId(sub.id);
              setAutoMatchedFolderName(`${folder.name} / ${sub.name}`);
              toast.success(`📁 Auto-selected: ${folder.name} / ${sub.name}`, { duration: 2000, id: 'auto-folder' });
              break;
            }
          }
          if (targetFolderId) break;
        }
      } catch {}
    }
  }, [settings.quizTitle]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Live "how many questions were detected" while pasting (adaptive debounce for up to 10k Qs) ──
  const [debouncedText, setDebouncedText] = useState(text);
  useEffect(() => {
    const delay = text.length > 80_000 ? 600 : 280;
    const t = setTimeout(() => setDebouncedText(text), delay);
    return () => clearTimeout(t);
  }, [text]);
  // A question that names a picture waits for it: attaching the picture re-reads the text.
  const [imgVersion, setImgVersion] = useState(questionImageVersion());
  useEffect(() => subscribeQuestionImages(() => setImgVersion(questionImageVersion())), []);
  const [showAllIssues, setShowAllIssues] = useState(false);
  const detection = useMemo(() => {
    const raw = debouncedText;
    if (raw.trim().length <= 20) return null;
    const { questions, issues, duplicates, kinds, needsImages } = parseMcqText(raw);
    const words = (raw.trim().match(/\S+/g) || []).length;
    return { total: questions.length, questions, issues, duplicates, kinds, needsImages, words, pending: raw !== text };
  }, [debouncedText, text, imgVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-detect Topic & Subject from pasted text ──
  const autoDetectedForTextRef = useRef('');
  useEffect(() => {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length < 30) return;
    // Only detect once per unique text content (first 200 chars as fingerprint)
    const fingerprint = trimmed.slice(0, 200);
    if (autoDetectedForTextRef.current === fingerprint) return;

    const lines = text.split('\n').slice(0, 30);
    let detectedTopic = '';
    let detectedSubject = '';

    for (const line of lines) {
      const tl = line.trim();
      const sepChars = String.fromCharCode(45,58,61,0x2013,0x2014);
      const topicMatch = tl.match(new RegExp('^(?:Topic|Title|Chapter|Unit|Lesson)\\s*[' + sepChars + ']\\s*(.+)', 'i'));
      if (topicMatch && topicMatch[1].trim() && !detectedTopic) {
        detectedTopic = topicMatch[1].trim().replace(/^\*+|\*+$/g, '').slice(0, 60);
      }
      const subjectMatch = tl.match(new RegExp('^(?:Subject|Sub|Course|Class|Stream)\\s*[' + sepChars + ']\\s*(.+)', 'i'));
      if (subjectMatch && subjectMatch[1].trim() && !detectedSubject) {
        detectedSubject = subjectMatch[1].trim().replace(/^\*+|\*+$/g, '').slice(0, 30);
      }
    }

    if (detectedTopic || detectedSubject) {
      autoDetectedForTextRef.current = fingerprint;
      const patch: Partial<QuizSettings> = {};
      const parts: string[] = [];

      if (detectedTopic && !settings.quizTitle) {
        patch.quizTitle = detectedTopic;
        parts.push(detectedTopic);
      }
      if (detectedSubject && !settings.subject) {
        patch.subject = detectedSubject;
        parts.push(detectedSubject);
      }

      if (Object.keys(patch).length > 0) {
        onSettingsChange({ ...settings, ...patch });
        toast.success(`✨ Auto-detected: ${parts.join(' · ')}`, { duration: 3000 });
      }
    }
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset auto-detect when text is cleared
  useEffect(() => {
    if (!text.trim()) autoDetectedForTextRef.current = '';
  }, [text]);

  // ── Quick-mode templates ──
  // Latest values for timers/effects (a timeout must not act on stale props).
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const ratRef = useRef(rationalePrefs); ratRef.current = rationalePrefs;
  // Set once you pick a template or change a rule by hand: from then on the default template stays out of the way.
  const rulesTouchedRef = useRef(false);
  const RULE_FREE_KEYS: (keyof QuizSettings)[] = ['quizTitle', 'subject'];
  const touchedBy = (patch: Partial<QuizSettings>) => { if ((Object.keys(patch) as (keyof QuizSettings)[]).some(k => !RULE_FREE_KEYS.includes(k))) rulesTouchedRef.current = true; };
  const set = (patch: Partial<QuizSettings>) => { touchedBy(patch); onSettingsChange({ ...settings, ...patch }); };
  const userSettingsChange = (next: QuizSettings) => {
    const cur = settingsRef.current;
    const diff: Partial<QuizSettings> = {};
    (Object.keys(next) as (keyof QuizSettings)[]).forEach(k => { if (next[k] !== cur[k]) (diff as Record<string, unknown>)[k] = next[k]; });
    touchedBy(diff);
    onSettingsChange(next);
  };

  const applyTemplate = useCallback((t: QuizTemplate, silent = false) => {
    rulesTouchedRef.current = true;
    onSettingsChange(applyTemplateToSettings(settingsRef.current, t));
    const rat = templateRationale(t);
    if (rat) onRationalePrefsChange({ ...ratRef.current, ...rat });
    if (!silent) toast.success(`${t.emoji} ${t.name} template applied`, { duration: 2200 });
  }, [onSettingsChange, onRationalePrefsChange]);

  // Paste questions into an empty form and press Start: the DEFAULT template is what runs (unless you picked something).
  const hasText = text.trim().length > 0;
  const formWasEmptyRef = useRef(!hasText);
  const [defaultNote, setDefaultNote] = useState<{ id: string; label: string } | null>(null);
  useEffect(() => {
    if (!hasText) { rulesTouchedRef.current = false; formWasEmptyRef.current = true; setDefaultNote(null); return; }
    if (formWasEmptyRef.current && !rulesTouchedRef.current && !isEditingActiveQuiz) {
      formWasEmptyRef.current = false;
      // after the auto-detect of title/subject has landed, so neither overwrites the other
      const id = window.setTimeout(() => {
        if (rulesTouchedRef.current) return;
        const t = getDefaultTemplate();
        applyTemplate(t, true);
        rulesTouchedRef.current = false; // applying the default is not "touching" the rules
        setDefaultNote({ id: t.id, label: `${t.emoji} ${t.name} template` });
      }, 80);
      return () => window.clearTimeout(id);
    }
  }, [hasText]); // eslint-disable-line react-hooks/exhaustive-deps

  const getFileMimeType = (file: File): string => {
    if (file.type && file.type !== 'application/octet-stream') return file.type;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const map: Record<string, string> = {
      pdf: 'application/pdf',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      doc: 'application/msword',
      txt: 'text/plain',
      md: 'text/markdown',
      jpg: 'image/jpeg', jpeg: 'image/jpeg',
      png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    };
    return map[ext] || 'application/octet-stream';
  };

  const isTextFile = (file: File): boolean => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    return ext === 'txt' || ext === 'md' || file.type === 'text/plain' || file.type === 'text/markdown';
  };

  const handleIncomingFiles = async (incoming: File[]) => {
    if (incoming.length === 0) return;

    const aiOnlyFiles: File[] = [];
    const visualBatchFiles: File[] = [];
    for (const f of incoming) {
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.pdf') || lower.endsWith('.doc') || lower.endsWith('.docx')) {
        aiOnlyFiles.push(f);
      } else {
        visualBatchFiles.push(f);
      }
    }

    if (aiOnlyFiles.length > 0) {
      if (files.length + aiOnlyFiles.length > 5) {
        toast.error('Max 5 document files.');
      } else {
        aiOnlyFiles.forEach(file => {
          if (file.size > 10 * 1024 * 1024) { toast.error(`${file.name} exceeds 10MB`); return; }
          const reader = new FileReader();
          reader.onload = ev => {
            const b64 = (ev.target?.result as string).split(',')[1];
            const mimeType = getFileMimeType(file);
            setFiles(p => [...p, { base64: b64, mimeType, name: file.name, size: file.size }]);
          };
          reader.readAsDataURL(file);
        });
      }
    }

    if (visualBatchFiles.length > 0) {
      try {
        const res = await processBatchUploadFiles(visualBatchFiles);
        for (const err of res.errors) toast.error(err);

        // Auto-resolve `[IMAGE_001]` / `[IMG: femur.png]` against current editor text if filenames match
        const consumedRefs = new Set<string>();
        if (res.storedAssets.length > 0 && text.trim()) {
          const matched = autoMatchUploadedAssetsToText(text, res.storedAssets);
          if (matched.matchedCount > 0) {
            for (const a of res.storedAssets) {
              if (matched.text.includes(`[IMG: ${a.ref}]`) && !text.includes(a.ref)) consumedRefs.add(a.ref);
            }
            setText(matched.text);
            toast.success(`🖼️ Auto-matched ${matched.matchedCount} image placeholder${matched.matchedCount === 1 ? '' : 's'}!`);
          }
        }

        if (res.textSnippets.length > 0) {
          insertSnippet(res.textSnippets.join('\n\n'));
        }

        const remainingTags = res.standaloneAssetTags.filter(tag => {
          const m = tag.match(/\[IMG:\s*([^\]]+)\]/i);
          return !m || !consumedRefs.has(m[1].trim());
        });

        const hasTargets = res.textSnippets.length === 0 && scanEditorVisualTargets(text).length > 0;
        if (remainingTags.length > 0) {
          if (remainingTags.length === 1 && hasTargets && res.storedAssets.length > 0) {
            const firstAsset = res.storedAssets.find(a => remainingTags[0].includes(a.ref)) ?? res.storedAssets[0];
            setTargetVisualCandidate({
              snippet: remainingTags[0],
              previewUrl: firstAsset?.ref,
              label: firstAsset?.filename || 'Uploaded image',
              kind: firstAsset?.mimeType === 'image/svg+xml' ? 'svg' : 'image',
            });
            setTargetVisualMode('image');
            setTargetVisualOpen(true);
          } else {
            insertSnippet(remainingTags.join('\n'));
            toast.success(`🖼️ Attached ${remainingTags.length} visual asset${remainingTags.length === 1 ? '' : 's'}`);
          }
        }
        if (res.healedCount > 0) {
          toast.success(`🩹 Auto-healed ${res.healedCount} local image reference${res.healedCount === 1 ? '' : 's'}`);
        }
        if (res.htmlPreviews.length > 0) {
          setHtmlPreviews(res.htmlPreviews);
        }
        if (res.missingRefs.length > 0) {
          setMissingRefs(res.missingRefs);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to process uploaded files');
      }
    }
  };

  const handleFileAdd = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newFiles = Array.from(e.target.files || []);
    void handleIncomingFiles(newFiles);
    if (fileRef.current) fileRef.current.value = '';
    if (imageRef.current) imageRef.current.value = '';
    if (visualFileRef.current) visualFileRef.current.value = '';
  };

  const visualTargets = useMemo(
    () => (debouncedText.length > 600_000 ? [] : scanEditorVisualTargets(debouncedText)),
    [debouncedText],
  );

  const pendingJumpLineRef = useRef<number | null>(null);

  const jumpToEditorLine = useCallback((lineOneBased: number, openZen = false) => {
    if (openZen && !expandedEditor) {
      pendingJumpLineRef.current = lineOneBased;
      setExpandedEditor(true);
      return;
    }
    const el = ((openZen || expandedEditor) ? zenTextareaRef.current : textareaRef.current) ?? textareaRef.current;
    if (!el) return;
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const idx = Math.max(0, Math.min(lines.length - 1, lineOneBased - 1));
    let start = 0;
    for (let i = 0; i < idx; i++) start += lines[i].length + 1;
    const end = start + (lines[idx]?.length ?? 0);
    el.focus();
    try { el.setSelectionRange(start, end); } catch { /* noop */ }
    const ratio = lines.length > 0 ? idx / lines.length : 0;
    el.scrollTop = Math.max(0, Math.round(el.scrollHeight * ratio - el.clientHeight * 0.3));
  }, [expandedEditor, text]);

  // Notice: also handle jumping to line when Zen MCQ Editor finishes opening
  useEffect(() => {
    if (!expandedEditor || pendingJumpLineRef.current === null) return;
    const targetLine = pendingJumpLineRef.current;
    pendingJumpLineRef.current = null;
    const id = window.setTimeout(() => jumpToEditorLine(targetLine, true), 110);
    return () => window.clearTimeout(id);
  }, [expandedEditor, jumpToEditorLine]);

  const openBottomVisualPicker = (mode: 'image' | 'url' | 'visual_file') => {
    setTargetVisualCandidate(null);
    if (mode === 'url' || scanEditorVisualTargets(text).length > 0) {
      setTargetVisualMode(mode);
      setTargetVisualOpen(true);
      return;
    }
    if (mode === 'visual_file') { visualFileRef.current?.click(); return; }
    setTargetVisualMode('image');
    setTargetVisualOpen(true);
  };

  const insertSnippet = (snippet: string, keepFocus = false) => {
    const clean = snippet.trim();
    if (!clean) return;
    const el = (expandedEditor ? zenTextareaRef.current : textareaRef.current) ?? textareaRef.current;
    setUndoStack(s => [...s.slice(-9), text]);
    let nextCursorPos: number | null = null;
    setText(prev => {
      if (!prev.trim()) {
        nextCursorPos = clean.length;
        return clean;
      }
      if (el && (document.activeElement === el || keepFocus) && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const needLeading = start > 0 && prev[start - 1] !== '\n' ? '\n' : '';
        const needTrailing = end < prev.length && prev[end] !== '\n' ? '\n' : '';
        const inserted = needLeading + clean + needTrailing;
        nextCursorPos = start + inserted.length;
        return prev.slice(0, start) + inserted + prev.slice(end);
      }
      const joined = `${prev.trimEnd()}\n\n${clean}`;
      nextCursorPos = joined.length;
      return joined;
    });
    setError('');
    if (keepFocus && el) {
      window.requestAnimationFrame(() => {
        el.focus();
        if (nextCursorPos !== null) {
          try { el.setSelectionRange(nextCursorPos, nextCursorPos); } catch { /* noop */ }
        }
      });
    }
  };

  const handleUndo = () => {
    setUndoStack(prev => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      setText(last);
      toast('↩️ Undone');
      return prev.slice(0, -1);
    });
  };

  const hasWrapperCode = useMemo(
    () => text.trim().length > 0 && preprocessRawQuizInput(text).trim() !== text.trim(),
    [text],
  );

  const handleCleanWrapper = () => {
    const cleaned = preprocessRawQuizInput(text).trim();
    if (cleaned && cleaned !== text.trim()) {
      setUndoStack(s => [...s.slice(-9), text]);
      setText(cleaned);
      toast.success('✨ Cleaned script wrapper & formatting');
    }
  };

  useEffect(() => {
    if (!expandedEditor) return;
    const id = window.setTimeout(() => {
      const el = zenTextareaRef.current;
      if (!el) return;
      el.focus();
      const inlinePos = textareaRef.current?.selectionStart;
      const pos = typeof inlinePos === 'number' && inlinePos <= el.value.length ? inlinePos : el.value.length;
      try { el.setSelectionRange(pos, pos); } catch { /* noop */ }
    }, 80);
    return () => window.clearTimeout(id);
  }, [expandedEditor]);

  const bookQueueItems: BookQueueItem[] = useMemo(() => {
    const liveMatches = text.includes('[IMG_NEEDED') ? scanBookImagePlaceholders(text) : [];
    const merged: BookQueueItem[] = [];
    // Include previously attached items whose asset tag still lives in the editor text
    for (const attached of Object.values(attachedBookItems)) {
      if (attached.attachedRef && text.includes(`[IMG: ${attached.attachedRef}]`)) {
        merged.push(attached);
      }
    }
    for (const m of liveMatches) {
      if (!merged.some(it => it.id === m.placeholder.id)) {
        merged.push({
          id: m.placeholder.id,
          index: m.placeholder.index,
          page: m.placeholder.page,
          description: m.placeholder.description,
          rawTag: m.placeholder.raw,
        });
      }
    }
    return merged.sort((a, b) => a.index - b.index);
  }, [text, attachedBookItems]);

  const unresolvedBookCount = useMemo(
    () => bookQueueItems.filter(it => !it.attachedRef).length,
    [bookQueueItems],
  );
  const showCropAction = bookQueueItems.length > 0 || (detection?.needsImages?.length ?? 0) > 0;
  const pendingCropTotal = unresolvedBookCount + (detection?.needsImages?.length ?? 0);

  const handleAssignBookAsset = (item: BookQueueItem, assetRef: string) => {
    setText(prev => {
      if (item.attachedRef && prev.includes(`[IMG: ${item.attachedRef}]`)) {
        return prev.replace(`[IMG: ${item.attachedRef}]`, `[IMG: ${assetRef}]`);
      }
      if (prev.includes(item.rawTag)) {
        return prev.replace(item.rawTag, `[IMG: ${assetRef}]`);
      }
      return prev;
    });
    setAttachedBookItems(prev => ({
      ...prev,
      [item.id]: { ...item, attachedRef: assetRef },
    }));
  };

  const handleDetachBookAsset = (item: BookQueueItem) => {
    if (!item.attachedRef) return;
    setText(prev => prev.replace(`[IMG: ${item.attachedRef}]`, item.rawTag));
    setAttachedBookItems(prev => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
  };

  const handleSmartClipboardPasteButton = async () => {
    try {
      const res = await readClipboardRich();
      if (res.kind === 'image') {
        const rec = await AssetStorageService.storeProcessedImage(res.blob, res.filename);
        insertSnippet(`[IMG: ${rec.ref}]`);
        toast.success('📋 Image pasted & optimized!');
        return;
      }
      if (res.kind === 'html') {
        const cleaned = await AssetStorageService.cleanupBase64InText(res.html, { asImgTag: true });
        if (cleaned.replacedCount > 0) {
          insertSnippet(cleaned.text);
          toast.success(`📋 Pasted & extracted ${cleaned.replacedCount} embedded image(s)!`);
          return;
        }
        const txt = res.text || res.html;
        if (txt.trim()) {
          insertSnippet(txt);
          toast.success('Pasted!');
          return;
        }
      }
      if (res.kind === 'text' && res.text.trim()) {
        const cleaned = await AssetStorageService.cleanupBase64InText(res.text, { asImgTag: true });
        insertSnippet(cleaned.text);
        toast.success(cleaned.replacedCount > 0 ? `Pasted & stored ${cleaned.replacedCount} image(s)!` : 'Pasted!');
        return;
      }
      toast.error('Clipboard is empty');
    } catch {
      toast.error('Clipboard blocked — long-press the box and tap Paste (Ctrl+V on a computer).');
    }
  };

  const handleTextareaPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;

    const imageFiles = Array.from(dt.files || []).filter(f => f.type.startsWith('image/') || IMAGE_NAME_RE.test(f.name));
    if (imageFiles.length === 0 && dt.items) {
      for (const item of Array.from(dt.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      for (const f of imageFiles) {
        try {
          const rec = await AssetStorageService.storeProcessedImage(f, f.name || `screenshot-${Date.now()}.png`);
          insertSnippet(`[IMG: ${rec.ref}]`);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to store pasted image');
        }
      }
      toast.success(`🖼️ Stored ${imageFiles.length} pasted image${imageFiles.length === 1 ? '' : 's'}!`);
      return;
    }

    const html = dt.getData('text/html');
    const plain = dt.getData('text/plain');
    if ((html && /data:image\//i.test(html)) || (plain && /data:image\//i.test(plain))) {
      e.preventDefault();
      const targetStr = plain && /data:image\//i.test(plain) ? plain : html;
      const cleaned = await AssetStorageService.cleanupBase64InText(targetStr, { asImgTag: true });
      insertSnippet(cleaned.text);
      if (cleaned.replacedCount > 0) {
        toast.success(`Extracted ${cleaned.replacedCount} inline Base64 image(s) to offline storage!`);
      }
    }
  };

  const IMAGE_NAME_RE = /\.(png|jpe?g|webp|gif|svg)$/i;

  const startQuizFlow = async () => {
    if (!text.trim() && files.length === 0) { setError('Paste text or upload a file first.'); return; }
    setLoading(true); setError(''); setRetryCount(0);
    const mcqDetected = !files.length && (looksLikeMCQ(text) || hasMcqMarkers(text));
    try {
      let questions: QuizQuestion[] = [];
      if (mcqDetected) {
        // Strict Offline Direct MCQ Parser lock — NEVER fall back to external AI generation
        try {
          questions = localOfflineParser(text);
        } catch (parseErr: any) {
          const msg = String(parseErr?.message || 'Could not parse formatted MCQs. Check the issue list above.');
          setError(msg);
          toast.error(msg);
          setLoading(false);
          return;
        }
      } else if (aiPrefs.quizHelper !== 'off') {
        const userKeys = getUserApiKeys();
        const useCustomKey = aiPrefs.quizHelper === 'cloud';
        const data = await generateQuiz({
          text: text || undefined,
          files: files.map(f => ({ base64: f.base64, mimeType: f.mimeType })),
          difficulty: settings.difficulty,
          promptMode: aiPrefs.promptMode || 'both',
          userGeminiKey: useCustomKey ? (userKeys.gemini || undefined) : undefined,
          userCohereKey: useCustomKey ? (userKeys.cohere || undefined) : undefined,
          userOpenaiKey: useCustomKey ? (userKeys.openai || undefined) : undefined,
        });
        questions = data.questions as QuizQuestion[];
        // Auto-fill topic/subject from AI response if not already set
        const firstWithTopic = data.questions.find((q: any) => q.topic?.trim());
        const firstWithSubject = data.questions.find((q: any) => q.subject?.trim());
        if (firstWithTopic && !settings.quizTitle) {
          set({ quizTitle: (firstWithTopic as any).topic.trim().slice(0, 60) });
        }
        if (firstWithSubject && !settings.subject) {
          set({ subject: (firstWithSubject as any).subject.trim().slice(0, 30) });
        }
      } else {
        try { questions = localOfflineParser(text); } catch {}
        if (!questions.length) {
          setError('🚫 AI is off. Paste MCQs in the required format (Q1(E). Question · (a)–(d) · Answer - (b) text · Rationale -) and they will load instantly.');
          setLoading(false);
          return;
        }
      }
      const filtered = settings.difficulty === 'all' ? questions : questions.filter(q => q.difficulty === settings.difficulty);
      if (filtered.length === 0 && questions.length > 0) {
        toast('No questions matched that difficulty. Using all.');
        launchCreatedQuiz(questions, targetFolderId);
      } else {
        launchCreatedQuiz(filtered.length > 0 ? filtered : questions, targetFolderId);
      }
    } catch (e: any) {
      // ── Offline fallback: try local parser when AI fails ──
      if (text.trim() && (looksLikeMCQ(text) || hasMcqMarkers(text))) {
        try {
          const fallbackQs = localOfflineParser(text);
          if (fallbackQs.length > 0) {
            toast.success(`⚡ AI unavailable — parsed ${fallbackQs.length} questions offline!`);
            const filtered = settings.difficulty === 'all' ? fallbackQs : fallbackQs.filter(q => q.difficulty === settings.difficulty);
            launchCreatedQuiz(filtered.length > 0 ? filtered : fallbackQs, targetFolderId);
            setLoading(false);
            return;
          }
        } catch { /* fallback also failed, show original error */ }
      }
      setRetryCount(prev => prev + 1);
      const msg = String(e?.message || '');
      if (msg.includes('quota') || msg.includes('spending cap') || msg.includes('billing') || msg.includes('🚫')) {
        setError('🚫 AI quota exceeded.');
      } else if (msg.includes('timed out') || msg.includes('⏱️')) {
        setError('⏱️ AI timed out.');
      } else if (msg.includes('overloaded')) {
        setError('AI service is busy.');
      } else {
        setError(msg || 'Failed to generate quiz.');
      }
    } finally { setLoading(false); }
  };

  const handleGenerate = () => {
    if (!text.trim() && files.length === 0) { setError('Paste text or upload a file first.'); return; }
    if (unresolvedBookCount > 0) {
      setShowBookWarning(true);
      return;
    }
    void startQuizFlow();
  };

  const hasContent = text.trim().length > 0 || files.length > 0;
  const isOfflineLockedMcq = !files.length && hasContent && (looksLikeMCQ(text) || hasMcqMarkers(text));

  const ctaTitle = loading
    ? 'Preparing quiz…'
    : detection && detection.total > 0
      ? `Start Quiz (${detection.total} Ready)`
      : isOfflineLockedMcq
        ? 'Check MCQ Format'
        : 'Generate & Start';

  const ctaSub = loading
    ? 'Building your questions — this can take a few seconds'
    : !hasContent
      ? 'Paste or upload something to begin'
      : detection && detection.total > 0
        ? `${detection.total} question${detection.total !== 1 ? 's' : ''} ready · offline instant mode`
        : isOfflineLockedMcq
          ? `${detection?.issues.length || 'Format'} issue(s) to fix · Offline MCQ Mode locked`
          : files.length > 0 && !text.trim()
            ? `${files.length} file${files.length !== 1 ? 's' : ''} attached · AI will build the quiz`
            : detection
              ? `${detection.words.toLocaleString()} words · AI will generate questions`
              : 'Ready when you are';

  return (
    <div className="w-full space-y-4 cq-page">

      {/* ── Editing Active Quiz Banner ── */}
      {isEditingActiveQuiz && onReturnToQuiz && (
        <div className="flex flex-col xs:flex-row items-start xs:items-center gap-3 bg-amber-500/10 border-2 border-amber-500/30 rounded-2xl px-4 py-4 animate-fade-in">
          <div className="flex items-center gap-3 flex-1">
            <span className="text-xl flex-shrink-0">⚙️</span>
            <div>
              <p className="font-black text-foreground text-sm">Editing Active Quiz</p>
              <p className="text-xs text-foreground/50 mt-0.5">
                Modify your settings below, then return to your quiz.
              </p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0 w-full xs:w-auto">
            <button
              onClick={() => { if (onDiscardSession) onDiscardSession(); }}
              className="flex-1 xs:flex-none text-xs text-foreground/35 hover:text-foreground/70 px-3 py-2.5 rounded-xl border border-border transition-colors"
            >
              Discard Quiz
            </button>
            <button
              onClick={onReturnToQuiz}
              className="flex-1 xs:flex-none flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm px-5 py-2.5 rounded-xl transition-all shadow-lg shadow-amber-500/25 active:scale-[0.98]"
            >
              <Play className="w-4 h-4" /> Return to Quiz
            </button>
          </div>
        </div>
      )}

      {/* ── Session Recovery Banner (normal — not mid-edit) ── */}
      {hasSavedSession && !isEditingActiveQuiz && onResumeSession && (
        <div className="flex flex-col xs:flex-row items-start xs:items-center gap-3 bg-primary/10 border border-primary/20 rounded-2xl px-4 py-4">
          <div className="flex items-center gap-3 flex-1">
            <span className="text-xl flex-shrink-0">💾</span>
            <div>
              <p className="font-black text-foreground text-sm">Quiz in progress</p>
              <p className="text-xs text-foreground/50 mt-0.5">Resume where you left off, or start fresh.</p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0 w-full xs:w-auto">
            <button
              onClick={() => { if (onDiscardSession) onDiscardSession(); else { localStorage.removeItem('qmp_active_session'); window.location.reload(); } }}
              className="flex-1 xs:flex-none text-xs text-foreground/35 hover:text-foreground/70 px-3 py-2.5 rounded-xl border border-border transition-colors"
            >
              Discard
            </button>
            <button
              onClick={onResumeSession}
              className="flex-1 xs:flex-none flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm px-5 py-2.5 rounded-xl transition-all shadow-lg shadow-primary/25 active:scale-[0.98]"
            >
              <Play className="w-4 h-4" /> Resume
            </button>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      <BulkImportModal
        open={showBulkImport}
        onClose={() => setShowBulkImport(false)}
        onImport={onStartQuiz}
        onSaveAsCollection={(qs, name) => {
          createFile(loadFileTree(), ROOT_ID, name, qs, settings.subject ? [settings.subject] : []);
        }}
      />

      {/* Highlighter View */}
      {showHighlighter && (
        <div className="glass-card p-5 mb-4">
          <HighlighterView
            text={text}
            onGenerate={async (highlighted) => {
              setShowHighlighter(false);
              setText(highlighted);
              // Trigger generate with the highlighted text
            }}
            onClose={() => setShowHighlighter(false)}
            loading={loading}
          />
        </div>
      )}

      {/* Format Guide Modal (with 15-type 1-tap sample inserter) */}
      <FormatGuideModal
        open={showFormatGuide}
        onClose={() => setShowFormatGuide(false)}
        initialSection={formatGuideSection}
        onInsertSample={(sampleText, title) => {
          insertSnippet(sampleText);
          setShowFormatGuide(false);
          toast.success(`⚡ Inserted ${title} template`);
        }}
      />

      {/* Targeted Visual Attachment Modal (Q1..Q20+ / Case / Rationale / Option + Batch Numbered URLs) */}
      <TargetedVisualModal
        open={targetVisualOpen}
        mode={targetVisualMode}
        rawText={text}
        preloaded={targetVisualCandidate}
        onClose={() => { setTargetVisualOpen(false); setTargetVisualCandidate(null); }}
        onAttach={(targetId, slot, snippet, optKey) => {
          setUndoStack(s => [...s.slice(-9), text]);
          setText(prev => insertVisualIntoTarget(prev, targetId, slot, snippet, optKey));
          setError('');
        }}
        onBatchAttach={(entries) => {
          setUndoStack(s => [...s.slice(-9), text]);
          let resultCount = 0;
          let missingQs: number[] = [];
          setText(prev => {
            const res = applyBatchVisualAttachments(prev, entries);
            resultCount = res.attachedCount;
            missingQs = res.missingQuestions;
            return res.text;
          });
          setError('');
          if (missingQs.length > 0) {
            toast.warning(`Attached ${resultCount} image(s); Q${missingQs.join(', Q')} not found in editor`);
          } else {
            toast.success(`🖼️ Attached ${resultCount} verified image${resultCount === 1 ? '' : 's'} cleanly!`);
          }
        }}
        onInsertAtCursor={(snippet) => insertSnippet(snippet)}
      />

      {/* Interactive Question Type & Validation Issue Inspector (tap any type chip like 🚫 1 NOT / EXCEPT) */}
      <Overlay
        open={inspectFilter !== null && !!detection}
        onClose={() => setInspectFilter(null)}
        kind="sheet"
        layer="sheet"
        className="max-w-2xl"
        label="Inspect Detected Questions & Errors"
      >
        <OverlayHeader
          title="Question Inspector & Quick Edit"
          subtitle={
            inspectFilter === 'issues'
              ? `${detection?.issues.length ?? 0} question error(s) — tap Jump & Fix to edit exact line`
              : `${detection?.total ?? 0} valid questions detected — tap any question to edit`
          }
          icon={<Wand2 className="h-4 w-4 text-primary" />}
          onClose={() => setInspectFilter(null)}
        />
        <OverlayBody className="space-y-3">
          {detection && (
            <>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => setInspectFilter('all')}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-[10.5px] font-black whitespace-nowrap ${
                    inspectFilter === 'all' ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-foreground/[0.04] text-foreground/70'
                  }`}
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  All ({detection.total})
                </button>
                {(Object.entries(detection.kinds) as [QuestionKind, number][]).map(([k, n]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setInspectFilter(k)}
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[10.5px] font-black whitespace-nowrap ${
                      inspectFilter === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-foreground/[0.04] text-foreground/70'
                    }`}
                    style={{ minHeight: 0, minWidth: 0 }}
                  >
                    {KIND_META[k].emoji} {n} {KIND_META[k].label}
                  </button>
                ))}
                {detection.issues.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setInspectFilter('issues')}
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[10.5px] font-black whitespace-nowrap ${
                      inspectFilter === 'issues'
                        ? 'border-rose-500 bg-rose-500 text-white'
                        : 'border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                    }`}
                    style={{ minHeight: 0, minWidth: 0 }}
                  >
                    ⚠️ Errors ({detection.issues.length})
                  </button>
                )}
              </div>

              {inspectFilter === 'issues' ? (
                <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1 thin-scrollbar">
                  {detection.issues.map(iss => (
                    <div key={`${iss.label}-${iss.line}`} className="flex items-start justify-between gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/[0.06] p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-md bg-rose-500 px-1.5 py-0.5 text-[10px] font-black text-white">{iss.label}</span>
                          <span className="text-[10.5px] font-bold text-foreground/55">Line {iss.line}</span>
                        </div>
                        <p className="mt-1 text-xs font-bold text-rose-600 dark:text-rose-400">{iss.reason}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectFilter(null);
                          jumpToEditorLine(iss.line, true);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-[11px] font-black text-primary-foreground active:scale-95"
                        style={{ minHeight: 0, minWidth: 0 }}
                      >
                        <Pencil className="w-3 h-3" /> Edit Line {iss.line}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1 thin-scrollbar">
                  {(() => {
                    const qTargets = visualTargets.filter(t => t.kind === 'question');
                    const rows = detection.questions
                      .map((qq, idx) => {
                        const kind: QuestionKind = qq.kind || 'single';
                        const normStem = String(qq.question || '').toLowerCase().replace(/\s+/g, ' ').slice(0, 32);
                        const vt = qTargets.find(t => normStem && t.title.toLowerCase().replace(/\s+/g, ' ').includes(normStem.slice(0, 18))) ?? qTargets[idx];
                        const cueMatch = kind === 'negative'
                          ? (qq.question.match(/\b(NOT|EXCEPT|INCORRECT|FALSE|LEAST|CONTRAINDICATED)\b/i)?.[0]?.toUpperCase() || 'Negative keyword')
                          : kind === 'clinical'
                            ? (qq.question.match(/\b(FIRST|INITIAL|IMMEDIATE|BEST|MOST)\b/i)?.[0]?.toUpperCase() || 'Priority cue')
                            : null;
                        return { qq, idx, kind, vt, cueMatch };
                      })
                      .filter(r => inspectFilter === 'all' || r.kind === inspectFilter);

                    if (!rows.length) {
                      return <p className="py-6 text-center text-xs text-foreground/55">No matching questions in this filter.</p>;
                    }

                    return rows.map(({ qq, idx, kind, vt, cueMatch }) => {
                      const qLabel = vt?.label || `Q${idx + 1}`;
                      const startLine = vt ? vt.startLine + 1 : 1;
                      return (
                        <div key={`${qLabel}-${idx}`} className="rounded-2xl border border-border bg-foreground/[0.025] p-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="rounded-md bg-primary px-2 py-0.5 text-[10px] font-black text-primary-foreground">{qLabel}</span>
                              <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-bold text-foreground/70">
                                {KIND_META[kind].emoji} {KIND_META[kind].label}
                              </span>
                              <span className="text-[10px] font-semibold text-foreground/45">Line {startLine}</span>
                              {cueMatch && (
                                <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-black text-amber-700 dark:text-amber-300">
                                  Cue: &ldquo;{cueMatch}&rdquo;
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setInspectFilter(null);
                                jumpToEditorLine(startLine, true);
                              }}
                              className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-primary/15 border border-primary/30 px-2.5 py-1 text-[10.5px] font-black text-primary active:scale-95"
                              style={{ minHeight: 0, minWidth: 0 }}
                            >
                              <Pencil className="w-3 h-3" /> Edit {qLabel}
                            </button>
                          </div>
                          <p className="text-xs font-medium text-foreground/85 leading-relaxed line-clamp-3">{qq.question}</p>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </>
          )}
        </OverlayBody>
      </Overlay>

      {/* Expandable 85vh Zen Full-View Drawer (focuses keyboard editor directly) */}
      <Overlay
        open={expandedEditor}
        onClose={() => setExpandedEditor(false)}
        kind="sheet"
        layer="sheet"
        className="max-w-3xl"
        label="Expanded Quiz Editor"
        initialFocus={zenTextareaRef as unknown as React.RefObject<HTMLElement>}
        hideClose
      >
        <div className="flex h-[85vh] max-h-[88vh] flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-black text-foreground">MCQ Editor</span>
              <button
                type="button"
                onClick={() => { setExpandedEditor(false); setInspectFilter('all'); }}
                className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-black text-emerald-600 dark:text-emerald-400"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                {detection?.total ?? 0} Valid • {detection ? Object.keys(detection.kinds).length : 0} Types
              </button>
              {(detection?.issues.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => { setExpandedEditor(false); setInspectFilter('issues'); }}
                  className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-black text-amber-600 dark:text-amber-400"
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  {detection!.issues.length} Issues ↗
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1 rounded-xl border border-foreground/10 bg-foreground/5 px-2.5 py-1.5 text-[11px] font-bold text-foreground/75"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Upload className="w-3.5 h-3.5" /> Upload
              </button>
              <button
                type="button"
                onClick={() => void handleSmartClipboardPasteButton()}
                className="flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-black text-emerald-700 dark:text-emerald-300"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Clipboard className="w-3.5 h-3.5" /> Paste
              </button>
              {text && (
                <button
                  type="button"
                  onClick={() => clearQuestionsOnly(true)}
                  className="flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/14 px-2.5 py-1.5 text-[11px] font-black text-rose-600 dark:text-rose-400"
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> 🗑️ Clear
                </button>
              )}
              {undoStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  aria-label="Undo edit"
                  className="flex items-center gap-1 rounded-xl border border-foreground/10 bg-foreground/5 px-2 py-1.5 text-[11px] font-bold text-foreground/75"
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setExpandedEditor(false)}
                className="flex items-center gap-1 rounded-xl bg-primary px-2.5 py-1.5 text-[11px] font-black text-primary-foreground"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Minimize2 className="w-3.5 h-3.5" /> Done
              </button>
            </div>
          </div>

          {visualTargets.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-border/40 px-4 py-2 shrink-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-foreground/40 shrink-0 mr-1">Jump:</span>
              {visualTargets.slice(0, 120).map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => jumpToEditorLine(t.startLine + 1)}
                  className={`shrink-0 rounded-lg border px-2 py-1 text-[10.5px] font-bold transition-all ${
                    t.hasPendingImage
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-border bg-foreground/[0.03] text-foreground/75 hover:border-primary/40'
                  }`}
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-0 p-3 sm:p-4 flex flex-col gap-2">
            <textarea
              ref={zenTextareaRef}
              data-overlay-autofocus
              value={text}
              onChange={e => { setText(e.target.value); setError(''); }}
              onPaste={(e) => void handleTextareaPaste(e)}
              disabled={loading}
              placeholder={`Type or paste your MCQs directly here…\n\n${MCQ_SAMPLE}`}
              className="flex-1 w-full resize-none rounded-2xl border border-foreground/[0.1] bg-foreground/[0.03] p-4 font-mono text-sm leading-relaxed text-foreground placeholder-foreground/25 focus:border-primary/50 focus:outline-none thin-scrollbar"
              style={{ fontSize: '15px' }}
            />

            {/* Direct keyboard quick-insert bar inside Zen Editor */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5 shrink-0">
              {hasWrapperCode && (
                <button
                  type="button"
                  onClick={handleCleanWrapper}
                  className="shrink-0 flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/12 px-2.5 py-1 text-[10.5px] font-black text-amber-700 dark:text-amber-300 whitespace-nowrap"
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  <Wand2 className="w-3 h-3" /> Clean Script Wrapper
                </button>
              )}
              {[
                { label: `+ Q${(detection?.total ?? 0) + 1}`, code: `Q${(detection?.total ?? 0) + 1}(M). ` },
                { label: '+ (a)-(d)', code: '(a) \n(b) \n(c) \n(d) ' },
                { label: '+ Answer', code: 'Answer - (a) ' },
                { label: '+ Rationale', code: 'Rationale -\n📖 - ' },
                { label: '+ Blank', code: '_____' },
                { label: '+ Book Tag', code: '[IMG_NEEDED: #1 - Page 1, Figure]' },
              ].map(chip => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => insertSnippet(chip.code, true)}
                  className="shrink-0 rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1 text-[10.5px] font-bold text-foreground/75 hover:border-primary/40 active:scale-95 whitespace-nowrap"
                  style={{ minHeight: 0, minWidth: 0 }}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-border/60 px-3 sm:px-4 py-2.5 shrink-0">
            <div className="flex items-center gap-1 rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-1 w-full">
              <button
                type="button"
                onClick={() => openBottomVisualPicker('image')}
                className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold text-foreground/80 hover:bg-foreground/[0.05] active:scale-[0.98] transition-all whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <ImageIcon className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span className="truncate">Add Image</span>
              </button>
              <div className="h-4 w-px bg-border/60 shrink-0" />
              <button
                type="button"
                onClick={() => openBottomVisualPicker('url')}
                className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold text-foreground/80 hover:bg-foreground/[0.05] active:scale-[0.98] transition-all whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span className="truncate">Add URL</span>
              </button>
              <div className="h-4 w-px bg-border/60 shrink-0" />
              <button
                type="button"
                onClick={() => openBottomVisualPicker('visual_file')}
                className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold text-foreground/80 hover:bg-foreground/[0.05] active:scale-[0.98] transition-all whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <FileCode className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span className="truncate">Visual / Code</span>
              </button>
            </div>
            {showCropAction && (
              <button
                type="button"
                onClick={() => {
                  if (bookQueueItems.length > 0) setShowCropper(true);
                  else openBottomVisualPicker('image');
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-[11px] font-black text-amber-700 dark:text-amber-300"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Scissors className="w-3.5 h-3.5" /> Crop Book Images ({pendingCropTotal})
              </button>
            )}
          </div>
        </div>
      </Overlay>

      {/* Add External Image URL Popover */}
      <AddUrlPopover
        open={showAddUrl}
        onClose={() => setShowAddUrl(false)}
        onInsert={(tag) => { insertSnippet(tag); toast.success('🔗 Image URL added'); }}
      />

      {/* HTML File Extraction vs Visual Diagram Choice */}
      <HtmlImportModal
        previews={htmlPreviews}
        onClose={() => setHtmlPreviews([])}
        onApplyText={(snippet, msg) => { insertSnippet(snippet); toast.success(msg); }}
      />

      {/* Missing Relative Local Image Auto-Healer */}
      <MissingAssetFixModal
        missingRefs={missingRefs}
        onClose={() => setMissingRefs([])}
        onHealRef={(rawRef, localRef) => {
          setText(prev => prev.split(rawRef).join(localRef));
          toast.success(`🩹 Healed ${rawRef}`);
        }}
      />

      {/* Physical Book Page Batch Cropper */}
      <BookCropperModal
        open={showCropper}
        items={bookQueueItems}
        initialTargetId={cropTargetId}
        onClose={() => { setShowCropper(false); setCropTargetId(undefined); }}
        onAssignAsset={handleAssignBookAsset}
        onDetachItem={handleDetachBookAsset}
      />

      {/* Unresolved [IMG_NEEDED] Confirmation before starting quiz */}
      <Overlay open={showBookWarning} onClose={() => setShowBookWarning(false)} kind="center" layer="dialog" label="Missing Book Visuals">
        <OverlayHeader
          title="Missing Book Images"
          subtitle={`${unresolvedBookCount} question image${unresolvedBookCount === 1 ? '' : 's'} still pending`}
          icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}
          onClose={() => setShowBookWarning(false)}
        />
        <OverlayBody>
          <p className="text-xs leading-relaxed text-foreground/75">
            This quiz still has <strong>{unresolvedBookCount}</strong> unresolved <code>[IMG_NEEDED: ...]</code> placeholder{unresolvedBookCount === 1 ? '' : 's'}.
            You can crop the missing diagrams from your textbook pages now, or continue with placeholders shown.
          </p>
        </OverlayBody>
        <OverlayFooter>
          <button
            type="button"
            onClick={() => { setShowBookWarning(false); setShowCropper(true); }}
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-bold text-amber-700 dark:text-amber-300"
          >
            ✂️ Open Book Cropper
          </button>
          <button
            type="button"
            onClick={() => { setShowBookWarning(false); void startQuizFlow(); }}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground"
          >
            Proceed Anyway
          </button>
        </OverlayFooter>
      </Overlay>

      {/* Photo Quiz Modal (OCR) */}
      <PhotoQuizModal
        open={showPhotoQuiz}
        onClose={() => setShowPhotoQuiz(false)}
        onImport={onStartQuiz}
      />

      {/* Export & Import Modal */}
      <QuizExportImportModal
        open={showExportImport}
        onClose={() => setShowExportImport(false)}
        history={history}
        onStartQuiz={onStartQuiz}
        initialTab="import"
        onImportToHistory={(records) => {
          // Merge imported results into localStorage
          let existing: QuizResult[] = [];
          try { existing = getHistorySync(); } catch { /* */ }
          const merged = new Map<number, QuizResult>();
          for (const r of existing) merged.set(r.timestamp, r);
          for (const r of records) merged.set(r.timestamp, r);
          const arr = Array.from(merged.values()).sort((a, b) => b.timestamp - a.timestamp);
          setHistory(arr);
        }}
      />

      {/* Separate Preview Window Modal — opens on Preview tap without cluttering Create */}
      <Overlay
        open={showPreviewModal}
        onClose={() => setShowPreviewModal(false)}
        kind="sheet"
        layer="sheet"
        className="max-w-2xl"
        label="Quiz Preview"
      >
        <OverlayHeader
          title="Quiz Preview"
          subtitle={settings.quizTitle?.trim() || 'Inspect parsed questions & answer check'}
          icon={<Eye className="w-4 h-4 text-primary" />}
          onClose={() => setShowPreviewModal(false)}
        />
        <OverlayBody>
          <QuizPreview
            questions={detection?.questions ?? []}
            issues={detection?.issues.length ?? 0}
            duplicates={detection?.duplicates.length ?? 0}
            words={detection?.words ?? 0}
            text={debouncedText}
            fileNames={files.map(f => f.name)}
            pending={detection?.pending}
            quizTitle={settings.quizTitle}
            subject={settings.subject}
            inModal
          />
        </OverlayBody>
        <OverlayFooter>
          <div className="flex w-full items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreviewModal(false)}
              className="flex-1 rounded-xl border border-border bg-foreground/5 py-3 text-sm font-bold text-foreground/70 hover:bg-foreground/10"
            >
              Close
            </button>
            <button
              type="button"
              disabled={loading || !hasContent}
              onClick={() => { setShowPreviewModal(false); handleGenerate(); }}
              className="flex-[1.6] rounded-xl bg-primary py-3 text-sm font-black text-primary-foreground active:scale-[0.98] disabled:opacity-40"
            >
              {ctaTitle}
            </button>
          </div>
        </OverlayFooter>
      </Overlay>

      {/* ── Main Form Grid: Quiz Name + Content + Preview/Tools -> More Options -> Settings & Rules ── */}
      <div className="cq-grid">
      <div className="cq-main">

        {/* Section 1: Quiz Name & Questions Box */}
        <section className="cq-card">
        <CardHead icon={<FileText className="w-4 h-4" />} title="Quiz name & content" sub="Name it, upload or paste MCQs, then configure rules below" />
        <div className="cq-card-body space-y-3">
          {/* Quiz Name with cross (✕) clear button */}
          <div>
            <SectionLabel><BookOpen className="w-3 h-3" /> Quiz Name <span className="text-foreground/25 normal-case font-normal tracking-normal">— stays after quiz</span></SectionLabel>
            <div className="relative">
              <input
                ref={quizTitleInputRef}
                type="text"
                data-testid="quiz-title-input"
                value={settings.quizTitle}
                onChange={e => {
                  try { sessionStorage.removeItem('qmp_title_cleared'); } catch {}
                  set({ quizTitle: e.target.value.slice(0, 60) });
                }}
                placeholder="e.g. Chapter 5 · Mock Exam 1 · Daily Practice"
                maxLength={60}
                className="w-full bg-foreground/[0.04] border border-foreground/[0.08] hover:border-foreground/15 focus:border-primary/50 rounded-xl px-4 py-3.5 text-sm text-foreground placeholder-foreground/25 focus:outline-none transition-colors pr-24"
              />
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                <span className={`text-[10px] font-bold tabular-nums pointer-events-none ${settings.quizTitle.length > 50 ? 'text-amber-400' : 'text-foreground/25'}`}>
                  {settings.quizTitle.length}/60
                </span>
                {settings.quizTitle.length > 0 && (
                  <button
                    type="button"
                    data-testid="clear-quiz-name"
                    aria-label="Clear quiz name"
                    onClick={() => {
                      try { sessionStorage.setItem('qmp_title_cleared', '1'); } catch {}
                      set({ quizTitle: '' });
                      quizTitleInputRef.current?.focus();
                    }}
                    className="grid place-items-center w-7 h-7 rounded-full bg-foreground/[0.07] hover:bg-rose-500/15 text-foreground/60 hover:text-rose-500 transition-colors active:scale-90 cursor-pointer"
                    style={{ minHeight: 0, minWidth: 0 }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            {/* Quiz type chips — Horizontal Swipe Row */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -mx-1 px-1 scroll-smooth mt-3">
              {QUIZ_TYPES.map(s => {
                const full = s.label;
                const isActive = settings.quizTitle === full || settings.quizTitle === `${s.emoji} ${s.label}`;
                return (
                  <button
                    key={s.label}
                    onClick={() => {
                      if (isActive) {
                        try { sessionStorage.setItem('qmp_title_cleared', '1'); } catch {}
                        set({ quizTitle: '' });
                      } else {
                        try { sessionStorage.removeItem('qmp_title_cleared'); } catch {}
                        set({ quizTitle: full });
                      }
                    }}
                    className={`flex-shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold border px-3 py-2 rounded-xl transition-all active:scale-95 ${
                      isActive
                        ? 'bg-primary/20 border-primary/40 text-foreground shadow-sm'
                        : 'bg-foreground/[0.04] border-border text-foreground/50 hover:text-foreground/75'
                    }`}
                  >
                    <span className="text-sm leading-none">{s.emoji}</span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-px bg-foreground/[0.07]" />
          {/* Interactive 15-Type Cheat-Sheet Launcher — single straight line */}
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar whitespace-nowrap min-w-0">
              <span className="shrink-0 text-[9px] text-foreground/40 font-bold">Supports:</span>
              {['15 MCQ Types', 'IMG/SVG/HTML', 'TXT/MD/JSON'].map(t => (
                <span key={t} className="shrink-0 text-[9px] text-foreground/60 bg-foreground/[0.04] border border-foreground/[0.07] px-1.5 py-0.5 rounded-md font-semibold whitespace-nowrap">{t}</span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => { setFormatGuideSection('types'); setShowFormatGuide(true); }}
              className="shrink-0 text-[10px] font-black text-primary hover:underline whitespace-nowrap"
              style={{ minHeight: 0, minWidth: 0 }}
            >
              Templates (15) ↗
            </button>
          </div>

          {/* Hidden File Pickers shared by Split Toolbar & Zen Drawer */}
          <input
            ref={fileRef}
            type="file"
            accept={`${ACCEPTED_UPLOAD_EXTENSIONS.join(',')},application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document`}
            multiple
            className="hidden"
            onChange={handleFileAdd}
          />
          <input
            ref={imageRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.gif,.svg,image/*"
            multiple
            className="hidden"
            onChange={handleFileAdd}
          />
          <input
            ref={visualFileRef}
            type="file"
            accept=".svg,.html,.htm,.png,.jpg,.jpeg,.webp,.gif"
            multiple
            className="hidden"
            onChange={handleFileAdd}
          />

          {/* Primary Action Bar: Upload · Preview · Editor · Paste · Clear */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={loading}
              className="flex items-center gap-1.5 bg-foreground/[0.05] border border-foreground/12 text-foreground/85 text-xs font-bold py-2 px-2.5 rounded-xl transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
              style={{ minHeight: 0, minWidth: 0 }}
            >
              <Upload className="w-3.5 h-3.5 text-primary" /> <span>Upload</span>
            </button>
            <button
              type="button"
              data-testid="open-preview-btn"
              onClick={() => setShowPreviewModal(true)}
              disabled={loading}
              className={`flex items-center gap-1.5 border text-xs font-black py-2 px-2.5 rounded-xl transition-all active:scale-95 cursor-pointer ${
                hasContent
                  ? 'bg-primary/12 border-primary/35 text-primary hover:bg-primary/18'
                  : 'bg-foreground/[0.04] border-foreground/12 text-foreground/60 hover:text-foreground'
              }`}
              style={{ minHeight: 0, minWidth: 0 }}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
              {detection && detection.total > 0 && (
                <span className="rounded-full bg-primary text-primary-foreground px-1.5 py-0.2 text-[10px] font-black tabular-nums leading-tight">
                  {detection.total}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandedEditor(true);
                window.requestAnimationFrame(() => zenTextareaRef.current?.focus());
              }}
              className="flex items-center gap-1 rounded-xl border border-primary/25 bg-primary/[0.08] px-2.5 py-2 text-xs font-black text-primary transition-all active:scale-95 cursor-pointer"
              title="Open focused keyboard editor"
              style={{ minHeight: 0, minWidth: 0 }}
            >
              <Maximize2 className="w-3.5 h-3.5" /> <span>Editor</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSmartClipboardPasteButton()}
              disabled={loading}
              className="flex items-center gap-1.5 bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-black py-2 px-2.5 rounded-xl transition-all active:scale-95 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
              style={{ minHeight: 0, minWidth: 0 }}
            >
              <Clipboard className="w-3.5 h-3.5" /> <span>Paste</span>
            </button>
            {(text || files.length > 0) && (
              <button
                type="button"
                data-testid="clear-questions-btn"
                onClick={() => clearQuestionsOnly(true)}
                className="flex items-center gap-1 bg-rose-500/14 border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/22 text-xs font-black py-2 px-2.5 rounded-xl transition-all active:scale-95 cursor-pointer"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Trash2 className="w-3.5 h-3.5" /> <span>Clear</span>
              </button>
            )}
            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                aria-label="Undo last edit"
                className="flex items-center gap-1 bg-foreground/5 border border-foreground/10 text-foreground/65 text-xs font-bold py-2 px-2 rounded-xl transition-all active:scale-95"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            {hasSavedDraft && (
              <button
                type="button"
                onClick={() => { const draft = localStorage.getItem('qmp_input') || ''; setText(draft); toast.success('📝 Draft loaded!'); }}
                className="flex items-center gap-1 text-xs text-primary/70 hover:text-primary bg-primary/5 border border-primary/15 py-2 px-2 rounded-xl transition-all active:scale-95 font-bold"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                ↻ Draft
              </button>
            )}
          </div>

          {hasWrapperCode && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              <span className="truncate">💡 Script/Markdown wrapper detected around MCQs</span>
              <button
                type="button"
                onClick={handleCleanWrapper}
                className="shrink-0 flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[10.5px] font-black text-white active:scale-95"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Wand2 className="w-3 h-3" /> Clean Format
              </button>
            </div>
          )}

          {/* Physical Textbook Batch Image Queue */}
          <BookImageQueueBar
            items={bookQueueItems}
            onOpenCropper={(targetId) => { setCropTargetId(targetId); setShowCropper(true); }}
            onDetachItem={handleDetachBookAsset}
          />

          {/* Smart paste detection — live question count + ultra-premium intelligence strip */}
          {detection && (() => {
            const isMcq = detection.total > 0;
            const bad = detection.issues.length;
            const formatOnly = !isMcq && bad > 0; // tried the MCQ format, but no question is valid
            const estMins = isMcq ? Math.max(1, Math.round(detection.total * 0.75)) : 0;
            const dCounts = isMcq
              ? detection.questions.reduce(
                  (acc, qq) => {
                    if (qq.difficulty === 'easy') acc.e++;
                    else if (qq.difficulty === 'hard') acc.h++;
                    else acc.m++;
                    return acc;
                  },
                  { e: 0, m: 0, h: 0 },
                )
              : { e: 0, m: 0, h: 0 };
            return (
              <div className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold animate-fade-in space-y-1.5 ${
                isMcq
                  ? 'bg-emerald-500/8 border-emerald-500/20 text-emerald-500 dark:text-emerald-400'
                  : formatOnly
                    ? 'bg-amber-500/8 border-amber-500/25 text-amber-500 dark:text-amber-400'
                    : 'bg-primary/8 border-primary/20 text-primary/80'
              }`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm leading-none shrink-0">{isMcq ? '⚡' : formatOnly ? '⚠️' : '🤖'}</span>
                    {isMcq ? (
                      <span className={detection.pending ? 'opacity-60' : ''}>
                        <span className="text-base font-black tabular-nums">{detection.total}</span>{' '}
                        ready · offline instant
                      </span>
                    ) : formatOnly ? (
                      <span>No valid questions matched yet</span>
                    ) : (
                      <span>Notes · {detection.words.toLocaleString()} words (AI mode)</span>
                    )}
                  </div>
                  {isMcq && (
                    <span className="text-[10px] font-bold text-foreground/55 tabular-nums shrink-0">
                      ~{estMins}m · 🟢{dCounts.e} 🟡{dCounts.m} 🔴{dCounts.h}
                    </span>
                  )}
                </div>
                {isMcq && Object.keys(detection.kinds).length > 0 && (Object.keys(detection.kinds).length > 1 || !detection.kinds.single) && (
                  <div className="pl-6 flex flex-wrap gap-1.5" data-testid="detect-kinds">
                    {(Object.entries(detection.kinds) as [keyof typeof KIND_META, number][]).map(([k, n]) => {
                      const qTargets = visualTargets.filter(t => t.kind === 'question');
                      const matchingNums = n <= 3
                        ? detection.questions
                            .map((qq, idx) => {
                              if ((qq.kind || 'single') !== k) return null;
                              const normStem = String(qq.question || '').toLowerCase().replace(/\s+/g, ' ').slice(0, 28);
                              const vt = qTargets.find(t => normStem && t.title.toLowerCase().replace(/\s+/g, ' ').includes(normStem.slice(0, 16))) ?? qTargets[idx];
                              return vt?.label || `Q${idx + 1}`;
                            })
                            .filter(Boolean)
                        : [];
                      return (
                        <button
                          key={k}
                          type="button"
                          data-testid={`detect-kind-${k}`}
                          onClick={() => setInspectFilter(k)}
                          title={`Tap to inspect & edit ${KIND_META[k].label} question(s)`}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/[0.08] hover:bg-primary/15 px-2.5 py-0.5 text-[10.5px] font-black text-primary transition-all active:scale-95 cursor-pointer"
                          style={{ minHeight: 0, minWidth: 0 }}
                        >
                          <span aria-hidden>{KIND_META[k].emoji}</span>
                          <span>{n} {KIND_META[k].label}</span>
                          {matchingNums.length > 0 && (
                            <span className="ml-0.5 rounded bg-primary/15 px-1 text-[9.5px] font-black">{matchingNums.join(', ')}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {bad > 0 && (
                  <div className="pl-6 space-y-1 text-amber-700 dark:text-amber-400 font-semibold" data-testid="detect-issues">
                    <div className="flex items-center justify-between gap-2">
                      <p>⚠ {bad} question{bad !== 1 ? 's' : ''} not loaded — fix {bad !== 1 ? 'these' : 'this'}:</p>
                      <button
                        type="button"
                        onClick={() => setInspectFilter('issues')}
                        className="shrink-0 text-[10px] font-black text-rose-600 dark:text-rose-400 underline"
                        style={{ minHeight: 0, minWidth: 0 }}
                      >
                        Inspect All ({bad})
                      </button>
                    </div>
                    {(showAllIssues ? detection.issues : detection.issues.slice(0, 5)).map(iss => (
                      <div key={`${iss.label}-${iss.line}`} data-testid="detect-issue" className="flex items-center justify-between gap-2 text-[10px] text-amber-700/90 dark:text-amber-400/80">
                        <span>{iss.label}: {iss.reason} <span className="opacity-60">(line {iss.line})</span></span>
                        <button
                          type="button"
                          onClick={() => jumpToEditorLine(iss.line, true)}
                          className="shrink-0 rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-black text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                          style={{ minHeight: 0, minWidth: 0 }}
                        >
                          Jump &amp; Fix {iss.label}
                        </button>
                      </div>
                    ))}
                    {bad > 5 && <button type="button" data-testid="detect-issues-toggle" onClick={() => setShowAllIssues(v => !v)} className="text-[10px] font-black text-amber-400 underline" style={{ minHeight: 0, minWidth: 0 }}>{showAllIssues ? 'Show fewer' : `Show all ${bad}`}</button>}
                  </div>
                )}
                <ImageAttachPanel needs={detection.needsImages} />
                {detection.duplicates.length > 0 && (
                  <div className="pl-6 space-y-0.5 text-amber-400 font-semibold">
                    <p>⚠ Duplicate question{detection.duplicates.length !== 1 ? 's' : ''}: {detection.duplicates.slice(0, 5).join(' · ')}{detection.duplicates.length > 5 ? ' …' : ''}</p>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Textarea with drag-and-drop + smart screenshot/Base64 paste */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const dropped = Array.from(e.dataTransfer?.files || []);
              if (dropped.length > 0) void handleIncomingFiles(dropped);
            }}
            className={`rounded-2xl transition-all ${dragActive ? 'ring-2 ring-primary/60 bg-primary/[0.04]' : ''}`}
          >
            <textarea
              ref={textareaRef}
              value={text}
              onChange={e => { setText(e.target.value); setError(''); }}
              onPaste={(e) => void handleTextareaPaste(e)}
              disabled={loading}
              rows={5}
              placeholder={`Paste your MCQs here — works offline too!\n\n${MCQ_SAMPLE}\n\nOr paste study notes — AI will generate questions.`}
              className="w-full p-3 sm:p-4 rounded-2xl bg-foreground/[0.04] border border-foreground/[0.08] text-foreground placeholder-foreground/25 focus:outline-none focus:border-primary/40 transition-colors resize-y thin-scrollbar leading-relaxed min-h-[120px]"
              style={{ fontSize: '16px' }}
            />
          </div>

          {/* Bottom Action Bar of Paste Box — sleek single-row segmented visual dock */}
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center gap-1 rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-1 w-full">
              <button
                type="button"
                onClick={() => openBottomVisualPicker('image')}
                disabled={loading}
                className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold text-foreground/80 hover:bg-foreground/[0.05] active:scale-[0.98] transition-all disabled:opacity-40 cursor-pointer whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <ImageIcon className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span className="truncate">Add Image</span>
              </button>
              <div className="h-4 w-px bg-border/60 shrink-0" />
              <button
                type="button"
                onClick={() => openBottomVisualPicker('url')}
                disabled={loading}
                className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold text-foreground/80 hover:bg-foreground/[0.05] active:scale-[0.98] transition-all disabled:opacity-40 cursor-pointer whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span className="truncate">Add URL</span>
              </button>
              <div className="h-4 w-px bg-border/60 shrink-0" />
              <button
                type="button"
                onClick={() => openBottomVisualPicker('visual_file')}
                disabled={loading}
                className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold text-foreground/80 hover:bg-foreground/[0.05] active:scale-[0.98] transition-all disabled:opacity-40 cursor-pointer whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <FileCode className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span className="truncate">Visual / Code</span>
              </button>
            </div>
            {showCropAction && (
              <button
                type="button"
                onClick={() => {
                  if (bookQueueItems.length > 0) setShowCropper(true);
                  else openBottomVisualPicker('image');
                }}
                disabled={loading}
                className="flex w-full items-center justify-center gap-1.5 border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-black py-1.5 px-3 rounded-xl transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
                style={{ minHeight: 0, minWidth: 0 }}
              >
                <Scissors className="w-3.5 h-3.5" /> <span>Crop Book Images ({pendingCropTotal})</span>
              </button>
            )}
          </div>

          {/* File attachments */}
          {files.length > 0 && (
            <div className="p-4 rounded-2xl bg-primary/[0.06] border border-primary/15">
              <div className="flex justify-between items-center mb-3">
                <span className="text-xs font-bold text-foreground/50">
                  Attached <span className="text-primary/60">({files.length}/5)</span>
                </span>
                <button onClick={() => setFiles([])} className="text-[10px] text-red-400/60 active:text-red-400 font-bold uppercase tracking-wider">
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <div key={i} className="flex items-center gap-2 bg-foreground/[0.05] border border-foreground/[0.08] px-3 py-2 rounded-xl max-w-[200px]">
                    <span className="text-sm leading-none flex-shrink-0">
                      {f.mimeType === 'application/pdf' ? '📄'
                        : f.mimeType.startsWith('image/') ? '🖼️'
                        : f.mimeType.includes('word') ? '📝'
                        : <FileText className="w-3.5 h-3.5" />}
                    </span>
                    <span className="text-xs font-semibold text-foreground/75 truncate flex-1">{f.name}</span>
                    <button
                      onClick={() => setFiles(p => p.filter((_, j) => j !== i))}
                      className="text-foreground/25 active:text-red-400 flex-shrink-0 transition-colors ml-1 p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <GenerationErrorCard
              error={error}
              retryCount={retryCount}
              hasText={!!text.trim()}
              onRetry={() => { setError(''); handleGenerate(); }}
              onRetrySimpler={() => {
                setError('');
                set({ difficulty: 'all' });
                toast('⚡ Switched to easier settings — retrying…');
                setTimeout(() => handleGenerate(), 100);
              }}
              onForceOffline={() => {
                setError('');
                if (!text.trim()) { setError('Paste text first.'); return; }
                try {
                  const qs = localOfflineParser(text);
                  toast.success(`⚡ Parsed ${qs.length} questions offline!`);
                  launchCreatedQuiz(qs, targetFolderId);
                } catch (err: any) {
                  setError(`Could not load questions — ${err?.message || 'check the required format.'}`);
                }
              }}
            />
          )}
        </div>

        </section>

        {/* Section 2: More Options & Quick Studio Tools */}
        <section className="cq-card">
        <CardHead icon={<SlidersHorizontal className="w-4 h-4" />} title="More options" sub="Subject, folder, AI source & quick creation tools" />
        <div className="cq-card-body space-y-4">
          {/* Quick Creation & AI Controls (compact single dock) */}
          <div className="space-y-2 rounded-2xl border border-foreground/[0.07] bg-foreground/[0.025] p-2.5">
            <AISourceControls prefs={aiPrefs} onChange={(p) => { onAiPrefsChange(p); if (p.reportHelper !== aiPrefs.reportHelper) onReportHelperChange(p.reportHelper); }} onAddKey={onOpenApiKeys} />
            <div className="cq-rail flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <ShuffleControlsButton
                shuffleQuestions={settings.shuffleQuestions}
                shuffleOptions={settings.shuffleOptions}
                onToggleQuestions={v => set({ shuffleQuestions: v })}
                onToggleOptions={v => set({ shuffleOptions: v })}
                onSetBoth={(q, o) => set({ shuffleQuestions: q, shuffleOptions: o })}
              />
              {featureVisibility?.photoQuiz !== false && (
                <button
                  onClick={() => setShowPhotoQuiz(true)}
                  className="flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold text-foreground/65 hover:text-foreground bg-foreground/[0.05] border border-foreground/10 px-2.5 py-2 rounded-xl transition-all active:scale-95 whitespace-nowrap"
                  style={{ minHeight: 0, minWidth: 0 }}
                  title="Quick quiz from photo (OCR)"
                >
                  📷 <span>Photo</span>
                </button>
              )}
              {featureVisibility?.highlighter !== false && (
                <button
                  onClick={() => { if (text.trim().length > 10) setShowHighlighter(true); else toast('📖 Paste at least 10 characters first', { duration: 2000 }); }}
                  className={`flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-2 rounded-xl transition-all active:scale-95 whitespace-nowrap ${
                    text.trim().length > 10
                      ? 'text-amber-600 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25'
                      : 'text-foreground/35 bg-foreground/[0.03] border border-foreground/8'
                  }`}
                  style={{ minHeight: 0, minWidth: 0 }}
                  title="Highlight text to create targeted quiz"
                >
                  📖 <span>Highlight</span>
                </button>
              )}
              <CopyPromptButton />
              <button
                onClick={() => { setFormatGuideSection('types'); setShowFormatGuide(true); }}
                className="flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold text-foreground/65 hover:text-foreground bg-foreground/[0.05] border border-foreground/10 px-2.5 py-2 rounded-xl transition-all active:scale-95 whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
                title="15 Supported MCQ formats & templates"
              >
                📋 <span>15 Formats</span>
              </button>
              {featureVisibility?.csvImport !== false && (
                <button
                  onClick={() => setShowBulkImport(true)}
                  className="flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold text-foreground/65 hover:text-foreground bg-foreground/[0.05] border border-foreground/10 px-2.5 py-2 rounded-xl transition-all active:scale-95 whitespace-nowrap"
                  style={{ minHeight: 0, minWidth: 0 }}
                  title="Bulk import from CSV"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> <span>CSV</span>
                </button>
              )}
              <button
                onClick={() => setShowExportImport(true)}
                className="flex-shrink-0 flex items-center gap-1.5 text-[11px] font-bold text-foreground/65 hover:text-foreground bg-foreground/[0.05] border border-foreground/10 px-2.5 py-2 rounded-xl transition-all active:scale-95 whitespace-nowrap"
                style={{ minHeight: 0, minWidth: 0 }}
                title="Export & Import quizzes"
              >
                ↔️ <span>Transfer</span>
              </button>
            </div>
          </div>

          {/* Quick Templates — Horizontal Slider */}
          {featureVisibility?.templates !== false && (
            <>
            <TemplateSlider
              settings={settings}
              onApply={t => applyTemplate(t)}
              rationalePrefs={rationalePrefs}
              onManage={onOpenTemplates}
            />
            {defaultNote && settings.templateId === defaultNote.id && (
              <p className="mb-2 flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/10 px-3 py-1.5 text-[11px] font-bold text-foreground/75" data-testid="default-template-note">
                <span aria-hidden>✅</span> {defaultNote.label} is on for this quiz. Pick another Quick Mode or change a rule to override it.
              </p>
            )}
            </>
          )}

          {/* Subject / Topic */}
          <SubjectManager
            selectedSubject={settings.subject}
            onSelect={(subj) => { manualSubjectRef.current = true; set({ subject: subj }); }}
          />

          {/* Folder Selector */}
          {featureVisibility?.folderSelector !== false && (
            <>
              <FolderSelector selectedId={targetFolderId} onSelect={(id) => { manualFolderRef.current = true; setTargetFolderId(id); setAutoMatchedFolderName(null); }} />
              {autoMatchedFolderName && targetFolderId && (
                <div className="flex items-center gap-1.5 mt-1.5 px-1 animate-fade-in">
                  <span className="text-[9px] font-bold text-emerald-400/80 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">🎯 Auto-matched: {autoMatchedFolderName}</span>
                </div>
              )}
            </>
          )}
        </div>
        </section>
      </div>

        {/* Section 3: Settings & Rules — Categorized & Uncollapsed by Default (no Hide annoyance) */}
        <aside className="cq-side cq-card" data-testid="settings-rules-card">
        <CardHead
          icon={<SlidersHorizontal className="w-4 h-4" />}
          title="Settings & Rules"
          sub={`${settings.mode === 'live' ? '⚡ Instant' : '📋 Exam'} · ${settings.difficulty === 'all' ? 'Mixed' : settings.difficulty} · ${settings.timerMode === 'off' ? 'No timer' : settings.timerMode === 'per-question' ? `${settings.timerValue}${settings.timerUnit}/Q` : 'Total timer'} · ${settings.marksPerQuestion}/Q${settings.negativeMarking ? ` (−${settings.negativeMarks})` : ''}`}
        />
        <div className="cq-card-body">
          <SettingsPanel settings={settings} onChange={userSettingsChange} />
        </div>
        </aside>
      </div>

      {/* ── Sticky action bar: the primary action lives where the thumb is ── */}
      <div className="cq-cta-bar">
        {isEditingActiveQuiz && onReturnToQuiz && (
          <button type="button" onClick={onReturnToQuiz} className="cq-cta-secondary">
            <Play className="w-4 h-4" /> <span>Return to Quiz</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading || !hasContent}
          className={`cq-cta ${loading ? 'is-loading' : ''} ${hasContent && !loading ? 'is-ready' : ''}`}
          aria-busy={loading}
        >
          {loading && <span className="cq-cta-sweep" aria-hidden="true" />}
          <span className="cq-cta-icon" aria-hidden="true">
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Rocket className="w-5 h-5" />}
          </span>
          <span className="cq-cta-text">
            <span className="cq-cta-title">{ctaTitle}</span>
            <span className="cq-cta-sub">{ctaSub}</span>
          </span>
          <span className="cq-cta-go" aria-hidden="true"><ArrowRight className="w-5 h-5" /></span>
        </button>
      </div>
    </div>
  );
}

function CardHead({ icon, title, sub }: { icon: React.ReactNode; title: string; sub?: string }) {
  return (
    <div className="cq-card-head">
      <span className="cq-card-icon" aria-hidden="true">{icon}</span>
      <div className="min-w-0">
        <h2 className="cq-card-title">{title}</h2>
        {sub && <p className="cq-card-sub">{sub}</p>}
      </div>
    </div>
  );
}

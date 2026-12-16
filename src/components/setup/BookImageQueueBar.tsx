import { useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronUp, RefreshCw, Scissors, Trash2 } from 'lucide-react';
import AssetImage from '../visuals/AssetImage';

export interface BookQueueItem {
  id: string;
  index: number;
  page?: string;
  description: string;
  rawTag: string;
  attachedRef?: string;
}

interface BookImageQueueBarProps {
  items: BookQueueItem[];
  onOpenCropper: (targetItemId?: string) => void;
  onDetachItem: (item: BookQueueItem) => void;
}

export default function BookImageQueueBar({
  items,
  onOpenCropper,
  onDetachItem,
}: BookImageQueueBarProps) {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const attachedCount = items.filter((it) => Boolean(it.attachedRef)).length;
  const totalCount = items.length;
  const pendingCount = totalCount - attachedCount;

  return (
    <div
      data-testid="book-image-queue"
      className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.07] px-3 py-2.5 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
          <BookOpen className="h-4 w-4 shrink-0" />
          <span>
            Pending Book Images: <strong className="tabular-nums">{attachedCount}</strong> of{' '}
            <strong className="tabular-nums">{totalCount}</strong> Attached
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenCropper()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-[11px] font-black text-white shadow-sm active:scale-95"
          >
            <Scissors className="h-3.5 w-3.5" />
            Crop from Book Pages{pendingCount > 0 ? ` (${pendingCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="grid h-8 w-8 place-items-center rounded-xl border border-amber-500/30 bg-background/60 text-amber-800 dark:text-amber-300"
            aria-label="Toggle book image queue"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-1.5 pt-1">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-border/50 bg-background/80 px-2.5 py-2 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {item.attachedRef ? (
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-border/40 bg-white/80">
                    <AssetImage src={item.attachedRef} maxHeight={40} compact />
                  </div>
                ) : (
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-[11px] font-black text-amber-700 dark:text-amber-300">
                    #{item.index}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate font-bold text-foreground">
                    #{item.index}{item.page ? ` · Page ${item.page}` : ''} — {item.description}
                  </p>
                  <p className="text-[10px] font-semibold text-foreground/50">
                    {item.attachedRef ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                        <Check className="h-3 w-3" /> Attached
                      </span>
                    ) : (
                      'Awaiting crop'
                    )}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onOpenCropper(item.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[10.5px] font-bold text-foreground/75"
                >
                  {item.attachedRef ? <RefreshCw className="h-3 w-3" /> : <Scissors className="h-3 w-3" />}
                  {item.attachedRef ? 'Replace' : 'Crop'}
                </button>
                {item.attachedRef && (
                  <button
                    type="button"
                    onClick={() => onDetachItem(item)}
                    aria-label="Remove cropped image"
                    className="grid h-7 w-7 place-items-center rounded-lg border border-rose-500/30 text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

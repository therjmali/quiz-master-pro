import * as React from 'react';
import { formatDateDMY } from '../../utils/dateFormat';

const LAYOUT_TOKEN_RE = /^(?:(?:sm|md|lg|xl|2xl):)?(?:flex(?:-1|-auto|-initial|-none)?|shrink(?:-0)?|grow(?:-0)?|w-|min-w-|max-w-|mt-|mb-|my-|col-span-)/;
const NON_COLOR_TEXT_RE = /^(?:(?:sm|md|lg|xl|2xl):)?text-(?:xs|sm|base|lg|xl|[2-9]?xl|left|center|right|justify|\[[0-9.]+(?:px|rem|em)\]$)/;

function splitClasses(className?: string) {
  const layout: string[] = [];
  const inner: string[] = [];
  const overlay: string[] = [];
  let hasCustomColor = false;
  let customPadX = '';
  for (const tok of (className || '').split(/\s+/).filter(Boolean)) {
    if (LAYOUT_TOKEN_RE.test(tok)) {
      layout.push(tok);
    } else {
      inner.push(tok);
      if (tok.startsWith('px-') || tok.startsWith('pl-')) customPadX = tok;
      if (tok.startsWith('font-') || tok.startsWith('text-')) {
        if (!NON_COLOR_TEXT_RE.test(tok)) {
          hasCustomColor = true;
          overlay.push(tok);
        } else if (/^(?:(?:sm|md|lg|xl|2xl):)?text-(?:xs|sm|base|lg|\[[0-9.]+(?:px|rem|em)\]$)/.test(tok)) {
          overlay.push(tok);
        }
      }
    }
  }
  return {
    layoutCls: layout.length > 0 ? layout.join(' ') : 'w-full',
    innerCls: inner.join(' '),
    overlayCls: overlay.join(' '),
    hasCustomColor,
    customPadX,
  };
}

function formatDmy(iso: unknown): string {
  if (typeof iso !== 'string') return '';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return formatDateDMY(new Date(y, mo - 1, d, 12, 0, 0));
}

export const DmyDateInput = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, value, onClick, ...props }, ref) => {
    const formatted = formatDmy(value);
    const { layoutCls, innerCls, overlayCls, hasCustomColor, customPadX } = splitClasses(className);
    return (
      <div className={`relative inline-flex items-center ${layoutCls}`}>
        <input
          ref={ref}
          type="date"
          value={value}
          onClick={(e) => {
            onClick?.(e);
            try {
              (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
            } catch { /* ignore browsers blocking programmatic picker */ }
          }}
          className={`${innerCls} w-full dmy-date-native cursor-pointer`}
          {...props}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 right-8 flex items-center truncate select-none tabular-nums ${customPadX || 'px-3'} ${
            !hasCustomColor ? (formatted ? 'text-foreground' : 'text-foreground/45') : ''
          } ${hasCustomColor && !formatted ? 'opacity-55' : ''} ${overlayCls}`}
        >
          {formatted || 'DD/MM/YYYY'}
        </span>
      </div>
    );
  },
);
DmyDateInput.displayName = 'DmyDateInput';

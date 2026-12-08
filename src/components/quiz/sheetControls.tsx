import { Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';

/** Small premium controls shared by the in-quiz sheets (Quiz settings, Switch mode). */

export function SheetSection({ icon, title, hint, children, testId }: { icon: string; title: string; hint?: string; children: ReactNode; testId?: string }) {
  return (
    <section className="rounded-2xl border border-border bg-foreground/[0.025] p-4" data-testid={testId}>
      <div className="mb-3 flex items-start gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-base" aria-hidden="true">{icon}</span>
        <div className="min-w-0">
          <h4 className="text-sm font-black leading-tight text-foreground">{title}</h4>
          {hint && <p className="mt-0.5 text-[11px] font-medium leading-snug text-foreground/45">{hint}</p>}
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[13px] font-bold leading-tight text-foreground">{label}</p>
        {hint && <p className="mt-0.5 text-[10.5px] font-medium leading-snug text-foreground/45">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Chips<T extends string | number>({ value, options, onChange, label, testId, format }: {
  value: T; options: readonly T[]; onChange: (v: T) => void; label: string; testId?: string; format?: (v: T) => string;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId} className="flex flex-wrap gap-1.5">
      {options.map(o => (
        <button
          key={String(o)} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)}
          data-testid={testId ? `${testId}-${o}` : undefined}
          className={`rounded-lg border px-3 py-1.5 text-xs font-black transition-all active:scale-95 ${value === o
            ? 'border-primary bg-primary/15 text-primary'
            : 'border-border bg-foreground/[0.04] text-foreground/60 hover:text-foreground'}`}
          style={{ minHeight: 0, minWidth: 0 }}
        >{format ? format(o) : String(o)}</button>
      ))}
    </div>
  );
}

/** − value + with optional unit toggle; keeps the number inside [min, max]. */
export function Stepper({ value, onChange, min, max, step, unit, label, testId }: {
  value: number; onChange: (v: number) => void; min: number; max: number; step: number; unit?: string; label: string; testId?: string;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 1000) / 1000));
  const btn = 'grid h-9 w-9 place-items-center rounded-xl border border-border bg-foreground/[0.05] text-foreground/70 transition-all active:scale-90 disabled:opacity-35';
  return (
    <div className="inline-flex items-center gap-2" role="group" aria-label={label} data-testid={testId}>
      <button type="button" className={btn} aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - step))} style={{ minHeight: 0, minWidth: 0 }}><Minus className="h-4 w-4" /></button>
      <span className="min-w-[3.4rem] text-center text-base font-black tabular-nums text-foreground" data-testid={testId ? `${testId}-value` : undefined}>
        {value}{unit && <span className="ml-0.5 text-[11px] font-bold text-foreground/45">{unit}</span>}
      </span>
      <button type="button" className={btn} aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(clamp(value + step))} style={{ minHeight: 0, minWidth: 0 }}><Plus className="h-4 w-4" /></button>
    </div>
  );
}

export function Switch({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; testId?: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} data-testid={testId} onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-[#34c759]' : 'bg-foreground/20'}`}
      style={{ minHeight: 0, minWidth: 0 }}
    >
      <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
}

/** A "what changes" list: label, old value → new value. */
export function ChangeList({ rows, testId }: { rows: { key: string; label: string; from: string; to: string }[]; testId?: string }) {
  if (!rows.length) return null;
  return (
    <ul className="space-y-1.5 rounded-xl border border-primary/20 bg-primary/[0.06] p-3" data-testid={testId} aria-label="What will change">
      {rows.map(r => (
        <li key={r.key} data-change={r.key} className="flex items-baseline justify-between gap-3 text-[12px]">
          <span className="font-bold text-foreground/70">{r.label}</span>
          <span className="text-right font-black text-foreground"><span className="font-semibold text-foreground/45 line-through decoration-foreground/25">{r.from}</span> → {r.to}</span>
        </li>
      ))}
    </ul>
  );
}

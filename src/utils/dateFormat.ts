/**
 * Centralized date formatting & local timezone utility — DD/MM/YYYY and YYYY-MM-DD
 * without UTC off-by-one shifts around midnight (e.g. Asia/Kolkata 00:00–05:29 IST).
 */

/** Return configured app timezone override if set, or the runtime IANA timezone (defaulting to Asia/Kolkata when unavailable). */
export function getAppTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) return tz;
  } catch { /* ignore */ }
  return 'Asia/Kolkata';
}

/** Normalize raw timestamp (ms, seconds, Date, or ISO string) into finite epoch ms, or 0 if invalid. */
export function normalizeEpochMs(raw: unknown): number {
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) && t > 0 ? t : 0;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) return asNum < 1e12 ? asNum * 1000 : asNum;
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

/**
 * Format timestamp / Date to YYYY-MM-DD in LOCAL calendar time (never UTC `.toISOString().split('T')[0]`).
 */
export function toLocalDateISO(tsOrDate: number | Date | string = new Date()): string {
  const ms = normalizeEpochMs(tsOrDate);
  const d = ms > 0 ? new Date(ms) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Yesterday's YYYY-MM-DD in local calendar time. */
export function yesterdayLocalDateISO(ref: Date = new Date()): string {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 1, 12, 0, 0, 0);
  return toLocalDateISO(d);
}

/** Format timestamp to DD/MM/YYYY */
export function formatDateDMY(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

/** Format timestamp to DD/MM/YYYY, h:mm a */
export function formatDateTimeDMY(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  const date = formatDateDMY(d);
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${date}, ${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
}

/** Local HH:MM (24-hour) matching HTML `<input type="time">` values without dropping seconds. */
export function toLocalTimeHM(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Resolve an edited local date ("YYYY-MM-DD") + optional time ("HH:MM") against `originalTs`.
 * Returns `undefined` when date and HH:MM match the original local clock values so unchanged
 * timestamps (including seconds & ms) are never rewritten during unrelated metadata/folder edits.
 * When changed, preserves original seconds & milliseconds.
 */
export function resolveEditedTimestamp(originalTs: number, dateStr?: string, timeStr?: string): number | undefined {
  if (!dateStr) return undefined;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return undefined;
  const [y, m, d] = parts;
  const orig = new Date(originalTs);
  if (Number.isNaN(orig.getTime())) return undefined;
  let hh = orig.getHours();
  let mm = orig.getMinutes();
  if (timeStr && /^\d{1,2}:\d{2}$/.test(timeStr.trim())) {
    const [th, tm] = timeStr.trim().split(':').map(Number);
    if (Number.isFinite(th) && Number.isFinite(tm) && th >= 0 && th <= 23 && tm >= 0 && tm <= 59) {
      hh = th;
      mm = tm;
    }
  }
  const origDate = toLocalDateISO(orig);
  const origTime = toLocalTimeHM(orig);
  const targetTime = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  if (dateStr === origDate && targetTime === origTime) return undefined;
  const built = new Date(y, m - 1, d, hh, mm, orig.getSeconds(), orig.getMilliseconds()).getTime();
  return Number.isFinite(built) && built !== originalTs ? built : undefined;
}

/** Format timestamp to DD/MM (short) */
export function formatDateShort(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

/**
 * Get start of day in LOCAL timezone (midnight).
 * Used for "Today" filter comparisons.
 */
export function startOfLocalDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Check if a timestamp falls on the same local day as the reference date.
 */
export function isSameLocalDay(ts: number, ref: Date = new Date()): boolean {
  const d = new Date(ts);
  return d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate();
}

/**
 * Parse a date input value (YYYY-MM-DD) into start-of-day timestamp in local timezone.
 */
export function parseLocalDateInput(value: string): number {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/**
 * Parse a date input value (YYYY-MM-DD) into end-of-day timestamp in local timezone.
 */
export function parseLocalDateInputEnd(value: string): number {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

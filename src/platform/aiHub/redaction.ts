/**
 * Client-side privacy redaction & prompt-injection fencing before any study
 * payload enters an AI prompt or leaves the device to Claude/Gemini/Files.
 *
 * Intentionally imports zero secret/API-key stores.
 */

const SECRET_PATTERNS: readonly [RegExp, string][] = [
  [/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-gemini-key]'],
  [/sk-ant-[0-9A-Za-z_-]{12,}/g, '[redacted-anthropic-key]'],
  [/sk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{18,}/g, '[redacted-openai-key]'],
  [/ghp_[0-9A-Za-z]{20,}/g, '[redacted-github-token]'],
  [/github_pat_[0-9A-Za-z_]{20,}/g, '[redacted-github-pat]'],
  [/eyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}/g, '[redacted-jwt]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [redacted-token]'],
  [/([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '[redacted-email]'],
  [/data:[a-zA-Z0-9/+.-]+;base64,[A-Za-z0-9+/=]{24,}/g, '[embedded-media-omitted]'],
];

const SENSITIVE_BACKUP_KEYS = new Set([
  'apiKeys',
  'api_keys',
  'userEmail',
  'preferredEmail',
  'driveLinked',
  'visualAssets',
  'authToken',
  'token',
  'password',
]);

export function redactSecrets(input: string): string {
  if (!input) return '';
  let out = input;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** Prevents user/quiz text from closing a <student_data> prompt fence. */
export function escapeStudentDataTags(input: string): string {
  if (!input) return '';
  return input.replace(/<\/?\s*student_data\b[^>]*>/gi, '[student_data]');
}

export function sanitizeText(input: unknown, maxLen?: number): string {
  if (input == null) return '';
  const raw = typeof input === 'string' ? input : String(input);
  // Strip ASCII control chars except tab/newline
  // eslint-disable-next-line no-control-regex
  const cleaned = escapeStudentDataTags(redactSecrets(raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')));
  if (typeof maxLen === 'number' && maxLen > 0 && cleaned.length > maxLen) {
    return `${cleaned.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
  }
  return cleaned;
}

function sanitizeJsonValue(value: unknown, depth = 0): unknown {
  if (depth > 8 || value == null) return value;
  if (typeof value === 'string') return sanitizeText(value);
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => sanitizeJsonValue(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_BACKUP_KEYS.has(k)) continue;
    if (/key|token|secret|password|email/i.test(k) && typeof v === 'string' && v.trim()) {
      out[k] = '[redacted]';
      continue;
    }
    out[k] = sanitizeJsonValue(v, depth + 1);
  }
  return out;
}

/**
 * Strips credentials, emails, and oversized base64 visual assets from a backup
 * payload before sharing with external AI apps.
 */
export function stripSensitiveBackupFields<T extends Record<string, unknown>>(payload: T): Record<string, unknown> {
  const cleaned = sanitizeJsonValue(payload, 0) as Record<string, unknown>;
  if (cleaned._meta && typeof cleaned._meta === 'object') {
    const meta = cleaned._meta as Record<string, unknown>;
    delete meta.userEmail;
    delete meta.userName;
    meta.aiSanitized = true;
  }
  return cleaned;
}

export function utf8ByteLength(str: string): number {
  if (!str) return 0;
  try {
    return new TextEncoder().encode(str).length;
  } catch {
    return str.length * 2;
  }
}

export function trimUtf8ToBudget(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  if (utf8ByteLength(text) <= maxBytes) return text;
  const notice = '\n\n[Truncated cleanly to stay within AI context budget]';
  const target = Math.max(256, maxBytes - utf8ByteLength(notice));
  // Binary search character boundary
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (utf8ByteLength(text.slice(0, mid)) <= target) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}${notice}`;
}

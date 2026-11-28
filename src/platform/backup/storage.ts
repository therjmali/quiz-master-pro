/** Device storage facts for the backup screen (best effort: not every WebView exposes them). */
export interface StorageInfo { usage: number | null; quota: number | null; persisted: boolean | null }

export async function estimateStorage(): Promise<StorageInfo> {
  const out: StorageInfo = { usage: null, quota: null, persisted: null };
  try {
    const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (s?.estimate) { const e = await s.estimate(); out.usage = typeof e.usage === 'number' ? e.usage : null; out.quota = typeof e.quota === 'number' ? e.quota : null; }
    if (s?.persisted) out.persisted = await s.persisted();
  } catch { /* ignore */ }
  return out;
}

/**
 * Ask the browser not to evict this app's storage under pressure (matters for the web/PWA copy: without it
 * the browser may silently delete IndexedDB - and every local backup with it - when the phone runs low on space).
 */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!s?.persist) return null;
    if (s.persisted && (await s.persisted())) return true;
    return await s.persist();
  } catch { return null; }
}

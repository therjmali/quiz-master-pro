/**
 * AssetStorageService — Dual-Storage Engine for RJ QUIZ PRO.
 *
 * Local offline storage: IndexedDB database `mcq_assets_db` (object store `assets`).
 *   - Stores Blobs, MIME types, filenames, sizes, SHA-256 digests, timestamps, sync status, and cloud paths.
 *   - Never stores large binary/Base64 blobs in localStorage.
 *   - Persists portable references (`local://asset_<hash>`) instead of ephemeral `blob:` Object URLs.
 *   - Deduplicates identical assets by SHA-256 content hash.
 *   - Ref-counts `blob:` Object URLs and revokes them when unmounted.
 *
 * Cloud storage: Supabase private Storage bucket `mcq-assets` (`{userId}/{assetId}.{ext}`).
 *   - Authenticated uploads + private RLS policies (no service_role key in client).
 *   - Offline upload queue with retry on reconnect / foreground sync.
 *   - Cross-device download via authenticated download / signed URLs, cached locally into `mcq_assets_db`.
 */
import { getSupabase } from '../platform/cloud/supabase';
import { isCloudConfigured } from '../platform/cloud/config';
import { getCloudUser } from '../platform/cloud/cloudUser';
import { notifyLocalChange } from '../platform/cloud/changeBus';
import {
  blobToDataUrl,
  dataUrlToBlob,
  inspectImageBytes,
  processUploadedImage,
} from '../visuals/imageProcessor';
import { extractAssetIdFromRef, isLocalAssetRef, isSafeHttpUrl, sanitizeSvg } from '../visuals/sanitize';

export const ASSET_DB_NAME = 'mcq_assets_db';
export const ASSET_DB_VERSION = 1;
export const ASSET_STORE = 'assets';
export const MCQ_ASSETS_BUCKET = 'mcq-assets';
export const ASSET_PACK_PREFIX = 'mcq_assets_pack:';
const MAX_INLINE_PACK_ASSET_BYTES = 400 * 1024;
const MAX_INLINE_PACK_SHARD_BYTES = 1100 * 1024;
const MAX_TOTAL_INLINE_PACK_BYTES = 6 * 1024 * 1024;
const MAX_INLINE_PACK_COUNT = 8;
export const MAX_CLOUD_ASSET_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_ASSET_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'text/html',
]);

export type AssetSyncStatus = 'local' | 'pending' | 'synced' | 'failed';

export interface McqAssetRecord {
  id: string;
  ref: string;
  blob: Blob;
  bytesBuffer?: ArrayBuffer;
  mimeType: string;
  filename: string;
  size: number;
  sha256: string;
  createdAt: number;
  syncStatus: AssetSyncStatus;
  cloudPath?: string;
  lastError?: string;
}

export interface AssetIndexEntry {
  id: string;
  mimeType: string;
  filename: string;
  size: number;
  sha256: string;
  cloudPath: string;
  createdAt: number;
}

export interface SerializedAssetBackup {
  id: string;
  mimeType: string;
  filename: string;
  size: number;
  sha256: string;
  createdAt: number;
  dataBase64: string;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'text/html': 'html',
};

function extForMime(mime: string, filename?: string): string {
  if (MIME_TO_EXT[mime]) return MIME_TO_EXT[mime];
  const ext = filename?.split('.').pop()?.toLowerCase() || '';
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'bin';
}

export function normalizeAssetId(idOrRef: string): string {
  const s = String(idOrRef || '').trim();
  const fromRef = extractAssetIdFromRef(s);
  if (fromRef) return fromRef;
  return s.replace(/^local:\/\//i, '').trim();
}

export function assetRefForId(id: string): string {
  return `local://${normalizeAssetId(id)}`;
}

/* ── SHA-256 helper ──────────────────────────────────────────────────────── */

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
      return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    } catch { /* fallback below */ }
  }
  // Pure JS FNV-1a + mixing fallback when crypto.subtle is unavailable (insecure HTTP contexts)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + bytes.length.toString(16).padStart(8, '0'));
}

async function toBytes(input: Blob | Uint8Array | string, mimeType: string): Promise<{ blob: Blob; bytes: Uint8Array }> {
  if (typeof input === 'string') {
    const bytes = new TextEncoder().encode(input);
    return { blob: new Blob([bytes], { type: mimeType }), bytes };
  }
  if (input instanceof Uint8Array) {
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    return { blob: new Blob([copy], { type: mimeType }), bytes: copy };
  }
  const ab = await input.arrayBuffer();
  const bytes = new Uint8Array(ab);
  const blob = input.type === mimeType ? input : new Blob([bytes], { type: mimeType });
  return { blob, bytes };
}

/* ── IndexedDB wrapper with Node/private-mode memory fallback ────────────── */

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memoryAssets = new Map<string, McqAssetRecord>();
/** Synced asset metadata index from other devices (`mcq_assets_index` sync section). */
const remoteIndex = new Map<string, AssetIndexEntry>();

function openAssetDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(ASSET_DB_NAME, ASSET_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ASSET_STORE)) {
          const st = db.createObjectStore(ASSET_STORE, { keyPath: 'id' });
          st.createIndex('syncStatus', 'syncStatus', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => { try { db.close(); } catch { /* noop */ } dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; resolve(null); };
      req.onblocked = () => { dbPromise = null; resolve(null); };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function reviveRecord(raw: McqAssetRecord | null | undefined): McqAssetRecord | null {
  if (!raw) return null;
  const mime = raw.mimeType || 'image/webp';
  if (raw.blob instanceof Blob && raw.blob.size > 0) return raw;
  if (raw.bytesBuffer instanceof ArrayBuffer && raw.bytesBuffer.byteLength > 0) {
    return { ...raw, blob: new Blob([raw.bytesBuffer], { type: mime }) };
  }
  if (ArrayBuffer.isView(raw.bytesBuffer as unknown as ArrayBufferView)) {
    const view = raw.bytesBuffer as unknown as ArrayBufferView;
    const copy = new Uint8Array(view.byteLength);
    copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    return { ...raw, blob: new Blob([copy], { type: mime }) };
  }
  return raw.blob instanceof Blob ? raw : null;
}

async function dbGet(id: string): Promise<McqAssetRecord | null> {
  const mem = reviveRecord(memoryAssets.get(id));
  if (mem) return mem;
  const db = await openAssetDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const req = db.transaction(ASSET_STORE, 'readonly').objectStore(ASSET_STORE).get(id);
      req.onsuccess = () => {
        const rec = reviveRecord(req.result as McqAssetRecord | undefined);
        if (rec) memoryAssets.set(id, rec);
        resolve(rec);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function dbPut(rec: McqAssetRecord): Promise<boolean> {
  let bytesBuffer = rec.bytesBuffer;
  if (!bytesBuffer && rec.blob instanceof Blob) {
    try {
      bytesBuffer = await rec.blob.arrayBuffer();
    } catch { /* ignore */ }
  }
  const normalized: McqAssetRecord = bytesBuffer ? { ...rec, bytesBuffer } : rec;
  memoryAssets.set(rec.id, normalized);

  const db = await openAssetDb();
  if (!db) return true;
  return new Promise(resolve => {
    const attempt = (payload: McqAssetRecord, allowRetryWithoutBlob: boolean) => {
      try {
        const tx = db.transaction(ASSET_STORE, 'readwrite');
        tx.objectStore(ASSET_STORE).put(payload);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => {
          if (allowRetryWithoutBlob && payload.bytesBuffer) {
            attempt({ ...payload, blob: undefined as unknown as Blob }, false);
          } else {
            resolve(true); // kept warm in memoryAssets even if IDB quota/clone rejects
          }
        };
        tx.onabort = () => resolve(true);
      } catch {
        if (allowRetryWithoutBlob && payload.bytesBuffer) {
          attempt({ ...payload, blob: undefined as unknown as Blob }, false);
        } else {
          resolve(true);
        }
      }
    };
    attempt(normalized, true);
  });
}

async function dbGetAll(): Promise<McqAssetRecord[]> {
  const db = await openAssetDb();
  if (!db) return [...memoryAssets.values()];
  return new Promise(resolve => {
    try {
      const req = db.transaction(ASSET_STORE, 'readonly').objectStore(ASSET_STORE).getAll();
      req.onsuccess = () => {
        const list = ((req.result as McqAssetRecord[] | undefined) ?? [])
          .map(reviveRecord)
          .filter((r): r is McqAssetRecord => r !== null);
        for (const r of list) memoryAssets.set(r.id, r);
        resolve(list);
      };
      req.onerror = () => resolve([...memoryAssets.values()]);
    } catch {
      resolve([...memoryAssets.values()]);
    }
  });
}

async function dbDelete(id: string): Promise<void> {
  memoryAssets.delete(id);
  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(ASSET_STORE, 'readwrite');
      tx.objectStore(ASSET_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function dbClear(): Promise<void> {
  memoryAssets.clear();
  remoteIndex.clear();
  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(ASSET_STORE, 'readwrite');
      tx.objectStore(ASSET_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/* ── Object URL ref-counted cache ────────────────────────────────────────── */

interface UrlEntry {
  url: string;
  refs: number;
  revokeTimer?: ReturnType<typeof setTimeout>;
}

const urlCache = new Map<string, UrlEntry>();

function createObjUrl(blob: Blob): string | null {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      return URL.createObjectURL(blob);
    } catch { /* ignore */ }
  }
  return null;
}

function revokeObjUrl(url: string): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch { /* ignore */ }
  }
}

/* ── Listeners for UI refresh / upload progress ──────────────────────────── */

const listeners = new Set<() => void>();
function emitAssetChange(): void {
  listeners.forEach(fn => {
    try { fn(); } catch { /* ignore */ }
  });
}

/* ── Cloud adapter seam (production Supabase, injectable for tests) ──────── */

export interface CloudAssetBackend {
  isReady: () => { ok: boolean; userId?: string };
  upload: (cloudPath: string, blob: Blob, mimeType: string) => Promise<void>;
  download: (cloudPath: string) => Promise<Blob>;
  getSignedUrl: (cloudPath: string, expiresInSec?: number) => Promise<string | null>;
}

const defaultCloudBackend: CloudAssetBackend = {
  isReady() {
    if (!isCloudConfigured()) return { ok: false };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false };
    const user = getCloudUser();
    if (!user?.id) return { ok: false };
    return { ok: true, userId: user.id };
  },
  async upload(cloudPath, blob, mimeType) {
    const { error } = await getSupabase().storage
      .from(MCQ_ASSETS_BUCKET)
      .upload(cloudPath, blob, { contentType: mimeType, upsert: true });
    if (error) throw new Error(error.message || 'Cloud upload failed');
  },
  async download(cloudPath) {
    const { data, error } = await getSupabase().storage
      .from(MCQ_ASSETS_BUCKET)
      .download(cloudPath);
    if (error || !data) throw new Error(error?.message || 'Cloud download failed');
    return data;
  },
  async getSignedUrl(cloudPath, expiresInSec = 300) {
    const { data, error } = await getSupabase().storage
      .from(MCQ_ASSETS_BUCKET)
      .createSignedUrl(cloudPath, expiresInSec);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  },
};

let cloudBackend: CloudAssetBackend = defaultCloudBackend;

export function __setAssetCloudBackendForTests(next: CloudAssetBackend | null): void {
  cloudBackend = next ?? defaultCloudBackend;
}

/* ── Service API ─────────────────────────────────────────────────────────── */

let syncingPromise: Promise<{ uploaded: number; failed: number }> | null = null;
const inflightDownloads = new Map<string, Promise<McqAssetRecord | null>>();

export const AssetStorageService = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },

  /**
   * Store a validated asset into `mcq_assets_db`, deduplicating by SHA-256 content hash.
   * Triggers background cloud upload if online and authenticated.
   */
  async storeAsset(input: {
    blob: Blob | Uint8Array | string;
    mimeType: string;
    filename: string;
    id?: string;
    skipCloudSync?: boolean;
  }): Promise<McqAssetRecord> {
    const mimeType = String(input.mimeType || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_ASSET_MIMES.has(mimeType)) {
      throw new Error(`Unsupported asset type: ${mimeType || 'unknown'}`);
    }

    const { blob, bytes } = await toBytes(input.blob, mimeType);
    if (bytes.byteLength === 0) throw new Error('Asset is empty.');
    if (bytes.byteLength > MAX_CLOUD_ASSET_BYTES) {
      throw new Error(`Asset exceeds ${Math.round(MAX_CLOUD_ASSET_BYTES / 1024 / 1024)} MB limit.`);
    }

    // Content validation for raster images and SVGs (never trust MIME/extension alone)
    if (mimeType.startsWith('image/')) {
      const check = inspectImageBytes(bytes, mimeType);
      if (!check.ok) throw new Error(check.error || 'Invalid image content.');
      if (mimeType === 'image/svg+xml') {
        const text = new TextDecoder().decode(bytes);
        if (typeof DOMParser !== 'undefined') {
          const san = sanitizeSvg(text);
          if (!san.ok) throw new Error(san.error || 'Unsafe or malformed SVG.');
        }
      }
    }

    const sha256 = await computeSha256Hex(bytes);
    const id = input.id ? normalizeAssetId(input.id) : `asset_${sha256.slice(0, 12)}`;
    const bytesBuffer = bytes.slice().buffer;
    const existing = await dbGet(id);
    if (existing && existing.sha256 === sha256) {
      if (!(existing.bytesBuffer instanceof ArrayBuffer) || existing.bytesBuffer.byteLength === 0) {
        const upgraded: McqAssetRecord = { ...existing, bytesBuffer };
        await dbPut(upgraded);
        return upgraded;
      }
      return existing;
    }

    const record: McqAssetRecord = {
      id,
      ref: assetRefForId(id),
      blob,
      bytesBuffer,
      mimeType,
      filename: String(input.filename || `${id}.${extForMime(mimeType)}`).slice(0, 160),
      size: bytes.byteLength,
      sha256,
      createdAt: Date.now(),
      syncStatus: 'pending',
    };

    const ok = await dbPut(record);
    if (!ok) throw new Error('Could not save asset to local IndexedDB storage.');
    emitAssetChange();

    if (!input.skipCloudSync) {
      notifyLocalChange('mcq_assets_index');
      void this.syncPendingAssets();
    }
    return record;
  },

  /** Store a browser File/Blob image after compressing/validating it cleanly. */
  async storeProcessedImage(file: Blob, filename = 'image.webp', opts?: { forceStaticWebp?: boolean }): Promise<McqAssetRecord> {
    const processed = await processUploadedImage(file, { forceStaticWebp: opts?.forceStaticWebp });
    const baseName = filename.replace(/\.[^.]+$/, '');
    const ext = extForMime(processed.mimeType, filename);
    return this.storeAsset({
      blob: processed.blob,
      mimeType: processed.mimeType,
      filename: `${baseName}.${ext}`,
    });
  },

  async getAsset(idOrRef: string): Promise<McqAssetRecord | null> {
    const id = normalizeAssetId(idOrRef);
    if (!id) return null;
    return dbGet(id);
  },

  async readTextAsset(idOrRef: string): Promise<string | null> {
    const rec = await this.getAsset(idOrRef);
    if (!rec) return null;
    try {
      return await rec.blob.text();
    } catch {
      return null;
    }
  },

  async listAssets(): Promise<McqAssetRecord[]> {
    return dbGetAll();
  },

  async deleteAsset(idOrRef: string): Promise<void> {
    const id = normalizeAssetId(idOrRef);
    if (!id) return;
    const entry = urlCache.get(id);
    if (entry) {
      if (entry.revokeTimer) clearTimeout(entry.revokeTimer);
      revokeObjUrl(entry.url);
      urlCache.delete(id);
    }
    await dbDelete(id);
    emitAssetChange();
  },

  async clearAllLocalAssets(): Promise<void> {
    for (const entry of urlCache.values()) {
      if (entry.revokeTimer) clearTimeout(entry.revokeTimer);
      revokeObjUrl(entry.url);
    }
    urlCache.clear();
    await dbClear();
    emitAssetChange();
  },

  /**
   * Ensure a `local://asset_xxx` exists on this device; if missing locally and cloud is available,
   * download from Supabase private `mcq-assets` bucket and cache in `mcq_assets_db`.
   */
  async ensureLocalAsset(idOrRef: string): Promise<McqAssetRecord | null> {
    const id = normalizeAssetId(idOrRef);
    if (!id) return null;
    const local = await dbGet(id);
    if (local) return local;

    const existingFetch = inflightDownloads.get(id);
    if (existingFetch) return existingFetch;

    const p = (async (): Promise<McqAssetRecord | null> => {
      const ready = cloudBackend.isReady();
      if (!ready.ok || !ready.userId) return null;

      const idxMeta = remoteIndex.get(id);
      const candidates: Array<{ path: string; mimeType: string; filename: string }> = idxMeta
        ? [{ path: idxMeta.cloudPath, mimeType: idxMeta.mimeType, filename: idxMeta.filename }]
        : ['webp', 'png', 'jpg', 'gif', 'svg', 'html'].map(ext => ({
            path: `${ready.userId}/${id}.${ext}`,
            mimeType: ext === 'jpg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : ext === 'html' ? 'text/html' : `image/${ext}`,
            filename: `${id}.${ext}`,
          }));

      for (const c of candidates) {
        try {
          const blob = await cloudBackend.download(c.path);
          const mimeType = (blob.type || c.mimeType).split(';')[0].trim().toLowerCase();
          const { blob: cleanBlob, bytes } = await toBytes(blob, ALLOWED_ASSET_MIMES.has(mimeType) ? mimeType : c.mimeType);
          const sha256 = await computeSha256Hex(bytes);
          const rec: McqAssetRecord = {
            id,
            ref: assetRefForId(id),
            blob: cleanBlob,
            mimeType: cleanBlob.type || c.mimeType,
            filename: idxMeta?.filename || c.filename,
            size: bytes.byteLength,
            sha256,
            createdAt: idxMeta?.createdAt || Date.now(),
            syncStatus: 'synced',
            cloudPath: c.path,
          };
          await dbPut(rec);
          emitAssetChange();
          return rec;
        } catch {
          // Try next extension or fail cleanly
        }
      }
      return null;
    })().finally(() => {
      inflightDownloads.delete(id);
    });

    inflightDownloads.set(id, p);
    return p;
  },

  /**
   * Prefetch an array of asset IDs or `local://...` references (e.g., before starting a synced quiz).
   */
  async prefetchAssets(refs: readonly string[]): Promise<void> {
    const ids = [...new Set(refs.map(normalizeAssetId).filter(id => id.startsWith('asset_')))];
    await Promise.all(ids.map(id => this.ensureLocalAsset(id).catch(() => null)));
  },

  /** Synchronously return a live cached Object/Data URL for a `local://asset_*` ref if already resolved. */
  getCachedUrlSync(srcOrRef: string): string | null {
    const raw = String(srcOrRef || '').trim();
    if (!isLocalAssetRef(raw) && !raw.startsWith('asset_')) return null;
    const id = normalizeAssetId(raw);
    const entry = urlCache.get(id);
    if (!entry) return null;
    if (entry.revokeTimer) {
      clearTimeout(entry.revokeTimer);
      entry.revokeTimer = undefined;
    }
    return entry.url;
  },

  /**
   * Recover a failed `blob:` Object URL by recreating a fresh Object URL or immutable Data URL
   * straight from `mcq_assets_db` / memory / cloud. Used automatically when Android WebView reclaims blobs.
   */
  async recoverUrl(srcOrRef: string): Promise<string | null> {
    const raw = String(srcOrRef || '').trim();
    if (!isLocalAssetRef(raw) && !raw.startsWith('asset_')) return null;
    const id = normalizeAssetId(raw);
    const prev = urlCache.get(id);
    if (prev) {
      if (prev.revokeTimer) clearTimeout(prev.revokeTimer);
      revokeObjUrl(prev.url);
      urlCache.delete(id);
    }
    const rec = await this.ensureLocalAsset(id);
    if (!rec || !rec.mimeType.startsWith('image/')) return null;
    try {
      const durl = await blobToDataUrl(rec.blob);
      urlCache.set(id, { url: durl, refs: Math.max(1, prev?.refs ?? 1) });
      return durl;
    } catch {
      const fresh = createObjUrl(rec.blob);
      if (fresh) {
        urlCache.set(id, { url: fresh, refs: Math.max(1, prev?.refs ?? 1) });
        return fresh;
      }
      return null;
    }
  },

  /**
   * Acquire a ref-counted Object URL (for `local://...`) or validated external URL.
   * Call `releaseObjectUrl(idOrRef)` on component unmount!
   */
  async acquireUrl(srcOrRef: string): Promise<{ ok: true; url: string; isLocal: boolean; mimeType?: string } | { ok: false; error: string }> {
    const raw = String(srcOrRef || '').trim();
    if (!raw) return { ok: false, error: 'Empty image source.' };
    if (isSafeHttpUrl(raw) || /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(raw)) {
      return { ok: true, url: raw, isLocal: false };
    }
    if (!isLocalAssetRef(raw) && !raw.startsWith('asset_')) {
      return { ok: false, error: 'Unsafe or unsupported image reference.' };
    }

    const id = normalizeAssetId(raw);
    const cached = urlCache.get(id);
    if (cached) {
      if (cached.revokeTimer) {
        clearTimeout(cached.revokeTimer);
        cached.revokeTimer = undefined;
      }
      cached.refs++;
      const rec = await dbGet(id);
      return { ok: true, url: cached.url, isLocal: true, mimeType: rec?.mimeType };
    }

    const rec = await this.ensureLocalAsset(id);
    if (!rec) {
      return { ok: false, error: 'Asset not found locally or in cloud.' };
    }

    const objUrl = createObjUrl(rec.blob);
    if (objUrl) {
      urlCache.set(id, { url: objUrl, refs: 1 });
      return { ok: true, url: objUrl, isLocal: true, mimeType: rec.mimeType };
    }

    // Fallback when URL.createObjectURL is unavailable (e.g. non-browser test runtime)
    if (rec.mimeType.startsWith('image/')) {
      try {
        const durl = await blobToDataUrl(rec.blob);
        urlCache.set(id, { url: durl, refs: 1 });
        return { ok: true, url: durl, isLocal: true, mimeType: rec.mimeType };
      } catch {
        return { ok: false, error: 'Could not read stored asset.' };
      }
    }
    return { ok: false, error: 'Object URL unavailable.' };
  },

  releaseUrl(srcOrRef: string): void {
    if (!isLocalAssetRef(srcOrRef) && !String(srcOrRef || '').startsWith('asset_')) return;
    const id = normalizeAssetId(srcOrRef);
    const entry = urlCache.get(id);
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs === 0) {
      if (entry.revokeTimer) clearTimeout(entry.revokeTimer);
      entry.revokeTimer = setTimeout(() => {
        const cur = urlCache.get(id);
        if (cur && cur.refs === 0) {
          if (cur.url.startsWith('blob:')) revokeObjUrl(cur.url);
          urlCache.delete(id);
        }
      }, 20_000);
    }
  },

  /** Convert an image asset (`local://...`) to a temporary in-memory Data URL for isolated sandboxed HTML iframes. */
  async resolveForSandboxedHtml(ref: string): Promise<string | null> {
    if (!isLocalAssetRef(ref) && !ref.startsWith('asset_')) return null;
    const rec = await this.ensureLocalAsset(ref);
    if (!rec || !rec.mimeType.startsWith('image/')) return null;
    if (rec.mimeType === 'image/svg+xml') {
      const txt = await rec.blob.text().catch(() => '');
      const san = sanitizeSvg(txt);
      if (!san.ok || !san.svg) return null;
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(san.svg)}`;
    }
    try {
      return await blobToDataUrl(rec.blob);
    } catch {
      return null;
    }
  },

  /** Upload all queued `pending` or `failed` assets to Supabase `mcq-assets`. */
  async syncPendingAssets(): Promise<{ uploaded: number; failed: number }> {
    if (syncingPromise) return syncingPromise;
    syncingPromise = (async () => {
      const ready = cloudBackend.isReady();
      if (!ready.ok || !ready.userId) return { uploaded: 0, failed: 0 };

      const all = await dbGetAll();
      const pending = all.filter(a => a.syncStatus === 'pending' || a.syncStatus === 'failed');
      let uploaded = 0;
      let failed = 0;

      for (const rec of pending) {
        const ext = extForMime(rec.mimeType, rec.filename);
        const cloudPath = rec.cloudPath || `${ready.userId}/${rec.id}.${ext}`;
        try {
          await cloudBackend.upload(cloudPath, rec.blob, rec.mimeType);
          const updated: McqAssetRecord = {
            ...rec,
            syncStatus: 'synced',
            cloudPath,
            lastError: undefined,
          };
          await dbPut(updated);
          remoteIndex.set(rec.id, {
            id: rec.id,
            mimeType: rec.mimeType,
            filename: rec.filename,
            size: rec.size,
            sha256: rec.sha256,
            cloudPath,
            createdAt: rec.createdAt,
          });
          uploaded++;
        } catch (err) {
          failed++;
          await dbPut({
            ...rec,
            syncStatus: 'failed',
            lastError: err instanceof Error ? err.message : 'Upload failed',
          });
        }
      }
      if (uploaded > 0 || failed > 0) emitAssetChange();
      if (uploaded > 0) notifyLocalChange('mcq_assets_index');
      return { uploaded, failed };
    })().finally(() => {
      syncingPromise = null;
    });
    return syncingPromise;
  },

  /**
   * Pack compact visual assets (`<= 400 KB` each, newest-first up to `6 MB`) into bounded
   * `mcq_assets_pack:0..7` sync sections so cross-device quizzes render images immediately on
   * second devices even when Supabase Storage `mcq-assets` bucket has not been created yet.
   */
  async exportCloudPacks(): Promise<Record<string, { v: 1; items: Record<string, SerializedAssetBackup> }>> {
    const all = await dbGetAll();
    const compact = all
      .filter(a => a.size > 0 && a.size <= MAX_INLINE_PACK_ASSET_BYTES)
      .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    if (!compact.length) return {};

    const packs: Record<string, { v: 1; items: Record<string, SerializedAssetBackup> }> = {};
    let totalBytes = 0;
    let shardIdx = 0;
    let shardBytes = 0;
    let currentItems: Record<string, SerializedAssetBackup> = {};

    const flushShard = () => {
      if (Object.keys(currentItems).length > 0 && shardIdx < MAX_INLINE_PACK_COUNT) {
        packs[`${ASSET_PACK_PREFIX}${shardIdx}`] = { v: 1, items: currentItems };
        shardIdx++;
        shardBytes = 0;
        currentItems = {};
      }
    };

    for (const a of compact) {
      if (shardIdx >= MAX_INLINE_PACK_COUNT) break;
      const estimatedB64 = Math.ceil((a.size * 4) / 3) + 180;
      if (totalBytes + estimatedB64 > MAX_TOTAL_INLINE_PACK_BYTES) continue;
      if (shardBytes > 0 && shardBytes + estimatedB64 > MAX_INLINE_PACK_SHARD_BYTES) {
        flushShard();
        if (shardIdx >= MAX_INLINE_PACK_COUNT) break;
      }
      try {
        const ab = a.bytesBuffer instanceof ArrayBuffer && a.bytesBuffer.byteLength > 0
          ? a.bytesBuffer
          : await a.blob.arrayBuffer();
        const bytes = new Uint8Array(ab);
        let bin = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
        currentItems[a.id] = {
          id: a.id,
          mimeType: a.mimeType,
          filename: a.filename,
          size: a.size,
          sha256: a.sha256,
          createdAt: a.createdAt,
          dataBase64: btoa(bin),
        };
        shardBytes += estimatedB64;
        totalBytes += estimatedB64;
      } catch { /* skip unreadable */ }
    }
    flushShard();
    return packs;
  },

  /** Hydrate any missing `local://asset_*` records received from cloud `mcq_assets_pack:*` sections. */
  async importCloudPacks(packs: Record<string, unknown>): Promise<number> {
    let added = 0;
    for (const [key, value] of Object.entries(packs)) {
      if (!key.startsWith(ASSET_PACK_PREFIX)) continue;
      const items = (value as { items?: Record<string, SerializedAssetBackup> } | undefined)?.items;
      if (!items || typeof items !== 'object') continue;
      for (const entry of Object.values(items)) {
        if (!entry || !entry.id || !entry.dataBase64 || !ALLOWED_ASSET_MIMES.has(entry.mimeType)) continue;
        const id = normalizeAssetId(entry.id);
        const existing = await dbGet(id);
        if (existing) continue;
        try {
          const bin = atob(entry.dataBase64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          await this.storeAsset({
            id,
            blob: bytes,
            mimeType: entry.mimeType,
            filename: entry.filename || id,
            skipCloudSync: true,
          });
          added++;
        } catch { /* skip malformed entry */ }
      }
    }
    if (added > 0) emitAssetChange();
    return added;
  },

  /** Sync metadata index read/write for `sections.ts` so other devices learn `cloudPath` of assets. */
  async getSyncIndex(): Promise<{ items: Record<string, AssetIndexEntry> } | undefined> {
    const all = await dbGetAll();
    const items: Record<string, AssetIndexEntry> = {};
    for (const [k, v] of remoteIndex.entries()) items[k] = v;
    for (const a of all) {
      if (a.cloudPath) {
        items[a.id] = {
          id: a.id,
          mimeType: a.mimeType,
          filename: a.filename,
          size: a.size,
          sha256: a.sha256,
          cloudPath: a.cloudPath,
          createdAt: a.createdAt,
        };
      }
    }
    return Object.keys(items).length ? { items } : undefined;
  },

  applySyncIndex(value: unknown): void {
    const items = (value as { items?: Record<string, AssetIndexEntry> } | undefined)?.items;
    if (!items || typeof items !== 'object') return;
    for (const [id, entry] of Object.entries(items)) {
      if (entry && typeof entry.cloudPath === 'string') {
        remoteIndex.set(normalizeAssetId(id), entry);
      }
    }
  },

  /** Export assets for V5 / schema-2 / quizpkg backup archives (never written to localStorage). */
  async exportAssetsForBackup(assetIds?: readonly string[]): Promise<SerializedAssetBackup[]> {
    const all = await dbGetAll();
    const want = assetIds ? new Set(assetIds.map(normalizeAssetId)) : null;
    const picked = want ? all.filter(a => want.has(a.id)) : all;
    const out: SerializedAssetBackup[] = [];
    for (const a of picked) {
      try {
        const ab = await a.blob.arrayBuffer();
        const bytes = new Uint8Array(ab);
        let bin = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
        out.push({
          id: a.id,
          mimeType: a.mimeType,
          filename: a.filename,
          size: a.size,
          sha256: a.sha256,
          createdAt: a.createdAt,
          dataBase64: btoa(bin),
        });
      } catch { /* skip unreadable */ }
    }
    return out;
  },

  async importAssetsFromBackup(entries: readonly SerializedAssetBackup[]): Promise<number> {
    let imported = 0;
    for (const e of entries) {
      if (!e || !e.id || !e.dataBase64 || !ALLOWED_ASSET_MIMES.has(e.mimeType)) continue;
      try {
        const bin = atob(e.dataBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        await this.storeAsset({
          id: e.id,
          blob: bytes,
          mimeType: e.mimeType,
          filename: e.filename || e.id,
          skipCloudSync: true,
        });
        imported++;
      } catch { /* skip malformed entry */ }
    }
    if (imported > 0) void this.syncPendingAssets();
    return imported;
  },

  /**
   * Scan pasted text/HTML for inline Base64 data:image/... strings, extract & compress them into
   * `mcq_assets_db`, and replace them with `[IMG: local://asset_...]` (or `local://asset_...`).
   */
  async cleanupBase64InText(raw: string, opts: { asImgTag?: boolean } = {}): Promise<{ text: string; replacedCount: number; assets: McqAssetRecord[] }> {
    const src = String(raw || '');
    const re = /data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]{64,})/gi;
    const matches = [...src.matchAll(re)];
    if (!matches.length) return { text: src, replacedCount: 0, assets: [] };

    let out = src;
    const assets: McqAssetRecord[] = [];
    let replaced = 0;
    const cache = new Map<string, McqAssetRecord>();

    for (const m of matches) {
      const full = m[0];
      if (!cache.has(full)) {
        const parsed = dataUrlToBlob(full);
        if (!parsed) continue;
        try {
          const rec = await this.storeProcessedImage(parsed.blob, `pasted-${Date.now()}.${extForMime(parsed.mimeType)}`);
          cache.set(full, rec);
          assets.push(rec);
        } catch {
          continue;
        }
      }
      const rec = cache.get(full)!;
      const replacement = opts.asImgTag ? `[IMG: ${rec.ref}]` : rec.ref;
      out = out.split(full).join(replacement);
      replaced++;
    }
    return { text: out, replacedCount: replaced, assets };
  },

  /** Test hooks for simulating device restarts and multi-device isolation. */
  __resetForTests(): void {
    dbPromise = null;
    memoryAssets.clear();
    remoteIndex.clear();
    for (const entry of urlCache.values()) {
      if (entry.revokeTimer) clearTimeout(entry.revokeTimer);
      revokeObjUrl(entry.url);
    }
    urlCache.clear();
  },
  __snapshotForTests(): { assets: McqAssetRecord[]; index: Array<[string, AssetIndexEntry]> } {
    return {
      assets: [...memoryAssets.values()],
      index: [...remoteIndex.entries()],
    };
  },
  __restoreForTests(snap: { assets?: McqAssetRecord[]; index?: Array<[string, AssetIndexEntry]> } | null): void {
    dbPromise = null;
    memoryAssets.clear();
    remoteIndex.clear();
    for (const a of snap?.assets ?? []) memoryAssets.set(a.id, a);
    for (const [k, v] of snap?.index ?? []) remoteIndex.set(k, v);
  },
};

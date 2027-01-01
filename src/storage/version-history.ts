/**
 * Canonical File Identity, SHA-256 Content Hashing, Fingerprints, MVCC Version History,
 * Sync Metadata, Tombstones & Persistent User Profile Store.
 *
 * Stored in an additive companion IndexedDB database (`study-desktop-versions-v1`) so
 * the primary `study-desktop` / `study-desktop-library-*` stores remain 100% compatible
 * with strict schema verification and `.dc` v2 portable backups.
 *
 * Guest Mode isolation: all mutating calls check `isGuestSessionActive()` and stay
 * strictly ephemeral in memory (never persisting to IndexedDB).
 */

export type DataSource = 'browser' | 'google-drive' | 'dc-restore' | 'external-storage';
export type StorageLocation = 'indexeddb' | 'opfs' | 'external-fs';
export type VersionChangeType = 'created' | 'updated' | 'renamed' | 'copied' | 'restored' | 'merged' | 'conflict';
export type ConflictStatus = 'clean' | 'conflict' | 'resolved';
export type SyncState = 'synced' | 'syncing' | 'pending' | 'offline' | 'failed' | 'conflict' | 'reauth-required';
export type LoginMethod = 'google' | 'browser';

export interface CanonicalFileMeta {
  /** Composite primary key: `${workspaceId}::${fileId}` */
  key: string;
  fileId: string;
  workspaceId: string;
  originalFilename: string;
  displayFilename: string;
  fileType: string;
  createdAt: number;
  updatedAt: number;
  restoredAt?: number;
  contentHash: string;
  currentVersionId: string;
  currentFingerprint: string;
  source: DataSource;
  storageLocation: StorageLocation;
  externalPath?: string;
  copiedFrom?: string;
  conflictStatus: ConflictStatus;
  conflictVersionIds?: string[];
  sizeBytes: number;
}

export interface FileVersionRecord {
  versionId: string;
  workspaceId: string;
  fileId: string;
  parentVersionId: string | null;
  fingerprint: string;
  contentHash: string;
  createdAt: number;
  updatedAt: number;
  restoredAt?: number;
  source: DataSource;
  changeType: VersionChangeType;
  contentLocation: StorageLocation;
  copiedFrom?: string;
  sizeBytes: number;
  /** Snapshot of the logical entry payload for inspection & safe point-in-time restore. */
  snapshot: Record<string, unknown>;
}

export interface PendingSyncChange {
  id: string;
  fileId: string;
  kind: 'upsert' | 'delete' | 'merge';
  queuedAt: number;
  contentHash?: string;
}

export interface WorkspaceSyncMeta {
  workspaceId: string;
  lastSuccessfulSyncAt: number | null;
  lastKnownDriveRevision: string | null;
  lastKnownLocalRevision: number;
  pendingChanges: number;
  pendingQueue: PendingSyncChange[];
  syncStatus: SyncState;
  retryCount: number;
  lastSyncError: string | null;
  lastBackupSha256: string | null;
  updatedAt: number;
}

export interface FileTombstone {
  key: string;
  workspaceId: string;
  fileId: string;
  deletedAt: number;
  source: DataSource;
  lastVersionId: string | null;
}

export interface PersistentAuthProfile {
  id: 'primary';
  lastLoginMethod: LoginMethod | null;
  googleProfile: {
    sub: string;
    email: string;
    name: string;
    picture?: string;
  } | null;
  browserProfile: {
    id: string;
    name: string;
    createdAt: number;
  } | null;
  updatedAt: number;
}

export interface VersionDiffSummary {
  fileId: string;
  fromVersionId: string | null;
  toVersionId: string;
  status: 'added' | 'removed' | 'modified' | 'renamed' | 'restored' | 'conflicting' | 'unchanged';
  changedFields: string[];
  sameContent: boolean;
}

const META_DB_NAME = 'study-desktop-versions-v1';
const META_DB_VERSION = 1;
const GUEST_AUTH_SESSION_KEY = 'study.desktop.auth-mode.v1';
const REMEMBERED_PROFILE_LS_KEY = 'study.desktop.remembered-profile.v1';

// In-memory cache of canonical file metadata for fast synchronous offline filtering
const fileMetaCache = new Map<string, Map<string, CanonicalFileMeta>>();
const syncMetaListeners = new Set<() => void>();

export function isGuestSessionActive(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(GUEST_AUTH_SESSION_KEY) === 'guest';
  } catch {
    return false;
  }
}

export function subscribeSyncMeta(listener: () => void): () => void {
  syncMetaListeners.add(listener);
  return () => { syncMetaListeners.delete(listener); };
}

function notifySyncMeta(): void {
  for (const fn of [...syncMetaListeners]) {
    try { fn(); } catch { /* listener cannot break storage */ }
  }
}

/** Deterministic SHA-256 hex digest using WebCrypto SubtleCrypto (NIST FIPS 180-4). */
export async function sha256Hex(input: string | Uint8Array | ArrayBuffer): Promise<string> {
  let bytes: Uint8Array;
  if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else {
    bytes = input;
  }
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const view = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer as ArrayBuffer
      : bytes.slice().buffer;
    const digest = await crypto.subtle.digest('SHA-256', view);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Deterministic fallback only if WebCrypto is unavailable in a non-secure test harness
  let h1 = 0xdeadbeef ^ bytes.length;
  let h2 = 0x41c6ce57 ^ bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    const ch = bytes[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes the canonical SHA-256 content hash of an entry's content payload,
 * independent of filename or fileId so copies and renames keep accurate content identity.
 */
export async function computeEntryContentHash(entry: Record<string, unknown>): Promise<{ hash: string; sizeBytes: number }> {
  const canonicalPayload = JSON.stringify({
    type: String(entry.type ?? ''),
    html: String(entry.html ?? ''),
    answer: String(entry.answer ?? ''),
    trick: String(entry.trick ?? ''),
    label: String(entry.label ?? ''),
    color: String(entry.color ?? ''),
    symbol: String(entry.symbol ?? ''),
    mode: String(entry.mode ?? ''),
  });
  const bytes = new TextEncoder().encode(canonicalPayload);
  const hash = await sha256Hex(bytes);
  return { hash, sizeBytes: bytes.byteLength };
}

/**
 * Canonical version fingerprint (SHA-256).
 * Includes fileId, versionId, contentHash, timestamps, and sizeBytes so:
 * - Identical versions produce the exact same fingerprint.
 * - Any edit or timestamp change produces a new fingerprint.
 * - Copy-pasted files have a new fileId & versionId -> distinct fingerprint despite identical contentHash.
 */
export async function computeCanonicalFingerprint(params: {
  fileId: string;
  versionId: string;
  contentHash: string;
  createdAt: number;
  updatedAt: number;
  sizeBytes: number;
}): Promise<string> {
  const canonical = [
    'dc-fp-v1',
    params.fileId,
    params.versionId,
    params.contentHash,
    String(params.createdAt),
    String(params.updatedAt),
    String(params.sizeBytes),
  ].join('|');
  return sha256Hex(canonical);
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openMetaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(META_DB_NAME, META_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('fileMeta')) {
          const s = db.createObjectStore('fileMeta', { keyPath: 'key' });
          s.createIndex('workspaceId', 'workspaceId', { unique: false });
          s.createIndex('fileId', 'fileId', { unique: false });
          s.createIndex('source', 'source', { unique: false });
          s.createIndex('conflictStatus', 'conflictStatus', { unique: false });
          s.createIndex('contentHash', 'contentHash', { unique: false });
          s.createIndex('updatedAt', 'updatedAt', { unique: false });
          s.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('versions')) {
          const s = db.createObjectStore('versions', { keyPath: 'versionId' });
          s.createIndex('workspaceId', 'workspaceId', { unique: false });
          s.createIndex('fileId', 'fileId', { unique: false });
          s.createIndex('parentVersionId', 'parentVersionId', { unique: false });
          s.createIndex('fingerprint', 'fingerprint', { unique: false });
          s.createIndex('contentHash', 'contentHash', { unique: false });
          s.createIndex('createdAt', 'createdAt', { unique: false });
          s.createIndex('source', 'source', { unique: false });
        }
        if (!db.objectStoreNames.contains('syncMeta')) {
          db.createObjectStore('syncMeta', { keyPath: 'workspaceId' });
        }
        if (!db.objectStoreNames.contains('tombstones')) {
          const s = db.createObjectStore('tombstones', { keyPath: 'key' });
          s.createIndex('workspaceId', 'workspaceId', { unique: false });
          s.createIndex('deletedAt', 'deletedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('profiles')) {
          db.createObjectStore('profiles', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function makeFileKey(workspaceId: string, fileId: string): string {
  return `${workspaceId}::${fileId}`;
}

function putInCache(meta: CanonicalFileMeta): void {
  let ws = fileMetaCache.get(meta.workspaceId);
  if (!ws) {
    ws = new Map();
    fileMetaCache.set(meta.workspaceId, ws);
  }
  ws.set(meta.fileId, meta);
}

export function getCachedFileMeta(workspaceId: string, fileId: string): CanonicalFileMeta | undefined {
  return fileMetaCache.get(workspaceId)?.get(fileId);
}

export function getCachedWorkspaceMeta(workspaceId: string): ReadonlyMap<string, CanonicalFileMeta> {
  return fileMetaCache.get(workspaceId) ?? new Map();
}

export async function loadWorkspaceFileMeta(workspaceId: string): Promise<Map<string, CanonicalFileMeta>> {
  const map = new Map<string, CanonicalFileMeta>();
  if (isGuestSessionActive()) return map;
  const db = await openMetaDb();
  if (!db) return map;
  try {
    const tx = db.transaction('fileMeta', 'readonly');
    const idx = tx.objectStore('fileMeta').index('workspaceId');
    const rows = (await idbReq(idx.getAll(workspaceId))) as CanonicalFileMeta[];
    for (const row of rows) map.set(row.fileId, row);
    fileMetaCache.set(workspaceId, map);
  } catch {
    // Non-fatal
  }
  return map;
}

export interface RecordVersionOptions {
  workspaceId: string;
  entry: Record<string, unknown>;
  source: DataSource;
  changeType: VersionChangeType;
  storageLocation?: StorageLocation;
  externalPath?: string;
  copiedFrom?: string;
  originalFilename?: string;
  restoredAt?: number;
  conflictStatus?: ConflictStatus;
  explicitVersionId?: string;
  explicitParentVersionId?: string | null;
}

/**
 * Records a new MVCC version for a logical file in `study-desktop-versions-v1`.
 * Preserves existing `createdAt` and `originalFilename` across updates/restores.
 * Skips persistence entirely when in Guest Mode.
 */
export async function recordFileVersion(opts: RecordVersionOptions): Promise<{
  meta: CanonicalFileMeta;
  version: FileVersionRecord;
} | null> {
  const fileId = String(opts.entry.id ?? '');
  if (!fileId) return null;

  const { hash: contentHash, sizeBytes } = await computeEntryContentHash(opts.entry);
  const now = Date.now();
  const entryUpdated = typeof opts.entry.updated === 'number' && Number.isFinite(opts.entry.updated)
    ? opts.entry.updated
    : now;
  const displayName = String(opts.entry.name ?? '');
  const key = makeFileKey(opts.workspaceId, fileId);

  let existing: CanonicalFileMeta | undefined = getCachedFileMeta(opts.workspaceId, fileId);
  const db = isGuestSessionActive() ? null : await openMetaDb();
  if (!existing && db) {
    try {
      const tx = db.transaction('fileMeta', 'readonly');
      existing = (await idbReq(tx.objectStore('fileMeta').get(key))) as CanonicalFileMeta | undefined;
    } catch { /* ignore */ }
  }

  const versionId = opts.explicitVersionId || (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `ver-${now}-${Math.random().toString(36).slice(2, 10)}`);

  const createdAt = opts.changeType === 'copied'
    ? now
    : (existing?.createdAt ?? entryUpdated);
  const parentVersionId = opts.explicitParentVersionId !== undefined
    ? opts.explicitParentVersionId
    : (opts.changeType === 'copied' ? null : (existing?.currentVersionId ?? null));

  const fingerprint = await computeCanonicalFingerprint({
    fileId,
    versionId,
    contentHash,
    createdAt,
    updatedAt: entryUpdated,
    sizeBytes,
  });

  const location: StorageLocation = opts.storageLocation ?? existing?.storageLocation ?? 'indexeddb';
  const conflictVersionIds = opts.conflictStatus === 'conflict'
    ? Array.from(new Set([...(existing?.conflictVersionIds ?? []), ...(existing?.currentVersionId ? [existing.currentVersionId] : []), versionId]))
    : (opts.conflictStatus === 'resolved' ? [] : existing?.conflictVersionIds);

  const meta: CanonicalFileMeta = {
    key,
    fileId,
    workspaceId: opts.workspaceId,
    originalFilename: opts.originalFilename ?? existing?.originalFilename ?? displayName,
    displayFilename: displayName,
    fileType: String(opts.entry.type ?? 'note'),
    createdAt,
    updatedAt: entryUpdated,
    restoredAt: opts.restoredAt ?? existing?.restoredAt,
    contentHash,
    currentVersionId: versionId,
    currentFingerprint: fingerprint,
    source: opts.source,
    storageLocation: location,
    externalPath: opts.externalPath ?? existing?.externalPath,
    copiedFrom: opts.copiedFrom ?? existing?.copiedFrom,
    conflictStatus: opts.conflictStatus ?? existing?.conflictStatus ?? 'clean',
    conflictVersionIds,
    sizeBytes,
  };

  const version: FileVersionRecord = {
    versionId,
    workspaceId: opts.workspaceId,
    fileId,
    parentVersionId,
    fingerprint,
    contentHash,
    createdAt: opts.changeType === 'restored' ? now : createdAt,
    updatedAt: entryUpdated,
    restoredAt: opts.restoredAt,
    source: opts.source,
    changeType: opts.changeType,
    contentLocation: location,
    copiedFrom: opts.copiedFrom,
    sizeBytes,
    snapshot: { ...opts.entry },
  };

  if (isGuestSessionActive() || !db) {
    return { meta, version };
  }

  try {
    const tx = db.transaction(['fileMeta', 'versions', 'syncMeta'], 'readwrite');
    tx.objectStore('fileMeta').put(meta);
    tx.objectStore('versions').put(version);
    const syncStore = tx.objectStore('syncMeta');
    const curSync = (await idbReq(syncStore.get(opts.workspaceId))) as WorkspaceSyncMeta | undefined;
    const nextSync: WorkspaceSyncMeta = {
      workspaceId: opts.workspaceId,
      lastSuccessfulSyncAt: curSync?.lastSuccessfulSyncAt ?? null,
      lastKnownDriveRevision: curSync?.lastKnownDriveRevision ?? null,
      lastKnownLocalRevision: (curSync?.lastKnownLocalRevision ?? 0) + 1,
      pendingChanges: opts.source === 'google-drive'
        ? (curSync?.pendingChanges ?? 0)
        : (curSync?.pendingChanges ?? 0) + 1,
      pendingQueue: opts.source === 'google-drive'
        ? (curSync?.pendingQueue ?? [])
        : [
            ...(curSync?.pendingQueue ?? []).filter((p) => p.fileId !== fileId),
            { id: versionId, fileId, kind: 'upsert' as const, queuedAt: now, contentHash },
          ].slice(-200),
      syncStatus: opts.conflictStatus === 'conflict'
        ? 'conflict'
        : opts.source === 'google-drive'
          ? (curSync?.syncStatus ?? 'synced')
          : (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'pending'),
      retryCount: curSync?.retryCount ?? 0,
      lastSyncError: curSync?.lastSyncError ?? null,
      lastBackupSha256: curSync?.lastBackupSha256 ?? null,
      updatedAt: now,
    };
    syncStore.put(nextSync);
    await idbTxDone(tx);
    putInCache(meta);
    notifySyncMeta();
  } catch {
    // Non-fatal metadata write; primary data is already safely committed
  }

  return { meta, version };
}

export async function listFileVersions(workspaceId: string, fileId: string): Promise<FileVersionRecord[]> {
  if (isGuestSessionActive()) return [];
  const db = await openMetaDb();
  if (!db) return [];
  try {
    const tx = db.transaction('versions', 'readonly');
    const rows = (await idbReq(tx.objectStore('versions').index('fileId').getAll(fileId))) as FileVersionRecord[];
    return rows
      .filter((r) => r.workspaceId === workspaceId)
      .sort((a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt));
  } catch {
    return [];
  }
}

export async function listWorkspaceVersions(workspaceId: string): Promise<FileVersionRecord[]> {
  if (isGuestSessionActive()) return [];
  const db = await openMetaDb();
  if (!db) return [];
  try {
    const tx = db.transaction('versions', 'readonly');
    const rows = (await idbReq(tx.objectStore('versions').index('workspaceId').getAll(workspaceId))) as FileVersionRecord[];
    return rows.sort((a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt));
  } catch {
    return [];
  }
}

export function compareFileVersions(
  older: FileVersionRecord | null,
  newer: FileVersionRecord
): VersionDiffSummary {
  if (!older) {
    return {
      fileId: newer.fileId,
      fromVersionId: null,
      toVersionId: newer.versionId,
      status: 'added',
      changedFields: Object.keys(newer.snapshot),
      sameContent: false,
    };
  }
  const fields = ['name', 'title', 'html', 'answer', 'trick', 'label', 'color', 'symbol', 'parentId', 'star'];
  const changedFields = fields.filter((k) => String(older.snapshot[k] ?? '') !== String(newer.snapshot[k] ?? ''));
  const sameContent = older.contentHash === newer.contentHash;
  let status: VersionDiffSummary['status'] = 'unchanged';
  if (newer.changeType === 'conflict') status = 'conflicting';
  else if (newer.changeType === 'restored') status = 'restored';
  else if (sameContent && (changedFields.includes('name') || changedFields.includes('title') || newer.changeType === 'renamed')) status = 'renamed';
  else if (!sameContent || changedFields.length > 0) status = 'modified';
  return {
    fileId: newer.fileId,
    fromVersionId: older.versionId,
    toVersionId: newer.versionId,
    status,
    changedFields,
    sameContent,
  };
}

export async function recordTombstone(
  workspaceId: string,
  fileId: string,
  source: DataSource = 'browser'
): Promise<void> {
  if (isGuestSessionActive() || !fileId) return;
  const db = await openMetaDb();
  if (!db) return;
  const now = Date.now();
  const key = makeFileKey(workspaceId, fileId);
  const existing = getCachedFileMeta(workspaceId, fileId);
  const tombstone: FileTombstone = {
    key,
    workspaceId,
    fileId,
    deletedAt: now,
    source,
    lastVersionId: existing?.currentVersionId ?? null,
  };
  try {
    const tx = db.transaction(['tombstones', 'syncMeta'], 'readwrite');
    tx.objectStore('tombstones').put(tombstone);
    const syncStore = tx.objectStore('syncMeta');
    const curSync = (await idbReq(syncStore.get(workspaceId))) as WorkspaceSyncMeta | undefined;
    syncStore.put({
      workspaceId,
      lastSuccessfulSyncAt: curSync?.lastSuccessfulSyncAt ?? null,
      lastKnownDriveRevision: curSync?.lastKnownDriveRevision ?? null,
      lastKnownLocalRevision: (curSync?.lastKnownLocalRevision ?? 0) + 1,
      pendingChanges: (curSync?.pendingChanges ?? 0) + 1,
      pendingQueue: [
        ...(curSync?.pendingQueue ?? []).filter((p) => p.fileId !== fileId),
        { id: `del-${now}-${fileId}`, fileId, kind: 'delete', queuedAt: now },
      ].slice(-200),
      syncStatus: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'pending',
      retryCount: curSync?.retryCount ?? 0,
      lastSyncError: curSync?.lastSyncError ?? null,
      lastBackupSha256: curSync?.lastBackupSha256 ?? null,
      updatedAt: now,
    });
    await idbTxDone(tx);
    notifySyncMeta();
  } catch {
    // Non-fatal
  }
}

export async function listTombstones(workspaceId: string): Promise<FileTombstone[]> {
  if (isGuestSessionActive()) return [];
  const db = await openMetaDb();
  if (!db) return [];
  try {
    const tx = db.transaction('tombstones', 'readonly');
    return (await idbReq(tx.objectStore('tombstones').index('workspaceId').getAll(workspaceId))) as FileTombstone[];
  } catch {
    return [];
  }
}

export function defaultWorkspaceSyncMeta(workspaceId: string): WorkspaceSyncMeta {
  return {
    workspaceId,
    lastSuccessfulSyncAt: null,
    lastKnownDriveRevision: null,
    lastKnownLocalRevision: 0,
    pendingChanges: 0,
    pendingQueue: [],
    syncStatus: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'synced',
    retryCount: 0,
    lastSyncError: null,
    lastBackupSha256: null,
    updatedAt: Date.now(),
  };
}

export async function getWorkspaceSyncMeta(workspaceId: string): Promise<WorkspaceSyncMeta> {
  if (isGuestSessionActive()) return defaultWorkspaceSyncMeta(workspaceId);
  const db = await openMetaDb();
  if (!db) return defaultWorkspaceSyncMeta(workspaceId);
  try {
    const tx = db.transaction('syncMeta', 'readonly');
    const row = (await idbReq(tx.objectStore('syncMeta').get(workspaceId))) as WorkspaceSyncMeta | undefined;
    return row ?? defaultWorkspaceSyncMeta(workspaceId);
  } catch {
    return defaultWorkspaceSyncMeta(workspaceId);
  }
}

export async function updateWorkspaceSyncMeta(
  workspaceId: string,
  patch: Partial<Omit<WorkspaceSyncMeta, 'workspaceId'>>
): Promise<WorkspaceSyncMeta> {
  const current = await getWorkspaceSyncMeta(workspaceId);
  const next: WorkspaceSyncMeta = {
    ...current,
    ...patch,
    workspaceId,
    updatedAt: Date.now(),
  };
  if (isGuestSessionActive()) return next;
  const db = await openMetaDb();
  if (!db) return next;
  try {
    const tx = db.transaction('syncMeta', 'readwrite');
    tx.objectStore('syncMeta').put(next);
    await idbTxDone(tx);
    notifySyncMeta();
  } catch {
    // Non-fatal
  }
  return next;
}

/**
 * Persistent User Profile & Last Login Method (independent of ephemeral session tokens).
 * Mirrored to both IndexedDB (`profiles`) and `localStorage` so the Lock Screen can render
 * instantaneously on boot without flashing while remaining resilient across browser restarts.
 */
export function readRememberedProfileSync(): PersistentAuthProfile {
  const fallback: PersistentAuthProfile = {
    id: 'primary',
    lastLoginMethod: null,
    googleProfile: null,
    browserProfile: null,
    updatedAt: 0,
  };
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(REMEMBERED_PROFILE_LS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistentAuthProfile>;
    return {
      id: 'primary',
      lastLoginMethod: parsed.lastLoginMethod === 'google' || parsed.lastLoginMethod === 'browser' ? parsed.lastLoginMethod : null,
      googleProfile: parsed.googleProfile && typeof parsed.googleProfile.name === 'string' ? parsed.googleProfile : null,
      browserProfile: parsed.browserProfile && typeof parsed.browserProfile.name === 'string' ? parsed.browserProfile : null,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return fallback;
  }
}

export async function loadRememberedProfile(): Promise<PersistentAuthProfile> {
  const syncProfile = readRememberedProfileSync();
  const db = await openMetaDb();
  if (!db) return syncProfile;
  try {
    const tx = db.transaction('profiles', 'readonly');
    const row = (await idbReq(tx.objectStore('profiles').get('primary'))) as PersistentAuthProfile | undefined;
    if (row && row.updatedAt >= syncProfile.updatedAt) {
      try { localStorage.setItem(REMEMBERED_PROFILE_LS_KEY, JSON.stringify(row)); } catch { /* ignore */ }
      return row;
    }
  } catch { /* ignore */ }
  return syncProfile;
}

export async function saveRememberedProfile(
  patch: Partial<Omit<PersistentAuthProfile, 'id' | 'updatedAt'>>
): Promise<PersistentAuthProfile> {
  const current = readRememberedProfileSync();
  if (isGuestSessionActive()) return current;
  const next: PersistentAuthProfile = {
    ...current,
    ...patch,
    id: 'primary',
    updatedAt: Date.now(),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REMEMBERED_PROFILE_LS_KEY, JSON.stringify(next));
    }
  } catch { /* ignore */ }
  const db = await openMetaDb();
  if (db) {
    try {
      const tx = db.transaction('profiles', 'readwrite');
      tx.objectStore('profiles').put(next);
      await idbTxDone(tx);
    } catch { /* ignore */ }
  }
  return next;
}

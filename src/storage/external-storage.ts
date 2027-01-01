/**
 * Storage Capacity Monitoring & Hard Disk Folder Fallback (File System Access API)
 *
 * - Automatically requests persistent storage (`navigator.storage.persist()`).
 * - Monitors browser quota (`navigator.storage.estimate()`) with pre-check safety margins.
 * - Supports user-approved local folder fallback via `window.showDirectoryPicker()`.
 * - Verifies SHA-256 hash of every offloaded file BEFORE updating metadata references
 *   or removing browser copies (zero data loss guarantee).
 * - Gracefully degrades to manual `.dc` backup export on browsers without File System Access API.
 */

import { sha256Hex, isGuestSessionActive } from './version-history';

export interface StorageQuotaStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  availableBytes: number;
  percentUsed: number;
  nearLimit: boolean;
  critical: boolean;
  externalFolderSupported: boolean;
  externalFolderConnected: boolean;
  externalFolderName: string | null;
}

export interface ExternalOffloadResult {
  fileId: string;
  externalPath: string;
  contentHash: string;
  sizeBytes: number;
  verified: boolean;
  storageLocation: 'external-fs';
}

export interface DirectoryHandleLike {
  name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry?(name: string): Promise<void>;
  queryPermission?(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

export interface FileHandleLike {
  name: string;
  getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; text(): Promise<string>; size: number }>;
  createWritable(): Promise<{ write(data: Uint8Array | string | Blob): Promise<void>; close(): Promise<void> }>;
}

const NEAR_LIMIT_THRESHOLD = 0.80;
const CRITICAL_LIMIT_THRESHOLD = 0.92;
const SAFETY_MARGIN_RATIO = 1.15;

let activeExternalDirHandle: DirectoryHandleLike | null = null;
let cachedPersisted: boolean | null = null;

export function isExternalFolderApiSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

export function getActiveExternalDirHandle(): DirectoryHandleLike | null {
  return activeExternalDirHandle;
}

export function setActiveExternalDirHandle(handle: DirectoryHandleLike | null): void {
  activeExternalDirHandle = handle;
}

/** Requests durable browser storage (`navigator.storage.persist()`) so OS eviction is avoided. */
export async function ensurePersistentStorage(): Promise<{ supported: boolean; persisted: boolean }> {
  if (isGuestSessionActive()) {
    return { supported: false, persisted: false };
  }
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return { supported: false, persisted: false };
    }
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) {
        cachedPersisted = true;
        return { supported: true, persisted: true };
      }
    }
    if (typeof navigator.storage.persist === 'function') {
      const granted = await navigator.storage.persist();
      cachedPersisted = granted;
      return { supported: true, persisted: granted };
    }
    return { supported: false, persisted: false };
  } catch {
    return { supported: false, persisted: false };
  }
}

/** Returns current browser storage quota usage and external folder readiness. */
export async function getStorageQuotaStatus(): Promise<StorageQuotaStatus> {
  const externalFolderSupported = isExternalFolderApiSupported();
  const externalFolderConnected = Boolean(activeExternalDirHandle);
  const externalFolderName = activeExternalDirHandle?.name ?? null;

  try {
    if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.estimate !== 'function') {
      return {
        supported: false,
        persisted: Boolean(cachedPersisted),
        usageBytes: 0,
        quotaBytes: 0,
        availableBytes: 0,
        percentUsed: 0,
        nearLimit: false,
        critical: false,
        externalFolderSupported,
        externalFolderConnected,
        externalFolderName,
      };
    }
    const [est, persisted] = await Promise.all([
      navigator.storage.estimate(),
      typeof navigator.storage.persisted === 'function' ? navigator.storage.persisted().catch(() => false) : Promise.resolve(Boolean(cachedPersisted)),
    ]);
    cachedPersisted = persisted;
    const usageBytes = Math.max(0, Number(est.usage ?? 0));
    const quotaBytes = Math.max(0, Number(est.quota ?? 0));
    const availableBytes = Math.max(0, quotaBytes - usageBytes);
    const ratio = quotaBytes > 0 ? usageBytes / quotaBytes : 0;
    return {
      supported: true,
      persisted,
      usageBytes,
      quotaBytes,
      availableBytes,
      percentUsed: Math.round(ratio * 1000) / 10,
      nearLimit: ratio >= NEAR_LIMIT_THRESHOLD,
      critical: ratio >= CRITICAL_LIMIT_THRESHOLD,
      externalFolderSupported,
      externalFolderConnected,
      externalFolderName,
    };
  } catch {
    return {
      supported: false,
      persisted: false,
      usageBytes: 0,
      quotaBytes: 0,
      availableBytes: 0,
      percentUsed: 0,
      nearLimit: false,
      critical: false,
      externalFolderSupported,
      externalFolderConnected,
      externalFolderName,
    };
  }
}

/** Pre-checks whether `requiredBytes` (with 15% safety margin) fits in browser storage. */
export async function canFitInBrowserStorage(requiredBytes: number): Promise<{
  fits: boolean;
  status: StorageQuotaStatus;
  recommendedAction: 'proceed' | 'warn_external_folder' | 'manual_dc_fallback';
}> {
  const status = await getStorageQuotaStatus();
  if (!status.supported || status.quotaBytes <= 0) {
    return { fits: true, status, recommendedAction: 'proceed' };
  }
  const needed = Math.ceil(requiredBytes * SAFETY_MARGIN_RATIO);
  const fits = needed <= status.availableBytes && !status.critical;
  if (fits) {
    return { fits: true, status, recommendedAction: 'proceed' };
  }
  return {
    fits: false,
    status,
    recommendedAction: status.externalFolderSupported ? 'warn_external_folder' : 'manual_dc_fallback',
  };
}

/** Prompts user to pick a local hard-disk folder for overflow/external storage. */
export async function pickExternalStorageFolder(): Promise<{
  connected: boolean;
  folderName: string | null;
  fallbackMessage?: string;
}> {
  if (isGuestSessionActive()) {
    return {
      connected: false,
      folderName: null,
      fallbackMessage: 'External folder storage is disabled in Guest Mode.',
    };
  }
  if (!isExternalFolderApiSupported()) {
    return {
      connected: false,
      folderName: null,
      fallbackMessage: buildManualDcFallbackMessage('unsupported_browser'),
    };
  }
  try {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleLike>;
    }).showDirectoryPicker;
    const handle = await picker({ id: 'study-desktop-external-storage', mode: 'readwrite' });
    if (handle.queryPermission && handle.requestPermission) {
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        const req = await handle.requestPermission({ mode: 'readwrite' });
        if (req !== 'granted') {
          return {
            connected: false,
            folderName: null,
            fallbackMessage: buildManualDcFallbackMessage('permission_denied'),
          };
        }
      }
    }
    activeExternalDirHandle = handle;
    return { connected: true, folderName: handle.name };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'AbortError') {
      return { connected: false, folderName: null, fallbackMessage: 'Folder selection was canceled.' };
    }
    return {
      connected: false,
      folderName: null,
      fallbackMessage: buildManualDcFallbackMessage('picker_error'),
    };
  }
}

/** Sanitizes a fileId into a safe flat filename for external directory storage. */
function safeExternalFilename(fileId: string): string {
  const cleaned = String(fileId || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return `${cleaned}.dc-item.json`;
}

/**
 * Writes a payload to the external folder and verifies its SHA-256 hash by reading
 * it back BEFORE returning success. Guarantees originals are never modified/deleted
 * if the external write fails or corrupts.
 */
export async function offloadPayloadToExternalFolder(
  dirHandle: DirectoryHandleLike,
  fileId: string,
  payload: Uint8Array | string,
): Promise<ExternalOffloadResult> {
  if (isGuestSessionActive()) {
    throw new Error('External folder offload is disabled in Guest Mode.');
  }
  const bytes = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
  const expectedHash = await sha256Hex(bytes);
  const finalName = safeExternalFilename(fileId);
  const tmpName = `${finalName}.tmp`;

  // 1. Write staging temp file
  const tmpHandle = await dirHandle.getFileHandle(tmpName, { create: true });
  const tmpWritable = await tmpHandle.createWritable();
  await tmpWritable.write(bytes);
  await tmpWritable.close();

  // 2. Read back staging temp file and verify SHA-256
  const tmpFile = await tmpHandle.getFile();
  const tmpReadBack = new Uint8Array(await tmpFile.arrayBuffer());
  const tmpHash = await sha256Hex(tmpReadBack);
  if (tmpHash !== expectedHash || tmpReadBack.byteLength !== bytes.byteLength) {
    try { await dirHandle.removeEntry?.(tmpName); } catch { /* ignore */ }
    throw new Error(`External write verification failed for "${fileId}": SHA-256 mismatch.`);
  }

  // 3. Commit final file and verify again
  const finalHandle = await dirHandle.getFileHandle(finalName, { create: true });
  const finalWritable = await finalHandle.createWritable();
  await finalWritable.write(bytes);
  await finalWritable.close();

  const finalFile = await finalHandle.getFile();
  const finalReadBack = new Uint8Array(await finalFile.arrayBuffer());
  const finalHash = await sha256Hex(finalReadBack);
  if (finalHash !== expectedHash || finalReadBack.byteLength !== bytes.byteLength) {
    throw new Error(`External commit verification failed for "${fileId}": SHA-256 mismatch.`);
  }

  // 4. Clean up staging temp file
  try { await dirHandle.removeEntry?.(tmpName); } catch { /* ignore */ }

  return {
    fileId,
    externalPath: `${dirHandle.name}/${finalName}`,
    contentHash: expectedHash,
    sizeBytes: bytes.byteLength,
    verified: true,
    storageLocation: 'external-fs',
  };
}

/** Reads an offloaded file from the external folder and verifies its SHA-256 hash if provided. */
export async function readPayloadFromExternalFolder(
  dirHandle: DirectoryHandleLike,
  fileId: string,
  expectedHash?: string,
): Promise<{ bytes: Uint8Array; contentHash: string; verified: boolean }> {
  const finalName = safeExternalFilename(fileId);
  const handle = await dirHandle.getFileHandle(finalName, { create: false });
  const file = await handle.getFile();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentHash = await sha256Hex(bytes);
  const verified = expectedHash ? contentHash === expectedHash : true;
  if (expectedHash && !verified) {
    throw new Error(`External file "${fileId}" failed SHA-256 integrity verification.`);
  }
  return { bytes, contentHash, verified };
}

export function buildManualDcFallbackMessage(reason: 'unsupported_browser' | 'permission_denied' | 'picker_error' | 'quota_exceeded'): string {
  switch (reason) {
    case 'unsupported_browser':
      return 'This browser does not support direct hard-disk folder access. Use Export .dc to save a verified offline backup to your computer.';
    case 'permission_denied':
      return 'Folder write permission was denied. Your browser data remains safe; use Export .dc for manual disk storage.';
    case 'quota_exceeded':
      return 'Browser storage is nearly full. Connect a local folder or export a .dc backup to protect your workspace.';
    default:
      return 'Could not connect to an external folder. Use Export .dc to save a verified local backup.';
  }
}

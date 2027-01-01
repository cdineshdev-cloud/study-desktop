/**
 * Central Workspace Reconciliation Engine
 *
 * Single deterministic reconciliation engine shared across:
 *   - Browser local storage ('browser')
 *   - Google Drive cloud sync ('google-drive')
 *   - Offline .dc restore ('dc-restore')
 *   - External hard-disk folder storage ('external-storage')
 *
 * Invariants:
 *   1. Never treat filename alone as duplicate identity.
 *   2. Never overwrite local data before validating incoming data.
 *   3. Never silently discard concurrent conflicts — preserve both versions.
 *   4. Re-importing the exact same dataset is strictly idempotent (0 duplicates).
 *   5. Copy-pasted files (distinct fileId, identical contentHash) remain distinct.
 *   6. Colliding filenames in the same folder receive `Name (1).ext` while keeping `originalFilename`.
 */

import {
  computeEntryContentHash,
  computeCanonicalFingerprint,
  isGuestSessionActive,
  sha256Hex,
  type CanonicalFileMeta,
  type DataSource,
  type FileTombstone,
  type StorageLocation,
  type VersionChangeType,
} from './version-history';

export type ReconciliationPhase =
  | 'idle'
  | 'importing'
  | 'validating'
  | 'comparing'
  | 'merging'
  | 'deduplicating'
  | 'verifying'
  | 'completed'
  | 'failed';

export type SyncScenarioCode = 'A1' | 'A2' | 'A3' | 'B1' | 'B2' | 'B3' | 'C' | 'D';

export interface ReconcilableEntry {
  id: string;
  type: string;
  title?: string;
  parentId?: string | null;
  createdAt?: number;
  updatedAt?: number;
  html?: string;
  answer?: string;
  trick?: string;
  label?: string;
  color?: string;
  symbol?: string;
  mode?: string;
  copiedFrom?: string;
  versionId?: string;
  parentVersionId?: string | null;
  contentHash?: string;
  fingerprint?: string;
  storageLocation?: StorageLocation;
  externalPath?: string;
  [key: string]: unknown;
}

export interface ValidationIssue {
  code: 'malformed_payload' | 'missing_id' | 'missing_type' | 'path_traversal' | 'oversized_entry' | 'oversized_dataset' | 'hash_mismatch';
  entryId?: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  totalBytes: number;
}

export interface ConflictRecord {
  fileId: string;
  conflictEntryId: string;
  originalFilename: string;
  conflictFilename: string;
  localContentHash: string;
  incomingContentHash: string;
  localUpdatedAt: number;
  incomingUpdatedAt: number;
  source: DataSource;
  reason: 'concurrent_edit' | 'divergent_history';
}

export interface RenamedFileRecord {
  fileId: string;
  originalFilename: string;
  displayFilename: string;
  reason: 'filename_collision' | 'conflict_branch';
}

export interface PlannedVersionEvent {
  entry: ReconcilableEntry;
  changeType: VersionChangeType;
  source: DataSource;
  originalFilename: string;
  displayFilename: string;
  contentHash: string;
  sizeBytes: number;
  copiedFrom?: string;
  conflictStatus: 'clean' | 'conflict' | 'resolved';
  conflictVersionIds?: string[];
  parentVersionId?: string | null;
  restoredAt?: number;
}

export interface ReconciliationPlan {
  phase: ReconciliationPhase;
  source: DataSource;
  workspaceId: string;
  /** Entries to upsert into the active workspace store. */
  toPut: ReconcilableEntry[];
  /** Entry IDs skipped because an identical version/content already exists. */
  skippedDuplicateIds: string[];
  /** Entry IDs fast-forward updated in place (previous version preserved in MVCC history). */
  updatedIds: string[];
  /** Entry IDs newly added to the workspace. */
  addedIds: string[];
  /** Entry IDs skipped because a newer local tombstone deleted them. */
  skippedTombstoneIds: string[];
  /** Conflict branches created so neither local nor incoming edits are lost. */
  conflicts: ConflictRecord[];
  /** Files assigned collision-safe display names while preserving originalFilename. */
  renamedFiles: RenamedFileRecord[];
  /** MVCC version events to commit to `study-desktop-versions-v1`. */
  versionEvents: PlannedVersionEvent[];
  /** Deterministic summary counts. */
  summary: {
    incomingCount: number;
    added: number;
    updated: number;
    skippedDuplicates: number;
    skippedTombstones: number;
    conflicts: number;
    renamed: number;
  };
}

export interface ReconciliationCheckpoint {
  id: string;
  workspaceId: string;
  source: DataSource;
  phase: ReconciliationPhase;
  startedAt: number;
  updatedAt: number;
  incomingCount: number;
  processedCount: number;
  error?: string;
}

const CHECKPOINT_STORAGE_KEY = 'study.desktop.reconcile-checkpoint.v1';
const MAX_SINGLE_ENTRY_BYTES = 16 * 1024 * 1024; // 16 MiB
const MAX_DATASET_BYTES = 128 * 1024 * 1024; // 128 MiB
const MAX_DATASET_ENTRIES = 50_000;

/** Detects path traversal attempts (`../`, `..\\`, leading `/`, null bytes). */
export function hasUnsafePathSegment(value: string): boolean {
  if (!value) return false;
  if (value.includes('\0')) return true;
  if (/(^|[\\/])\.\.([\\/]|$)/.test(value)) return true;
  if (/^[\\/]/.test(value)) return true;
  if (/^[a-zA-Z]:[\\/]/.test(value)) return true;
  return false;
}

/**
 * Validates an incoming dataset before any local state is mutated.
 * Rejects malformed payloads, path traversal, oversized blobs, and hash mismatches.
 */
export async function validateIncomingDataset(
  entries: unknown,
  opts?: { expectedHashes?: Record<string, string> },
): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];
  if (!Array.isArray(entries)) {
    return {
      valid: false,
      issues: [{ code: 'malformed_payload', message: 'Incoming dataset must be an array of entries.' }],
      totalBytes: 0,
    };
  }
  if (entries.length > MAX_DATASET_ENTRIES) {
    return {
      valid: false,
      issues: [{ code: 'oversized_dataset', message: `Dataset exceeds ${MAX_DATASET_ENTRIES} entries limit.` }],
      totalBytes: 0,
    };
  }

  let totalBytes = 0;
  for (let i = 0; i < entries.length; i++) {
    const raw = entries[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      issues.push({ code: 'malformed_payload', message: `Entry at index ${i} is not a valid object.` });
      continue;
    }
    const entry = raw as ReconcilableEntry;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const type = typeof entry.type === 'string' ? entry.type.trim() : '';
    if (!id) {
      issues.push({ code: 'missing_id', message: `Entry at index ${i} is missing a valid id.` });
      continue;
    }
    if (!type) {
      issues.push({ code: 'missing_type', entryId: id, message: `Entry "${id}" is missing a valid type.` });
      continue;
    }
    if (hasUnsafePathSegment(id)) {
      issues.push({ code: 'path_traversal', entryId: id, message: `Entry id "${id}" contains unsafe path segments.` });
    }
    if (typeof entry.title === 'string' && hasUnsafePathSegment(entry.title)) {
      issues.push({ code: 'path_traversal', entryId: id, message: `Entry "${id}" title contains unsafe path traversal characters.` });
    }
    if (typeof entry.externalPath === 'string' && hasUnsafePathSegment(entry.externalPath)) {
      issues.push({ code: 'path_traversal', entryId: id, message: `Entry "${id}" externalPath contains unsafe path traversal characters.` });
    }

    const { hash, sizeBytes } = await computeEntryContentHash(entry);
    if (sizeBytes > MAX_SINGLE_ENTRY_BYTES) {
      issues.push({
        code: 'oversized_entry',
        entryId: id,
        message: `Entry "${id}" exceeds maximum single-entry size (${sizeBytes} bytes).`,
      });
    }
    totalBytes += sizeBytes;
    if (totalBytes > MAX_DATASET_BYTES) {
      issues.push({
        code: 'oversized_dataset',
        entryId: id,
        message: `Dataset exceeds maximum 128 MiB safety limit.`,
      });
      break;
    }

    const expected = opts?.expectedHashes?.[id] || (typeof entry.contentHash === 'string' ? entry.contentHash : undefined);
    if (expected && expected !== hash) {
      issues.push({
        code: 'hash_mismatch',
        entryId: id,
        message: `SHA-256 content hash mismatch for entry "${id}".`,
      });
    }
  }

  return { valid: issues.length === 0, issues, totalBytes };
}

/**
 * Splits a filename into base name and extension (e.g., `notes.md` -> `['notes', '.md']`).
 * Preserves dotfiles like `.env` as base with empty extension.
 */
export function splitFilenameExt(name: string): [string, string] {
  const trimmed = (name || 'Untitled').trim() || 'Untitled';
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) {
    return [trimmed, ''];
  }
  const ext = trimmed.slice(dotIdx);
  // Treat short alphanumeric extensions (<= 10 chars) as real file extensions
  if (/^\.[a-zA-Z0-9]{1,10}$/.test(ext)) {
    return [trimmed.slice(0, dotIdx), ext];
  }
  return [trimmed, ''];
}

/**
 * Allocates a collision-safe display filename: `Name (1).ext`, `Name (2).ext`, etc.
 * Preserves file extensions and never mutates `originalFilename`.
 */
export function allocateCollisionSafeName(
  desiredName: string,
  takenLowerNames: Set<string>,
): string {
  const normalized = (desiredName || 'Untitled').trim() || 'Untitled';
  if (!takenLowerNames.has(normalized.toLowerCase())) {
    takenLowerNames.add(normalized.toLowerCase());
    return normalized;
  }
  const [base, ext] = splitFilenameExt(normalized);
  let n = 1;
  while (n < 10_000) {
    const candidate = `${base} (${n})${ext}`;
    if (!takenLowerNames.has(candidate.toLowerCase())) {
      takenLowerNames.add(candidate.toLowerCase());
      return candidate;
    }
    n++;
  }
  const fallback = `${base} (${Date.now()})${ext}`;
  takenLowerNames.add(fallback.toLowerCase());
  return fallback;
}

/**
 * Classifies the active sync/restore scenario per the DC Workspace specification:
 *  - A1: Browser data + Google login (Drive empty) -> keep browser & upload
 *  - A2: Browser data + Google login (Drive has data) -> reconcile both without loss
 *  - A3: Empty browser + Google login (Drive has data) -> restore Drive into browser
 *  - B1: Browser data + DC restore -> merge DC into browser
 *  - B2: Empty browser + DC restore -> import DC into browser
 *  - B3: Re-import same DC -> idempotent no-op
 *  - C: Browser data -> Google Drive empty -> upload browser data to Drive
 *  - D: Google authenticated + DC restore -> merge locally, reconcile with Drive, upload merged backup
 */
export function classifySyncScenario(params: {
  localCount: number;
  remoteCount: number;
  hasDcRestore: boolean;
  isGoogleAuthenticated: boolean;
  alreadyImportedIdentical?: boolean;
}): SyncScenarioCode {
  if (params.hasDcRestore) {
    if (params.alreadyImportedIdentical) return 'B3';
    if (params.isGoogleAuthenticated) return 'D';
    return params.localCount > 0 ? 'B1' : 'B2';
  }
  if (params.isGoogleAuthenticated) {
    if (params.localCount > 0 && params.remoteCount === 0) return 'C';
    if (params.localCount > 0 && params.remoteCount > 0) return 'A2';
    if (params.localCount === 0 && params.remoteCount > 0) return 'A3';
    return 'A1';
  }
  return 'A1';
}

export function saveReconciliationCheckpoint(cp: ReconciliationCheckpoint | null): void {
  if (isGuestSessionActive()) return;
  try {
    if (typeof localStorage === 'undefined') return;
    if (!cp) {
      localStorage.removeItem(CHECKPOINT_STORAGE_KEY);
    } else {
      localStorage.setItem(CHECKPOINT_STORAGE_KEY, JSON.stringify(cp));
    }
  } catch { /* ignore storage restrictions */ }
}

export function readReconciliationCheckpoint(): ReconciliationCheckpoint | null {
  if (isGuestSessionActive()) return null;
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CHECKPOINT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReconciliationCheckpoint;
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.phase !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Deterministic conflict branch ID so re-importing the exact same conflicting
 * dataset is idempotent and does not spawn infinite duplicate conflict copies.
 */
async function buildConflictBranchId(fileId: string, incomingHash: string): Promise<string> {
  const digest = await sha256Hex(`conflict|${fileId}|${incomingHash}`);
  return `${fileId}__conflict_${digest.slice(0, 12)}`;
}

/**
 * Pure central reconciliation planner.
 * Reconciles `incomingEntries` into `localEntries` without data loss.
 */
export async function reconcileEntrySets(
  localEntries: ReconcilableEntry[],
  incomingEntries: ReconcilableEntry[],
  options: {
    workspaceId: string;
    source: DataSource;
    localMetaByFileId?: Map<string, CanonicalFileMeta>;
    tombstonesByFileId?: Map<string, FileTombstone>;
    lastSuccessfulSyncAt?: number | null;
    now?: number;
    onPhase?: (phase: ReconciliationPhase) => void;
    validate?: boolean;
  },
): Promise<ReconciliationPlan> {
  const now = options.now ?? Date.now();
  const emitPhase = (p: ReconciliationPhase) => {
    try { options.onPhase?.(p); } catch { /* ignore */ }
  };

  const checkpointId = `rec_${now}_${Math.random().toString(36).slice(2, 8)}`;
  saveReconciliationCheckpoint({
    id: checkpointId,
    workspaceId: options.workspaceId,
    source: options.source,
    phase: 'validating',
    startedAt: now,
    updatedAt: now,
    incomingCount: incomingEntries.length,
    processedCount: 0,
  });

  emitPhase('validating');
  if (options.validate !== false) {
    const validation = await validateIncomingDataset(incomingEntries);
    if (!validation.valid) {
      const msg = validation.issues.map((i) => i.message).join('; ');
      saveReconciliationCheckpoint({
        id: checkpointId,
        workspaceId: options.workspaceId,
        source: options.source,
        phase: 'failed',
        startedAt: now,
        updatedAt: Date.now(),
        incomingCount: incomingEntries.length,
        processedCount: 0,
        error: msg,
      });
      emitPhase('failed');
      throw new Error(`Reconciliation validation failed: ${msg}`);
    }
  }

  emitPhase('comparing');

  // Index existing local entries by ID and by (parentId -> taken filenames)
  const localById = new Map<string, ReconcilableEntry>();
  const localHashById = new Map<string, { hash: string; sizeBytes: number }>();
  const takenNamesByParent = new Map<string, Set<string>>();

  const parentKeyOf = (parentId: unknown): string => (typeof parentId === 'string' && parentId ? parentId : '__ROOT__');

  for (const local of localEntries) {
    localById.set(local.id, local);
    const { hash, sizeBytes } = await computeEntryContentHash(local);
    localHashById.set(local.id, { hash, sizeBytes });

    const pk = parentKeyOf(local.parentId);
    let set = takenNamesByParent.get(pk);
    if (!set) {
      set = new Set<string>();
      takenNamesByParent.set(pk, set);
    }
    const title = String(local.title ?? local.label ?? '').trim();
    if (title) set.add(title.toLowerCase());
  }

  emitPhase('merging');

  const toPut: ReconcilableEntry[] = [];
  const skippedDuplicateIds: string[] = [];
  const updatedIds: string[] = [];
  const addedIds: string[] = [];
  const skippedTombstoneIds: string[] = [];
  const conflicts: ConflictRecord[] = [];
  const renamedFiles: RenamedFileRecord[] = [];
  const versionEvents: PlannedVersionEvent[] = [];

  // Track already-seen incoming IDs in this batch for intra-batch deduplication
  const seenIncomingIds = new Set<string>();

  for (let i = 0; i < incomingEntries.length; i++) {
    const incoming = incomingEntries[i];
    if (seenIncomingIds.has(incoming.id)) {
      skippedDuplicateIds.push(incoming.id);
      continue;
    }
    seenIncomingIds.add(incoming.id);

    const { hash: incomingHash, sizeBytes: incomingSize } = await computeEntryContentHash(incoming);
    const incomingTitle = String(incoming.title ?? incoming.label ?? 'Untitled').trim() || 'Untitled';
    const incomingCreatedAt = typeof incoming.createdAt === 'number' ? incoming.createdAt : now;
    const incomingUpdatedAt = typeof incoming.updatedAt === 'number' ? incoming.updatedAt : incomingCreatedAt;

    // 1. Check tombstone (deletion sync)
    const tombstone = options.tombstonesByFileId?.get(incoming.id);
    if (tombstone && options.source !== 'dc-restore' && tombstone.deletedAt >= incomingUpdatedAt) {
      skippedTombstoneIds.push(incoming.id);
      continue;
    }

    const existingLocal = localById.get(incoming.id);

    // 2. Same fileId exists locally
    if (existingLocal) {
      const localHashInfo = localHashById.get(incoming.id)!;
      const localMeta = options.localMetaByFileId?.get(incoming.id);
      const localUpdatedAt = typeof existingLocal.updatedAt === 'number'
        ? existingLocal.updatedAt
        : (localMeta?.updatedAt ?? 0);
      const localTitle = String(existingLocal.title ?? existingLocal.label ?? 'Untitled').trim() || 'Untitled';

      // 2a. Exact same content hash AND same title -> strict idempotent duplicate
      if (localHashInfo.hash === incomingHash && localTitle === incomingTitle) {
        skippedDuplicateIds.push(incoming.id);
        continue;
      }

      // 2b. Check if this is a clean fast-forward (lineage ancestor OR local unmodified since last sync)
      const isDirectAncestor = Boolean(
        incoming.parentVersionId && localMeta?.currentVersionId && incoming.parentVersionId === localMeta.currentVersionId,
      );
      const localUnmodifiedSinceSync = Boolean(
        options.lastSuccessfulSyncAt && localUpdatedAt <= options.lastSuccessfulSyncAt && incomingUpdatedAt > options.lastSuccessfulSyncAt,
      );
      const remoteUnmodifiedSinceSync = Boolean(
        options.lastSuccessfulSyncAt && incomingUpdatedAt <= options.lastSuccessfulSyncAt && localUpdatedAt > options.lastSuccessfulSyncAt,
      );

      if (remoteUnmodifiedSinceSync) {
        // Local is strictly newer since last sync while remote did not change -> keep local
        skippedDuplicateIds.push(incoming.id);
        continue;
      }

      if (isDirectAncestor || localUnmodifiedSinceSync) {
        // Clean fast-forward update; previous version remains in MVCC history
        const updatedEntry: ReconcilableEntry = {
          ...existingLocal,
          ...incoming,
          createdAt: typeof existingLocal.createdAt === 'number' ? existingLocal.createdAt : incomingCreatedAt,
          updatedAt: incomingUpdatedAt,
        };
        toPut.push(updatedEntry);
        updatedIds.push(incoming.id);
        versionEvents.push({
          entry: updatedEntry,
          changeType: localTitle !== incomingTitle && localHashInfo.hash === incomingHash ? 'renamed' : 'updated',
          source: options.source,
          originalFilename: localMeta?.originalFilename ?? incomingTitle,
          displayFilename: incomingTitle,
          contentHash: incomingHash,
          sizeBytes: incomingSize,
          conflictStatus: 'clean',
          parentVersionId: localMeta?.currentVersionId ?? null,
          restoredAt: options.source === 'dc-restore' ? now : undefined,
        });
        continue;
      }

      // 2c. Concurrent conflict! Never discard either version.
      const conflictBranchId = await buildConflictBranchId(incoming.id, incomingHash);
      if (localById.has(conflictBranchId)) {
        // Same conflict branch was already materialized in a previous import -> idempotent!
        skippedDuplicateIds.push(incoming.id);
        continue;
      }

      const pk = parentKeyOf(incoming.parentId ?? existingLocal.parentId);
      let taken = takenNamesByParent.get(pk);
      if (!taken) {
        taken = new Set<string>();
        takenNamesByParent.set(pk, taken);
      }
      const conflictDisplayName = allocateCollisionSafeName(incomingTitle, taken);

      const conflictEntry: ReconcilableEntry = {
        ...incoming,
        id: conflictBranchId,
        title: conflictDisplayName,
        parentId: incoming.parentId ?? existingLocal.parentId ?? null,
        createdAt: incomingCreatedAt,
        updatedAt: incomingUpdatedAt,
      };

      toPut.push(conflictEntry);
      localById.set(conflictBranchId, conflictEntry);
      localHashById.set(conflictBranchId, { hash: incomingHash, sizeBytes: incomingSize });

      const conflictRec: ConflictRecord = {
        fileId: incoming.id,
        conflictEntryId: conflictBranchId,
        originalFilename: incomingTitle,
        conflictFilename: conflictDisplayName,
        localContentHash: localHashInfo.hash,
        incomingContentHash: incomingHash,
        localUpdatedAt,
        incomingUpdatedAt,
        source: options.source,
        reason: options.lastSuccessfulSyncAt ? 'concurrent_edit' : 'divergent_history',
      };
      conflicts.push(conflictRec);
      renamedFiles.push({
        fileId: conflictBranchId,
        originalFilename: incomingTitle,
        displayFilename: conflictDisplayName,
        reason: 'conflict_branch',
      });

      const conflictVersionId = `ver_conflict_${conflictBranchId}`;
      versionEvents.push({
        entry: conflictEntry,
        changeType: 'conflict',
        source: options.source,
        originalFilename: incomingTitle,
        displayFilename: conflictDisplayName,
        contentHash: incomingHash,
        sizeBytes: incomingSize,
        conflictStatus: 'conflict',
        conflictVersionIds: [localMeta?.currentVersionId ?? `local_${incoming.id}`, conflictVersionId],
        parentVersionId: localMeta?.currentVersionId ?? null,
        restoredAt: options.source === 'dc-restore' ? now : undefined,
      });
      continue;
    }

    // 3. New fileId (not in localEntries).
    // Note: Even if contentHash matches another fileId (e.g., copy-paste), we ALWAYS keep it!
    // Only check for filename collision inside the same parent folder.
    const pk = parentKeyOf(incoming.parentId);
    let taken = takenNamesByParent.get(pk);
    if (!taken) {
      taken = new Set<string>();
      takenNamesByParent.set(pk, taken);
    }

    let finalTitle = incomingTitle;
    if (taken.has(incomingTitle.toLowerCase())) {
      finalTitle = allocateCollisionSafeName(incomingTitle, taken);
      renamedFiles.push({
        fileId: incoming.id,
        originalFilename: incomingTitle,
        displayFilename: finalTitle,
        reason: 'filename_collision',
      });
    } else {
      taken.add(incomingTitle.toLowerCase());
    }

    const newEntry: ReconcilableEntry = {
      ...incoming,
      title: finalTitle,
      createdAt: incomingCreatedAt,
      updatedAt: incomingUpdatedAt,
    };

    toPut.push(newEntry);
    addedIds.push(incoming.id);
    localById.set(incoming.id, newEntry);
    localHashById.set(incoming.id, { hash: incomingHash, sizeBytes: incomingSize });

    versionEvents.push({
      entry: newEntry,
      changeType: incoming.copiedFrom
        ? 'copied'
        : options.source === 'dc-restore'
          ? 'restored'
          : 'merged',
      source: options.source,
      originalFilename: incomingTitle,
      displayFilename: finalTitle,
      contentHash: incomingHash,
      sizeBytes: incomingSize,
      copiedFrom: incoming.copiedFrom,
      conflictStatus: 'clean',
      parentVersionId: incoming.parentVersionId ?? null,
      restoredAt: options.source === 'dc-restore' ? now : undefined,
    });
  }

  emitPhase('deduplicating');
  emitPhase('verifying');

  // Verify every planned output entry has a valid ID & fingerprintable payload
  for (const ev of versionEvents) {
    await computeCanonicalFingerprint({
      fileId: ev.entry.id,
      versionId: ev.entry.versionId ?? `planned_${ev.entry.id}`,
      contentHash: ev.contentHash,
      createdAt: typeof ev.entry.createdAt === 'number' ? ev.entry.createdAt : now,
      updatedAt: typeof ev.entry.updatedAt === 'number' ? ev.entry.updatedAt : now,
      sizeBytes: ev.sizeBytes,
    });
  }

  saveReconciliationCheckpoint(null);
  emitPhase('completed');

  return {
    phase: 'completed',
    source: options.source,
    workspaceId: options.workspaceId,
    toPut,
    skippedDuplicateIds,
    updatedIds,
    addedIds,
    skippedTombstoneIds,
    conflicts,
    renamedFiles,
    versionEvents,
    summary: {
      incomingCount: incomingEntries.length,
      added: addedIds.length,
      updated: updatedIds.length,
      skippedDuplicates: skippedDuplicateIds.length,
      skippedTombstones: skippedTombstoneIds.length,
      conflicts: conflicts.length,
      renamed: renamedFiles.length,
    },
  };
}

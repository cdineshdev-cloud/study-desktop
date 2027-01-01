/**
 * Offline Canonical Metadata Filtering Engine
 *
 * Works 100% locally and offline over canonical file metadata (`CanonicalFileMeta`).
 * Supports filtering by filename, file type, source, created/updated date ranges,
 * versionId, fingerprint, contentHash, workspaceId, storageLocation, copy provenance,
 * and conflict status.
 */

import type {
  CanonicalFileMeta,
  ConflictStatus,
  DataSource,
  StorageLocation,
} from './version-history';

export interface CanonicalMetadataFilterQuery {
  filenameQuery?: string;
  fileTypes?: string[];
  sources?: DataSource[];
  storageLocations?: StorageLocation[];
  workspaceId?: string;
  createdAfter?: number;
  createdBefore?: number;
  updatedAfter?: number;
  updatedBefore?: number;
  versionId?: string;
  fingerprint?: string;
  contentHash?: string;
  conflictStatus?: ConflictStatus | 'all';
  copiedOnly?: boolean;
  sortBy?: 'updatedAt' | 'createdAt' | 'filename' | 'sizeBytes';
  sortDir?: 'asc' | 'desc';
}

export interface MetadataFacetsSummary {
  total: number;
  totalBytes: number;
  bySource: Record<DataSource, number>;
  byStorageLocation: Record<StorageLocation, number>;
  byConflictStatus: Record<ConflictStatus, number>;
  byFileType: Record<string, number>;
}

/** Filters canonical file metadata strictly offline without any network requests. */
export function filterCanonicalFiles(
  items: readonly CanonicalFileMeta[],
  query: CanonicalMetadataFilterQuery,
): CanonicalFileMeta[] {
  const fnQuery = query.filenameQuery?.trim().toLowerCase() ?? '';
  const typeSet = query.fileTypes && query.fileTypes.length > 0
    ? new Set(query.fileTypes.map((t) => t.toLowerCase()))
    : null;
  const sourceSet = query.sources && query.sources.length > 0 ? new Set(query.sources) : null;
  const locSet = query.storageLocations && query.storageLocations.length > 0 ? new Set(query.storageLocations) : null;
  const verQuery = query.versionId?.trim().toLowerCase() ?? '';
  const fpQuery = query.fingerprint?.trim().toLowerCase() ?? '';
  const hashQuery = query.contentHash?.trim().toLowerCase() ?? '';

  const filtered = items.filter((item) => {
    if (query.workspaceId && item.workspaceId !== query.workspaceId) return false;

    if (fnQuery) {
      const disp = item.displayFilename.toLowerCase();
      const orig = item.originalFilename.toLowerCase();
      if (!disp.includes(fnQuery) && !orig.includes(fnQuery)) return false;
    }

    if (typeSet && !typeSet.has(item.fileType.toLowerCase())) return false;
    if (sourceSet && !sourceSet.has(item.source)) return false;
    if (locSet && !locSet.has(item.storageLocation)) return false;

    if (typeof query.createdAfter === 'number' && item.createdAt < query.createdAfter) return false;
    if (typeof query.createdBefore === 'number' && item.createdAt > query.createdBefore) return false;
    if (typeof query.updatedAfter === 'number' && item.updatedAt < query.updatedAfter) return false;
    if (typeof query.updatedBefore === 'number' && item.updatedAt > query.updatedBefore) return false;

    if (verQuery && !item.currentVersionId.toLowerCase().startsWith(verQuery)) return false;
    if (fpQuery && !item.currentFingerprint.toLowerCase().startsWith(fpQuery)) return false;
    if (hashQuery && !item.contentHash.toLowerCase().startsWith(hashQuery)) return false;

    if (query.conflictStatus && query.conflictStatus !== 'all' && item.conflictStatus !== query.conflictStatus) {
      return false;
    }

    if (query.copiedOnly && !item.copiedFrom) return false;

    return true;
  });

  const sortBy = query.sortBy ?? 'updatedAt';
  const dir = query.sortDir === 'asc' ? 1 : -1;

  filtered.sort((a, b) => {
    switch (sortBy) {
      case 'createdAt':
        return (a.createdAt - b.createdAt) * dir;
      case 'filename':
        return a.displayFilename.localeCompare(b.displayFilename, undefined, { sensitivity: 'base' }) * dir;
      case 'sizeBytes':
        return (a.sizeBytes - b.sizeBytes) * dir;
      case 'updatedAt':
      default:
        return (a.updatedAt - b.updatedAt) * dir;
    }
  });

  return filtered;
}

/** Computes aggregate counts by source, storage location, conflict status, and file type. */
export function summarizeMetadataFacets(items: readonly CanonicalFileMeta[]): MetadataFacetsSummary {
  const bySource: Record<DataSource, number> = {
    browser: 0,
    'google-drive': 0,
    'dc-restore': 0,
    'external-storage': 0,
  };
  const byStorageLocation: Record<StorageLocation, number> = {
    indexeddb: 0,
    opfs: 0,
    'external-fs': 0,
  };
  const byConflictStatus: Record<ConflictStatus, number> = {
    clean: 0,
    conflict: 0,
    resolved: 0,
  };
  const byFileType: Record<string, number> = {};
  let totalBytes = 0;

  for (const item of items) {
    totalBytes += item.sizeBytes || 0;
    bySource[item.source] = (bySource[item.source] ?? 0) + 1;
    byStorageLocation[item.storageLocation] = (byStorageLocation[item.storageLocation] ?? 0) + 1;
    byConflictStatus[item.conflictStatus] = (byConflictStatus[item.conflictStatus] ?? 0) + 1;
    byFileType[item.fileType] = (byFileType[item.fileType] ?? 0) + 1;
  }

  return {
    total: items.length,
    totalBytes,
    bySource,
    byStorageLocation,
    byConflictStatus,
    byFileType,
  };
}

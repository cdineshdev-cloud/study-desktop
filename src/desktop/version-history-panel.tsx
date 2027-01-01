import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  FolderOpen,
  GitBranch,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import {
  compareFileVersions,
  getWorkspaceSyncMeta,
  listFileVersions,
  loadWorkspaceFileMeta,
  subscribeSyncMeta,
  type CanonicalFileMeta,
  type ConflictStatus,
  type DataSource,
  type FileVersionRecord,
  type WorkspaceSyncMeta,
} from '../storage/version-history';
import {
  filterCanonicalFiles,
  summarizeMetadataFacets,
} from '../storage/metadata-filter';
import {
  getStorageQuotaStatus,
  pickExternalStorageFolder,
  type StorageQuotaStatus,
} from '../storage/external-storage';
import { activeDbName } from '../cloud/google-drive-sync';
import { restoreEntryFromVersion } from '../storage/store';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val < 10 && idx > 0 ? val.toFixed(1) : Math.round(val)} ${units[idx]}`;
}

function formatDate(ts?: number | null): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '—';
  }
}

export function VersionHistoryPanel() {
  const workspaceId = activeDbName();
  const [files, setFiles] = useState<CanonicalFileMeta[]>([]);
  const [syncMeta, setSyncMeta] = useState<WorkspaceSyncMeta | null>(null);
  const [quota, setQuota] = useState<StorageQuotaStatus | null>(null);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [versions, setVersions] = useState<FileVersionRecord[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Offline canonical metadata filter state
  const [filenameQuery, setFilenameQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<DataSource | 'all'>('all');
  const [conflictFilter, setConflictFilter] = useState<ConflictStatus | 'all'>('all');
  const [fingerprintQuery, setFingerprintQuery] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [metaList, sMeta, qStatus] = await Promise.all([
        loadWorkspaceFileMeta(workspaceId),
        getWorkspaceSyncMeta(workspaceId),
        getStorageQuotaStatus(),
      ]);
      setFiles(Array.from(metaList.values()));
      setSyncMeta(sMeta);
      setQuota(qStatus);
    } catch {
      // Non-fatal in restricted environments
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!expanded) return;
    void refresh();
    const unsub = subscribeSyncMeta(() => { void refresh(); });
    return unsub;
  }, [expanded, refresh]);

  useEffect(() => {
    if (!selectedFileId) {
      setVersions([]);
      return;
    }
    void listFileVersions(workspaceId, selectedFileId)
      .then((list) => setVersions(list))
      .catch(() => setVersions([]));
  }, [workspaceId, selectedFileId]);

  const filteredFiles = useMemo(() => {
    return filterCanonicalFiles(files, {
      filenameQuery: filenameQuery || undefined,
      sources: sourceFilter === 'all' ? undefined : [sourceFilter],
      conflictStatus: conflictFilter,
      fingerprint: fingerprintQuery || undefined,
      sortBy: 'updatedAt',
      sortDir: 'desc',
    });
  }, [files, filenameQuery, sourceFilter, conflictFilter, fingerprintQuery]);

  const facets = useMemo(() => summarizeMetadataFacets(files), [files]);

  const handleConnectExternalFolder = async () => {
    setError(null);
    setNotice(null);
    const res = await pickExternalStorageFolder();
    if (res.connected) {
      setNotice(`Connected local hard-disk folder: ${res.folderName}`);
      void refresh();
    } else if (res.fallbackMessage) {
      setError(res.fallbackMessage);
    }
  };

  const handleRestoreVersion = async (fileId: string, versionId: string) => {
    setError(null);
    setNotice(null);
    setRestoringId(versionId);
    try {
      await restoreEntryFromVersion(fileId, versionId);
      setNotice('Restored selected version safely. Previous versions remain in Version History.');
      const updatedVersions = await listFileVersions(workspaceId, fileId);
      setVersions(updatedVersions);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore version.');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <details
      className="backup-settings-card"
      open={expanded}
      onToggle={(e) => setExpanded((e.currentTarget as HTMLDetailsElement).open)}
      aria-label="Version History and Offline Metadata"
      style={{ marginTop: '12px' }}
    >
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', listStyle: 'none' }}>
        <GitBranch size={14} />
        <span>Version History, Offline Metadata &amp; Hard Disk Storage</span>
      </summary>
      {expanded && (
    <section
      style={{
        marginTop: '10px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '13px' }}>
          <GitBranch size={14} />
          <span>Version History &amp; Storage Integrity</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            onClick={() => void handleConnectExternalFolder()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: '8px',
              border: '1px solid var(--border, rgba(148,163,184,0.35))',
              background: 'transparent',
              color: 'inherit',
              fontSize: '11.5px',
              cursor: 'pointer',
            }}
          >
            <FolderOpen size={12} />
            {quota?.externalFolderConnected ? `Folder: ${quota.externalFolderName}` : 'Connect Hard Disk Folder'}
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            aria-label="Refresh version history"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '8px',
              border: '1px solid var(--border, rgba(148,163,184,0.35))',
              background: 'transparent',
              color: 'inherit',
              fontSize: '11.5px',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>
      </div>

      {/* Live Sync & Storage Status Row */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '11.5px', opacity: 0.9 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <ShieldCheck size={12} />
          Sync: <strong>{syncMeta?.syncStatus ?? 'pending'}</strong>
          {syncMeta?.pendingChanges ? ` (${syncMeta.pendingChanges} queued)` : ''}
        </span>
        <span>·</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <Clock size={12} />
          Last Sync: {formatDate(syncMeta?.lastSuccessfulSyncAt)}
        </span>
        {quota?.supported && (
          <>
            <span>·</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <HardDrive size={12} />
              Quota: {formatBytes(quota.usageBytes)} / {formatBytes(quota.quotaBytes)} ({quota.percentUsed}%)
              {quota.persisted ? ' · Persistent' : ''}
            </span>
          </>
        )}
        {facets.byConflictStatus.conflict > 0 && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#f59e0b', fontWeight: 600 }}>
            <AlertTriangle size={12} />
            {facets.byConflictStatus.conflict} conflict(s) preserved
          </span>
        )}
      </div>

      {quota?.nearLimit && (
        <div
          role="status"
          style={{
            padding: '8px 10px',
            borderRadius: '8px',
            background: 'rgba(245, 158, 11, 0.14)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            fontSize: '11.5px',
          }}
        >
          Browser storage is {quota.percentUsed}% full. Connect a local Hard Disk Folder or export a verified .dc backup to prevent storage limits.
        </div>
      )}

      {notice && <div role="status" style={{ fontSize: '11.5px', color: '#10b981' }}>{notice}</div>}
      {error && <div role="alert" style={{ fontSize: '11.5px', color: '#ef4444' }}>{error}</div>}

      {/* Offline Canonical Metadata Filters */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 140px' }}>
          <Search size={12} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', opacity: 0.6 }} />
          <input
            type="text"
            value={filenameQuery}
            onChange={(e) => setFilenameQuery(e.target.value)}
            placeholder="Filter by filename (offline)..."
            aria-label="Filter tracked files by filename"
            style={{
              width: '100%',
              padding: '5px 8px 5px 24px',
              borderRadius: '7px',
              border: '1px solid var(--border, rgba(148,163,184,0.3))',
              background: 'transparent',
              color: 'inherit',
              fontSize: '11.5px',
            }}
          />
        </div>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as DataSource | 'all')}
          aria-label="Filter by data source"
          style={{ padding: '5px 7px', borderRadius: '7px', border: '1px solid var(--border, rgba(148,163,184,0.3))', background: 'transparent', color: 'inherit', fontSize: '11.5px' }}
        >
          <option value="all">All Sources ({facets.total})</option>
          <option value="browser">Browser ({facets.bySource.browser})</option>
          <option value="google-drive">Google Drive ({facets.bySource['google-drive']})</option>
          <option value="dc-restore">.dc Restore ({facets.bySource['dc-restore']})</option>
          <option value="external-storage">External Disk ({facets.bySource['external-storage']})</option>
        </select>
        <select
          value={conflictFilter}
          onChange={(e) => setConflictFilter(e.target.value as ConflictStatus | 'all')}
          aria-label="Filter by conflict status"
          style={{ padding: '5px 7px', borderRadius: '7px', border: '1px solid var(--border, rgba(148,163,184,0.3))', background: 'transparent', color: 'inherit', fontSize: '11.5px' }}
        >
          <option value="all">All Status</option>
          <option value="clean">Clean ({facets.byConflictStatus.clean})</option>
          <option value="conflict">Conflicts ({facets.byConflictStatus.conflict})</option>
          <option value="resolved">Resolved ({facets.byConflictStatus.resolved})</option>
        </select>
        <input
          type="text"
          value={fingerprintQuery}
          onChange={(e) => setFingerprintQuery(e.target.value)}
          placeholder="Fingerprint prefix..."
          aria-label="Filter by fingerprint prefix"
          style={{
            width: '130px',
            padding: '5px 8px',
            borderRadius: '7px',
            border: '1px solid var(--border, rgba(148,163,184,0.3))',
            background: 'transparent',
            color: 'inherit',
            fontSize: '11.5px',
          }}
        />
      </div>

      {/* Tracked Files List */}
      {filteredFiles.length === 0 ? (
        <div style={{ fontSize: '11.5px', opacity: 0.72, padding: '6px 2px' }}>
          No tracked file versions match the current offline filter yet. Edits, copies, and imports appear here automatically.
        </div>
      ) : (
        <div style={{ maxHeight: '170px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {filteredFiles.slice(0, 50).map((f) => {
            const active = selectedFileId === f.fileId;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setSelectedFileId(active ? null : f.fileId)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  width: '100%',
                  textAlign: 'left',
                  padding: '6px 8px',
                  borderRadius: '7px',
                  border: active ? '1px solid rgba(59,130,246,0.6)' : '1px solid transparent',
                  background: active ? 'rgba(59,130,246,0.12)' : 'rgba(148,163,184,0.08)',
                  color: 'inherit',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                }}
              >
                <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {f.displayFilename}
                  {f.copiedFrom ? ' (copy)' : ''}
                </span>
                <span style={{ fontSize: '10.5px', opacity: 0.78, whiteSpace: 'nowrap' }}>
                  {f.source} · {f.currentFingerprint.slice(0, 8)} · {f.conflictStatus}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected File Version Timeline & Point-in-Time Restore */}
      {selectedFileId && versions.length > 0 && (
        <div
          style={{
            borderTop: '1px solid var(--border, rgba(148,163,184,0.25))',
            paddingTop: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ fontSize: '11.5px', fontWeight: 600 }}>
            Version Timeline ({versions.length} version{versions.length === 1 ? '' : 's'})
          </div>
          {versions.slice(0, 12).map((v, idx) => {
            const prev = versions[idx + 1] ?? null;
            const diff = compareFileVersions(prev, v);
            return (
              <div
                key={v.versionId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '5px 8px',
                  borderRadius: '7px',
                  background: 'rgba(148,163,184,0.07)',
                  fontSize: '11px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span>
                    <strong>{v.changeType}</strong> ({diff.status}) · {formatDate(v.updatedAt)}
                    {v.restoredAt ? ` · Restored ${formatDate(v.restoredAt)}` : ''}
                  </span>
                  <span style={{ opacity: 0.72, fontFamily: 'monospace', fontSize: '10px' }}>
                    fp:{v.fingerprint.slice(0, 10)} · sha:{v.contentHash.slice(0, 10)} · {v.source}
                  </span>
                </div>
                {idx > 0 && (
                  <button
                    type="button"
                    disabled={restoringId === v.versionId}
                    onClick={() => void handleRestoreVersion(v.fileId, v.versionId)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--border, rgba(148,163,184,0.35))',
                      background: 'transparent',
                      color: 'inherit',
                      fontSize: '11px',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <RotateCcw size={11} />
                    {restoringId === v.versionId ? 'Restoring...' : 'Restore'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
      )}
    </details>
  );
}

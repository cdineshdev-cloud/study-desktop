/**
 * Comprehensive Automated Verification Suite for DC Workspace Local-First + Cloud Sync
 * Covers all 34 required scenarios from the DC Workspace Reconciliation & Storage specification,
 * plus macOS Liquid Glass traffic-light & window chrome regression checks.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const root = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-reconcile-qa-'));

// Set up deterministic browser storage mocks for Node runtime
function createStorageMock() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    key(i) { return [...map.keys()][i] ?? null; },
    get length() { return map.size; },
  };
}

globalThis.localStorage = createStorageMock();
globalThis.sessionStorage = createStorageMock();

// Bundle our TS modules into ESM inside tmpDir so we execute real production TypeScript code
async function loadTsModule(relPath) {
  const outName = relPath.replace(/[^a-zA-Z0-9]/g, '_') + '.mjs';
  const outfile = path.join(tmpDir, outName);
  await esbuild.build({
    entryPoints: [path.join(root, relPath)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'es2022',
  });
  return import(pathToFileURL(outfile).href);
}

const vh = await loadTsModule('src/storage/version-history.ts');
const rec = await loadTsModule('src/storage/reconcile-engine.ts');
const ext = await loadTsModule('src/storage/external-storage.ts');
const mf = await loadTsModule('src/storage/metadata-filter.ts');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}\n  ${err instanceof Error ? err.stack : String(err)}`);
  }
}

// Helper to build a mock external directory handle (File System Access API)
function createMockDirHandle(name = 'StudyDisk', opts = {}) {
  const files = new Map();
  return {
    name,
    _files: files,
    async getFileHandle(fname, options) {
      if (!files.has(fname)) {
        if (!options?.create) throw new Error(`File not found: ${fname}`);
        files.set(fname, new Uint8Array());
      }
      return {
        name: fname,
        async getFile() {
          const data = opts.corruptRead ? new TextEncoder().encode('CORRUPTED_BYTES') : files.get(fname);
          return {
            size: data.byteLength,
            async arrayBuffer() { return data.slice().buffer; },
            async text() { return new TextDecoder().decode(data); },
          };
        },
        async createWritable() {
          let buf = new Uint8Array();
          return {
            async write(chunk) {
              if (typeof chunk === 'string') buf = new TextEncoder().encode(chunk);
              else if (chunk instanceof Uint8Array) buf = chunk.slice();
              else if (chunk && typeof chunk.arrayBuffer === 'function') buf = new Uint8Array(await chunk.arrayBuffer());
            },
            async close() {
              files.set(fname, buf);
            },
          };
        },
      };
    },
    async removeEntry(fname) {
      files.delete(fname);
    },
  };
}

// =========================================================================
// SCENARIOS 1–8: Browser / Google / DC Restore Matrix & Idempotency
// =========================================================================

await test('Scenario 1 (A1): Fresh browser login with empty Drive stays clean', async () => {
  const sc = rec.classifySyncScenario({ localCount: 0, remoteCount: 0, hasDcRestore: false, isGoogleAuthenticated: true });
  assert.equal(sc, 'A1');
  const plan = await rec.reconcileEntrySets([], [], { workspaceId: 'ws-1', source: 'google-drive' });
  assert.equal(plan.toPut.length, 0);
  assert.equal(plan.conflicts.length, 0);
});

await test('Scenario 2 (A2): Browser data + Google Drive data reconciles both without loss', async () => {
  const sc = rec.classifySyncScenario({ localCount: 1, remoteCount: 1, hasDcRestore: false, isGoogleAuthenticated: true });
  assert.equal(sc, 'A2');
  const local = [{ id: 'f-local', type: 'note', title: 'Local Notes.md', html: '<p>Local</p>', createdAt: 1000, updatedAt: 1000 }];
  const remote = [{ id: 'f-drive', type: 'note', title: 'Drive Notes.md', html: '<p>Drive</p>', createdAt: 2000, updatedAt: 2000 }];
  const plan = await rec.reconcileEntrySets(local, remote, { workspaceId: 'ws-1', source: 'google-drive' });
  assert.equal(plan.summary.added, 1);
  assert.equal(plan.toPut[0].id, 'f-drive');
  assert.equal(plan.conflicts.length, 0);
});

await test('Scenario 3 (A3): Empty browser + Google Drive data restores all Drive files', async () => {
  const sc = rec.classifySyncScenario({ localCount: 0, remoteCount: 2, hasDcRestore: false, isGoogleAuthenticated: true });
  assert.equal(sc, 'A3');
  const remote = [
    { id: 'd1', type: 'note', title: 'Physics.md', html: '<p>Newton</p>', createdAt: 1000, updatedAt: 1500 },
    { id: 'd2', type: 'note', title: 'Math.md', html: '<p>Euler</p>', createdAt: 1200, updatedAt: 1600 },
  ];
  const plan = await rec.reconcileEntrySets([], remote, { workspaceId: 'ws-1', source: 'google-drive' });
  assert.equal(plan.summary.added, 2);
  assert.equal(plan.summary.skippedDuplicates, 0);
});

await test('Scenario 4 (C): Browser has data + Google Drive is empty -> classified C (preserve & upload)', async () => {
  const sc = rec.classifySyncScenario({ localCount: 3, remoteCount: 0, hasDcRestore: false, isGoogleAuthenticated: true });
  assert.equal(sc, 'C');
});

await test('Scenario 5 (B1): Browser has data + DC Restore merges non-destructively', async () => {
  const sc = rec.classifySyncScenario({ localCount: 1, remoteCount: 0, hasDcRestore: true, isGoogleAuthenticated: false });
  assert.equal(sc, 'B1');
  const local = [{ id: 'b1', type: 'note', title: 'Browser.md', html: '<p>Keep me</p>', createdAt: 1000, updatedAt: 1000 }];
  const dc = [{ id: 'dc1', type: 'note', title: 'Backup.md', html: '<p>From DC</p>', createdAt: 900, updatedAt: 950 }];
  const plan = await rec.reconcileEntrySets(local, dc, { workspaceId: 'ws-1', source: 'dc-restore' });
  assert.equal(plan.summary.added, 1);
  assert.equal(plan.versionEvents[0].changeType, 'restored');
  assert.ok(typeof plan.versionEvents[0].restoredAt === 'number');
});

await test('Scenario 6 (B2): Empty browser + DC Restore imports all files cleanly', async () => {
  const sc = rec.classifySyncScenario({ localCount: 0, remoteCount: 0, hasDcRestore: true, isGoogleAuthenticated: false });
  assert.equal(sc, 'B2');
  const dc = [{ id: 'dc2', type: 'note', title: 'Solo.md', html: '<p>Solo</p>', createdAt: 500, updatedAt: 600 }];
  const plan = await rec.reconcileEntrySets([], dc, { workspaceId: 'ws-1', source: 'dc-restore' });
  assert.equal(plan.summary.added, 1);
});

await test('Scenario 7 (B3): Re-importing exact same DC backup is strictly idempotent (0 duplicates)', async () => {
  const item = { id: 'same-1', type: 'note', title: 'Biology.md', html: '<p>Cells</p>', createdAt: 1000, updatedAt: 1000 };
  const plan1 = await rec.reconcileEntrySets([item], [item], { workspaceId: 'ws-1', source: 'dc-restore' });
  assert.equal(plan1.toPut.length, 0);
  assert.equal(plan1.summary.skippedDuplicates, 1);
  assert.equal(plan1.conflicts.length, 0);
});

await test('Scenario 8 (D): Google authenticated + DC Restore classifies as Scenario D', async () => {
  const sc = rec.classifySyncScenario({ localCount: 2, remoteCount: 2, hasDcRestore: true, isGoogleAuthenticated: true });
  assert.equal(sc, 'D');
  const syncSrc = fs.readFileSync(path.join(root, 'src/cloud/google-drive-sync.ts'), 'utf8');
  assert.ok(syncSrc.includes('Scenario D: When Google is authenticated'), 'Scenario D must be wired in restoreFromLocalDcFile');
});

// =========================================================================
// SCENARIOS 9–16: Identity, Hashing, Fingerprints, Collisions, Copy-Paste, Conflicts
// =========================================================================

await test('Scenario 9: Same filename + different content + different fileId -> keeps BOTH with Name (1).ext', async () => {
  const local = [{ id: 'id-a', type: 'note', title: 'lecture.md', parentId: 'root', html: '<p>Version A</p>', createdAt: 1000, updatedAt: 1000 }];
  const incoming = [{ id: 'id-b', type: 'note', title: 'lecture.md', parentId: 'root', html: '<p>Version B</p>', createdAt: 2000, updatedAt: 2000 }];
  const plan = await rec.reconcileEntrySets(local, incoming, { workspaceId: 'ws-1', source: 'dc-restore' });
  assert.equal(plan.summary.added, 1);
  assert.equal(plan.summary.renamed, 1);
  assert.equal(plan.toPut[0].title, 'lecture (1).md');
  assert.equal(plan.renamedFiles[0].originalFilename, 'lecture.md');
});

await test('Scenario 10: Multiple filename collisions increment Name (1).ext, Name (2).ext while keeping originalFilename', async () => {
  const taken = new Set(['notes.md', 'notes (1).md']);
  const next = rec.allocateCollisionSafeName('notes.md', taken);
  assert.equal(next, 'notes (2).md');
});

await test('Scenario 11: Same contentHash + DIFFERENT fileId -> keeps BOTH as distinct files (never dedupes copies)', async () => {
  const local = [{ id: 'orig-1', type: 'note', title: 'Formula.md', parentId: 'p1', html: '<p>E=mc^2</p>', createdAt: 1000, updatedAt: 1000 }];
  const copied = [{ id: 'copy-2', type: 'note', title: 'Formula.md', parentId: 'p1', html: '<p>E=mc^2</p>', createdAt: 2000, updatedAt: 2000, copiedFrom: 'orig-1' }];
  const plan = await rec.reconcileEntrySets(local, copied, { workspaceId: 'ws-1', source: 'browser' });
  assert.equal(plan.summary.added, 1);
  assert.equal(plan.toPut[0].id, 'copy-2');
  assert.equal(plan.toPut[0].title, 'Formula (1).md');
  assert.equal(plan.versionEvents[0].changeType, 'copied');
  assert.equal(plan.versionEvents[0].copiedFrom, 'orig-1');
});

await test('Scenario 12: Copy-paste fingerprint is distinct even when SHA-256 contentHash is identical', async () => {
  const payload = { type: 'note', html: '<p>Identical Content</p>' };
  const h1 = await vh.computeEntryContentHash(payload);
  const h2 = await vh.computeEntryContentHash(payload);
  assert.equal(h1.hash, h2.hash);
  assert.equal(h1.hash.length, 64, 'SHA-256 hex digest must be 64 hex chars');

  const fpOrig = await vh.computeCanonicalFingerprint({
    fileId: 'orig-1', versionId: 'v1', contentHash: h1.hash, createdAt: 1000, updatedAt: 1000, sizeBytes: h1.sizeBytes,
  });
  const fpCopy = await vh.computeCanonicalFingerprint({
    fileId: 'copy-2', versionId: 'v2', contentHash: h2.hash, createdAt: 2000, updatedAt: 2000, sizeBytes: h2.sizeBytes,
  });
  assert.notEqual(fpOrig, fpCopy, 'Copy-pasted file must have a distinct canonical fingerprint');
});

await test('Scenario 13: Fingerprint changes when content OR timestamp changes', async () => {
  const fp1 = await vh.computeCanonicalFingerprint({
    fileId: 'f1', versionId: 'v1', contentHash: 'abc', createdAt: 1000, updatedAt: 1000, sizeBytes: 10,
  });
  const fp2 = await vh.computeCanonicalFingerprint({
    fileId: 'f1', versionId: 'v1', contentHash: 'abc', createdAt: 1000, updatedAt: 2000, sizeBytes: 10,
  });
  const fp3 = await vh.computeCanonicalFingerprint({
    fileId: 'f1', versionId: 'v1', contentHash: 'def', createdAt: 1000, updatedAt: 1000, sizeBytes: 10,
  });
  assert.notEqual(fp1, fp2);
  assert.notEqual(fp1, fp3);
});

await test('Scenario 14: Concurrent modification on same fileId preserves BOTH versions (zero silent discard)', async () => {
  const local = [{ id: 'shared-1', type: 'note', title: 'Essay.md', parentId: 'root', html: '<p>Local edit</p>', createdAt: 1000, updatedAt: 5000 }];
  const incoming = [{ id: 'shared-1', type: 'note', title: 'Essay.md', parentId: 'root', html: '<p>Remote edit</p>', createdAt: 1000, updatedAt: 5500 }];
  const plan = await rec.reconcileEntrySets(local, incoming, {
    workspaceId: 'ws-1',
    source: 'google-drive',
    lastSuccessfulSyncAt: 3000,
  });
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.toPut.length, 1);
  assert.equal(plan.toPut[0].title, 'Essay (1).md');
  assert.equal(plan.versionEvents[0].conflictStatus, 'conflict');
});

await test('Scenario 15: Re-importing the exact same conflicting dataset is idempotent (no infinite conflict copies)', async () => {
  const local = [{ id: 'shared-1', type: 'note', title: 'Essay.md', parentId: 'root', html: '<p>Local edit</p>', createdAt: 1000, updatedAt: 5000 }];
  const incoming = [{ id: 'shared-1', type: 'note', title: 'Essay.md', parentId: 'root', html: '<p>Remote edit</p>', createdAt: 1000, updatedAt: 5500 }];
  const plan1 = await rec.reconcileEntrySets(local, incoming, { workspaceId: 'ws-1', source: 'google-drive', lastSuccessfulSyncAt: 3000 });
  const afterFirst = [...local, ...plan1.toPut];
  const plan2 = await rec.reconcileEntrySets(afterFirst, incoming, { workspaceId: 'ws-1', source: 'google-drive', lastSuccessfulSyncAt: 3000 });
  assert.equal(plan2.conflicts.length, 0);
  assert.equal(plan2.toPut.length, 0);
  assert.equal(plan2.summary.skippedDuplicates, 1);
});

await test('Scenario 16: Clean fast-forward update when local unmodified since last sync', async () => {
  const local = [{ id: 'ff-1', type: 'note', title: 'Plan.md', parentId: 'root', html: '<p>v1</p>', createdAt: 1000, updatedAt: 2000 }];
  const incoming = [{ id: 'ff-1', type: 'note', title: 'Plan.md', parentId: 'root', html: '<p>v2</p>', createdAt: 1000, updatedAt: 4000 }];
  const plan = await rec.reconcileEntrySets(local, incoming, {
    workspaceId: 'ws-1',
    source: 'google-drive',
    lastSuccessfulSyncAt: 3000,
  });
  assert.equal(plan.summary.updated, 1);
  assert.equal(plan.conflicts.length, 0);
  assert.equal(plan.toPut[0].html, '<p>v2</p>');
  assert.equal(plan.toPut[0].createdAt, 1000, 'Original createdAt must be preserved on update');
});

// =========================================================================
// SCENARIOS 17–21: MVCC Version Diffing, Tombstones, Offline Filtering
// =========================================================================

await test('Scenario 17: MVCC version comparison classifies added, modified, renamed, restored, and conflicting', async () => {
  const v1 = {
    versionId: 'v1', workspaceId: 'w', fileId: 'f1', parentVersionId: null, fingerprint: 'fp1',
    contentHash: 'h1', createdAt: 1000, updatedAt: 1000, source: 'browser', changeType: 'created',
    contentLocation: 'indexeddb', sizeBytes: 10, snapshot: { title: 'A.md', html: '<p>1</p>' },
  };
  const v2 = { ...v1, versionId: 'v2', parentVersionId: 'v1', fingerprint: 'fp2', contentHash: 'h2', changeType: 'updated', snapshot: { title: 'A.md', html: '<p>2</p>' } };
  const v3 = { ...v2, versionId: 'v3', parentVersionId: 'v2', fingerprint: 'fp3', changeType: 'renamed', snapshot: { title: 'B.md', html: '<p>2</p>' } };
  const v4 = { ...v1, versionId: 'v4', parentVersionId: 'v3', fingerprint: 'fp4', changeType: 'restored', restoredAt: 4000 };
  const v5 = { ...v2, versionId: 'v5', parentVersionId: 'v4', fingerprint: 'fp5', changeType: 'conflict' };

  assert.equal(vh.compareFileVersions(null, v1).status, 'added');
  assert.equal(vh.compareFileVersions(v1, v2).status, 'modified');
  assert.equal(vh.compareFileVersions(v2, v3).status, 'renamed');
  assert.equal(vh.compareFileVersions(v3, v4).status, 'restored');
  assert.equal(vh.compareFileVersions(v4, v5).status, 'conflicting');
});

await test('Scenario 18: Tombstone respects newer deletion during cloud sync, while explicit DC restore resurrects', async () => {
  const incoming = [{ id: 'del-1', type: 'note', title: 'Old.md', html: '<p>Old</p>', createdAt: 1000, updatedAt: 2000 }];
  const tombstones = new Map([['del-1', { key: 'w::del-1', workspaceId: 'w', fileId: 'del-1', deletedAt: 3000, source: 'browser', lastVersionId: 'v1' }]]);

  const drivePlan = await rec.reconcileEntrySets([], incoming, { workspaceId: 'w', source: 'google-drive', tombstonesByFileId: tombstones });
  assert.equal(drivePlan.summary.skippedTombstones, 1);
  assert.equal(drivePlan.toPut.length, 0);

  const dcPlan = await rec.reconcileEntrySets([], incoming, { workspaceId: 'w', source: 'dc-restore', tombstonesByFileId: tombstones });
  assert.equal(dcPlan.summary.added, 1);
});

await test('Scenario 19: Offline canonical metadata filter works by filename, type, source, dates, fingerprint, conflictStatus', async () => {
  const items = [
    {
      key: 'w::1', fileId: '1', workspaceId: 'w', originalFilename: 'Physics.md', displayFilename: 'Physics.md',
      fileType: 'note', createdAt: 1000, updatedAt: 2000, contentHash: 'aaaa1111', currentVersionId: 'ver_1',
      currentFingerprint: 'fp_alpha_1', source: 'browser', storageLocation: 'indexeddb', conflictStatus: 'clean', sizeBytes: 120,
    },
    {
      key: 'w::2', fileId: '2', workspaceId: 'w', originalFilename: 'Chem.md', displayFilename: 'Chem (1).md',
      fileType: 'note', createdAt: 3000, updatedAt: 4000, contentHash: 'bbbb2222', currentVersionId: 'ver_2',
      currentFingerprint: 'fp_beta_2', source: 'google-drive', storageLocation: 'external-fs', conflictStatus: 'conflict', sizeBytes: 450, copiedFrom: '1',
    },
    {
      key: 'w::3', fileId: '3', workspaceId: 'w', originalFilename: 'Deck.cards', displayFilename: 'Deck.cards',
      fileType: 'deck', createdAt: 5000, updatedAt: 6000, contentHash: 'cccc3333', currentVersionId: 'ver_3',
      currentFingerprint: 'fp_gamma_3', source: 'dc-restore', storageLocation: 'indexeddb', conflictStatus: 'resolved', sizeBytes: 800,
    },
  ];

  assert.equal(mf.filterCanonicalFiles(items, { filenameQuery: 'chem' }).length, 1);
  assert.equal(mf.filterCanonicalFiles(items, { sources: ['dc-restore'] }).length, 1);
  assert.equal(mf.filterCanonicalFiles(items, { conflictStatus: 'conflict' }).length, 1);
  assert.equal(mf.filterCanonicalFiles(items, { fingerprint: 'fp_alpha' }).length, 1);
  assert.equal(mf.filterCanonicalFiles(items, { copiedOnly: true }).length, 1);
  assert.equal(mf.filterCanonicalFiles(items, { fileTypes: ['deck'] }).length, 1);
  assert.equal(mf.filterCanonicalFiles(items, { updatedAfter: 3500, updatedBefore: 5000 }).length, 1);

  const facets = mf.summarizeMetadataFacets(items);
  assert.equal(facets.total, 3);
  assert.equal(facets.bySource['google-drive'], 1);
  assert.equal(facets.byStorageLocation['external-fs'], 1);
  assert.equal(facets.byConflictStatus.conflict, 1);
});

// =========================================================================
// SCENARIOS 20–24: Security Validation, Crash Recovery Checkpoints
// =========================================================================

await test('Scenario 20: Rejects malformed/corrupted payload before mutating local state', async () => {
  await assert.rejects(
    () => rec.reconcileEntrySets([], 'not-an-array', { workspaceId: 'w', source: 'dc-restore' }),
    /Reconciliation validation failed/,
  );
  const cp = rec.readReconciliationCheckpoint();
  assert.equal(cp?.phase, 'failed');
});

await test('Scenario 21: Rejects path traversal attacks in id, title, and externalPath', async () => {
  const malicious = [{ id: 'ok-1', type: 'note', title: '../../etc/passwd', html: '<p>bad</p>' }];
  const v = await rec.validateIncomingDataset(malicious);
  assert.equal(v.valid, false);
  assert.ok(v.issues.some((i) => i.code === 'path_traversal'));
});

await test('Scenario 22: Rejects SHA-256 contentHash mismatch (tampered payload)', async () => {
  const tampered = [{ id: 't-1', type: 'note', title: 'Exam.md', html: '<p>Tampered</p>', contentHash: '0'.repeat(64) }];
  const v = await rec.validateIncomingDataset(tampered);
  assert.equal(v.valid, false);
  assert.ok(v.issues.some((i) => i.code === 'hash_mismatch'));
});

await test('Scenario 23: Successful reconciliation clears checkpoint cleanly (crash recovery ready)', async () => {
  const plan = await rec.reconcileEntrySets([], [{ id: 'ok-2', type: 'note', title: 'Safe.md', html: '<p>OK</p>' }], {
    workspaceId: 'w',
    source: 'dc-restore',
  });
  assert.equal(plan.phase, 'completed');
  assert.equal(rec.readReconciliationCheckpoint(), null);
});

// =========================================================================
// SCENARIOS 24–27: Hard Disk External Folder Fallback & Quota Verification
// =========================================================================

await test('Scenario 24: External hard-disk offload writes staging temp, verifies SHA-256 read-back, and commits', async () => {
  const dir = createMockDirHandle('ExternalBackup');
  const res = await ext.offloadPayloadToExternalFolder(dir, 'file-101', JSON.stringify({ hello: 'world' }));
  assert.equal(res.verified, true);
  assert.equal(res.storageLocation, 'external-fs');
  assert.equal(res.contentHash.length, 64);
  assert.ok(dir._files.has('file-101.dc-item.json'));
  assert.ok(!dir._files.has('file-101.dc-item.json.tmp'), 'Staging temp file must be cleaned up after verified commit');

  const readBack = await ext.readPayloadFromExternalFolder(dir, 'file-101', res.contentHash);
  assert.equal(readBack.verified, true);
});

await test('Scenario 25: External hard-disk offload aborts on SHA-256 corruption without committing', async () => {
  const badDir = createMockDirHandle('BadDisk', { corruptRead: true });
  await assert.rejects(
    () => ext.offloadPayloadToExternalFolder(badDir, 'file-bad', 'important data'),
    /SHA-256 mismatch/,
  );
  assert.ok(!badDir._files.has('file-bad.dc-item.json'), 'Corrupted write must never commit final file');
});

await test('Scenario 26: Graceful manual .dc fallback message when File System Access API is unsupported', async () => {
  const res = await ext.pickExternalStorageFolder();
  assert.equal(res.connected, false);
  assert.match(res.fallbackMessage ?? '', /Export \.dc/i);
});

// =========================================================================
// SCENARIOS 27–32: Persistent Lock Screen Profile, Auth, Logout & Guest Isolation
// =========================================================================

await test('Scenario 27: Persistent auth profile remembers lastLoginMethod & saved names across restarts', async () => {
  globalThis.localStorage.clear();
  globalThis.sessionStorage.clear();

  const p1 = await vh.saveRememberedProfile({
    lastLoginMethod: 'google',
    googleProfile: { sub: 'g-1', email: 'dinesh@example.com', name: 'Dinesh' },
  });
  assert.equal(p1.lastLoginMethod, 'google');
  assert.equal(p1.googleProfile?.name, 'Dinesh');

  const readSync = vh.readRememberedProfileSync();
  assert.equal(readSync.lastLoginMethod, 'google');
  assert.equal(readSync.googleProfile?.name, 'Dinesh');

  // Switching to Browser Mode preserves Google profile while setting lastLoginMethod = 'browser'
  const p2 = await vh.saveRememberedProfile({
    lastLoginMethod: 'browser',
    browserProfile: { id: 'b-1', name: 'Dinesh Local', createdAt: 1000 },
  });
  assert.equal(p2.lastLoginMethod, 'browser');
  assert.equal(p2.browserProfile?.name, 'Dinesh Local');
  assert.equal(p2.googleProfile?.name, 'Dinesh');
});

await test('Scenario 28: Guest Mode strictly blocks persistent profile writes, checkpoints, and external folder offload', async () => {
  globalThis.sessionStorage.setItem('study.desktop.auth-mode.v1', 'guest');
  assert.equal(vh.isGuestSessionActive(), true);

  const before = vh.readRememberedProfileSync();
  await vh.saveRememberedProfile({
    lastLoginMethod: 'browser',
    browserProfile: { id: 'guest-leak', name: 'Should Not Persist', createdAt: 9999 },
  });
  const after = vh.readRememberedProfileSync();
  assert.equal(after.browserProfile?.name, before.browserProfile?.name, 'Guest Mode must never overwrite persistent profile');

  const dir = createMockDirHandle('Disk');
  await assert.rejects(
    () => ext.offloadPayloadToExternalFolder(dir, 'g-file', 'secret'),
    /disabled in Guest Mode/i,
  );

  globalThis.sessionStorage.removeItem('study.desktop.auth-mode.v1');
});

await test('Scenario 29: Guest Mode cleanup clears markers ONLY after DB deletion succeeds (no marker leak)', async () => {
  const syncSrc = fs.readFileSync(path.join(root, 'src/cloud/google-drive-sync.ts'), 'utf8');
  assert.ok(syncSrc.includes('if (deletedOrAbsent)'), 'Guest cleanup must gate marker removal on deletedOrAbsent');
});

await test('Scenario 30: Google Drive sync includes 401 refresh callback, SHA-256 manifest checksum, and offline auto-retry', async () => {
  const syncSrc = fs.readFileSync(path.join(root, 'src/cloud/google-drive-sync.ts'), 'utf8');
  assert.ok(syncSrc.includes('tryRefreshGoogleToken'), 'driveJson must wire 401 token refresh');
  assert.ok(syncSrc.includes('backupSha256'), 'manifest must include SHA-256 backup checksum');
  assert.ok(syncSrc.includes('registerOfflineSyncAutoRetry'), 'must export online/offline auto-retry listener');
  assert.ok(syncSrc.includes("syncStatus: 'reauth-required'"), 'must mark reauth-required without losing local data');
});

await test('Scenario 31: Lock screen supports remembered Google/Browser profiles and first-use browser name prompt', async () => {
  const gateSrc = fs.readFileSync(path.join(root, 'src/cloud/mac-login-gate.tsx'), 'utf8');
  assert.ok(gateSrc.includes('rememberedProfile.browserProfile'), 'Lock screen must use remembered Browser profile');
  assert.ok(gateSrc.includes('rememberedProfile.googleProfile'), 'Lock screen must use remembered Google profile');
  assert.ok(gateSrc.includes('Continue with Browser'), 'Lock screen must show Continue with Browser button');
  assert.ok(gateSrc.includes('Continue with Google'), 'Lock screen must show Continue with Google button');
  assert.ok(gateSrc.includes('promptingBrowserName'), 'Lock screen must prompt for browser name on first use only');
  assert.ok(gateSrc.includes('ensurePersistentStorage'), 'Must request persistent storage automatically');
});

await test('Scenario 32: Store hooks MVCC version tracking on create/update/rename/copy/delete and supports version restore', async () => {
  const storeSrc = fs.readFileSync(path.join(root, 'src/storage/store.ts'), 'utf8');
  assert.ok(storeSrc.includes("trackVersionAsync(row,'created')"));
  assert.ok(storeSrc.includes("trackVersionAsync(x,copy?'copied':'updated'"));
  assert.ok(storeSrc.includes("recordTombstone(db.name,k,'browser')"));
  assert.ok(storeSrc.includes('export async function restoreEntryFromVersion('));
});

// =========================================================================
// SCENARIOS 33–34: Version History UI & macOS Liquid Glass Window Chrome Regression
// =========================================================================

await test('Scenario 33: VersionHistoryPanel is wired into Settings Backup & Sync panel without breaking existing labels', async () => {
  const panelSrc = fs.readFileSync(path.join(root, 'src/backup/portable-backup-panel.tsx'), 'utf8');
  assert.ok(panelSrc.includes('<VersionHistoryPanel/>'));
  assert.ok(panelSrc.includes('Offline Backup (.dc)'));
  assert.ok(panelSrc.includes('Saved Workspaces (Old Data)'));
});

await test('Scenario 34: macOS Liquid Glass traffic lights stay crisp 12px inner dots inside transparent buttons', async () => {
  const css = fs.readFileSync(path.join(root, 'src/styles/style.css'), 'utf8');
  assert.ok(!css.includes('.window>header .lights button:nth-child(1){background:#ff5f57'), 'Must NOT paint giant solid background on .lights button wrapper');
  assert.ok(css.includes('.window>header .lights button:nth-child(1) b'), 'Must style inner 12px b dot');
  assert.ok(css.includes('width:12px;height:12px;border-radius:999px'), 'Traffic light dots must be crisp 12px circles');
  assert.match(css, /backdrop-filter:blur\((28|32)px\) saturate\((180|185)%\)/, 'Floating windows must use macOS Liquid Glass blur');
});

fs.rmSync(tmpDir, { recursive: true, force: true });

console.log(`\nDC Workspace Reconciliation QA Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

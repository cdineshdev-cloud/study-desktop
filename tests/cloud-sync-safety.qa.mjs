import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import { readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const ROOT = resolve(process.cwd());

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
  };
}

// Install minimal browser globals before importing the bundled cloud module.
globalThis.localStorage = createMemoryStorage();
globalThis.sessionStorage = createMemoryStorage();
if (!globalThis.window) globalThis.window = globalThis;
globalThis.location = { reload() {}, href: 'http://localhost/' };
globalThis.document = {
  title: 'Study Desktop Test',
  head: { appendChild() {} },
  createElement() { return {}; },
};
if (!globalThis.navigator) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'Mozilla/5.0 (Linux) TestRunner' },
    configurable: true,
  });
}

// Shared test hooks for mocked storage layer
globalThis.__QA_MOCK_STATE__ = {
  exportChunks: [new Uint8Array([1, 2, 3, 4])],
  deletedLibraries: [],
};

const storageMockPlugin = {
  name: 'qa-storage-mock',
  setup(build) {
    build.onResolve({
      filter: /^(dexie|\.\.\/storage\/(library-pointer|store|workspace-preferences)|\.\.\/shared\/(editor\/drafts|workspace-html-export)|\.\.\/backup\/(portable-backup|sdesk|idb-source|backup-codec))$/,
    }, (args) => ({
      path: args.path,
      namespace: 'qa-mock',
    }));
    build.onLoad({ filter: /.*/, namespace: 'qa-mock' }, (args) => {
      if (args.path === 'dexie') {
        return {
          contents: `
            export default class MockDexie {
              constructor(name) { this.name = name; }
              version() { return { stores() {} }; }
              async open() {}
              close() {}
              table() { return { async toArray() { return []; }, async bulkPut() {} }; }
              async transaction(_mode, _tables, fn) { return await fn(); }
            }
          `,
        };
      }
      if (args.path === '../storage/library-pointer') {
        return {
          contents: `
            export const CONTENT_SCHEMA = {};
            export const PORTABLE_SCHEMA = {};
            export const DEFAULT_LIBRARY = 'study-desktop-v1';
            export const SELECTION_KEY = 'study.desktop.active-library.v1';
            export const LIBRARY_PREFIX = 'study-desktop-portable-';
            export function selectionRaw() { return null; }
            export function currentSelection() { return { active: { name: DEFAULT_LIBRARY, transcript: null }, retained: [] }; }
            export function isPortableName(n) { return typeof n === 'string' && n.startsWith(LIBRARY_PREFIX); }
            export function switchSelection() {}
            export async function inspectExistingLibrary(name) { return { name, transcript: 'a'.repeat(64) }; }
            export async function describeLibrary(ref) {
              const tables = globalThis.__QA_MULTI_DB__?.get(ref.name) || {};
              const entries = Array.isArray(tables.entries) ? tables.entries.length : 0;
              const lastUpdatedAt = entries ? Math.max(...tables.entries.map(e => Number(e.updated || 0))) : null;
              return { ref, entries, createdAt: lastUpdatedAt, folderCount: 0, noteCount: entries, cardCount: 0, folderNames: [], sampleTitles: [], previewItems: [], lastUpdatedAt };
            }
            export async function discoverRetainedLibraries() { return []; }
          `,
        };
      }
      if (args.path === '../storage/store') {
        return {
          contents: `
            export async function freezePortableSnapshot() { return { connection: {}, check() {}, release() {} }; }
            export function lockWorkspace() { return () => {}; }
            export function syncSelectionForRestore() {}
            export async function openRetainedLibrary() {}
            export async function deleteRetainedLibrary(ref, expectedSelectionRaw) {
              globalThis.__QA_MOCK_STATE__.deletedLibraries.push({ ref, expectedSelectionRaw });
            }
          `,
        };
      }
      if (args.path === '../storage/workspace-preferences') {
        return { contents: 'export const DEFAULT_WORKSPACE_PREFERENCES = {};' };
      }
      if (args.path === '../shared/workspace-html-export') return { contents: 'export async function buildWorkspaceHtmlBlob() { return { blob: new Blob(["<!doctype html><html><body>Study Content</body></html>"], { type: "text/html" }), fileName: "study-content.html", items: 1 }; }' };
      if (args.path === '../shared/editor/drafts') {
        return { contents: 'export async function flushAll() {}' };
      }
      if (args.path === '../backup/portable-backup') {
        return { contents: 'export async function preparePortableImport() { return {}; } export async function confirmPortableReplace() {}' };
      }
      if (args.path === '../backup/sdesk') {
        return {
          contents: `
            export async function exportSdesk(_src, sink) {
              for (const chunk of globalThis.__QA_MOCK_STATE__.exportChunks) {
                await sink.write(chunk);
              }
            }
          `,
        };
      }
      if (args.path === '../backup/idb-source') {
        return { contents: 'export function sourceFromFrozenIdb() { return {}; }' };
      }
      if (args.path === '../backup/backup-codec') {
        return { contents: 'export async function createBackupCodec() { return { close() {} }; }' };
      }
      return { contents: 'export {};' };
    });
  },
};

const outFile = join(tmpdir(), `cloud-sync-safety-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);

await esbuild.build({
  entryPoints: [join(ROOT, 'src/cloud/google-drive-sync.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  plugins: [storageMockPlugin],
  outfile: outFile,
  logLevel: 'silent',
});

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    failed += 1;
  }
}

try {
  const cloud = await import(pathToFileURL(outFile).href);

  // ---------------------------------------------------------------------------
  // 1. Multi-Account Isolation (Critical #1 & High #5)
  // ---------------------------------------------------------------------------
  await test('canMergeLocalSource allows same-owner and unowned local DBs, blocks cross-account DBs', () => {
    const registry = [
      { id: 'd-local', ownerId: 'local', name: 'Browser Desktop', dbName: 'study-desktop-v1', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
      { id: 'd-alice', ownerId: 'sub-alice', name: 'Alice Desktop', dbName: 'study-desktop-portable-alice', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
      { id: 'd-bob', ownerId: 'sub-bob', name: 'Bob Desktop', dbName: 'study-desktop-portable-bob', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
    ];
    assert.equal(cloud.canMergeLocalSource('study-desktop-v1', 'sub-alice', registry), true, 'unowned local DB should merge into signed-in account');
    assert.equal(cloud.canMergeLocalSource('study-desktop-portable-alice', 'sub-alice', registry), true, 'same-owner DB should merge');
    assert.equal(cloud.canMergeLocalSource('study-desktop-portable-alice', 'sub-bob', registry), false, 'User A DB must NEVER merge into User B');
    assert.equal(cloud.canMergeLocalSource('study-desktop-portable-bob', 'sub-alice', registry), false, 'User B DB must NEVER merge into User A');
    assert.equal(cloud.canMergeLocalSource('study-desktop-portable-alice', 'local', registry), false, 'Google-owned DB must not merge into local guest');
  });

  await test('saveCurrentDesktopToDrive blocks cross-account ownership takeover of active DB', async () => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('study.desktop.desktops.v1', JSON.stringify([
      { id: 'd-alice', ownerId: 'sub-alice', name: 'Alice Desktop', dbName: 'study-desktop-v1', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
    ]));

    globalThis.window.google = {
      accounts: {
        oauth2: {
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => callback({ access_token: 'tok-bob', expires_in: 3600 }),
          }),
          revoke: () => {},
        },
      },
    };
    globalThis.fetch = async (url) => {
      if (String(url).includes('userinfo')) {
        return new Response(JSON.stringify({ sub: 'sub-bob', email: 'bob@example.com', name: 'Bob' }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    cloud.signOutGoogle();
    await assert.rejects(
      () => cloud.saveCurrentDesktopToDrive('client-123'),
      /linked to a different Google account/i,
      'must refuse to bind/upload an active DB already owned by another Google account'
    );
  });

  // ---------------------------------------------------------------------------
  // 2. Non-Destructive Merge Planner (Critical #1)
  // ---------------------------------------------------------------------------
  await test('planNonDestructiveMerge preserves newer local edits as (Browser) copies without suffix stacking', () => {
    let seq = 1;
    const makeId = () => `generated-${seq++}`;
    const localTables = {
      entries: [
        { id: 'note-1', type: 'note', parentId: null, name: 'Physics', html: '<p>Local edit</p>', updated: 200 },
        { id: 'note-2', type: 'note', parentId: null, name: 'Chem (Browser)', html: '<p>Local edit 2</p>', updated: 300 },
        { id: 'folder-local', type: 'folder', parentId: null, name: 'Inbox', updated: 150 },
        { id: 'card-local', type: 'card', parentId: 'folder-local', name: 'Q1', answer: 'A1', updated: 160 },
      ],
      assets: [
        { id: 'asset-1', data: 'already-on-remote' },
        { id: 'asset-2', data: 'local-only-blob' },
      ],
      progress: [
        { id: 'card-local', due: 500 },
        { id: 'card-remote', due: 900 },
        { id: 'card-ghost', due: 999 },
      ],
      history: [
        { id: 'h-valid', card: 'card-remote', time: 100 },
        { id: 'h-dangling', card: 'card-ghost', time: 101 },
      ],
      positions: [
        { id: 'note-1', x: 10, y: 20 },
        { id: 'entry-ghost', x: 99, y: 99 },
      ],
    };

    const remoteTables = {
      entries: [
        { id: 'note-1', type: 'note', parentId: null, name: 'Physics', html: '<p>Remote older</p>', updated: 100 },
        { id: 'note-2', type: 'note', parentId: null, name: 'Chem (Browser)', html: '<p>Remote older 2</p>', updated: 100 },
        { id: 'folder-remote', type: 'folder', parentId: null, name: 'Inbox', updated: 100 },
        { id: 'card-remote', type: 'card', parentId: 'folder-remote', name: 'Remote Q', answer: 'Remote A', updated: 100 },
      ],
      assets: [{ id: 'asset-1', data: 'already-on-remote' }],
      progress: [{ id: 'card-remote', due: 400 }],
      history: [],
      positions: [{ id: 'note-1', x: 5, y: 5 }],
    };

    const { toPut, summary } = cloud.planNonDestructiveMerge(localTables, remoteTables, makeId);

    assert.equal(summary.conflictCopies, 2);
    assert.equal(summary.insertedEntries, 2);
    assert.equal(summary.insertedAssets, 1);
    assert.equal(summary.insertedProgress, 2);
    assert.equal(summary.insertedHistory, 1);
    assert.equal(summary.skippedDangling, 3, 'must skip dangling progress, history, and positions rows');

    const conflictNames = toPut.entries.filter((e) => String(e.id).startsWith('generated-')).map((e) => e.name);
    assert.deepEqual(conflictNames, ['Physics (Browser)', 'Chem (Browser) 2']);
    assert.equal(conflictNames.some((n) => n.includes('(Browser) (Browser)')), false);

    const localFolderOut = toPut.entries.find((e) => e.id === 'folder-local');
    assert.equal(localFolderOut?.name, 'Inbox (Browser)');
    assert.deepEqual(toPut.assets.map((a) => a.id), ['asset-2']);
    assert.deepEqual(toPut.progress.map((p) => p.id).sort(), ['card-local', 'card-remote']);
    assert.deepEqual(toPut.history.map((h) => h.id), ['h-valid']);
    assert.equal(toPut.positions.length, 0);
  });

  // ---------------------------------------------------------------------------
  // 3. OAuth Identity Verification & Revocation (Critical #2)
  // ---------------------------------------------------------------------------
  await test('ensureAccessToken rejects silent OAuth identity mismatch against cached profile', async () => {
    localStorage.clear();
    cloud.signOutGoogle();
    localStorage.setItem('study.desktop.cloud-profile.v1', JSON.stringify({
      sub: 'sub-alice',
      email: 'alice@example.com',
      name: 'Alice',
    }));

    globalThis.window.google = {
      accounts: {
        oauth2: {
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => callback({ access_token: 'tok-bob-2', expires_in: 3600 }),
          }),
          revoke: () => {},
        },
      },
    };
    globalThis.fetch = async (url) => {
      if (String(url).includes('userinfo')) {
        return new Response(JSON.stringify({ sub: 'sub-bob', email: 'bob@example.com', name: 'Bob' }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    await assert.rejects(
      () => cloud.ensureAccessToken('client-123'),
      /Google account changed from alice@example\.com to bob@example\.com/i
    );
    assert.equal(cloud.hasActiveGoogleToken(), false, 'session must remain cleared after identity mismatch');
  });

  await test('signOutGoogle revokes active token via GIS oauth2.revoke and clears cached profile', async () => {
    localStorage.clear();
    let revokedToken = null;
    globalThis.window.google = {
      accounts: {
        oauth2: {
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => callback({ access_token: 'tok-secret-1', expires_in: 3600 }),
          }),
          revoke: (tok, cb) => { revokedToken = tok; cb?.(); },
        },
      },
    };
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ sub: 'sub-alice', email: 'alice@example.com', name: 'Alice' }), { status: 200 });

    await cloud.signInWithGoogle('client-123');
    assert.equal(cloud.hasActiveGoogleToken(), true);
    cloud.signOutGoogle();
    assert.equal(revokedToken, 'tok-secret-1');
    assert.equal(cloud.hasActiveGoogleToken(), false);
    assert.equal(cloud.getCachedGoogleUser(), null);
  });

  // ---------------------------------------------------------------------------
  // 4. Fault Injection: Retry on 429/503, 0-byte Upload Guard, 128 MiB Cap, Drive Conflict Guard
  // ---------------------------------------------------------------------------
  await test('listCloudDesktops retries transient 429/503 and propagates permanent 500 errors', async () => {
    let calls = 0;
    globalThis.fetch = async (url) => {
      calls += 1;
      if (calls === 1) return new Response('rate limited', { status: 429 });
      if (calls === 2) return new Response('upstream unavailable', { status: 503 });
      if (String(url).includes('Study%20Desktop%20Backups')) {
        return new Response(JSON.stringify({ files: [{ id: 'root-1' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    };
    const list = await cloud.listCloudDesktops('tok-1');
    assert.deepEqual(list, []);
    assert.equal(calls >= 3, true, 'must retry transient 429 and 503 before succeeding');

    globalThis.fetch = async () => new Response('boom', { status: 500 });
    await assert.rejects(() => cloud.listCloudDesktops('tok-1'), /Drive API error \(500\)/);
  });

  await test('saveDesktopToCloud refuses blind overwrite when Drive manifest is newer than lastCloudSyncAt', async () => {
    const desktop = {
      id: 'desk-1',
      ownerId: 'sub-alice',
      name: 'Main Desktop',
      dbName: 'study-desktop-v1',
      driveFolderId: 'folder-1',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T01:00:00.000Z',
      lastCloudSyncAt: '2027-01-01T01:00:00.000Z',
    };

    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('Study%20Desktop%20Backups')) {
        return new Response(JSON.stringify({ files: [{ id: 'root-1' }] }), { status: 200 });
      }
      if (s.includes('studyDesktopId')) {
        return new Response(JSON.stringify({ files: [{ id: 'folder-1' }] }), { status: 200 });
      }
      if (s.includes('manifest.json')) {
        return new Response(JSON.stringify({ files: [{ id: 'manifest-file-1', name: 'manifest.json' }] }), { status: 200 });
      }
      if (s.includes('manifest-file-1?alt=media')) {
        return new Response(JSON.stringify({
          desktopId: 'desk-1',
          desktopName: 'Main Desktop',
          updatedAt: '2027-01-01T03:00:00.000Z',
          deviceLabel: 'Android',
          byteSize: 4096,
        }), { status: 200 });
      }
      throw new Error(`Unexpected fetch during conflict guard: ${s}`);
    };

    await assert.rejects(
      () => cloud.saveDesktopToCloud(desktop, 'tok-1'),
      /Newer backup found on Google Drive from Android/i,
      'must refuse to blindly overwrite a newer remote Drive backup'
    );
  });

  await test('saveDesktopToCloud rejects 0-byte backup export and enforces 128 MiB memory ceiling', async () => {
    const desktop = {
      id: 'desk-2',
      ownerId: 'sub-alice',
      name: 'Main Desktop',
      dbName: 'study-desktop-v1',
      driveFolderId: 'folder-2',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T01:00:00.000Z',
    };

    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('Study%20Desktop%20Backups')) {
        return new Response(JSON.stringify({ files: [{ id: 'root-1' }] }), { status: 200 });
      }
      if (s.includes('studyDesktopId')) {
        return new Response(JSON.stringify({ files: [{ id: 'folder-2' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    };

    // 0-byte export -> must fail before uploading
    globalThis.__QA_MOCK_STATE__.exportChunks = [];
    await assert.rejects(() => cloud.saveDesktopToCloud(desktop, 'tok-1'), /empty/i);

    // > 128 MiB export -> must abort with actionable limit error
    const bigChunk = new Uint8Array(65 * 1024 * 1024);
    globalThis.__QA_MOCK_STATE__.exportChunks = [bigChunk, bigChunk];
    await assert.rejects(() => cloud.saveDesktopToCloud(desktop, 'tok-1'), /128 MiB/i);
    globalThis.__QA_MOCK_STATE__.exportChunks = [new Uint8Array([1, 2, 3, 4])];
  });

  await test('deleteDesktop routes portable deletion through deleteRetainedLibrary', async () => {
    localStorage.clear();
    globalThis.__QA_MOCK_STATE__.deletedLibraries = [];
    localStorage.setItem('study.desktop.desktops.v1', JSON.stringify([
      { id: 'd-1', ownerId: 'sub-alice', name: 'Active', dbName: 'study-desktop-v1', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
      { id: 'd-2', ownerId: 'sub-alice', name: 'Old Portable', dbName: 'study-desktop-portable-old', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
    ]));

    await cloud.deleteDesktop('d-2', 'sub-alice');
    assert.equal(globalThis.__QA_MOCK_STATE__.deletedLibraries.length, 1);
    assert.equal(globalThis.__QA_MOCK_STATE__.deletedLibraries[0].ref.name, 'study-desktop-portable-old');
  });

  // ---------------------------------------------------------------------------
  // 5. Static Security, Lifecycle & React Hook Contract Checks (Critical #3, #4 & High #1, #4, #6)
  // ---------------------------------------------------------------------------
  await test('google-drive-sync.ts enforces valid SHA-256 activation, activeDbName restore, and sanitized HTML snapshot', () => {
    const src = readFileSync(join(ROOT, 'src/cloud/google-drive-sync.ts'), 'utf8');
    assert.match(src, /Selected library preferences are missing or incompatible\./, 'must only init DB on missing/incompatible prefs, not arbitrary DB errors');
    assert.match(src, /digest\('SHA-256'/, 'initEmptyPortableDb must compute valid 64-hex SHA-256 transcript');
    assert.match(src, /ensureActiveDbPreferencesForImport/, 'lock-screen .dc restore must validate activeDbName directly');
    assert.match(src, /applyTransactionalMerge/, 'merge must run inside a Dexie rw transaction');
    assert.equal(src.includes('document.documentElement.outerHTML'), false, 'must not upload raw DOM outerHTML snapshot');
  });

  await test('mac-login-gate.tsx fixes Rules of Hooks, dirty tracking, shutdown flush ordering, and Drive error visibility', () => {
    const src = readFileSync(join(ROOT, 'src/cloud/mac-login-gate.tsx'), 'utf8');
    assert.match(src, /export function MacLoginGate[\s\S]*if \(isAutomatedTestEnv\(\)\) return <>\{props\.children\}<\/>;\s*return <MacLoginGateInner/, 'automated-test early return must wrap inner component to obey Rules of Hooks');
    assert.match(src, /addEventListener\('study-change',\s*markDirty\)/, 'dirty tracking must listen to study-change events');
    assert.match(src, /const handleShutdown = async \(\) =>[\s\S]*const saved = await saveBeforeLeave\([\s\S]*if \(!saved\) return;[\s\S]*clearSessionAndLock\(\)/, 'handleShutdown must await saveBeforeLeave before locking/unmounting');
    assert.equal(src.includes('listCloudDesktops(tok.accessToken).catch(() => [])'), false, 'must not swallow listCloudDesktops errors');
    assert.match(src, /WebkitBackdropFilter/, 'InfoTip must include WebkitBackdropFilter for Safari');
    assert.match(src, /safe-area-inset-top/, 'top-right bar must respect mobile safe-area-inset');
  });

  await test('cloud-sync-panel.tsx has no unused dead desktop-management imports', () => {
    const src = readFileSync(join(ROOT, 'src/cloud/cloud-sync-panel.tsx'), 'utf8');
    for (const dead of ['createDesktop', 'deleteDesktop', 'switchDesktop', 'Plus', 'Trash2']) {
      assert.equal(src.includes(dead), false, `dead symbol ${dead} should be removed from cloud-sync-panel.tsx`);
    }
    assert.equal(src.includes("sessionStorage.setItem('study-desktop-auto-unlock-v1', '1')"), true, 'handlePull must set AUTO_UNLOCK_KEY before reload (DEF-6)');
  });

  await test('Guest Mode auth persistence and cloud sync blocking (DEF-1)', async () => {
    sessionStorage.clear();
    cloud.setAuthMode('guest');
    assert.equal(cloud.getAuthMode(), 'guest', 'getAuthMode must return guest');
    await assert.rejects(() => cloud.saveCurrentDesktopToDrive('client-123'), /disabled in Guest Mode/i);
    await assert.rejects(() => cloud.checkAndSyncWithDrive('client-123'), /disabled in Guest Mode/i);
    await assert.rejects(
      () => cloud.saveDesktopToCloud({ id: 'g1', ownerId: 'sub-a', name: 'Guest', dbName: 'study-desktop-v1', createdAt: '', updatedAt: '', lastCloudSyncAt: null, driveFolderId: null }, 'tok-1'),
      /disabled in Guest Mode/i
    );
    cloud.setAuthMode(null);
  });

  await test('Conflict overwrite guard triggers even when lastCloudSyncAt is null (DEF-7)', async () => {
    sessionStorage.clear();
    const desktop = {
      id: 'desk-null-sync',
      ownerId: 'sub-alice',
      name: 'Main Desktop',
      dbName: 'study-desktop-v1',
      driveFolderId: 'folder-null',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T01:00:00.000Z',
      lastCloudSyncAt: null,
    };
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('Study%20Desktop%20Backups')) return new Response(JSON.stringify({ files: [{ id: 'root-1' }] }), { status: 200 });
      if (s.includes('studyDesktopId')) return new Response(JSON.stringify({ files: [{ id: 'folder-null' }] }), { status: 200 });
      if (s.includes('manifest.json')) return new Response(JSON.stringify({ files: [{ id: 'm-1' }] }), { status: 200 });
      if (s.includes('m-1?alt=media')) return new Response(JSON.stringify({ desktopId: 'desk-null-sync', desktopName: 'Main Desktop', updatedAt: '2027-01-01T02:00:00.000Z', deviceLabel: 'Mac', byteSize: 1024 }), { status: 200 });
      throw new Error(`Unexpected fetch: ${s}`);
    };
    await assert.rejects(() => cloud.saveDesktopToCloud(desktop, 'tok-1'), /Newer backup found on Google Drive from Mac/i);
  });

  await test('No dead captureFullHtmlSnapshot or Tanglish tooltips remain (DEF-9 & DEF-10)', () => {
    const syncSrc = readFileSync(join(ROOT, 'src/cloud/google-drive-sync.ts'), 'utf8');
    const gateSrc = readFileSync(join(ROOT, 'src/cloud/mac-login-gate.tsx'), 'utf8');
    const panelSrc = readFileSync(join(ROOT, 'src/cloud/cloud-sync-panel.tsx'), 'utf8');
    assert.equal(syncSrc.includes('captureFullHtmlSnapshot'), false, 'dead captureFullHtmlSnapshot must be removed');
    assert.equal(syncSrc.includes('Saved (.dc) to Google Drive (HTML export skipped).'), true, 'honest message when HTML export skipped');
    assert.equal(/Unga |pannalam|aagum|irukkum/.test(gateSrc + panelSrc), false, 'tooltips must use plain English');
  });

  await test('pullDesktopFromCloud rejects SHA-256 mismatch and all Drive fetches wire 401 refresh', async () => {
    const syncSrc = readFileSync(join(ROOT, 'src/cloud/google-drive-sync.ts'), 'utf8');
    const authFetchCalls = syncSrc.split('\n').filter((line) => line.includes('fetchWithRetry(') && !line.includes('async function fetchWithRetry'));
    assert.ok(authFetchCalls.length >= 5, `expected >= 5 fetchWithRetry call sites, got ${authFetchCalls.length}`);
    for (const marker of ['fetchRemoteManifest', 'uploadBlob', 'listCloudDesktops', 'pullDesktopFromCloudInternal']) {
      assert.ok(syncSrc.includes(marker), `missing ${marker}`);
    }
    const refreshCount = (syncSrc.match(/tryRefreshGoogleToken/g) ?? []).length;
    assert.ok(refreshCount >= 6, `expected >= 6 tryRefreshGoogleToken references (1 def + 5 call sites), got ${refreshCount}`);

    sessionStorage.clear();
    globalThis.fetch = async (url) => {
      if (String(url).includes('bad-file-1?alt=media')) {
        return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };
    await assert.rejects(
      () =>
        cloud.pullDesktopFromCloud(
          {
            folderId: 'f-bad',
            backupFileId: 'bad-file-1',
            manifest: {
              desktopId: 'desk-bad',
              desktopName: 'Bad Backup',
              updatedAt: '2027-01-01T00:00:00.000Z',
              deviceLabel: 'Mac',
              byteSize: 4,
              backupSha256: '0'.repeat(64),
            },
          },
          'sub-alice',
          'tok-1'
        ),
      /SHA-256 integrity check/i
    );
  });

  await test('Single-backup rule: listCloudDesktops returns only newest backup and saveDesktopToCloud updates in place', async () => {
    // 1. listCloudDesktops must return only 1 entry (the newest updatedAt) even when 2 folders exist
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('Study%20Desktop%20Backups')) {
        return new Response(JSON.stringify({ files: [{ id: 'root-single' }] }), { status: 200 });
      }
      if (s.includes('root-single') && s.includes('application%2Fvnd.google-apps.folder')) {
        return new Response(JSON.stringify({ files: [{ id: 'folder-old' }, { id: 'folder-new' }] }), { status: 200 });
      }
      if (s.includes('folder-old') && s.includes('manifest.json')) {
        return new Response(JSON.stringify({ files: [{ id: 'm-old' }] }), { status: 200 });
      }
      if (s.includes('folder-old') && s.includes('backup-latest.dc')) {
        return new Response(JSON.stringify({ files: [{ id: 'b-old' }] }), { status: 200 });
      }
      if (s.includes('folder-new') && s.includes('manifest.json')) {
        return new Response(JSON.stringify({ files: [{ id: 'm-new' }] }), { status: 200 });
      }
      if (s.includes('folder-new') && s.includes('backup-latest.dc')) {
        return new Response(JSON.stringify({ files: [{ id: 'b-new' }] }), { status: 200 });
      }
      if (s.includes('m-old?alt=media')) {
        return new Response(JSON.stringify({ desktopId: 'old-id', desktopName: 'Old', updatedAt: '2027-01-01T01:00:00.000Z', deviceLabel: 'Phone', byteSize: 4 }), { status: 200 });
      }
      if (s.includes('m-new?alt=media')) {
        return new Response(JSON.stringify({ desktopId: 'new-id', desktopName: 'New', updatedAt: '2027-01-01T05:00:00.000Z', deviceLabel: 'Mac', byteSize: 4 }), { status: 200 });
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    };
    const listed = await cloud.listCloudDesktops('tok-1');
    assert.equal(listed.length, 1, 'listCloudDesktops must return only ONE backup');
    assert.equal(listed[0].folderId, 'folder-new', 'must pick the newest backup folder');
    assert.equal(listed[0].manifest.desktopId, 'new-id');

    // 2. saveDesktopToCloud with a different desktop.id must reuse the single existing folder,
    //    PATCH backup-latest.dc in place (no backup-staging-*), and trash leftover duplicates.
    const uploadInits = [];
    const trashedIds = [];
    const desktop = {
      id: 'device-2-new-uuid',
      ownerId: 'sub-alice',
      name: 'Device 2',
      dbName: 'study-desktop-v1',
      driveFolderId: null,
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T06:00:00.000Z',
      lastCloudSyncAt: '2027-01-01T06:00:00.000Z',
    };
    globalThis.__QA_MOCK_STATE__.exportChunks = [new Uint8Array([10, 20, 30, 40])];
    globalThis.fetch = async (url, init = {}) => {
      const s = String(url);
      const method = String(init.method || 'GET').toUpperCase();
      if (s.includes('/upload/drive/v3/files/')) {
        const body = init.body ? JSON.parse(String(init.body)) : {};
        uploadInits.push({ url: s, method, name: body.name });
        const id = s.includes('b-existing') ? 'b-existing' : s.includes('h-existing') ? 'h-existing' : 'm-existing';
        return new Response(null, { status: 200, headers: { Location: `https://upload.example/${id}` } });
      }
      if (s.startsWith('https://upload.example/')) {
        const id = s.split('/').pop();
        return new Response(JSON.stringify({ id }), { status: 200 });
      }
      if (method === 'PATCH' && s.includes('/drive/v3/files/')) {
        const body = init.body ? JSON.parse(String(init.body)) : {};
        if (body.trashed === true) trashedIds.push(s.match(/\/files\/([^?]+)/)?.[1]);
        return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
      }
      if (s.includes('Study%20Desktop%20Backups')) {
        return new Response(JSON.stringify({ files: [{ id: 'root-single' }] }), { status: 200 });
      }
      if (s.includes('studyDesktopId')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (s.includes('root-single') && s.includes('application%2Fvnd.google-apps.folder')) {
        return new Response(JSON.stringify({ files: [{ id: 'folder-existing' }] }), { status: 200 });
      }
      if (s.includes('backup-staging-')) {
        return new Response(JSON.stringify({ files: [{ id: 'b-existing' }, { id: 'b-stale-staging' }] }), { status: 200 });
      }
      if (s.includes('backup-latest.dc')) {
        return new Response(JSON.stringify({ files: [{ id: 'b-existing' }] }), { status: 200 });
      }
      if (s.includes('study-content.html')) {
        return new Response(JSON.stringify({ files: [{ id: 'h-existing' }] }), { status: 200 });
      }
      if (s.includes('manifest.json')) {
        return new Response(JSON.stringify({ files: [{ id: 'm-existing' }] }), { status: 200 });
      }
      if (s.includes('m-existing?alt=media')) {
        return new Response(JSON.stringify({ desktopId: 'old-id', desktopName: 'Old', updatedAt: '2027-01-01T05:00:00.000Z', deviceLabel: 'Mac', byteSize: 4 }), { status: 200 });
      }
      throw new Error(`Unexpected fetch in single-backup test: ${method} ${s}`);
    };

    await cloud.saveDesktopToCloud(desktop, 'tok-1');
    assert.equal(uploadInits.length, 3, 'must only update backup-latest.dc, study-content.html, and manifest.json in place');
    assert.equal(uploadInits.every((u) => u.method === 'PATCH'), true, 'all Drive files must be updated in place with PATCH');
    assert.equal(uploadInits[0].name, 'backup-latest.dc');
    assert.equal(uploadInits[0].url.includes('/files/b-existing'), true, 'must patch existing backup-latest.dc ID');
    assert.equal(uploadInits[1].name, 'study-content.html');
    assert.equal(uploadInits[1].url.includes('/files/h-existing'), true, 'must patch existing study-content.html ID');
    assert.equal(uploadInits[2].name, 'manifest.json');
    assert.equal(uploadInits[2].url.includes('/files/m-existing'), true, 'must patch existing manifest.json ID');
    assert.equal(uploadInits.some((u) => String(u.name || '').includes('backup-staging-')), false, 'must never upload backup-staging-*');
    assert.deepEqual(trashedIds, ['b-stale-staging'], 'must trash leftover staging/duplicate backup files');

    // 3. Source contracts: checkAndSyncWithDrive, CloudSyncPanel, and MacLoginGate use single backup
    const syncSrc = readFileSync(join(ROOT, 'src/cloud/google-drive-sync.ts'), 'utf8');
    const panelSrc = readFileSync(join(ROOT, 'src/cloud/cloud-sync-panel.tsx'), 'utf8');
    const gateSrc = readFileSync(join(ROOT, 'src/cloud/mac-login-gate.tsx'), 'utf8');
    assert.match(syncSrc, /cloudList\.find\(\(c\) => c\.manifest\.desktopId === active\.id\) \?\? cloudList\[0\]/);
    assert.match(panelSrc, /cloudList\.find\(\(c\) => c\.manifest\.desktopId === active\.id\) \?\? cloudList\[0\]/);
    assert.match(gateSrc, /const latestEntry = cloudEntries\[0\];\s*if \(latestEntry\)/);
  });
} finally {
  try { unlinkSync(outFile); } catch {}
}

console.log(`\nCloud sync safety QA: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

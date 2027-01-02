import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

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

globalThis.localStorage = createMemoryStorage();
globalThis.sessionStorage = createMemoryStorage();
if (!globalThis.window) globalThis.window = globalThis;
globalThis.location = { reload() {}, href: 'http://localhost/' };
globalThis.document = { title: 'Study Desktop Test', head: { appendChild() {} }, createElement() { return {}; } };

// In-memory multi-database table store for testing mergeSavedWorkspacesIntoActive
const mockDbs = new Map();
globalThis.__QA_MULTI_DB__ = mockDbs;
globalThis.__QA_RETAINED_REFS__ = [];
globalThis.__QA_DELETED_REFS__ = [];

const cloudMockPlugin = {
  name: 'qa-workspace-merge-mock',
  setup(build) {
    build.onResolve({
      filter: /^(dexie|\.\.\/storage\/(library-pointer|store|workspace-preferences)|\.\.\/shared\/(editor\/drafts|workspace-html-export)|\.\.\/backup\/(portable-backup|sdesk|idb-source|backup-codec))$/,
    }, (args) => ({ path: args.path, namespace: 'qa-mock' }));
    build.onLoad({ filter: /.*/, namespace: 'qa-mock' }, (args) => {
      if (args.path === 'dexie') {
        return {
          contents: `
            export default class MockDexie {
              constructor(name) { this.name = name; this.tables = ['entries','assets','progress','history','positions'].map(n => ({ name: n })); }
              static async exists(name) { return globalThis.__QA_MULTI_DB__.has(name); }
              version() { return { stores() {} }; }
              async open() {}
              close() {}
              table(t) {
                const dbName = this.name;
                return {
                  async toArray() {
                    const tables = globalThis.__QA_MULTI_DB__.get(dbName) || {};
                    return Array.isArray(tables[t]) ? tables[t].map(x => ({ ...x })) : [];
                  },
                  async bulkPut(rows) {
                    const tables = globalThis.__QA_MULTI_DB__.get(dbName) || {};
                    const arr = Array.isArray(tables[t]) ? [...tables[t]] : [];
                    for (const r of rows) {
                      const idx = arr.findIndex(x => x.id === r.id);
                      if (idx >= 0) arr[idx] = { ...r };
                      else arr.push({ ...r });
                    }
                    tables[t] = arr;
                    globalThis.__QA_MULTI_DB__.set(dbName, tables);
                  },
                };
              }
              async transaction(_mode, _tables, fn) { return await fn(); }
            }
          `,
        };
      }
      if (args.path === '../storage/library-pointer') {
        return {
          contents: `
            export const CONTENT_SCHEMA = { entries: 'id', assets: 'id', progress: 'id', history: 'id', positions: 'id' };
            export const PORTABLE_SCHEMA = { ...CONTENT_SCHEMA, workspaceMeta: 'id' };
            export const DEFAULT_LIBRARY = 'study-desktop-v1';
            export const SELECTION_KEY = 'study.desktop.active-library.v1';
            export const LIBRARY_PREFIX = 'study-desktop-library-';
            export function selectionRaw() { return null; }
            export function currentSelection() { return { active: { name: DEFAULT_LIBRARY, transcript: null }, retained: [] }; }
            export function isPortableName(n) { return typeof n === 'string' && n.startsWith(LIBRARY_PREFIX); }
            export function switchSelection() {}
            export async function inspectExistingLibrary(name) {
              if (!globalThis.__QA_MULTI_DB__.has(name)) throw new Error('Missing DB: ' + name);
              return { name, transcript: 'a'.repeat(64) };
            }
            export async function describeLibrary(ref) {
              const tables = globalThis.__QA_MULTI_DB__?.get(ref.name) || {};
              const entries = Array.isArray(tables.entries) ? tables.entries.length : 0;
              const lastUpdatedAt = entries ? Math.max(...tables.entries.map(e => Number(e.updated || 0))) : null;
              return { ref, entries, createdAt: lastUpdatedAt, folderCount: 0, noteCount: entries, cardCount: 0, folderNames: [], sampleTitles: [], previewItems: [], lastUpdatedAt };
            }
            export async function discoverRetainedLibraries() { return globalThis.__QA_RETAINED_REFS__; }
          `,
        };
      }
      if (args.path === '../storage/store') {
        return { contents: 'export async function freezePortableSnapshot() { return { connection: {}, check() {}, release() {} }; } export function lockWorkspace() { return () => {}; } export function syncSelectionForRestore() {} export async function openRetainedLibrary() {} export async function deleteRetainedLibrary(ref) { globalThis.__QA_DELETED_REFS__.push(ref.name); }' };
      }
      if (args.path === '../storage/workspace-preferences') return { contents: 'export const DEFAULT_WORKSPACE_PREFERENCES = {};' };
      if (args.path === '../shared/workspace-html-export') return { contents: 'export async function buildWorkspaceHtmlBlob() { return { blob: new Blob(["<!doctype html><html><body>Study Content</body></html>"], { type: "text/html" }), fileName: "study-content.html", items: 1 }; }' };
      if (args.path === '../shared/editor/drafts') return { contents: 'export async function flushAll() {}' };
      if (args.path === '../backup/portable-backup') return { contents: 'export async function preparePortableImport() { return {}; } export async function confirmPortableReplace() {}' };
      if (args.path === '../backup/sdesk') return { contents: 'export async function exportSdesk() {}' };
      if (args.path === '../backup/idb-source') return { contents: 'export function sourceFromFrozenIdb() { return {}; }' };
      if (args.path === '../backup/backup-codec') return { contents: 'export async function createBackupCodec() { return { close() {} }; }' };
      return { contents: 'export {};' };
    });
  },
};

const outCloud = join(tmpdir(), `workspace-ux-cloud-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);

await esbuild.build({
  entryPoints: [join(ROOT, 'src/cloud/google-drive-sync.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  plugins: [cloudMockPlugin],
  outfile: outCloud,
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
  const cloud = await import(pathToFileURL(outCloud).href);

  await test('mergeSavedWorkspacesIntoActive merges multiple workspaces non-destructively without deleting sources', async () => {
    mockDbs.clear();
    mockDbs.set('study-desktop-v1', {
      entries: [
        { id: 'f-main', type: 'folder', parentId: null, name: 'Physics', updated: 100 },
        { id: 'n-shared', type: 'note', parentId: 'f-main', name: 'Optics', html: '<p>Old</p>', updated: 100 },
      ],
      assets: [{ id: 'a-1', data: 'x' }],
      progress: [],
      history: [],
      positions: [],
    });
    mockDbs.set('study-desktop-library-11111111-1111-1111-1111-111111111111', {
      entries: [
        { id: 'f-ws1', type: 'folder', parentId: null, name: 'Physics', updated: 150 },
        { id: 'n-shared', type: 'note', parentId: 'f-main', name: 'Optics', html: '<p>Newer edit</p>', updated: 250 },
        { id: 'c-ws1', type: 'card', parentId: 'f-ws1', name: 'Lens law', answer: '1/f = 1/v - 1/u', updated: 150 },
      ],
      assets: [{ id: 'a-2', data: 'y' }],
      progress: [{ id: 'c-ws1', due: 500 }, { id: 'c-ghost', due: 999 }],
      history: [{ id: 'h-1', card: 'c-ws1', time: 120 }],
      positions: [],
    });
    mockDbs.set('study-desktop-library-22222222-2222-2222-2222-222222222222', {
      entries: [
        { id: 'f-ws2', type: 'folder', parentId: null, name: 'Chemistry', updated: 200 },
      ],
      assets: [],
      progress: [],
      history: [],
      positions: [],
    });

    const progressLog = [];
    const summary = await cloud.mergeSavedWorkspacesIntoActive([
      'study-desktop-v1', // active DB itself must be skipped
      'study-desktop-library-11111111-1111-1111-1111-111111111111',
      'study-desktop-library-22222222-2222-2222-2222-222222222222',
    ], (m) => progressLog.push(m));

    assert.equal(progressLog.length, 2, 'must only process the 2 non-active saved workspaces');
    assert.equal(summary.insertedEntries, 3, 'Physics (Browser), Lens law card, and Chemistry folder');
    assert.equal(summary.conflictCopies, 1, 'newer Optics edit preserved as conflict copy');
    assert.equal(summary.insertedAssets, 1);
    assert.equal(summary.insertedProgress, 1);
    assert.equal(summary.insertedHistory, 1);
    assert.equal(summary.skippedDangling, 1, 'dangling progress row skipped');

    const active = mockDbs.get('study-desktop-v1');
    const names = active.entries.map((e) => e.name);
    assert.equal(names.includes('Physics'), true);
    assert.equal(names.includes('Physics (Browser)'), true);
    assert.equal(names.includes('Optics (Browser)'), true);
    assert.equal(names.includes('Chemistry'), true);
    assert.equal(mockDbs.has('study-desktop-library-11111111-1111-1111-1111-111111111111'), true, 'source DB 1 must remain intact');
    assert.equal(mockDbs.has('study-desktop-library-22222222-2222-2222-2222-222222222222'), true, 'source DB 2 must remain intact');
  });

  await test('Plain Indian English copy removes confusing library/portable jargon from backup, startup, and system-info UI', () => {
    const panelSrc = readFileSync(join(ROOT, 'src/backup/portable-backup-panel.tsx'), 'utf8');
    const mainSrc = readFileSync(join(ROOT, 'src/app/main.tsx'), 'utf8');
    const sysSrc = readFileSync(join(ROOT, 'src/desktop/system-info.tsx'), 'utf8');

    for (const forbidden of [
      'Retained libraries',
      'Original local library',
      'Verified retained library',
      'Last portable backup prepared',
      'Portable backup operations',
      'Portable Study Desktop backup',
    ]) {
      assert.equal(panelSrc.includes(forbidden), false, `panel must not contain jargon: ${forbidden}`);
    }
    assert.equal(mainSrc.includes('Portable backup tools'), false);
    assert.equal(mainSrc.includes('No local database was cleared during this startup failure.'), false);
    assert.equal(sysSrc.includes('retained libraries'), false);

    assert.equal(panelSrc.includes('Saved Workspaces (Old Data)'), true);
    assert.equal(panelSrc.includes('Main Browser Data'), true);
    assert.equal(panelSrc.includes('Offline Backup (.dc)'), true);
    assert.equal(panelSrc.includes('Merge All Data'), true);
    assert.equal(panelSrc.includes('Empty workspace (0 items) · Safe to delete'), true);
    assert.equal(mainSrc.includes('Don’t worry — none of your saved data was deleted.'), true);
  });

  await test('Duplicate-tab startup screen suppresses Saved Workspaces recovery card', () => {
    const mainSrc = readFileSync(join(ROOT, 'src/app/main.tsx'), 'utf8');
    assert.match(
      mainSrc,
      /const duplicateTab=\/another tab\/i\.test\(error\);[\s\S]*\{!duplicateTab&&<LazyOutletBoundary label="Saved workspace recovery">/,
      'duplicate-tab lock screen must NOT render StartupLibraryRecovery'
    );
  });

  await test('describeLibrary reads folder names, sample titles, and preview items in a read-only transaction', () => {
    const lpSrc = readFileSync(join(ROOT, 'src/storage/library-pointer.ts'), 'utf8');
    assert.match(lpSrc, /folderCount:number[\s\S]*noteCount:number[\s\S]*cardCount:number[\s\S]*folderNames:string\[\]/);
    assert.match(lpSrc, /tx=db\.transaction\(portable\?\['entries','workspaceMeta'\]:\['entries'\],'readonly'\)/);
    assert.match(lpSrc, /seen>=5000/, 'cursor scan must be bounded for large databases');
  });

  await test('Inline Delete is enabled on both Settings and Startup Recovery via safe lock-checked deletion', () => {
    const panelSrc = readFileSync(join(ROOT, 'src/backup/portable-backup-panel.tsx'), 'utf8');
    const storeSrc = readFileSync(join(ROOT, 'src/storage/store.ts'), 'utf8');
    assert.match(panelSrc, /const canDelete=startup\|\|Boolean\(selection\)/);
    assert.match(panelSrc, /if\(startup\)await deleteRetainedLibraryAtStartup\(target/);
    assert.match(panelSrc, /else await deleteRetainedLibrary\(target,expected/);
    assert.match(storeSrc, /export async function deleteRetainedLibraryAtStartup\(/);
    assert.match(storeSrc, /await lockWorkspace\(\)[\s\S]*Your active workspace cannot be deleted/);
    assert.match(storeSrc, /guardRetainedLibraryDeletion\(name,check/);
  });

  await test('Preview toggle expands read-only inline region without switching or mutating workspace', () => {
    const panelSrc = readFileSync(join(ROOT, 'src/backup/portable-backup-panel.tsx'), 'utf8');
    assert.match(panelSrc, /aria-label=\{'Preview of '\+label\}/);
    assert.match(panelSrc, /setPreviewKey\(isPreviewOpen\?null:chosen\.ref\.name\)/);
  });

  await test('cleanupSupersededRetainedAfterCloudSave preserves unmerged workspaces and only prunes explicitly merged ones (DEF-2)', async () => {
    localStorage.clear();
    globalThis.__QA_DELETED_REFS__ = [];
    localStorage.setItem('study.desktop.desktops.v1', JSON.stringify([
      { id: 'd-active', ownerId: 'sub-alice', name: 'Active', dbName: 'study-desktop-v1', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
      { id: 'd-old-alice', ownerId: 'sub-alice', name: 'Old Alice', dbName: 'study-desktop-library-11111111-1111-1111-1111-111111111111', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
      { id: 'd-bob', ownerId: 'sub-bob', name: 'Bob Data', dbName: 'study-desktop-library-22222222-2222-2222-2222-222222222222', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
    ]));
    globalThis.__QA_RETAINED_REFS__ = [
      { name: 'study-desktop-v1', transcript: null }, // active -> must NEVER delete
      { name: 'study-desktop-library-11111111-1111-1111-1111-111111111111', transcript: 'a'.repeat(64) }, // explicitly merged -> may prune
      { name: 'study-desktop-library-33333333-3333-3333-3333-333333333333', transcript: 'b'.repeat(64) }, // unmerged -> must NEVER delete
      { name: 'study-desktop-library-22222222-2222-2222-2222-222222222222', transcript: 'c'.repeat(64) }, // Bob's -> must NEVER delete
    ];

    // Without explicit merge record, nothing is deleted
    const removedBefore = await cloud.cleanupSupersededRetainedAfterCloudSave('sub-alice', 'study-desktop-v1', 'd-active');
    assert.deepEqual(removedBefore, [], 'unmerged workspaces must NEVER be silently deleted');

    // Record only 1111 as merged into study-desktop-v1 for sub-alice/d-active
    cloud.recordMergedWorkspaces(['study-desktop-library-11111111-1111-1111-1111-111111111111'], 'study-desktop-v1', 'sub-alice', 'd-active');
    const removed = await cloud.cleanupSupersededRetainedAfterCloudSave('sub-alice', 'study-desktop-v1', 'd-active');
    assert.deepEqual(removed, ['study-desktop-library-11111111-1111-1111-1111-111111111111']);
    assert.equal(globalThis.__QA_DELETED_REFS__.includes('study-desktop-v1'), false, 'active DB must never be deleted');
    assert.equal(globalThis.__QA_DELETED_REFS__.includes('study-desktop-library-33333333-3333-3333-3333-333333333333'), false, 'unmerged DB must never be deleted');
    assert.equal(globalThis.__QA_DELETED_REFS__.includes('study-desktop-library-22222222-2222-2222-2222-222222222222'), false, 'other Google account DB must never be deleted');
  });

  await test('resolveBestBrowserWorkspaceDb never opens a signed-out Google account DB (DEF-3)', async () => {
    localStorage.clear();
    sessionStorage.clear();
    mockDbs.clear();
    localStorage.setItem('study.desktop.desktops.v1', JSON.stringify([
      { id: 'd-alice', ownerId: 'sub-alice', name: 'Alice', dbName: 'study-desktop-v1', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
      { id: 'd-local', ownerId: 'local', name: 'Browser', dbName: 'study-desktop-library-44444444-4444-4444-4444-444444444444', createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z' },
    ]));
    mockDbs.set('study-desktop-v1', {
      entries: [{ id: 'alice-secret', type: 'note', name: 'Alice Private', updated: 999 }],
    });
    mockDbs.set('study-desktop-library-44444444-4444-4444-4444-444444444444', {
      entries: [{ id: 'local-note', type: 'note', name: 'Local Note', updated: 500 }],
    });
    globalThis.__QA_RETAINED_REFS__ = [
      { name: 'study-desktop-v1', transcript: null },
      { name: 'study-desktop-library-44444444-4444-4444-4444-444444444444', transcript: 'd'.repeat(64) },
    ];
    const best = await cloud.resolveBestBrowserWorkspaceDb();
    assert.equal(best, 'study-desktop-library-44444444-4444-4444-4444-444444444444', 'must skip Google-owned active DB and open browser workspace');
  });


  await test('resolveBestBrowserWorkspaceDb opens existing non-empty browser data instead of empty DEFAULT_LIBRARY', async () => {
    localStorage.clear();
    mockDbs.clear();
    mockDbs.set('study-desktop-v1', { entries: [] }); // empty active default DB
    mockDbs.set('study-desktop-library-11111111-1111-1111-1111-111111111111', {
      entries: Array.from({ length: 12 }, (_, i) => ({ id: 'e-' + i, type: 'note', name: 'Note ' + i, updated: 500 + i })),
    });
    globalThis.__QA_RETAINED_REFS__ = [
      { name: 'study-desktop-library-11111111-1111-1111-1111-111111111111', transcript: 'a'.repeat(64) },
    ];
    const best = await cloud.resolveBestBrowserWorkspaceDb();
    assert.equal(best, 'study-desktop-library-11111111-1111-1111-1111-111111111111', 'must pick the 12-item browser workspace instead of empty default DB');
  });

  await test('Guest Mode button, exitGuestWorkspace cleanup, and auto-unlock on Open are wired in UI', () => {
    const gateSrc = readFileSync(join(ROOT, 'src/cloud/mac-login-gate.tsx'), 'utf8');
    const panelSrc = readFileSync(join(ROOT, 'src/backup/portable-backup-panel.tsx'), 'utf8');
    assert.equal(gateSrc.includes('Guest Mode (Temporary)'), true);
    assert.equal(gateSrc.includes('Guest Mode · Exit'), true);
    assert.equal(gateSrc.includes('resolveBestBrowserWorkspaceDb()'), true);
    assert.equal(panelSrc.includes("sessionStorage.setItem('study-desktop-auto-unlock-v1','1')"), true, 'Open saved workspace must auto-unlock instead of bouncing to lock screen');
  });


  await test('Google Drive sync uploads real Export Study Content HTML (study-content.html) via buildWorkspaceHtmlBlob', () => {
    const syncSrc = readFileSync(join(ROOT, 'src/cloud/google-drive-sync.ts'), 'utf8');
    const expSrc = readFileSync(join(ROOT, 'src/shared/workspace-html-export.ts'), 'utf8');
    assert.equal(syncSrc.includes("const HTML_SNAPSHOT_FILE = 'study-content.html';"), true);
    assert.equal(syncSrc.includes("buildWorkspaceHtmlBlob"), true);
    assert.equal(expSrc.includes("export function buildWorkspaceHtmlBlob"), true);
  });

} finally {
  try { unlinkSync(outCloud); } catch {}
}

console.log(`\nWorkspace UX & safety QA: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

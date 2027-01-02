import { publishCloudSyncStatus, notifySavedSuccess, pushIslandNotification } from '../desktop/island-notifications';
import Dexie from 'dexie';
import {
  CONTENT_SCHEMA,
  DEFAULT_LIBRARY,
  LIBRARY_PREFIX,
  PORTABLE_SCHEMA,
  SELECTION_KEY,
  currentSelection,
  describeLibrary,
  discoverRetainedLibraries,
  inspectExistingLibrary,
  isPortableName,
  selectionRaw,
  switchSelection,
} from '../storage/library-pointer';
import { deleteRetainedLibrary, freezePortableSnapshot, lockWorkspace, openRetainedLibrary, syncSelectionForRestore } from '../storage/store';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../storage/workspace-preferences';
import { flushAll } from '../shared/editor/drafts';
import { confirmPortableReplace, preparePortableImport } from '../backup/portable-backup';
import { exportSdesk } from '../backup/sdesk';
import { sourceFromFrozenIdb } from '../backup/idb-source';
import { createBackupCodec } from '../backup/backup-codec';
import {
  sha256Hex as sha256BytesHex,
  updateWorkspaceSyncMeta,
  getWorkspaceSyncMeta,
  saveRememberedProfile,
} from '../storage/version-history';

export interface GoogleUser {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

export type AuthMode = 'google' | 'local' | 'guest';

export interface DesktopRecord {
  id: string;
  ownerId: string;
  name: string;
  dbName: string;
  createdAt: string;
  updatedAt: string;
  lastCloudSyncAt: string | null;
  driveFolderId: string | null;
}

export interface CloudDesktopManifest {
  desktopId: string;
  desktopName: string;
  updatedAt: string;
  deviceLabel: string;
  byteSize: number;
  backupFileId?: string;
  htmlSnapshotFile?: string;
  backupSha256?: string;
}

export interface CloudDesktopEntry {
  folderId: string;
  backupFileId: string;
  manifest: CloudDesktopManifest;
}

export interface SyncProgress {
  stage: 'exporting' | 'preparing' | 'uploading' | 'downloading' | 'importing' | 'done';
  percent: number;
  message: string;
}

export type CheckSyncResult =
  | { status: 'up-to-date'; lastSavedAt: string }
  | { status: 'pulled'; updatedAt: string; deviceLabel: string }
  | { status: 'uploaded'; updatedAt: string };

export interface MergeSummary {
  insertedEntries: number;
  conflictCopies: number;
  insertedAssets: number;
  insertedProgress: number;
  insertedHistory: number;
  skippedDangling: number;
}

const GIS_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPES = 'https://www.googleapis.com/auth/drive.file openid email profile';
const PROFILE_KEY = 'study.desktop.cloud-profile.v1';
const AUTH_MODE_KEY = 'study.desktop.auth-mode.v1';
const REGISTRY_KEY = 'study.desktop.desktops.v1';
const MERGED_WORKSPACES_KEY = 'study.desktop.merged-workspaces.v1';
const CLIENT_ID_KEY = 'study.desktop.google-client-id.v1';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ROOT_FOLDER = 'Study Desktop Backups';
const BACKUP_FILE = 'backup-latest.dc';
const HTML_SNAPSHOT_FILE = 'study-content.html';
const MANIFEST_FILE = 'manifest.json';
const CHUNK_SIZE = 8 * 1024 * 1024;
const MAX_DRIVE_MEMORY_EXPORT_BYTES = 128 * 1024 * 1024;
const MAX_RETRY_ATTEMPTS = 2;
const TOKEN_REFRESH_MARGIN_MS = 120_000;

interface TokenState { user: GoogleUser; accessToken: string; expiresAt: number; }
let session: TokenState | null = null;
let gisPromise: Promise<void> | null = null;
let activeUploadCount = 0;
let syncMutexHeld = false;

export function isCloudUploadActive(): boolean {
  return activeUploadCount > 0;
}

export function isCloudSyncInFlight(): boolean {
  return syncMutexHeld || activeUploadCount > 0;
}

async function runWithSyncMutex<T>(fn: () => Promise<T>): Promise<T> {
  if (syncMutexHeld) {
    throw new Error('A Google Drive sync operation is already in progress. Please wait for it to finish.');
  }
  syncMutexHeld = true;
  try {
    return await fn();
  } finally {
    syncMutexHeld = false;
  }
}

export function getAuthMode(): AuthMode | null {
  try {
    const v = sessionStorage.getItem(AUTH_MODE_KEY);
    return v === 'google' || v === 'local' || v === 'guest' ? v : null;
  } catch {
    return null;
  }
}

export function setAuthMode(mode: AuthMode | null): void {
  try {
    if (mode === null) sessionStorage.removeItem(AUTH_MODE_KEY);
    else sessionStorage.setItem(AUTH_MODE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

const DRIVE_SYNC_PENDING_KEY = 'study.desktop.drive-sync-pending.v1';

export function readDriveSyncPending(): boolean {
  if (getAuthMode() === 'guest') return false;
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(DRIVE_SYNC_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDriveSyncPending(pending: boolean): void {
  if (pending && getAuthMode() === 'guest') return;
  try {
    if (typeof localStorage === 'undefined') return;
    if (pending) localStorage.setItem(DRIVE_SYNC_PENDING_KEY, '1');
    else localStorage.removeItem(DRIVE_SYNC_PENDING_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getSavedClientId(fallback = ''): string {
  try { return localStorage.getItem(CLIENT_ID_KEY)?.trim() || fallback.trim(); } catch { return fallback.trim(); }
}

export function saveClientId(clientId: string): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(CLIENT_ID_KEY, clientId.trim()); } catch {}
}

export function hasActiveGoogleToken(): boolean {
  return session !== null && Date.now() < session.expiresAt;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function loadGis(): Promise<void> {
  const g = (window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google;
  if (g?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_URL;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => { gisPromise = null; reject(new Error('Failed to load Google Sign-In. Check your internet connection.')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

function requestToken(clientId: string, prompt: '' | 'select_account'): Promise<{ accessToken: string; expiresAt: number }> {
  return new Promise((resolve, reject) => {
    const oauth2 = (window as unknown as {
      google?: {
        accounts?: {
          oauth2?: {
            initTokenClient: (cfg: {
              client_id: string;
              scope: string;
              callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void;
              error_callback?: (e: { message?: string; type?: string }) => void;
            }) => { requestAccessToken: (o?: { prompt?: string }) => void };
          };
        };
      };
    }).google?.accounts?.oauth2;
    if (!oauth2) return reject(new Error('Google OAuth unavailable.'));
    let settled = false;
    const timeoutId = typeof window !== 'undefined'
      ? window.setTimeout(() => {
          if (!settled) {
            settled = true;
            reject(new Error('Google Sign-In timed out. Check if the sign-in popup was blocked or closed.'));
          }
        }, 120_000)
      : null;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      fn();
    };
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPES,
      callback: (r) => {
        finish(() => {
          if (r.error || !r.access_token) return reject(new Error(r.error || 'Sign-in cancelled.'));
          resolve({ accessToken: r.access_token, expiresAt: Date.now() + Math.max(0, (r.expires_in ?? 3600) - 60) * 1000 });
        });
      },
      error_callback: (e) => finish(() => reject(new Error(e.message || e.type || 'Google sign-in popup failed.'))),
    });
    client.requestAccessToken({ prompt });
  });
}

async function fetchProfile(accessToken: string): Promise<GoogleUser> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Failed to fetch Google profile (${res.status}).`);
  const d = (await res.json()) as Partial<GoogleUser>;
  if (!d.sub || !d.email) throw new Error('Incomplete Google profile.');
  return { sub: d.sub, email: d.email, name: d.name ?? d.email, picture: d.picture };
}

export function getCachedGoogleUser(): GoogleUser | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<GoogleUser>;
    return p.sub && p.email ? { sub: p.sub, email: p.email, name: p.name ?? p.email, picture: p.picture } : null;
  } catch { return null; }
}

export function preloadGoogleSignIn(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  void loadGis().catch(() => {});
}

export async function signInWithGoogle(clientId: string): Promise<TokenState> {
  if (!clientId.trim()) throw new Error('Enter your Google OAuth Client ID first.');
  const g = typeof window !== 'undefined'
    ? (window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google
    : undefined;
  // Keep requestAccessToken inside the synchronous tap gesture on mobile browsers when GIS is already loaded.
  if (!g?.accounts?.oauth2) await loadGis();
  const tok = await requestToken(clientId, 'select_account');
  const user = await fetchProfile(tok.accessToken);
  session = { ...tok, user };
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(PROFILE_KEY, JSON.stringify(user)); } catch {}
  setAuthMode('google');
  await saveRememberedProfile({ lastLoginMethod: 'google', googleProfile: session.user }).catch(() => {});
  return session;
}

/**
 * Always verifies the live Google identity via fetchProfile() when minting a new
 * token, preventing silent cross-account mismatches if the browser's Google
 * session changed while the tab was reloaded.
 */
export async function ensureAccessToken(clientId: string): Promise<TokenState> {
  if (session && Date.now() + TOKEN_REFRESH_MARGIN_MS < session.expiresAt) return session;
  await loadGis();
  const tok = await requestToken(clientId, '');
  const user = await fetchProfile(tok.accessToken);
  const cached = getCachedGoogleUser();
  if (cached && cached.sub !== user.sub) {
    session = null;
    throw new Error(
      `Google account changed from ${cached.email} to ${user.email}. Please sign out and sign in with the intended account.`
    );
  }
  session = { ...tok, user };
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(PROFILE_KEY, JSON.stringify(user)); } catch {}
  return session;
}

export function signOutGoogle(): void {
  const tokenToRevoke = session?.accessToken ?? null;
  session = null;
  try {
    const revoke = (window as unknown as {
      google?: { accounts?: { oauth2?: { revoke?: (t: string, cb?: () => void) => void } } };
    }).google?.accounts?.oauth2?.revoke;
    if (tokenToRevoke && typeof revoke === 'function') {
      revoke(tokenToRevoke, () => {});
    }
  } catch {
    // ignore revocation errors when offline
  }
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(PROFILE_KEY); } catch {}
  setAuthMode(null);
}

function readRegistry(): DesktopRecord[] {
  try { const raw = localStorage.getItem(REGISTRY_KEY); return raw ? (JSON.parse(raw) as DesktopRecord[]) : []; } catch { return []; }
}

function writeRegistry(list: DesktopRecord[]): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(REGISTRY_KEY, JSON.stringify(list)); } catch {}
}

export function activeDbName(): string {
  try { return currentSelection().active.name; } catch { return DEFAULT_LIBRARY; }
}

/**
 * Checks whether a local DB can safely be merged into `targetOwnerId`.
 * Prevents cross-account leakage: if another Google account owns `prevDbName`,
 * returns false so User A's records are never copied into User B's desktop.
 */
export function canMergeLocalSource(prevDbName: string, targetOwnerId: string, registry: DesktopRecord[] = readRegistry()): boolean {
  if (!prevDbName) return false;
  const owners = new Set(registry.filter((d) => d.dbName === prevDbName).map((d) => d.ownerId));
  if (owners.size === 0) return true;
  if (owners.has(targetOwnerId)) return true;
  const otherGoogleOwners = [...owners].filter((o) => o !== 'local' && o !== targetOwnerId);
  return otherGoogleOwners.length === 0;
}

async function initEmptyPortableDb(dbName: string, id: string, name: string, now: string): Promise<void> {
  const portable = isPortableName(dbName);
  const fresh = new Dexie(dbName);
  fresh.version(1).stores(portable ? PORTABLE_SCHEMA : CONTENT_SCHEMA);
  await fresh.open();
  try {
    const existingPrefs = await fresh.table('preferences').get('prefs');
    if (!existingPrefs || existingPrefs.id !== 'prefs' || typeof existingPrefs.theme !== 'string' || existingPrefs.migrated !== true) {
      await fresh.table('preferences').put({ ...DEFAULT_WORKSPACE_PREFERENCES });
    }
    if (portable) {
      const existingMeta = await fresh.table('workspaceMeta').get('library-state');
      if (!existingMeta) {
        await fresh.table('workspaceMeta').put({ id: 'library-state', verified: true, createdAt: now, desktopId: id, desktopName: name });
      }
      const existingActivation = await fresh.table('workspaceMeta').get('activation');
      const hasValidTranscript =
        existingActivation?.status === 'verified' &&
        existingActivation?.report?.verified === true &&
        typeof existingActivation?.report?.transcript === 'string' &&
        /^[0-9a-f]{64}$/.test(existingActivation.report.transcript);
      if (!hasValidTranscript) {
        const transcript = await sha256Hex(`study-desktop-init:${dbName}:${id}:${now}`);
        await fresh.table('workspaceMeta').put({
          id: 'activation',
          status: 'verified',
          createdAt: Date.now(),
          desktopId: id,
          desktopName: name,
          report: { verified: true, transcript },
        });
      }
    }
  } finally {
    fresh.close();
  }
}

export function listDesktops(ownerId: string): DesktopRecord[] {
  const all = readRegistry();
  const owned = all.filter((d) => d.ownerId === ownerId);
  if (owned.length) return owned.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const defaultOwnedByOtherGoogle = all.some((d) => d.dbName === DEFAULT_LIBRARY && d.ownerId !== 'local' && d.ownerId !== ownerId);
  const dbName =
    ownerId === 'local' && !defaultOwnedByOtherGoogle && !all.some((d) => d.dbName === DEFAULT_LIBRARY && d.ownerId === 'local')
      ? DEFAULT_LIBRARY
      : `${LIBRARY_PREFIX}${id}`;

  const initial: DesktopRecord = {
    id,
    ownerId,
    name: ownerId === 'local' ? 'Browser Desktop' : 'My Desktop',
    dbName,
    createdAt: now,
    updatedAt: now,
    lastCloudSyncAt: null,
    driveFolderId: null,
  };
  writeRegistry([...all, initial]);
  return [initial];
}

export function getActiveDesktop(ownerId: string): DesktopRecord {
  const owned = listDesktops(ownerId);
  const current = activeDbName();
  return owned.find((d) => d.dbName === current) ?? owned[0];
}

export async function createDesktop(name: string, ownerId: string): Promise<DesktopRecord> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Desktop name cannot be empty.');
  const id = crypto.randomUUID();
  const dbName = `${LIBRARY_PREFIX}${id}`;
  const now = new Date().toISOString();
  await initEmptyPortableDb(dbName, id, trimmed, now);
  const rec: DesktopRecord = { id, ownerId, name: trimmed, dbName, createdAt: now, updatedAt: now, lastCloudSyncAt: null, driveFolderId: null };
  writeRegistry([...readRegistry(), rec]);
  return rec;
}

/**
 * Only initializes a DB when it genuinely does not exist, or when its ONLY
 * defect is missing initial preferences (never blindly overwrites a corrupted
 * database with an empty replacement).
 */
async function ensureDesktopDbReady(desktop: DesktopRecord): Promise<void> {
  const exists = await Dexie.exists(desktop.dbName);
  if (!exists) {
    await initEmptyPortableDb(desktop.dbName, desktop.id, desktop.name, desktop.createdAt);
    return;
  }
  try {
    await inspectExistingLibrary(desktop.dbName);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'Selected library preferences are missing or incompatible.') {
      await initEmptyPortableDb(desktop.dbName, desktop.id, desktop.name, desktop.createdAt);
      await inspectExistingLibrary(desktop.dbName);
      return;
    }
    throw err;
  }
}

export async function activateDesktopBeforeBoot(desktop: DesktopRecord): Promise<void> {
  await ensureDesktopDbReady(desktop);
  if (activeDbName() === desktop.dbName) return;
  const ref = await inspectExistingLibrary(desktop.dbName);
  switchSelection(selectionRaw(), ref);
}

export async function switchDesktop(desktop: DesktopRecord): Promise<void> {
  await ensureDesktopDbReady(desktop);
  await flushAll();
  await openRetainedLibrary(desktop.dbName);
  location.reload();
}

export async function deleteDesktop(desktopId: string, ownerId: string): Promise<void> {
  const owned = listDesktops(ownerId);
  if (owned.length <= 1) throw new Error('You must keep at least one desktop.');
  const target = owned.find((d) => d.id === desktopId);
  if (!target) return;
  if (target.dbName === activeDbName()) throw new Error('Switch to another desktop before deleting this one.');
  if (target.dbName !== DEFAULT_LIBRARY) {
    const ref = await inspectExistingLibrary(target.dbName);
    await deleteRetainedLibrary(ref, selectionRaw());
  }
  writeRegistry(readRegistry().filter((d) => !(d.id === desktopId && d.ownerId === ownerId)));
}

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  refreshToken?: () => Promise<string | null>
): Promise<Response> {
  let lastErr: unknown;
  let currentInit = init;
  let retriedAuth = false;
  for (let attempt = 0; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, currentInit);
      if (res.status === 401) {
        session = null;
        if (refreshToken && !retriedAuth) {
          retriedAuth = true;
          const fresh = await refreshToken().catch(() => null);
          if (fresh) {
            const headers = new Headers(currentInit?.headers ?? {});
            headers.set('Authorization', `Bearer ${fresh}`);
            currentInit = { ...currentInit, headers };
            continue;
          }
        }
        return res;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRY_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_RETRY_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Network request failed.');
}

async function tryRefreshGoogleToken(): Promise<string | null> {
  const cid = getSavedClientId();
  if (!cid || getAuthMode() !== 'google') return null;
  try {
    const refreshed = await ensureAccessToken(cid);
    return refreshed.accessToken;
  } catch {
    void updateWorkspaceSyncMeta(activeDbName(), {
      syncStatus: 'reauth-required',
      lastSyncError: 'Google session expired. Sign in again to resume cloud sync (local changes are preserved).',
    }).catch(() => {});
    return null;
  }
}

async function driveJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithRetry(
    url,
    { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) } },
    tryRefreshGoogleToken,
  );
  if (res.status === 401) {
    void updateWorkspaceSyncMeta(activeDbName(), {
      syncStatus: 'reauth-required',
      lastSyncError: 'Google authentication expired (401). Re-authenticate to sync.',
    }).catch(() => {});
  }
  if (!res.ok) throw new Error(`Google Drive API error (${res.status}).`);
  return (await res.json()) as T;
}

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function ensureRootFolder(token: string): Promise<string> {
  const q = `name = '${esc(ROOT_FOLDER)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const s = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=modifiedTime%20desc&pageSize=10`, token);
  if (s.files?.[0]) return s.files[0].id;
  const c = await driveJson<{ id: string }>(`${DRIVE_API}/files?fields=id`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: ROOT_FOLDER, mimeType: 'application/vnd.google-apps.folder', appProperties: { studyDesktopRoot: 'true' } }),
  });
  return c.id;
}

async function ensureDesktopFolder(token: string, rootId: string, desktop: DesktopRecord): Promise<string> {
  const q = `'${esc(rootId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='studyDesktopId' and value='${esc(desktop.id)}' }`;
  const s = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=modifiedTime%20desc&pageSize=1`, token);
  if (s.files?.[0]) return s.files[0].id;
  // Single-backup rule: if a backup folder already exists in Study Desktop Backups (e.g. from another device),
  // reuse that folder so syncing always updates ONE backup instead of creating duplicates.
  const anyQ = `'${esc(rootId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const existingAny = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(anyQ)}&fields=files(id)&orderBy=modifiedTime%20desc&pageSize=10`, token);
  if (existingAny.files?.[0]) return existingAny.files[0].id;
  const c = await driveJson<{ id: string }>(`${DRIVE_API}/files?fields=id`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `${desktop.name} [${desktop.id.slice(0, 8)}]`, mimeType: 'application/vnd.google-apps.folder', parents: [rootId], appProperties: { studyDesktopId: desktop.id } }),
  });
  return c.id;
}

async function findInFolder(token: string, folderId: string, name: string): Promise<{ id: string } | null> {
  const q = `'${esc(folderId)}' in parents and name = '${esc(name)}' and trashed = false`;
  const s = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`, token);
  return s.files?.[0] ?? null;
}

async function fetchRemoteManifest(token: string, folderId: string): Promise<CloudDesktopManifest | null> {
  const existing = await findInFolder(token, folderId, MANIFEST_FILE);
  if (!existing) return null;
  const res = await fetchWithRetry(
    `${DRIVE_API}/files/${existing.id}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } },
    tryRefreshGoogleToken
  );
  if (!res.ok) return null;
  return (await res.json()) as CloudDesktopManifest;
}

async function uploadBlob(token: string, folderId: string, name: string, mime: string, blob: Blob, existingId: string | null, onPct?: (p: number) => void): Promise<string> {
  if (blob.size === 0) {
    throw new Error(`Refusing to upload empty 0-byte file (${name}) to Google Drive.`);
  }
  const url = existingId ? `${DRIVE_UPLOAD}/files/${existingId}?uploadType=resumable` : `${DRIVE_UPLOAD}/files?uploadType=resumable`;
  const init = await fetchWithRetry(
    url,
    {
      method: existingId ? 'PATCH' : 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) },
      body: JSON.stringify(existingId ? { name } : { name, parents: [folderId] }),
    },
    tryRefreshGoogleToken
  );
  if (init.status === 401) {
    void updateWorkspaceSyncMeta(activeDbName(), {
      syncStatus: 'reauth-required',
      lastSyncError: 'Google authentication expired (401). Re-authenticate to sync.',
    }).catch(() => {});
  }
  if (!init.ok) throw new Error(`Drive upload init failed (${init.status}).`);
  const uploadUrl = init.headers.get('Location');
  if (!uploadUrl) throw new Error('Missing resumable upload URL.');
  let offset = 0;
  let id = existingId ?? '';
  while (offset < blob.size) {
    const end = Math.min(offset + CHUNK_SIZE, blob.size);
    const slice = blob.slice(offset, end);
    const r = await fetchWithRetry(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${blob.size}` }, body: slice });
    if (r.status === 308) { offset = end; onPct?.(Math.round((offset / blob.size) * 100)); continue; }
    if (!r.ok) throw new Error(`Drive chunk upload failed (${r.status}).`);
    id = ((await r.json()) as { id: string }).id;
    offset = blob.size;
    onPct?.(100);
  }
  return id;
}

async function exportActiveDcBlob(signal: AbortSignal): Promise<Blob> {
  await flushAll();
  const frozen = await freezePortableSnapshot();
  try {
    const source = await sourceFromFrozenIdb(frozen.connection, frozen.check);
    signal.throwIfAborted();
    const codecSession = await createBackupCodec(signal);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let totalBytes = 0;
    try {
      await exportSdesk(
        source,
        {
          write(chunk: Uint8Array) {
            frozen.check();
            signal.throwIfAborted();
            totalBytes += chunk.byteLength;
            if (totalBytes > MAX_DRIVE_MEMORY_EXPORT_BYTES) {
              throw new Error(
                'Desktop backup exceeds the 128 MiB browser memory limit for Drive sync. Use local .dc Export in Settings → Backup & Restore instead.'
              );
            }
            const copy = new Uint8Array(new ArrayBuffer(chunk.byteLength));
            copy.set(chunk);
            parts.push(copy);
          },
        },
        { codec: codecSession.codec, signal }
      );
    } finally {
      codecSession.close();
    }
    return new Blob(parts, { type: 'application/octet-stream' });
  } finally {
    frozen.release();
  }
}

async function saveDesktopToCloudInternal(
  desktop: DesktopRecord,
  token: string,
  onProgress?: (p: SyncProgress) => void,
  options?: { forceOverwrite?: boolean }
): Promise<CloudDesktopManifest> {
  if (getAuthMode() === 'guest') {
    throw new Error('Cloud sync is disabled in Guest Mode. Exit Guest Mode to save your workspace to Google Drive.');
  }
  activeUploadCount += 1;
  try {
    const ac = new AbortController();
    onProgress?.({ stage: 'preparing', percent: 10, message: 'Checking Google Drive status...' });
    const rootId = await ensureRootFolder(token);
    const folderId = await ensureDesktopFolder(token, rootId, desktop);

    if (!options?.forceOverwrite) {
      const remoteManifest = await fetchRemoteManifest(token, folderId);
      if (remoteManifest && (!desktop.lastCloudSyncAt || remoteManifest.updatedAt > desktop.lastCloudSyncAt)) {
        throw new Error(
          `Newer backup found on Google Drive from ${remoteManifest.deviceLabel} (${new Date(remoteManifest.updatedAt).toLocaleString()}). Run OS Update / Check Drive first so newer changes are merged instead of overwritten.`
        );
      }
    }

    onProgress?.({ stage: 'exporting', percent: 25, message: 'Exporting desktop backup (.dc)...' });
    void updateWorkspaceSyncMeta(activeDbName(), { syncStatus: 'syncing', lastSyncError: null }).catch(() => {});
    const blob = await exportActiveDcBlob(ac.signal);
    const backupSha256 = await sha256BytesHex(await blob.arrayBuffer());
    let htmlBlob: Blob | null = null;
    try {
      const { buildWorkspaceHtmlBlob } = await import('../shared/workspace-html-export');
      const built = await buildWorkspaceHtmlBlob({ signal: ac.signal });
      htmlBlob = built.blob;
    } catch {
      // If workspace is empty or has no exportable study items yet, skip HTML upload without blocking .dc backup
      htmlBlob = null;
    }

    // Single-backup rule: always update the ONE backup-latest.dc file in place (never leave duplicate staging backups)
    const existingBackup = await findInFolder(token, folderId, BACKUP_FILE);
    const uploadedBackupId = await uploadBlob(token, folderId, BACKUP_FILE, 'application/octet-stream', blob, existingBackup?.id ?? null, (pct) =>
      onProgress?.({ stage: 'uploading', percent: 30 + Math.round(pct * 0.5), message: `Updating .dc backup (${pct}%)...` })
    );

    let htmlUploaded = false;
    if (htmlBlob && htmlBlob.size > 0) {
      onProgress?.({ stage: 'uploading', percent: 85, message: 'Updating study content HTML on Drive...' });
      const existingHtml = await findInFolder(token, folderId, HTML_SNAPSHOT_FILE);
      await uploadBlob(token, folderId, HTML_SNAPSHOT_FILE, 'text/html', htmlBlob, existingHtml?.id ?? null);
      htmlUploaded = true;
    }

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const deviceLabel = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Mac/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows' : 'Browser';
    const manifest: CloudDesktopManifest = {
      desktopId: desktop.id,
      desktopName: desktop.name,
      updatedAt: new Date().toISOString(),
      deviceLabel,
      byteSize: blob.size,
      backupFileId: uploadedBackupId,
      htmlSnapshotFile: htmlUploaded ? HTML_SNAPSHOT_FILE : undefined,
      backupSha256,
    };
    const existingManifest = await findInFolder(token, folderId, MANIFEST_FILE);
    await uploadBlob(token, folderId, MANIFEST_FILE, 'application/json', new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), existingManifest?.id ?? null);

    // Best-effort hygiene: trash any leftover staging or duplicate backup-latest.dc files inside this folder
    try {
      const dupQ = `'${esc(folderId)}' in parents and trashed = false and (name contains 'backup-staging-' or name = '${esc(BACKUP_FILE)}')`;
      const dupRes = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(dupQ)}&fields=files(id)&pageSize=50`, token);
      for (const f of dupRes.files ?? []) {
        if (f.id && f.id !== uploadedBackupId) {
          await driveJson(`${DRIVE_API}/files/${f.id}?fields=id`, token, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trashed: true }),
          });
        }
      }
    } catch {
      // Non-fatal cleanup; primary backup-latest.dc and manifest.json are already updated in place
    }

    writeRegistry(readRegistry().map((d) => (d.id === desktop.id && d.ownerId === desktop.ownerId ? { ...d, lastCloudSyncAt: manifest.updatedAt, driveFolderId: folderId, updatedAt: manifest.updatedAt } : d)));
    await cleanupSupersededRetainedAfterCloudSave(desktop.ownerId, activeDbName(), desktop.id);
    const nowMs = Date.now();
    await updateWorkspaceSyncMeta(activeDbName(), {
      lastSuccessfulSyncAt: nowMs,
      lastKnownDriveRevision: uploadedBackupId,
      lastKnownLocalRevision: nowMs,
      pendingChanges: 0,
      pendingQueue: [],
      syncStatus: 'synced',
      retryCount: 0,
      lastSyncError: null,
      lastBackupSha256: backupSha256,
    }).catch(() => {});
    onProgress?.({
      stage: 'done',
      percent: 100,
      message: htmlUploaded
        ? 'Saved (.dc + HTML) to Google Drive.'
        : 'Saved (.dc) to Google Drive (HTML export skipped).',
    });
    return manifest;
  } finally {
    activeUploadCount = Math.max(0, activeUploadCount - 1);
  }
}


const PENDING_DRIVE_UPDATE_KEY = 'study-desktop-pending-drive-update-v1';

export function hasPendingDriveUpdatePrompt(): boolean {
  try { return sessionStorage.getItem(PENDING_DRIVE_UPDATE_KEY) === '1'; } catch { return false; }
}

export function clearPendingDriveUpdatePrompt(): void {
  try { sessionStorage.removeItem(PENDING_DRIVE_UPDATE_KEY); } catch {}
}

/** Silently removes empty (0-item) inactive retained workspaces so empty ghosts never pile up. */
export async function cleanupEmptyRetainedWorkspaces(activeDb: string = activeDbName()): Promise<string[]> {
  const removed: string[] = [];
  try {
    const refs = await discoverRetainedLibraries();
    const expected = selectionRaw();
    for (const ref of refs) {
      if (!ref.name || ref.name === activeDb) continue;
      try {
        const desc = await describeLibrary(ref);
        if (desc.entries === 0) {
          await deleteRetainedLibrary(ref, expected);
          removed.push(ref.name);
        }
      } catch {
        // Safely skip if locked or unreadable
      }
    }
    if (removed.length > 0) {
      const removedSet = new Set(removed);
      writeRegistry(readRegistry().filter((d) => d.dbName === activeDb || !removedSet.has(d.dbName)));
    }
  } catch {
    // Non-fatal background hygiene
  }
  return removed;
}

async function cleanupSupersededSourceDb(prevDbName: string, newDb: string): Promise<void> {
  if (!prevDbName || prevDbName === newDb) return;
  try {
    const refs = await discoverRetainedLibraries();
    const ref = refs.find((r) => r.name === prevDbName);
    if (ref) {
      await deleteRetainedLibrary(ref, selectionRaw());
      writeRegistry(readRegistry().filter((d) => d.dbName === newDb || d.dbName !== prevDbName));
    }
  } catch {
    // Non-fatal: if blocked by another tab, keep safely
  }
}

function emitIslandSyncProgress(p: SyncProgress) {
  if (p.stage === 'done') {
    notifySavedSuccess('Saved Successfully', p.message);
    return;
  }
  const kind =
    p.stage === 'uploading' ? 'uploading' :
    p.stage === 'downloading' ? 'downloading' :
    p.stage === 'importing' && /merg/i.test(p.message) ? 'merging' :
    'syncing';
  const title =
    kind === 'uploading' ? 'Uploading...' :
    kind === 'downloading' ? 'Downloading...' :
    kind === 'merging' ? 'Merging Data...' :
    'Syncing Drive...';
  publishCloudSyncStatus({
    kind,
    title,
    detail: p.message,
    percent: Number.isFinite(p.percent) ? Math.max(0, Math.min(100, Math.round(p.percent))) : null,
  });
}

export async function saveDesktopToCloud(
  desktop: DesktopRecord,
  token: string,
  onProgress?: (p: SyncProgress) => void,
  options?: { forceOverwrite?: boolean }
): Promise<CloudDesktopManifest> {
  const wrapped = (p: SyncProgress) => { emitIslandSyncProgress(p); onProgress?.(p); };
  return runWithSyncMutex(async () => {
    try {
      const manifest = await saveDesktopToCloudInternal(desktop, token, wrapped, options);
      setDriveSyncPending(false);
      clearPendingDriveUpdatePrompt();
      void cleanupEmptyRetainedWorkspaces(activeDbName());
      return manifest;
    } catch (err) {
      publishCloudSyncStatus({
        kind: 'sync-failed',
        title: 'Sync Failed',
        detail: err instanceof Error ? err.message : 'Google Drive sync failed.',
        percent: null,
        onRetry: () => { void saveDesktopToCloud(desktop, token, onProgress, options).catch(() => {}); },
      });
      throw err;
    }
  });
}

export async function listCloudDesktops(token: string): Promise<CloudDesktopEntry[]> {
  const rootId = await ensureRootFolder(token);
  const q = `'${esc(rootId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const res = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=100`, token);
  const out: CloudDesktopEntry[] = [];
  for (const f of res.files ?? []) {
    const [m, b] = await Promise.all([findInFolder(token, f.id, MANIFEST_FILE), findInFolder(token, f.id, BACKUP_FILE)]);
    if (!m) continue;
    const mr = await fetchWithRetry(
      `${DRIVE_API}/files/${m.id}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } },
      tryRefreshGoogleToken
    );
    if (!mr.ok) continue;
    const manifest = (await mr.json()) as CloudDesktopManifest;
    const backupFileId = manifest.backupFileId || b?.id;
    if (!backupFileId) continue;
    out.push({ folderId: f.id, backupFileId, manifest });
  }
  const sorted = out.sort((a, b) => b.manifest.updatedAt.localeCompare(a.manifest.updatedAt));
  // Single-backup rule: always expose only the one latest backup across the entire app
  return sorted.length > 0 ? [sorted[0]] : [];
}

function withBrowserSuffix(name: string, existingKeys: Set<string>, parentKey: string): string {
  const base = name.endsWith(' (Browser)') ? name : `${name} (Browser)`;
  if (!existingKeys.has(`${parentKey}::${base.toLowerCase()}`)) return base;
  let i = 2;
  while (existingKeys.has(`${parentKey}::${`${base} ${i}`.toLowerCase()}`)) i++;
  return `${base} ${i}`;
}

/**
 * Pure, deterministic, non-destructive merge planner for Browser + Drive/DC data.
 * Never silently overwrites newer local edits, prevents duplicate "(Browser) (Browser)"
 * suffixes, and drops only dangling FK rows whose parent card/entry does not exist.
 */
export function planNonDestructiveMerge(
  localTables: Record<string, Array<Record<string, unknown>>>,
  remoteTables: Record<string, Array<Record<string, unknown>>>,
  makeId: () => string = () => crypto.randomUUID()
): { toPut: Record<string, Array<Record<string, unknown>>>; summary: MergeSummary } {
  const toPut: Record<string, Array<Record<string, unknown>>> = {
    entries: [],
    assets: [],
    progress: [],
    history: [],
    positions: [],
  };
  const summary: MergeSummary = {
    insertedEntries: 0,
    conflictCopies: 0,
    insertedAssets: 0,
    insertedProgress: 0,
    insertedHistory: 0,
    skippedDangling: 0,
  };

  const entryFingerprint = (row: Record<string, unknown>): string => {
    const type = String(row.type ?? '');
    const parent = String(row.parentId ?? '');
    const name = String(row.name ?? '').trim().toLowerCase();
    const created = String(row.created ?? '');
    const updated = String(row.updated ?? '');
    const body = String(row.html ?? '') + '|' + String(row.answer ?? '') + '|' + String(row.trick ?? '') + '|' + String(row.source ?? '');
    return `${type}::${parent}::${name}::${created}::${updated}::${body}`;
  };

  const remoteEntries = remoteTables.entries ?? [];
  const remoteEntryById = new Map<string, Record<string, unknown>>();
  const remoteFingerprints = new Set<string>();
  const existingKeys = new Set<string>();
  const finalEntryIds = new Set<string>();
  const finalCardIds = new Set<string>();

  for (const row of remoteEntries) {
    const id = String(row.id ?? '');
    if (!id) continue;
    remoteEntryById.set(id, row);
    remoteFingerprints.add(entryFingerprint(row));
    finalEntryIds.add(id);
    if (row.type === 'card') finalCardIds.add(id);
    const parentKey = String(row.parentId ?? '');
    const nameKey = String(row.name ?? '').toLowerCase();
    if (nameKey) existingKeys.add(`${parentKey}::${nameKey}`);
  }

  for (const item of localTables.entries ?? []) {
    const id = String(item.id ?? '');
    if (!id) continue;
    const parentKey = String(item.parentId ?? '');
    const name = typeof item.name === 'string' ? item.name : '';
    const existingRemote = remoteEntryById.get(id);

    if (existingRemote) {
      const localUpdated = Number(item.updated ?? 0);
      const remoteUpdated = Number(existingRemote.updated ?? 0);
      const contentDiffers =
        item.html !== existingRemote.html ||
        item.answer !== existingRemote.answer ||
        item.name !== existingRemote.name ||
        item.trick !== existingRemote.trick;
      if (localUpdated > remoteUpdated && contentDiffers) {
        const conflictId = makeId();
        const conflictName = name ? withBrowserSuffix(name, existingKeys, parentKey) : 'Untitled (Browser)';
        existingKeys.add(`${parentKey}::${conflictName.toLowerCase()}`);
        toPut.entries.push({ ...item, id: conflictId, name: conflictName });
        finalEntryIds.add(conflictId);
        if (item.type === 'card') finalCardIds.add(conflictId);
        summary.conflictCopies += 1;
      }
      continue;
    }

    const fp = entryFingerprint(item);
    if (remoteFingerprints.has(fp)) {
      continue;
    }
    remoteFingerprints.add(fp);

    const key = `${parentKey}::${name.toLowerCase()}`;
    const finalName = name && existingKeys.has(key) ? withBrowserSuffix(name, existingKeys, parentKey) : name;
    if (finalName) existingKeys.add(`${parentKey}::${finalName.toLowerCase()}`);
    toPut.entries.push(finalName !== name ? { ...item, name: finalName } : item);
    finalEntryIds.add(id);
    if (item.type === 'card') finalCardIds.add(id);
    summary.insertedEntries += 1;
  }

  const remoteAssetIds = new Set((remoteTables.assets ?? []).map((x) => String(x.id ?? '')));
  for (const item of localTables.assets ?? []) {
    const id = String(item.id ?? '');
    if (!id || remoteAssetIds.has(id)) continue;
    toPut.assets.push(item);
    remoteAssetIds.add(id);
    summary.insertedAssets += 1;
  }

  const remoteProgressById = new Map((remoteTables.progress ?? []).map((x) => [String(x.id ?? ''), x]));
  for (const item of localTables.progress ?? []) {
    const id = String(item.id ?? '');
    if (!id || !finalCardIds.has(id)) {
      summary.skippedDangling += 1;
      continue;
    }
    const existing = remoteProgressById.get(id);
    if (!existing || Number(item.due ?? 0) > Number(existing.due ?? 0)) {
      toPut.progress.push(item);
      summary.insertedProgress += 1;
    }
  }

  const remoteHistoryIds = new Set((remoteTables.history ?? []).map((x) => String(x.id ?? '')));
  for (const item of localTables.history ?? []) {
    const id = String(item.id ?? '');
    const cardId = String(item.card ?? '');
    if (!id || remoteHistoryIds.has(id)) continue;
    if (!finalCardIds.has(cardId)) {
      summary.skippedDangling += 1;
      continue;
    }
    toPut.history.push(item);
    remoteHistoryIds.add(id);
    summary.insertedHistory += 1;
  }

  const remotePosIds = new Set((remoteTables.positions ?? []).map((x) => String(x.id ?? '')));
  for (const item of localTables.positions ?? []) {
    const id = String(item.id ?? '');
    if (!id || remotePosIds.has(id)) continue;
    if (id !== 'desktop' && !finalEntryIds.has(id)) {
      summary.skippedDangling += 1;
      continue;
    }
    toPut.positions.push(item);
    remotePosIds.add(id);
  }

  return { toPut, summary };
}

async function readLocalSnapshotTables(dbName: string): Promise<Record<string, Array<Record<string, unknown>>>> {
  const out: Record<string, Array<Record<string, unknown>>> = {};
  if (!dbName || !(await Dexie.exists(dbName))) return out;
  const src = new Dexie(dbName);
  src.version(1).stores(isPortableName(dbName) ? PORTABLE_SCHEMA : CONTENT_SCHEMA);
  await src.open();
  try {
    for (const tName of Object.keys(CONTENT_SCHEMA).filter((t) => t !== 'preferences')) {
      if (src.tables.some((t) => t.name === tName)) {
        const rows = (await src.table(tName).toArray()) as Array<Record<string, unknown>>;
        if (rows.length > 0) out[tName] = rows;
      }
    }
  } finally {
    src.close();
  }
  return out;
}

async function ensureActiveDbPreferencesForImport(): Promise<void> {
  const currentName = activeDbName();
  const portable = isPortableName(currentName);
  const activeDb = new Dexie(currentName);
  activeDb.version(1).stores(portable ? PORTABLE_SCHEMA : CONTENT_SCHEMA);
  await activeDb.open();
  try {
    const prefs = await activeDb.table('preferences').get('prefs');
    if (!prefs || prefs.id !== 'prefs' || typeof prefs.theme !== 'string' || prefs.migrated !== true) {
      await activeDb.table('preferences').put({ ...DEFAULT_WORKSPACE_PREFERENCES });
    }
  } finally {
    activeDb.close();
  }
}

async function applyTransactionalMerge(targetDbName: string, savedLocal: Record<string, Array<Record<string, unknown>>>): Promise<MergeSummary | null> {
  if (Object.keys(savedLocal).length === 0 || !targetDbName) return null;
  const targetDb = new Dexie(targetDbName);
  targetDb.version(1).stores(isPortableName(targetDbName) ? PORTABLE_SCHEMA : CONTENT_SCHEMA);
  await targetDb.open();
  try {
    const tableNames = ['entries', 'assets', 'progress', 'history', 'positions'].filter((t) =>
      targetDb.tables.some((tbl) => tbl.name === t)
    );
    const txTables = tableNames.map((n) => targetDb.table(n));
    return await targetDb.transaction('rw', txTables, async () => {
      const remoteTables: Record<string, Array<Record<string, unknown>>> = {};
      for (const tName of tableNames) {
        remoteTables[tName] = (await targetDb.table(tName).toArray()) as Array<Record<string, unknown>>;
      }
      const { toPut, summary } = planNonDestructiveMerge(savedLocal, remoteTables);
      for (const tName of tableNames) {
        const rows = toPut[tName];
        if (rows && rows.length > 0) {
          await targetDb.table(tName).bulkPut(rows);
        }
      }
      return summary;
    });
  } finally {
    targetDb.close();
  }
}

async function pullDesktopFromCloudInternal(
  entry: CloudDesktopEntry,
  ownerId: string,
  token: string,
  onProgress?: (p: SyncProgress) => void,
  options?: { alwaysUploadMerged?: boolean }
): Promise<CloudDesktopManifest> {
  if (getAuthMode() === 'guest') {
    throw new Error('Cloud sync is disabled in Guest Mode. Exit Guest Mode to sync from Google Drive.');
  }
  const ac = new AbortController();
  onProgress?.({ stage: 'downloading', percent: 25, message: 'Downloading backup from Google Drive...' });
  const r = await fetchWithRetry(
    `${DRIVE_API}/files/${entry.backupFileId}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } },
    tryRefreshGoogleToken
  );
  if (r.status === 401) {
    void updateWorkspaceSyncMeta(activeDbName(), {
      syncStatus: 'reauth-required',
      lastSyncError: 'Google authentication expired (401). Re-authenticate to sync.',
    }).catch(() => {});
  }
  if (!r.ok) throw new Error(`Download failed (${r.status}).`);
  const blob = await r.blob();
  if (entry.manifest.backupSha256) {
    const actualSha256 = await sha256BytesHex(await blob.arrayBuffer());
    if (actualSha256 !== entry.manifest.backupSha256) {
      throw new Error('Downloaded Google Drive backup failed SHA-256 integrity check. Local data was preserved.');
    }
  }
  onProgress?.({ stage: 'importing', percent: 65, message: 'Verifying and activating desktop...' });

  const prevDbName = activeDbName();
  const canMergePrev = canMergeLocalSource(prevDbName, ownerId);
  const savedLocal = canMergePrev
    ? await readLocalSnapshotTables(prevDbName)
    : {};

  await lockWorkspace();
  await ensureActiveDbPreferencesForImport();
  syncSelectionForRestore();

  const candidate = await preparePortableImport(blob, ac.signal, () => {});
  await confirmPortableReplace(candidate, ac.signal);

  const newDb = activeDbName();
  let mergedNewItems = 0;
  if (Object.keys(savedLocal).length > 0) {
    onProgress?.({ stage: 'importing', percent: 85, message: 'Merging local browser changes safely...' });
    const mergeResult = await applyTransactionalMerge(newDb, savedLocal);
    if (mergeResult) {
      mergedNewItems =
        mergeResult.insertedEntries +
        mergeResult.conflictCopies +
        mergeResult.insertedAssets +
        mergeResult.insertedProgress +
        mergeResult.insertedHistory;
    }
    if (prevDbName && prevDbName !== newDb) {
      recordMergedWorkspaces([prevDbName], newDb, ownerId, entry.manifest.desktopId);
    }
  }
  if (prevDbName && prevDbName !== newDb) {
    await cleanupSupersededSourceDb(prevDbName, newDb);
  }
  await cleanupEmptyRetainedWorkspaces(newDb);

  const all = readRegistry();
  const now = entry.manifest.updatedAt;
  const updatedRecord: DesktopRecord = {
    id: entry.manifest.desktopId,
    ownerId,
    name: entry.manifest.desktopName,
    dbName: newDb,
    createdAt: now,
    updatedAt: now,
    lastCloudSyncAt: now,
    driveFolderId: entry.folderId,
  };
  const others = all.filter(
    (d) => !(d.ownerId === ownerId && (d.id === entry.manifest.desktopId || d.dbName === newDb))
  );
  writeRegistry([...others, updatedRecord]);

  let finalManifest: CloudDesktopManifest = entry.manifest;
  if (mergedNewItems > 0 || options?.alwaysUploadMerged) {
    onProgress?.({ stage: 'uploading', percent: 92, message: 'Uploading merged workspace to Google Drive...' });
    try {
      finalManifest = await saveDesktopToCloudInternal(updatedRecord, token, onProgress);
      clearPendingDriveUpdatePrompt();
    } catch (uploadErr) {
      if (options?.alwaysUploadMerged) throw uploadErr;
      try { sessionStorage.setItem(PENDING_DRIVE_UPDATE_KEY, '1'); } catch {}
      pushIslandNotification({
        id: 'drive-merge-update',
        kind: 'update',
        title: 'Merged Browser + Google Drive',
        body: 'Local browser data was merged. Tap Update to Drive to finish uploading.',
        actionLabel: 'Update to Drive',
        onAction: () => { window.dispatchEvent(new CustomEvent('study-trigger-drive-sync')); },
      });
    }
  }
  onProgress?.({ stage: 'done', percent: 100, message: 'Desktop synced from Google Drive.' });
  return finalManifest;
}

export async function pullDesktopFromCloud(entry: CloudDesktopEntry, ownerId: string, token: string, onProgress?: (p: SyncProgress) => void): Promise<void> {
  const wrapped = (p: SyncProgress) => { emitIslandSyncProgress(p); onProgress?.(p); };
  return runWithSyncMutex(async () => {
    try {
      await pullDesktopFromCloudInternal(entry, ownerId, token, wrapped);
    } catch (err) {
      publishCloudSyncStatus({
        kind: 'sync-failed',
        title: 'Sync Failed',
        detail: err instanceof Error ? err.message : 'Could not download from Google Drive.',
        percent: null,
        onRetry: () => { void pullDesktopFromCloud(entry, ownerId, token, onProgress).catch(() => {}); },
      });
      throw err;
    }
  });
}

export async function restoreFromLocalDcFile(file: File, onProgress?: (p: SyncProgress) => void): Promise<void> {
  const ac = new AbortController();
  onProgress?.({ stage: 'importing', percent: 35, message: 'Verifying and restoring .dc backup...' });
  const prevDbName = activeDbName();
  const savedLocal = await readLocalSnapshotTables(prevDbName);
  await lockWorkspace();
  await ensureActiveDbPreferencesForImport();
  syncSelectionForRestore();
  const candidate = await preparePortableImport(file, ac.signal, () => {});
  await confirmPortableReplace(candidate, ac.signal);
  const newDb = activeDbName();
  if (Object.keys(savedLocal).length > 0) {
    onProgress?.({ stage: 'importing', percent: 80, message: 'Merging .dc backup with existing browser data...' });
    await applyTransactionalMerge(newDb, savedLocal);
  }
  if (prevDbName && prevDbName !== newDb) {
    await cleanupSupersededSourceDb(prevDbName, newDb);
  }
  await cleanupEmptyRetainedWorkspaces(newDb);

  // Scenario D: When Google is authenticated, reconcile merged local workspace with Google Drive
  // and upload the verified merged backup (or queue cleanly if offline / re-auth needed).
  if (getAuthMode() === 'google') {
    const cid = getSavedClientId();
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      await updateWorkspaceSyncMeta(newDb, {
        syncStatus: 'offline',
        pendingChanges: 1,
        lastSyncError: 'Offline after .dc restore. Merged backup queued for automatic Google Drive sync.',
      }).catch(() => {});
      notifySavedSuccess('Saved Locally (Offline)', 'Merged .dc backup locally; will sync to Google Drive when online.');
      onProgress?.({ stage: 'done', percent: 100, message: 'Merged .dc locally; queued for Drive sync.' });
      return;
    }
    if (cid) {
      try {
        onProgress?.({ stage: 'uploading', percent: 90, message: 'Reconciling merged .dc workspace with Google Drive...' });
        await checkAndSyncWithDrive(cid, onProgress, true);
        notifySavedSuccess('Saved & Synced', 'Merged .dc backup and synced verified workspace to Google Drive.');
        onProgress?.({ stage: 'done', percent: 100, message: 'Merged .dc backup and synced to Google Drive.' });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Drive sync deferred after .dc restore.';
        await updateWorkspaceSyncMeta(newDb, {
          syncStatus: /401|auth|token|sign in/i.test(msg) ? 'reauth-required' : 'pending',
          pendingChanges: 1,
          lastSyncError: msg,
        }).catch(() => {});
      }
    }
  }

  notifySavedSuccess('Saved Successfully', 'Merged .dc backup with browser data.');
  onProgress?.({ stage: 'done', percent: 100, message: 'Desktop restored from .dc file.' });
}

export async function saveCurrentDesktopToDrive(
  clientId: string,
  onProgress?: (p: SyncProgress) => void
): Promise<{ user: GoogleUser; manifest: CloudDesktopManifest; mergedFromCloud?: boolean }> {
  const mode = getAuthMode();
  if (mode === 'guest') {
    throw new Error('Cloud sync is disabled in Guest Mode. Exit Guest Mode to save your workspace to Google Drive.');
  }
  const currentOwner = mode === 'google' ? (getCachedGoogleUser()?.sub ?? 'local') : 'local';
  const active = getActiveDesktop(currentOwner);
  const tok = mode === 'google' ? await ensureAccessToken(clientId) : await signInWithGoogle(clientId);

  const all = readRegistry();
  const currentDb = activeDbName();
  const ownedByOtherGoogle = all.some(
    (d) => (d.dbName === currentDb || d.dbName === active.dbName) && d.ownerId !== 'local' && d.ownerId !== tok.user.sub
  );
  if (ownedByOtherGoogle) {
    throw new Error('This local desktop is linked to a different Google account. Please switch accounts before saving.');
  }

  const targetDesktop: DesktopRecord = { ...active, ownerId: tok.user.sub };
  if (!all.some((d) => d.id === targetDesktop.id && d.ownerId === tok.user.sub)) {
    writeRegistry([...all, targetDesktop]);
  }
  const wrapped = (p: SyncProgress) => { emitIslandSyncProgress(p); onProgress?.(p); };
  const cloudList = await listCloudDesktops(tok.accessToken);
  const remoteMatch = cloudList.find((c) => c.manifest.desktopId === targetDesktop.id) ?? cloudList[0];
  if (remoteMatch && (!targetDesktop.lastCloudSyncAt || remoteMatch.manifest.updatedAt > targetDesktop.lastCloudSyncAt)) {
    const mergedManifest = await runWithSyncMutex(async () => {
      wrapped({ stage: 'downloading', percent: 15, message: 'Merging browser data with Google Drive backup...' });
      return pullDesktopFromCloudInternal(remoteMatch, tok.user.sub, tok.accessToken, wrapped, { alwaysUploadMerged: true });
    });
    setDriveSyncPending(false);
    notifySavedSuccess('Merged & Synced', 'Merged Browser + Google Drive data and uploaded to Drive.');
    return { user: tok.user, manifest: mergedManifest, mergedFromCloud: true };
  }

  const manifest = await saveDesktopToCloud(targetDesktop, tok.accessToken, onProgress);
  return { user: tok.user, manifest, mergedFromCloud: false };
}

export async function checkAndSyncWithDrive(
  clientId: string,
  onProgress?: (p: SyncProgress) => void,
  hasLocalUnsavedChanges = false
): Promise<CheckSyncResult> {
  if (getAuthMode() === 'guest') {
    throw new Error('Cloud sync is disabled in Guest Mode. Exit Guest Mode to sync with Google Drive.');
  }
  return runWithSyncMutex(async () => {
    const tok = await ensureAccessToken(clientId);
    const active = getActiveDesktop(tok.user.sub);
    const cloudList = await listCloudDesktops(tok.accessToken);
    const match = cloudList.find((c) => c.manifest.desktopId === active.id) ?? cloudList[0];
    if (match && (!active.lastCloudSyncAt || match.manifest.updatedAt > active.lastCloudSyncAt)) {
      await pullDesktopFromCloudInternal(match, tok.user.sub, tok.accessToken, onProgress);
      setDriveSyncPending(false);
      return { status: 'pulled', updatedAt: match.manifest.updatedAt, deviceLabel: match.manifest.deviceLabel };
    }
    if (match && active.lastCloudSyncAt && match.manifest.updatedAt <= active.lastCloudSyncAt && !hasLocalUnsavedChanges) {
      setDriveSyncPending(false);
      return { status: 'up-to-date', lastSavedAt: active.lastCloudSyncAt };
    }
    const manifest = await saveDesktopToCloudInternal(active, tok.accessToken, onProgress);
    setDriveSyncPending(false);
    return { status: 'uploaded', updatedAt: manifest.updatedAt };
  });
}

export async function silentBackgroundSave(clientId: string, options?: { force?: boolean }): Promise<string | null> {
  if (getAuthMode() !== 'google' || !hasActiveGoogleToken() || isCloudSyncInFlight()) return null;
  const user = getCachedGoogleUser();
  if (!user || !clientId.trim()) return null;
  if (!options?.force && !readDriveSyncPending()) return null;
  try {
    const desktop = getActiveDesktop(user.sub);
    const tok = await ensureAccessToken(clientId);
    const m = await saveDesktopToCloud(desktop, tok.accessToken);
    return m.updatedAt;
  } catch {
    return null;
  }
}

export async function logoutAndLock(clientId: string, onProgress?: (p: SyncProgress) => void): Promise<void> {
  const mode = getAuthMode();
  const user = getCachedGoogleUser();
  if (mode === 'google' && user && clientId.trim()) {
    const desktop = getActiveDesktop(user.sub);
    const tok = await ensureAccessToken(clientId);
    await saveDesktopToCloud(desktop, tok.accessToken, onProgress);
  } else {
    await flushAll();
  }
  signOutGoogle();
}

/**
 * Non-destructively merges one or more verified saved workspaces into the
 * currently active workspace inside Dexie rw transactions. Never overwrites
 * existing data or deletes source workspaces.
 */
export async function mergeSavedWorkspacesIntoActive(
  sourceDbNames: string[],
  onProgress?: (message: string) => void
): Promise<MergeSummary> {
  await flushAll();
  const targetDb = activeDbName();
  const uniqueSources = Array.from(new Set(sourceDbNames)).filter((name) => name && name !== targetDb);
  const total: MergeSummary = {
    insertedEntries: 0,
    conflictCopies: 0,
    insertedAssets: 0,
    insertedProgress: 0,
    insertedHistory: 0,
    skippedDangling: 0,
  };
  for (let i = 0; i < uniqueSources.length; i++) {
    const srcName = uniqueSources[i];
    const mergeMsg = `Merging saved workspace ${i + 1} of ${uniqueSources.length}...`;
    publishCloudSyncStatus({
      kind: 'merging',
      title: 'Merging Data...',
      detail: mergeMsg,
      percent: Math.round(((i + 1) / Math.max(1, uniqueSources.length)) * 100),
    });
    onProgress?.(mergeMsg);
    await inspectExistingLibrary(srcName);
    const savedLocal = await readLocalSnapshotTables(srcName);
    const part = await applyTransactionalMerge(targetDb, savedLocal);
    if (!part) continue;
    recordMergedWorkspaces([srcName], targetDb);
    total.insertedEntries += part.insertedEntries;
    total.conflictCopies += part.conflictCopies;
    total.insertedAssets += part.insertedAssets;
    total.insertedProgress += part.insertedProgress;
    total.insertedHistory += part.insertedHistory;
    total.skippedDangling += part.skippedDangling;
  }
  return total;
}

export interface MergedWorkspaceRecord {
  dbName: string;
  targetDbName: string;
  ownerId?: string;
  desktopId?: string;
  mergedAt: string;
}

function readMergedWorkspaces(): MergedWorkspaceRecord[] {
  try {
    const raw = localStorage.getItem(MERGED_WORKSPACES_KEY);
    return raw ? (JSON.parse(raw) as MergedWorkspaceRecord[]) : [];
  } catch {
    return [];
  }
}

function writeMergedWorkspaces(list: MergedWorkspaceRecord[]): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MERGED_WORKSPACES_KEY, JSON.stringify(list));
  } catch {}
}

export function recordMergedWorkspaces(
  sourceDbNames: string[],
  targetDbName: string,
  ownerId?: string,
  desktopId?: string
): void {
  const existing = readMergedWorkspaces();
  const now = new Date().toISOString();
  const next = [...existing];
  for (const dbName of sourceDbNames) {
    if (!dbName || dbName === targetDbName) continue;
    const idx = next.findIndex((r) => r.dbName === dbName && r.targetDbName === targetDbName);
    const rec: MergedWorkspaceRecord = { dbName, targetDbName, ownerId, desktopId, mergedAt: now };
    if (idx >= 0) next[idx] = rec;
    else next.push(rec);
  }
  writeMergedWorkspaces(next);
}

/**
 * After a verified Google Drive backup completes, prunes ONLY local workspaces
 * that were explicitly recorded as already merged/superseded into `activeDb`
 * for this owner/desktop. Never deletes unmerged workspaces, the active DB, or
 * another Google account's DB.
 */
export async function cleanupSupersededRetainedAfterCloudSave(
  ownerId: string,
  activeDb: string = activeDbName(),
  desktopId?: string
): Promise<string[]> {
  const removed: string[] = [];
  if (!ownerId || ownerId === 'local') return removed;
  try {
    const mergedRecords = readMergedWorkspaces();
    if (mergedRecords.length === 0) return removed;
    const eligible = new Set(
      mergedRecords
        .filter((r) =>
          r.targetDbName === activeDb &&
          (!r.ownerId || r.ownerId === ownerId) &&
          (!desktopId || !r.desktopId || r.desktopId === desktopId)
        )
        .map((r) => r.dbName)
    );
    if (eligible.size === 0) return removed;

    const refs = await discoverRetainedLibraries();
    const registry = readRegistry();
    for (const ref of refs) {
      if (!ref.name || ref.name === activeDb) continue;
      if (!eligible.has(ref.name)) continue;
      if (!canMergeLocalSource(ref.name, ownerId, registry)) continue;
      try {
        await deleteRetainedLibrary(ref, selectionRaw());
        removed.push(ref.name);
      } catch {
        // Safely skip if blocked by another tab or protected by unresolved recovery drafts
      }
    }
    if (removed.length > 0) {
      const removedSet = new Set(removed);
      writeRegistry(readRegistry().filter((d) => d.dbName === activeDb || !removedSet.has(d.dbName)));
      writeMergedWorkspaces(mergedRecords.filter((r) => !removedSet.has(r.dbName)));
    }
  } catch {
    // Non-fatal post-save cleanup; Drive backup itself already succeeded
  }
  return removed;
}

const GUEST_SESSION_KEY = 'study-desktop-guest-session-v1';
const GUEST_DB_MARKER_KEY = 'study-desktop-guest-db-v1';

export function getGuestSessionInfo(): { dbName: string; previousDbName: string } | null {
  try {
    const raw =
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(GUEST_SESSION_KEY) : null) ??
      (typeof localStorage !== 'undefined' ? localStorage.getItem(GUEST_DB_MARKER_KEY) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { dbName?: string; previousDbName?: string };
    return parsed?.dbName ? { dbName: parsed.dbName, previousDbName: parsed.previousDbName || DEFAULT_LIBRARY } : null;
  } catch {
    return null;
  }
}

async function deleteTemporaryGuestDb(guestDbName: string): Promise<boolean> {
  if (!guestDbName || guestDbName === DEFAULT_LIBRARY || !isPortableName(guestDbName)) return false;
  if (typeof indexedDB === 'undefined') return false;
  if (activeDbName() === guestDbName) return false;
  // Never touch a DB registered to a Google account
  if (readRegistry().some((d) => d.dbName === guestDbName && d.ownerId !== 'local')) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const req = indexedDB.deleteDatabase(guestDbName);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      req.onblocked = () => resolve(false);
    });
  } catch {
    return false;
  }
}

/**
 * Cleans up an orphaned Guest Mode workspace (e.g., if the user closed the tab
 * without clicking Exit Guest Mode), restoring the previous workspace pointer
 * and deleting the temporary guest database.
 */
export async function cleanupOrphanedGuestWorkspace(): Promise<boolean> {
  if (getAuthMode() === 'guest') return false;
  const info = getGuestSessionInfo();
  if (!info) return false;
  try {
    if (activeDbName() === info.dbName) {
      const restoreTarget = info.previousDbName && info.previousDbName !== info.dbName ? info.previousDbName : DEFAULT_LIBRARY;
      const restoreExists = await Dexie.exists(restoreTarget).catch(() => false);
      if (restoreExists) {
        try {
          await openRetainedLibrary(restoreTarget);
        } catch {
          const ref = await inspectExistingLibrary(restoreTarget);
          switchSelection(selectionRaw(), ref);
        }
      } else {
        try {
          if (typeof localStorage !== 'undefined') localStorage.removeItem(SELECTION_KEY);
        } catch { /* ignore */ }
      }
    }
    let deletedOrAbsent = false;
    try {
      const guestRef = await inspectExistingLibrary(info.dbName);
      await deleteRetainedLibrary(guestRef, selectionRaw());
      deletedOrAbsent = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/not found|missing|does not exist|unavailable/i.test(msg)) {
        deletedOrAbsent = true;
      } else {
        // Fallback when selection pointer was cleared or tab hadn't booted store yet
        deletedOrAbsent = await deleteTemporaryGuestDb(info.dbName);
      }
    }
    if (deletedOrAbsent) {
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(GUEST_SESSION_KEY);
        if (typeof localStorage !== 'undefined') localStorage.removeItem(GUEST_DB_MARKER_KEY);
      } catch { /* ignore */ }
    }
    return deletedOrAbsent;
  } catch {
    return false;
  }
}

/**
 * Finds the best existing browser workspace with real user data so "Use in Browser"
 * never switches away from a non-empty browser workspace to an empty database,
 * and never opens a signed-out Google account's DB or an orphaned Guest DB.
 */
export async function resolveBestBrowserWorkspaceDb(): Promise<string> {
  await cleanupOrphanedGuestWorkspace();
  const current = activeDbName();
  const guestDb = getGuestSessionInfo()?.dbName ?? null;
  const registry = readRegistry();
  const isOwnedByGoogle = (dbName: string) => registry.some((d) => d.dbName === dbName && d.ownerId !== 'local');

  // 1. If the currently selected DB is a browser-owned (non-Google, non-Guest) DB with data, keep it!
  if (!isOwnedByGoogle(current) && current !== guestDb) {
    try {
      const curRef = await inspectExistingLibrary(current);
      const curDesc = await describeLibrary(curRef);
      if (curDesc.entries > 0) return current;
    } catch {
      // Active DB may not exist yet or may be empty
    }
  }

  // 2. Otherwise pick the most recently updated non-empty browser workspace
  try {
    const refs = await discoverRetainedLibraries();
    const candidates: Array<{ name: string; entries: number; ts: number }> = [];
    for (const ref of refs) {
      if (isOwnedByGoogle(ref.name) || ref.name === guestDb) continue;
      try {
        const desc = await describeLibrary(ref);
        if (desc.entries > 0) {
          candidates.push({
            name: ref.name,
            entries: desc.entries,
            ts: desc.lastUpdatedAt ?? desc.createdAt ?? 0,
          });
        }
      } catch {
        // skip unreadable candidate
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => (b.ts - a.ts) || (b.entries - a.entries));
      return candidates[0].name;
    }
  } catch {
    // fall back below
  }

  return getActiveDesktop('local').dbName;
}

/**
 * Starts an isolated temporary Guest Mode workspace (like browser Incognito / Guest mode).
 * Never mixes with saved browser data or Google Drive, and is deleted on exit.
 */
export async function startGuestWorkspace(): Promise<string> {
  const previousDbName = activeDbName();
  const guestId = crypto.randomUUID();
  const guestDbName = `${LIBRARY_PREFIX}${guestId}`;
  await initEmptyPortableDb(guestDbName, guestId, 'Guest Workspace', new Date().toISOString());
  const ref = await inspectExistingLibrary(guestDbName);
  switchSelection(selectionRaw(), ref);
  const payload = JSON.stringify({ dbName: guestDbName, previousDbName });
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(GUEST_SESSION_KEY, payload);
    if (typeof localStorage !== 'undefined') localStorage.setItem(GUEST_DB_MARKER_KEY, payload);
  } catch { /* ignore */ }
  setAuthMode('guest');
  return guestDbName;
}

/**
 * Exits Guest Mode, restores the user's previous workspace, and deletes the temporary
 * guest database so zero clutter remains in Saved Workspaces.
 */
export async function exitGuestWorkspace(): Promise<void> {
  const info = getGuestSessionInfo();
  setAuthMode(null);
  if (!info) {
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(GUEST_SESSION_KEY);
      if (typeof localStorage !== 'undefined') localStorage.removeItem(GUEST_DB_MARKER_KEY);
    } catch { /* ignore */ }
    return;
  }
  try {
    await flushAll();
    const restoreTarget = info.previousDbName && info.previousDbName !== info.dbName ? info.previousDbName : DEFAULT_LIBRARY;
    const restoreExists = await Dexie.exists(restoreTarget).catch(() => false);
    if (restoreExists) {
      try {
        await openRetainedLibrary(restoreTarget);
      } catch {
        const ref = await inspectExistingLibrary(restoreTarget);
        switchSelection(selectionRaw(), ref);
      }
    } else {
      try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(SELECTION_KEY);
      } catch { /* ignore */ }
    }
    let deletedOrAbsent = false;
    try {
      const guestRef = await inspectExistingLibrary(info.dbName);
      await deleteRetainedLibrary(guestRef, selectionRaw());
      deletedOrAbsent = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/not found|missing|does not exist|unavailable/i.test(msg)) {
        deletedOrAbsent = true;
      }
    }
    if (deletedOrAbsent) {
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(GUEST_SESSION_KEY);
        if (typeof localStorage !== 'undefined') localStorage.removeItem(GUEST_DB_MARKER_KEY);
      } catch { /* ignore */ }
    }
  } catch {
    // Best-effort cleanup; markers remain so next boot retries guest DB deletion
  }
}

let offlineListenerInstalled = false;

/**
 * Installs browser `online`/`offline` listeners so queued local changes
 * automatically sync to Google Drive as soon as connectivity returns.
 */
export function registerOfflineSyncAutoRetry(clientId: string): () => void {
  if (typeof window === 'undefined' || offlineListenerInstalled) return () => {};
  offlineListenerInstalled = true;

  const onOffline = () => {
    if (getAuthMode() === 'guest') return;
    void updateWorkspaceSyncMeta(activeDbName(), { syncStatus: 'offline' }).catch(() => {});
  };

  const onOnline = () => {
    if (getAuthMode() !== 'google' || !clientId.trim()) return;
    void (async () => {
      const meta = await getWorkspaceSyncMeta(activeDbName()).catch(() => null);
      if (!meta) return;
      if (meta.syncStatus === 'offline' || meta.syncStatus === 'pending' || meta.syncStatus === 'failed' || meta.pendingChanges > 0) {
        try {
          await checkAndSyncWithDrive(clientId, undefined, true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Auto-retry sync failed.';
          await updateWorkspaceSyncMeta(activeDbName(), {
            syncStatus: /401|auth|token/i.test(msg) ? 'reauth-required' : 'failed',
            retryCount: (meta.retryCount ?? 0) + 1,
            lastSyncError: msg,
          }).catch(() => {});
        }
      }
    })();
  };

  window.addEventListener('offline', onOffline);
  window.addEventListener('online', onOnline);
  return () => {
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('online', onOnline);
    offlineListenerInstalled = false;
  };
}

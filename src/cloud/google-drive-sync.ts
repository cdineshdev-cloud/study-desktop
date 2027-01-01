import Dexie from 'dexie';
import { DEFAULT_LIBRARY, LIBRARY_PREFIX, PORTABLE_SCHEMA, currentSelection } from '../storage/library-pointer';
import { clearPortableExportSnapshot, freezePortableSnapshot, openRetainedLibrary } from '../storage/store';
import { flushAll } from '../shared/editor/drafts';
import { confirmPortableReplace, preparePortableImport } from '../backup/portable-backup';
import { exportSdesk } from '../backup/sdesk';
import { sourceFromFrozenIdb } from '../backup/idb-source';
import { createBackupCodec } from '../backup/backup-codec';

export interface GoogleUser {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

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

const GIS_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPES = 'https://www.googleapis.com/auth/drive.file openid email profile';
const PROFILE_KEY = 'study.desktop.cloud-profile.v1';
const REGISTRY_KEY = 'study.desktop.desktops.v1';
const CLIENT_ID_KEY = 'study.desktop.google-client-id.v1';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ROOT_FOLDER = 'Study Desktop Backups';
const BACKUP_FILE = 'backup-latest.dc';
const MANIFEST_FILE = 'manifest.json';
const CHUNK_SIZE = 8 * 1024 * 1024;

interface TokenState { user: GoogleUser; accessToken: string; expiresAt: number; }
let session: TokenState | null = null;
let gisPromise: Promise<void> | null = null;

export function getSavedClientId(fallback = ''): string {
  try { return localStorage.getItem(CLIENT_ID_KEY)?.trim() || fallback.trim(); } catch { return fallback.trim(); }
}

export function saveClientId(clientId: string): void {
  localStorage.setItem(CLIENT_ID_KEY, clientId.trim());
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
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPES,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error || 'Sign-in cancelled.'));
        resolve({ accessToken: r.access_token, expiresAt: Date.now() + Math.max(0, (r.expires_in ?? 3600) - 60) * 1000 });
      },
      error_callback: (e) => reject(new Error(e.message || e.type || 'Google sign-in popup failed.')),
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

export async function signInWithGoogle(clientId: string): Promise<TokenState> {
  if (!clientId.trim()) throw new Error('Enter your Google OAuth Client ID first.');
  await loadGis();
  const tok = await requestToken(clientId, 'select_account');
  const user = await fetchProfile(tok.accessToken);
  session = { ...tok, user };
  localStorage.setItem(PROFILE_KEY, JSON.stringify(user));
  return session;
}

export async function ensureAccessToken(clientId: string): Promise<TokenState> {
  if (session && Date.now() < session.expiresAt) return session;
  await loadGis();
  const tok = await requestToken(clientId, '');
  const user = getCachedGoogleUser() ?? (await fetchProfile(tok.accessToken));
  session = { ...tok, user };
  localStorage.setItem(PROFILE_KEY, JSON.stringify(user));
  return session;
}

export function signOutGoogle(): void {
  session = null;
  localStorage.removeItem(PROFILE_KEY);
}

function readRegistry(): DesktopRecord[] {
  try { const raw = localStorage.getItem(REGISTRY_KEY); return raw ? (JSON.parse(raw) as DesktopRecord[]) : []; } catch { return []; }
}

function writeRegistry(list: DesktopRecord[]): void {
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(list));
}

function activeDbName(): string {
  try { return currentSelection().active.name; } catch { return DEFAULT_LIBRARY; }
}

export function listDesktops(ownerId: string): DesktopRecord[] {
  const all = readRegistry();
  const owned = all.filter((d) => d.ownerId === ownerId);
  if (owned.length) return owned.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const current = activeDbName();
  const now = new Date().toISOString();
  const initial: DesktopRecord = {
    id: crypto.randomUUID(),
    ownerId,
    name: 'Main Desktop',
    dbName: all.some((d) => d.dbName === current) ? `${LIBRARY_PREFIX}${crypto.randomUUID()}` : current,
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
  const fresh = new Dexie(dbName);
  fresh.version(1).stores(PORTABLE_SCHEMA);
  await fresh.open();
  await fresh.table('workspaceMeta').put({ id: 'library-state', verified: true, createdAt: now, desktopId: id, desktopName: trimmed });
  fresh.close();
  const rec: DesktopRecord = { id, ownerId, name: trimmed, dbName, createdAt: now, updatedAt: now, lastCloudSyncAt: null, driveFolderId: null };
  writeRegistry([...readRegistry(), rec]);
  return rec;
}

export async function switchDesktop(desktop: DesktopRecord): Promise<void> {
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
  writeRegistry(readRegistry().filter((d) => !(d.id === desktopId && d.ownerId === ownerId)));
  if (target.dbName !== DEFAULT_LIBRARY) await Dexie.delete(target.dbName);
}

async function driveJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`Google Drive API error (${res.status}).`);
  return (await res.json()) as T;
}

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function ensureRootFolder(token: string): Promise<string> {
  const q = `name = '${esc(ROOT_FOLDER)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const s = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`, token);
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
  const s = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`, token);
  if (s.files?.[0]) return s.files[0].id;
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

async function uploadBlob(token: string, folderId: string, name: string, mime: string, blob: Blob, existingId: string | null, onPct?: (p: number) => void): Promise<string> {
  const url = existingId ? `${DRIVE_UPLOAD}/files/${existingId}?uploadType=resumable` : `${DRIVE_UPLOAD}/files?uploadType=resumable`;
  const init = await fetch(url, {
    method: existingId ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify(existingId ? { name } : { name, parents: [folderId] }),
  });
  if (!init.ok) throw new Error(`Drive upload init failed (${init.status}).`);
  const uploadUrl = init.headers.get('Location');
  if (!uploadUrl) throw new Error('Missing resumable upload URL.');
  let offset = 0;
  let id = existingId ?? '';
  while (offset < blob.size) {
    const end = Math.min(offset + CHUNK_SIZE, blob.size);
    const slice = blob.slice(offset, end);
    const r = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${blob.size}` }, body: slice });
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
  const snapshot = await freezePortableSnapshot();
  const parts: Uint8Array[] = [];
  try {
    const source = sourceFromFrozenIdb(snapshot);
    const codec = await createBackupCodec();
    try {
      const writer = { write: async (chunk: Uint8Array) => { parts.push(new Uint8Array(chunk)); }, close: async () => {}, abort: async () => {} };
      await (exportSdesk as unknown as (s: unknown, w: unknown, o: unknown) => Promise<unknown>)(source, writer, { codec, signal });
    } finally {
      (codec as unknown as { dispose?: () => void }).dispose?.();
    }
  } finally {
    clearPortableExportSnapshot();
  }
  return new Blob(parts, { type: 'application/octet-stream' });
}

export async function saveDesktopToCloud(desktop: DesktopRecord, token: string, onProgress?: (p: SyncProgress) => void): Promise<CloudDesktopManifest> {
  const ac = new AbortController();
  onProgress?.({ stage: 'exporting', percent: 15, message: 'Exporting desktop backup (.dc)...' });
  const blob = await exportActiveDcBlob(ac.signal);
  onProgress?.({ stage: 'preparing', percent: 30, message: 'Preparing Google Drive folder...' });
  const rootId = await ensureRootFolder(token);
  const folderId = await ensureDesktopFolder(token, rootId, desktop);
  const existingBackup = await findInFolder(token, folderId, BACKUP_FILE);
  await uploadBlob(token, folderId, BACKUP_FILE, 'application/octet-stream', blob, existingBackup?.id ?? null, (pct) =>
    onProgress?.({ stage: 'uploading', percent: 30 + Math.round(pct * 0.6), message: `Uploading to Google Drive (${pct}%)...` })
  );
  const ua = navigator.userAgent;
  const deviceLabel = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Mac/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows' : 'Browser';
  const manifest: CloudDesktopManifest = { desktopId: desktop.id, desktopName: desktop.name, updatedAt: new Date().toISOString(), deviceLabel, byteSize: blob.size };
  const existingManifest = await findInFolder(token, folderId, MANIFEST_FILE);
  await uploadBlob(token, folderId, MANIFEST_FILE, 'application/json', new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), existingManifest?.id ?? null);
  writeRegistry(readRegistry().map((d) => (d.id === desktop.id && d.ownerId === desktop.ownerId ? { ...d, lastCloudSyncAt: manifest.updatedAt, driveFolderId: folderId, updatedAt: manifest.updatedAt } : d)));
  onProgress?.({ stage: 'done', percent: 100, message: 'Saved to Google Drive.' });
  return manifest;
}

export async function listCloudDesktops(token: string): Promise<CloudDesktopEntry[]> {
  const rootId = await ensureRootFolder(token);
  const q = `'${esc(rootId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const res = await driveJson<{ files?: { id: string }[] }>(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=100`, token);
  const out: CloudDesktopEntry[] = [];
  for (const f of res.files ?? []) {
    const [m, b] = await Promise.all([findInFolder(token, f.id, MANIFEST_FILE), findInFolder(token, f.id, BACKUP_FILE)]);
    if (!m || !b) continue;
    const mr = await fetch(`${DRIVE_API}/files/${m.id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
    if (!mr.ok) continue;
    out.push({ folderId: f.id, backupFileId: b.id, manifest: (await mr.json()) as CloudDesktopManifest });
  }
  return out.sort((a, b) => b.manifest.updatedAt.localeCompare(a.manifest.updatedAt));
}

export async function pullDesktopFromCloud(entry: CloudDesktopEntry, ownerId: string, token: string, onProgress?: (p: SyncProgress) => void): Promise<void> {
  const ac = new AbortController();
  onProgress?.({ stage: 'downloading', percent: 25, message: 'Downloading backup from Google Drive...' });
  const r = await fetch(`${DRIVE_API}/files/${entry.backupFileId}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Download failed (${r.status}).`);
  const blob = await r.blob();
  onProgress?.({ stage: 'importing', percent: 65, message: 'Verifying and activating desktop...' });
  const candidate = await preparePortableImport(blob, ac.signal, () => {});
  await confirmPortableReplace(candidate, ac.signal);
  const newDb = activeDbName();
  const all = readRegistry();
  const exists = all.some((d) => d.id === entry.manifest.desktopId && d.ownerId === ownerId);
  const now = entry.manifest.updatedAt;
  writeRegistry(
    exists
      ? all.map((d) => (d.id === entry.manifest.desktopId && d.ownerId === ownerId ? { ...d, name: entry.manifest.desktopName, dbName: newDb, lastCloudSyncAt: now, driveFolderId: entry.folderId, updatedAt: now } : d))
      : [...all, { id: entry.manifest.desktopId, ownerId, name: entry.manifest.desktopName, dbName: newDb, createdAt: now, updatedAt: now, lastCloudSyncAt: now, driveFolderId: entry.folderId }]
  );
  onProgress?.({ stage: 'done', percent: 100, message: 'Desktop synced from Google Drive.' });
}

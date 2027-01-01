import React, { useCallback, useEffect, useState } from 'react';
import { Cloud, CloudDownload, CloudUpload, Laptop, LogIn, LogOut, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  type CloudDesktopEntry,
  type DesktopRecord,
  type GoogleUser,
  type SyncProgress,
  createDesktop,
  deleteDesktop,
  ensureAccessToken,
  getActiveDesktop,
  getCachedGoogleUser,
  getSavedClientId,
  listCloudDesktops,
  listDesktops,
  pullDesktopFromCloud,
  saveDesktopToCloud,
  signInWithGoogle,
  signOutGoogle,
  switchDesktop,
} from './google-drive-sync';

export function CloudSyncPanel({ defaultClientId = '' }: { defaultClientId?: string }) {
  const clientId = getSavedClientId(defaultClientId);
  const [user, setUser] = useState<GoogleUser | null>(() => getCachedGoogleUser());
  const ownerId = user?.sub ?? 'local';

  const [desktops, setDesktops] = useState<DesktopRecord[]>(() => listDesktops(ownerId));
  const [active, setActive] = useState<DesktopRecord>(() => getActiveDesktop(ownerId));
  const [cloudList, setCloudList] = useState<CloudDesktopEntry[]>([]);
  const [newName, setNewName] = useState('');
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reloadLocal = useCallback((id: string) => {
    setDesktops(listDesktops(id));
    setActive(getActiveDesktop(id));
  }, []);

  useEffect(() => {
    reloadLocal(ownerId);
  }, [ownerId, reloadLocal]);

useEffect(() => {
if (progress?.stage !== 'done') return;
const t = window.setTimeout(() => setProgress(null), 2500);
return () => window.clearTimeout(t);
}, [progress]);

  const checkDrive = useCallback(async () => {
    if (!user || !clientId.trim()) return;
    setError(null);
    try {
      const s = await ensureAccessToken(clientId);
      setCloudList(await listCloudDesktops(s.accessToken));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to check Google Drive.');
    }
  }, [clientId, user]);

  const handleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const s = await signInWithGoogle(clientId);
      setUser(s.user);
      reloadLocal(s.user.sub);
      setCloudList(await listCloudDesktops(s.accessToken));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = () => {
    signOutGoogle();
    setUser(null);
    setCloudList([]);
    reloadLocal('local');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const created = await createDesktop(newName, ownerId);
      setNewName('');
      reloadLocal(ownerId);
      await switchDesktop(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create desktop.');
      setBusy(false);
    }
  };

  const handleSwitch = async (d: DesktopRecord) => {
    setError(null);
    setBusy(true);
    try {
      await switchDesktop(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch desktop.');
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await deleteDesktop(id, ownerId);
      reloadLocal(ownerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete desktop.');
    }
  };

  const handleSaveToCloud = async () => {
    setError(null);
    setBusy(true);
    try {
      const s = await ensureAccessToken(clientId);
      setUser(s.user);
      await saveDesktopToCloud(active, s.accessToken, setProgress);
      reloadLocal(s.user.sub);
      setCloudList(await listCloudDesktops(s.accessToken));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save to Cloud failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePull = async (entry: CloudDesktopEntry) => {
    setError(null);
    setBusy(true);
    try {
      const s = await ensureAccessToken(clientId);
      await pullDesktopFromCloud(entry, s.user.sub, s.accessToken, setProgress);
      location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pull from Cloud failed.');
      setBusy(false);
    }
  };

  const match = cloudList.find((c) => c.manifest.desktopId === active.id);
  const newerInCloud =
    match != null && (!active.lastCloudSyncAt || match.manifest.updatedAt > active.lastCloudSyncAt);

  return (
    <section className="backup-settings-card" aria-label="Google Drive cloud sync and separate desktops">
      <header className="backup-group-heading">
        <span aria-hidden="true" className="backup-setting-icon backup-icon-download">
          <Cloud />
        </span>
  <h3>Google Drive Backup &amp; Sync <span title="Unga data ellam unga own Google Drive-la 'Study Desktop Backups' folder-la safe-aa save aagum." aria-label="Info" style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:18,height:18,borderRadius:'50%',border:'1px solid currentColor',fontSize:11,fontWeight:600,opacity:0.72,cursor:'help',marginLeft:6,verticalAlign:'middle'}}>i</span></h3>
      </header>
      <p className="muted">
        Sign in with Google to save each desktop into your <strong>Study Desktop Backups</strong> Drive folder and open it on laptop or mobile.
      </p>

      <div className="backup-list-row">
        <span aria-hidden="true" className="backup-setting-icon backup-icon-download">
          {user ? <Cloud /> : <LogIn />}
        </span>
        <div className="backup-row-copy">
          <strong>{user ? user.name : 'Local Mode (Signed Out)'}</strong>
          <small>{user ? user.email : 'Sign in to sync backups across laptop and mobile.'}</small>
        </div>
        <div className="backup-row-actions">
          {user ? (
            <button type="button" onClick={handleSignOut} disabled={busy}>
              <LogOut size={14} /> Sign out
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => void handleSignIn()} disabled={busy || !clientId.trim()}>
              <LogIn size={14} /> Sign in with Google
            </button>
          )}
        </div>
      </div>

      <div className="backup-list-row">
        <span aria-hidden="true" className="backup-setting-icon backup-icon-library">
          <Laptop />
        </span>
        <div className="backup-row-copy">
          <strong>Active Desktop: {active.name}</strong>
          <small>
            Last cloud backup: {active.lastCloudSyncAt ? new Date(active.lastCloudSyncAt).toLocaleString() : 'Never'}
          </small>
        </div>
        <div className="backup-row-actions">
          <button type="button" className="primary" onClick={() => void handleSaveToCloud()} disabled={busy || !user}>
         <CloudUpload size={14} /> Save to Drive
          </button>
          {user && (
            <button type="button" onClick={() => void checkDrive()} disabled={busy}>
              <RefreshCw size={14} /> Check Drive
            </button>
          )}
        </div>
      </div>

      {newerInCloud && match && (
        <div className="backup-confirmation">
          <p>
            Newer backup available from <strong>{match.manifest.deviceLabel}</strong> (
            {new Date(match.manifest.updatedAt).toLocaleString()}).
          </p>
          <button type="button" className="primary" onClick={() => void handlePull(match)} disabled={busy}>
            <CloudDownload size={14} /> Pull latest from Cloud
          </button>
        </div>
      )}

      {progress && (
        <div className="backup-operation-status" role="status">
          <div className="backup-operation-title">
            <strong>{progress.message}</strong>
            <span>{progress.percent}%</span>
          </div>
          <progress value={progress.percent} max={100} />
        </div>
      )}


      {error && (
        <p className="backup-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

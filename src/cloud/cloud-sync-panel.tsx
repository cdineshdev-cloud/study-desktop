import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, CloudDownload, CloudUpload, Laptop, LogIn, LogOut, RefreshCw } from 'lucide-react';
import {
  type CloudDesktopEntry,
  type DesktopRecord,
  type GoogleUser,
  type SyncProgress,
  ensureAccessToken,
  getActiveDesktop,
  getAuthMode,
  getCachedGoogleUser,
  getSavedClientId,
  listCloudDesktops,
  pullDesktopFromCloud,
  saveDesktopToCloud,
  signInWithGoogle,
  signOutGoogle,
} from './google-drive-sync';

export function CloudSyncPanel({ defaultClientId = '' }: { defaultClientId?: string }) {
  const clientId = getSavedClientId(defaultClientId);
  const [user, setUser] = useState<GoogleUser | null>(() => getCachedGoogleUser());
  const ownerId = user?.sub ?? 'local';

  const [active, setActive] = useState<DesktopRecord>(() => getActiveDesktop(ownerId));
  const [cloudList, setCloudList] = useState<CloudDesktopEntry[]>([]);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const isGuest = getAuthMode() === 'guest';

  const setBusySync = useCallback((v: boolean) => {
    busyRef.current = v;
    setBusy(v);
  }, []);

  const reloadLocal = useCallback((id: string) => {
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
    if (isGuest || busyRef.current || !user || !clientId.trim()) return;
    setError(null);
    setBusySync(true);
    try {
      const s = await ensureAccessToken(clientId);
      setCloudList(await listCloudDesktops(s.accessToken));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to check Google Drive.');
    } finally {
      setBusySync(false);
    }
  }, [clientId, isGuest, setBusySync, user]);

  const handleSignIn = async () => {
    if (isGuest || busyRef.current) return;
    setError(null);
    setBusySync(true);
    try {
      const s = await signInWithGoogle(clientId);
      setUser(s.user);
      reloadLocal(s.user.sub);
      setCloudList(await listCloudDesktops(s.accessToken));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Google Sign-In failed.');
    } finally {
      setBusySync(false);
    }
  };

  const handleSignOut = () => {
    if (busyRef.current) return;
    signOutGoogle();
    setUser(null);
    setCloudList([]);
    reloadLocal('local');
  };

  const handleSaveToCloud = async () => {
    if (isGuest || busyRef.current) return;
    setError(null);
    setBusySync(true);
    try {
      const s = await ensureAccessToken(clientId);
      setUser(s.user);
      await saveDesktopToCloud(active, s.accessToken, setProgress);
      reloadLocal(s.user.sub);
      setCloudList(await listCloudDesktops(s.accessToken));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save to Cloud failed.');
    } finally {
      setBusySync(false);
    }
  };

  const handlePull = async (entry: CloudDesktopEntry) => {
    if (isGuest || busyRef.current) return;
    setError(null);
    setBusySync(true);
    try {
      const s = await ensureAccessToken(clientId);
      await pullDesktopFromCloud(entry, s.user.sub, s.accessToken, setProgress);
      try { sessionStorage.setItem('study-desktop-auto-unlock-v1', '1'); } catch {}
      location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pull from Cloud failed.');
      setBusySync(false);
    }
  };

  const match = cloudList.find((c) => c.manifest.desktopId === active.id) ?? cloudList[0];
  const newerInCloud =
    match != null && (!active.lastCloudSyncAt || match.manifest.updatedAt > active.lastCloudSyncAt);

  return (
    <section className="backup-settings-card" aria-label="Google Drive cloud sync">
      <header className="backup-group-heading">
        <span aria-hidden="true" className="backup-setting-icon backup-icon-download">
          <Cloud />
        </span>
        <h3>
          Google Drive Backup & Sync{' '}
          <span
            title="All your study data is safely saved in the 'Study Desktop Backups' folder in your own Google Drive."
            aria-label="Info"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 18,
              height: 18,
              borderRadius: '50%',
              border: '1px solid currentColor',
              fontSize: 11,
              fontWeight: 600,
              opacity: 0.72,
              cursor: 'help',
              marginLeft: 6,
              verticalAlign: 'middle',
            }}
          >
            i
          </span>
        </h3>
      </header>
      <p className="muted">
        Sign in with Google to save your desktop into your <strong>Study Desktop Backups</strong> Drive folder and open it on laptop or mobile.
      </p>

      {isGuest && (
        <p className="backup-error" role="status">
          Google Drive sync is disabled in Guest Mode. Exit Guest Mode to sync your personal workspace.
        </p>
      )}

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
            <button type="button" className="primary" onClick={() => void handleSignIn()} disabled={isGuest || busy || !clientId.trim()}>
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
          <button type="button" className="primary" onClick={() => void handleSaveToCloud()} disabled={isGuest || busy || !user}>
            <CloudUpload size={14} /> Save to Drive
          </button>
          {user && (
            <button type="button" onClick={() => void checkDrive()} disabled={isGuest || busy}>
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
          <button type="button" className="primary" onClick={() => void handlePull(match)} disabled={isGuest || busy}>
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

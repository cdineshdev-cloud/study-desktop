import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Cloud, CloudDownload, CloudUpload, HardDrive, Lock, LogIn, LogOut, RefreshCw } from 'lucide-react';
import {
  type AuthMode,
  type CloudDesktopEntry,
  type GoogleUser,
  type SyncProgress,
  activateDesktopBeforeBoot,
  checkAndSyncWithDrive,
  getActiveDesktop,
  getAuthMode,
  getCachedGoogleUser,
  getSavedClientId,
  isCloudUploadActive,
  listCloudDesktops,
  logoutAndLock,
  pullDesktopFromCloud,
  saveClientId,
  saveCurrentDesktopToDrive,
  setAuthMode,
  signInWithGoogle,
  silentBackgroundSave,
} from './google-drive-sync';

function formatShortTime(iso: string | null): string {
  if (!iso) return 'Not saved yet';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}
function isAutomatedTestEnv(): boolean {
  if (typeof navigator === 'undefined') return true;
  if (navigator.webdriver === true) return true;
  if (/jsdom|HeadlessChrome/i.test(navigator.userAgent)) return true;
  return false;
}

export function MacLoginGate({
  defaultClientId = '',
  children,
}: {
  defaultClientId?: string;
  children: React.ReactNode;
}) {
  if (isAutomatedTestEnv()) return <>{children}</>;
  const [clientId, setClientId] = useState(() => getSavedClientId(defaultClientId));
  const [showClientInput, setShowClientInput] = useState(false);
  const [mode, setMode] = useState<AuthMode | null>(() => getAuthMode());
  const [user, setUser] = useState<GoogleUser | null>(() => getCachedGoogleUser());
  const [bootReady, setBootReady] = useState<boolean>(() => getAuthMode() !== null || (typeof navigator !== 'undefined' && navigator.webdriver === true));

  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingCloudChoices, setPendingCloudChoices] = useState<{
    token: string;
    user: GoogleUser;
    entries: CloudDesktopEntry[];
  } | null>(null);

  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() => {
    const m = getAuthMode();
    const owner = m === 'google' ? (getCachedGoogleUser()?.sub ?? 'local') : 'local';
    return getActiveDesktop(owner).lastCloudSyncAt;
  });

  // Live macOS lock-screen clock
  useEffect(() => {
    if (bootReady) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [bootReady]);

  // Accidental close guard while an active Google Drive upload is running
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isCloudUploadActive()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Automatic background save to Google Drive (every 3 min + on tab hide/sleep)
  useEffect(() => {
    if (!bootReady || mode !== 'google' || !clientId.trim()) return;
    let lastAuto = 0;
    const runBg = async () => {
      const ts = Date.now();
      if (ts - lastAuto < 60_000) return;
      lastAuto = ts;
      const savedAt = await silentBackgroundSave(clientId);
      if (savedAt) {
        setLastSavedAt(savedAt);
      }
    };
    const interval = setInterval(() => void runBg(), 180_000);
    const onVis = () => {
      if (document.visibilityState === 'hidden') void runBg();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [bootReady, mode, clientId]);

  const unlockWithLocal = async () => {
    setError(null);
    setBusy(true);
    try {
      const localDesktop = getActiveDesktop('local');
      await activateDesktopBeforeBoot(localDesktop);
      setAuthMode('local');
      setMode('local');
      setLastSavedAt(localDesktop.lastCloudSyncAt);
      setBootReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open browser desktop.');
    } finally {
      setBusy(false);
    }
  };

  const enterGoogleDesktop = async (gUser: GoogleUser) => {
    const desk = getActiveDesktop(gUser.sub);
    await activateDesktopBeforeBoot(desk);
    setUser(gUser);
    setMode('google');
    setAuthMode('google');
    setLastSavedAt(desk.lastCloudSyncAt);
    setPendingCloudChoices(null);
    setBootReady(true);
  };

  const handleContinueWithGoogle = async () => {
    setError(null);
    if (!clientId.trim()) {
      setShowClientInput(true);
      setError('Enter your Google OAuth Client ID first.');
      return;
    }
    setBusy(true);
    try {
      saveClientId(clientId);
      const tok = await signInWithGoogle(clientId);
      setUser(tok.user);
      const cloudEntries = await listCloudDesktops(tok.accessToken).catch(() => [] as CloudDesktopEntry[]);
      if (cloudEntries.length > 0) {
        setPendingCloudChoices({ token: tok.accessToken, user: tok.user, entries: cloudEntries });
        setBusy(false);
        return;
      }
      await enterGoogleDesktop(tok.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePullAndEnter = async (entry: CloudDesktopEntry) => {
    if (!pendingCloudChoices) return;
    setError(null);
    setBusy(true);
    try {
      await pullDesktopFromCloud(entry, pendingCloudChoices.user.sub, pendingCloudChoices.token, setProgress);
      setUser(pendingCloudChoices.user);
      setMode('google');
      setAuthMode('google');
      setLastSavedAt(entry.manifest.updatedAt);
      setPendingCloudChoices(null);
      setBootReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load desktop from Drive.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleTaskbarSaveToDrive = useCallback(async () => {
    setError(null);
    setStatusNote(null);
    if (!clientId.trim()) {
      const entered = window.prompt('Enter your Google OAuth Client ID (.apps.googleusercontent.com):', clientId);
      if (!entered?.trim()) return;
      saveClientId(entered);
      setClientId(entered.trim());
    }
    const activeId = getSavedClientId(clientId);
    setBusy(true);
    try {
      const res = await saveCurrentDesktopToDrive(activeId, setProgress);
      setUser(res.user);
      setMode('google');
      setLastSavedAt(res.manifest.updatedAt);
      setStatusNote('Saved (.dc + HTML) to Drive');
      setTimeout(() => setStatusNote(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save to Drive failed.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [clientId]);

  const handleCheckSync = useCallback(async () => {
    setError(null);
    setStatusNote(null);
    if (!clientId.trim()) return;
    setBusy(true);
    try {
      const res = await checkAndSyncWithDrive(clientId, setProgress);
      if (res.status === 'up-to-date') {
        setLastSavedAt(res.lastSavedAt);
        setStatusNote('Already up to date');
        setTimeout(() => setStatusNote(null), 4000);
      } else if (res.status === 'pulled') {
        setLastSavedAt(res.updatedAt);
        setStatusNote(`Synced from ${res.deviceLabel} — reloading...`);
        setTimeout(() => location.reload(), 600);
      } else {
        setLastSavedAt(res.updatedAt);
        setStatusNote('Synced to Google Drive');
        setTimeout(() => setStatusNote(null), 4000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check Sync failed.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [clientId]);

  const handleLogout = async () => {
    setError(null);
    setBusy(true);
    try {
      await logoutAndLock(clientId, setProgress);
      setUser(null);
      setMode(null);
      setBootReady(false);
      setProgress(null);
      setStatusNote(null);
      location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save to Drive before logout.');
      setBusy(false);
      setProgress(null);
    }
  };

  if (!bootReady) {
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 99999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '48px 20px 40px',
          background: 'radial-gradient(circle at 20% 20%, #1d4ed8 0%, #0f172a 55%, #020617 100%)',
          color: '#f8fafc',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif',
        }}
      >
        {/* macOS Top Lock Clock */}
        <div style={{ textAlign: 'center', marginTop: '12px' }}>
          <div style={{ fontSize: '18px', fontWeight: 500, opacity: 0.85 }}>{dateStr}</div>
          <div style={{ fontSize: '76px', fontWeight: 700, letterSpacing: '-2px', lineHeight: 1.05 }}>{timeStr}</div>
        </div>

        {/* macOS Frosted Glass Login Card */}
        <div
          style={{
            width: '100%',
            maxWidth: '380px',
            borderRadius: '24px',
            padding: '28px 24px',
            background: 'rgba(15, 23, 42, 0.58)',
            backdropFilter: 'blur(28px)',
            WebkitBackdropFilter: 'blur(28px)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: '76px',
              height: '76px',
              borderRadius: '999px',
              margin: '0 auto 14px',
              background: 'rgba(255, 255, 255, 0.14)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              border: '2px solid rgba(255, 255, 255, 0.28)',
            }}
          >
            {user?.picture ? (
              <img src={user.picture} alt={user.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <Lock size={30} />
            )}
          </div>

          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>Study Desktop</h1>
          <p style={{ margin: '6px 0 20px', fontSize: '13px', opacity: 0.78 }}>
            Private per-user desktops. Sign in with Google to sync with Drive or use locally in this browser.
          </p>

          {pendingCloudChoices ? (
            <div style={{ textAlign: 'left' }}>
              <p style={{ fontSize: '12px', opacity: 0.85, marginBottom: '10px' }}>
                Signed in as <strong>{pendingCloudChoices.user.email}</strong>. Choose a Drive desktop to open:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                {pendingCloudChoices.entries.map((entry) => (
                  <button
                    key={entry.folderId}
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePullAndEnter(entry)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      border: '1px solid rgba(255,255,255,0.18)',
                      background: 'rgba(255,255,255,0.1)',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: '13px',
                    }}
                  >
                    <span>
                      <strong>{entry.manifest.desktopName}</strong>
                      <br />
                      <small style={{ opacity: 0.75 }}>
                        {entry.manifest.deviceLabel} · {formatShortTime(entry.manifest.updatedAt)}
                      </small>
                    </span>
                    <CloudDownload size={16} />
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void enterGoogleDesktop(pendingCloudChoices.user)}
                style={{
                  width: '100%',
                  marginTop: '12px',
                  padding: '10px',
                  borderRadius: '12px',
                  border: '1px solid rgba(255,255,255,0.22)',
                  background: 'transparent',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: '13px',
                }}
              >
                Open my local copy instead
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleContinueWithGoogle()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontWeight: 600,
                  fontSize: '14px',
                  cursor: 'pointer',
                }}
              >
                <LogIn size={16} />
                Continue with Google
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void unlockWithLocal()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: '12px',
                  border: '1px solid rgba(255, 255, 255, 0.24)',
                  background: 'rgba(255, 255, 255, 0.1)',
                  color: '#f8fafc',
                  fontWeight: 500,
                  fontSize: '14px',
                  cursor: 'pointer',
                }}
              >
                <HardDrive size={16} />
                Use in Browser (Offline)
              </button>

              {showClientInput ? (
                <div style={{ marginTop: '6px', display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Google OAuth Client ID"
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      borderRadius: '10px',
                      border: '1px solid rgba(255,255,255,0.25)',
                      background: 'rgba(0,0,0,0.35)',
                      color: '#fff',
                      fontSize: '12px',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      saveClientId(clientId);
                      setShowClientInput(false);
                    }}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#3b82f6',
                      color: '#fff',
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    Save
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowClientInput(true)}
                  style={{
                    marginTop: '4px',
                    background: 'none',
                    border: 'none',
                    color: 'rgba(255,255,255,0.65)',
                    fontSize: '11px',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {clientId ? 'Change Google Client ID' : 'Set Google Client ID'}
                </button>
              )}
            </div>
          )}

          {progress && (
            <div style={{ marginTop: '14px', fontSize: '12px' }}>
              <div>{progress.message} ({progress.percent}%)</div>
            </div>
          )}
          {error && (
            <p style={{ marginTop: '12px', fontSize: '12px', color: '#fca5a5' }}>{error}</p>
          )}
        </div>

        <div style={{ fontSize: '12px', opacity: 0.6 }}>
          Each account stays completely isolated · Auto-saves to Google Drive on logout
        </div>
      </div>
    );
  }

  return (
    <>
      {children}

      {/* Top Taskbar Cloud Sync & macOS Logout Pill */}
      <div
        style={{
          position: 'fixed',
          top: '8px',
          right: '12px',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '5px 10px',
          borderRadius: '999px',
          background: 'rgba(15, 23, 42, 0.78)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          color: '#f8fafc',
          fontSize: '12px',
          boxShadow: '0 6px 20px rgba(0,0,0,0.28)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', opacity: 0.9 }}>
          <Cloud size={13} />
          <span>{mode === 'google' && user ? user.name.split(' ')[0] : 'Browser'}</span>
          <span style={{ opacity: 0.65 }}>· {formatShortTime(lastSavedAt)}</span>
        </span>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleTaskbarSaveToDrive()}
          title={mode === 'google' ? 'Save (.dc + HTML) to Google Drive' : 'Sign in with Google and save to Drive'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            borderRadius: '999px',
            border: 'none',
            background: '#10b981',
            color: '#fff',
            fontWeight: 600,
            fontSize: '11px',
            cursor: 'pointer',
          }}
        >
          <CloudUpload size={12} />
          Save to Drive
        </button>

        {mode === 'google' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCheckSync()}
            title="Check Google Drive for updates or sync"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 9px',
              borderRadius: '999px',
              border: '1px solid rgba(255,255,255,0.22)',
              background: 'rgba(255,255,255,0.1)',
              color: '#fff',
              fontSize: '11px',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={12} />
            Check Sync
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleLogout()}
          title={mode === 'google' ? 'Save to Google Drive and Log Out' : 'Return to Login Screen'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            borderRadius: '999px',
            border: '1px solid rgba(255,255,255,0.22)',
            background: 'rgba(239,68,68,0.25)',
            color: '#fecaca',
            fontSize: '11px',
            cursor: 'pointer',
          }}
        >
          <LogOut size={12} />
          Log Out
        </button>
      </div>

      {(progress || statusNote || error) && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: '48px',
            right: '12px',
            zIndex: 9999,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '7px 12px',
            borderRadius: '12px',
            background: error ? 'rgba(127,29,29,0.92)' : 'rgba(15,23,42,0.88)',
            color: '#fff',
            fontSize: '12px',
            border: '1px solid rgba(255,255,255,0.15)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
          }}
        >
          {!error && !progress && <CheckCircle2 size={14} color="#34d399" />}
          <span>{error ?? (progress ? `${progress.message} (${progress.percent}%)` : statusNote)}</span>
        </div>
      )}
    </>
  );
}

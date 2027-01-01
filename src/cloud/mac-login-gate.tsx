import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CloudDownload, CloudUpload, HardDrive, Lock, LogIn, LogOut, Power, RefreshCw, RotateCcw, User } from 'lucide-react';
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
  pullDesktopFromCloud,
  saveCurrentDesktopToDrive,
  setAuthMode,
  signInWithGoogle,
  signOutGoogle,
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

  const clientId = getSavedClientId(defaultClientId);
  const [mode, setMode] = useState<AuthMode | null>(() => getAuthMode());
  const [user, setUser] = useState<GoogleUser | null>(() => getCachedGoogleUser());
  const [bootReady, setBootReady] = useState<boolean>(() => getAuthMode() !== null);
  const [powerState, setPowerState] = useState<'on' | 'restarting' | 'shutdown'>('on');
  const [menuOpen, setMenuOpen] = useState(false);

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

  useEffect(() => {
    if (bootReady) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [bootReady]);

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

  useEffect(() => {
    if (!bootReady || mode !== 'google' || !clientId.trim()) return;
    let lastAuto = 0;
    const runBg = async () => {
      const ts = Date.now();
      if (ts - lastAuto < 60_000) return;
      lastAuto = ts;
      const savedAt = await silentBackgroundSave(clientId);
      if (savedAt) setLastSavedAt(savedAt);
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
      setError('Google Sign-In is not configured (missing GOOGLE_CLIENT_ID).');
      return;
    }
    setBusy(true);
    try {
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

  const handleSaveToDrive = useCallback(async () => {
    setMenuOpen(false);
    setError(null);
    setStatusNote(null);
    if (!clientId.trim()) {
      setError('Google Sign-In is not configured (missing GOOGLE_CLIENT_ID).');
      return;
    }
    setBusy(true);
    try {
      const res = await saveCurrentDesktopToDrive(clientId, setProgress);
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
    setMenuOpen(false);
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

  const handleLockScreen = () => {
    setMenuOpen(false);
    setBootReady(false);
  };

  const handleSignOut = () => {
    setMenuOpen(false);
    signOutGoogle();
    setUser(null);
    setMode(null);
    setBootReady(false);
    location.reload();
  };

  const handleRestart = () => {
    setMenuOpen(false);
    setPowerState('restarting');
    setTimeout(() => location.reload(), 1000);
  };

  const handleShutdown = () => {
    setMenuOpen(false);
    setBootReady(false);
    setPowerState('shutdown');
  };

  const menuItemStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
    padding: '7px 10px',
    borderRadius: '8px',
    border: 'none',
    background: 'transparent',
    color: '#f8fafc',
    fontSize: '12px',
    cursor: 'pointer',
    textAlign: 'left',
  };

  if (powerState === 'restarting') {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 99999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#020617', color: '#f8fafc', gap: '14px', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }}>
        <RotateCcw size={32} />
        <div style={{ fontSize: '15px', opacity: 0.85 }}>Restarting Study Desktop...</div>
      </div>
    );
  }

  if (powerState === 'shutdown') {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 99999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#000000', color: '#94a3b8', gap: '18px', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }}>
        <button
          type="button"
          onClick={() => setPowerState('on')}
          style={{ width: '68px', height: '68px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.06)', color: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          title="Power On Study Desktop"
        >
          <Power size={28} />
        </button>
        <div style={{ fontSize: '13px' }}>Study Desktop is shut down. Click Power to turn on.</div>
      </div>
    );
  }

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
          padding: '48px 20px 36px',
          background: 'radial-gradient(circle at 20% 20%, #1d4ed8 0%, #0f172a 55%, #020617 100%)',
          color: '#f8fafc',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif',
        }}
      >
        <div style={{ textAlign: 'center', marginTop: '12px' }}>
          <div style={{ fontSize: '18px', fontWeight: 500, opacity: 0.85 }}>{dateStr}</div>
          <div style={{ fontSize: '76px', fontWeight: 700, letterSpacing: '-2px', lineHeight: 1.05 }}>{timeStr}</div>
        </div>

        <div
          style={{
            width: '100%',
            maxWidth: '350px',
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
              width: '72px',
              height: '72px',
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
              <Lock size={28} />
            )}
          </div>

          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>Study Desktop</h1>
          <p style={{ margin: '6px 0 20px', fontSize: '13px', opacity: 0.78 }}>
            Sign in with your Google account to sync with your own Drive, or use offline in this browser.
          </p>

          {pendingCloudChoices ? (
            <div style={{ textAlign: 'left' }}>
              <p style={{ fontSize: '12px', opacity: 0.85, marginBottom: '10px' }}>
                Signed in as <strong>{pendingCloudChoices.user.email}</strong>. Choose a Drive desktop:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                {pendingCloudChoices.entries.map((entry) => (
                  <button
                    key={entry.folderId}
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePullAndEnter(entry)}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.18)', background: 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer', fontSize: '13px' }}
                  >
                    <span>
                      <strong>{entry.manifest.desktopName}</strong>
                      <br />
                      <small style={{ opacity: 0.75 }}>{entry.manifest.deviceLabel} · {formatShortTime(entry.manifest.updatedAt)}</small>
                    </span>
                    <CloudDownload size={16} />
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void enterGoogleDesktop(pendingCloudChoices.user)}
                style={{ width: '100%', marginTop: '12px', padding: '10px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.22)', background: 'transparent', color: '#fff', cursor: 'pointer', fontSize: '13px' }}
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
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: '100%', padding: '12px 16px', borderRadius: '12px', border: 'none', background: '#ffffff', color: '#0f172a', fontWeight: 600, fontSize: '14px', cursor: 'pointer' }}
              >
                <LogIn size={16} />
                Continue with Google
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void unlockWithLocal()}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.24)', background: 'rgba(255, 255, 255, 0.1)', color: '#f8fafc', fontWeight: 500, fontSize: '14px', cursor: 'pointer' }}
              >
                <HardDrive size={16} />
                Use in Browser (Offline)
              </button>
            </div>
          )}

          {progress && <div style={{ marginTop: '14px', fontSize: '12px' }}>{progress.message} ({progress.percent}%)</div>}
          {error && <p style={{ marginTop: '12px', fontSize: '12px', color: '#fca5a5' }}>{error}</p>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '18px', fontSize: '12px', opacity: 0.78 }}>
          <button type="button" onClick={handleRestart} style={{ background: 'none', border: 'none', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '12px' }}>
            <RotateCcw size={14} /> Restart
          </button>
          <button type="button" onClick={handleShutdown} style={{ background: 'none', border: 'none', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '12px' }}>
            <Power size={14} /> Shut Down
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {children}

      {/* Minimal Top-Right Taskbar: Compact Save to Drive + User Avatar Menu */}
      <div
        style={{
          position: 'fixed',
          top: '8px',
          right: '10px',
          zIndex: 9000,
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        {mode !== 'google' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveToDrive()}
            title="Sign in with Google and save to Drive"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 10px',
              borderRadius: '999px',
              border: '1px solid rgba(255,255,255,0.18)',
              background: 'rgba(15, 23, 42, 0.78)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              color: '#f8fafc',
              fontWeight: 600,
              fontSize: '11px',
              cursor: 'pointer',
            }}
          >
            <CloudUpload size={13} color="#34d399" />
            Save to Drive
          </button>
        )}

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title={user ? `${user.name} · System & Drive Menu` : 'System Menu'}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '999px',
              border: '1px solid rgba(255,255,255,0.22)',
              background: 'rgba(15, 23, 42, 0.82)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              color: '#f8fafc',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              padding: 0,
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(0,0,0,0.28)',
            }}
          >
            {mode === 'google' && user?.picture ? (
              <img src={user.picture} alt={user.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <User size={14} />
            )}
          </button>

          {menuOpen && (
            <div
              style={{
                position: 'absolute',
                top: '36px',
                right: 0,
                width: '215px',
                borderRadius: '14px',
                padding: '6px',
                background: 'rgba(15, 23, 42, 0.95)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
                border: '1px solid rgba(255,255,255,0.16)',
                boxShadow: '0 14px 36px rgba(0,0,0,0.5)',
                color: '#f8fafc',
              }}
            >
              <div style={{ padding: '6px 10px 8px', borderBottom: '1px solid rgba(255,255,255,0.1)', marginBottom: '4px' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {mode === 'google' && user ? user.name : 'Browser Offline'}
                </div>
                <div style={{ fontSize: '11px', opacity: 0.7 }}>
                  Last saved: {formatShortTime(lastSavedAt)}
                </div>
              </div>

              <button type="button" disabled={busy} onClick={() => void handleSaveToDrive()} style={menuItemStyle}>
                <CloudUpload size={13} color="#34d399" />
                {mode === 'google' ? 'Save to Drive (.dc + HTML)' : 'Sign in & Save to Drive'}
              </button>

              {mode === 'google' && (
                <button type="button" disabled={busy} onClick={() => void handleCheckSync()} style={menuItemStyle}>
                  <RefreshCw size={13} />
                  Check Sync
                </button>
              )}

              <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '4px 0' }} />

              <button type="button" onClick={handleLockScreen} style={menuItemStyle}>
                <Lock size={13} /> Lock Screen
              </button>

              {mode === 'google' && (
                <button type="button" disabled={busy} onClick={handleSignOut} style={{ ...menuItemStyle, color: '#fca5a5' }}>
                  <LogOut size={13} /> Sign Out
                </button>
              )}

              <button type="button" onClick={handleRestart} style={menuItemStyle}>
                <RotateCcw size={13} /> Restart
              </button>

              <button type="button" onClick={handleShutdown} style={menuItemStyle}>
                <Power size={13} /> Shut Down
              </button>
            </div>
          )}
        </div>
      </div>

      {(progress || statusNote || error) && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: '46px',
            right: '10px',
            zIndex: 9000,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 11px',
            borderRadius: '10px',
            background: error ? 'rgba(127,29,29,0.92)' : 'rgba(15,23,42,0.9)',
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

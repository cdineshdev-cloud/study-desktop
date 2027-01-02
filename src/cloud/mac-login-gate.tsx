import { pushIslandNotification, dismissIslandNotification, notifySavedSuccess } from '../desktop/island-notifications';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CloudDownload, CloudUpload, HardDrive, Lock, LogIn, LogOut, Power, RefreshCw, RotateCcw, User, X } from 'lucide-react';
import { checkOfflineUpdate, offlinePreparation } from '../pwa/pwa';
import { openRestartPrompt } from '../pwa/restart-review';

export interface AccountMenuApi {
  mode: AuthMode | null;
  user: GoogleUser | null;
  profileName: string;
  profileInitial: string;
  busy: boolean;
  isUpToDate: boolean;
  renderMenuBody: () => React.ReactNode;
}

const AccountMenuContext = createContext<AccountMenuApi | null>(null);

export function useAccountMenu(): AccountMenuApi | null {
  return useContext(AccountMenuContext);
}

import {
  type AuthMode,
  type CloudDesktopEntry,
  type GoogleUser,
  type SyncProgress,
  activateDesktopBeforeBoot,
  activeDbName,
  cleanupOrphanedGuestWorkspace,
  cleanupEmptyRetainedWorkspaces,
  hasPendingDriveUpdatePrompt,
  clearPendingDriveUpdatePrompt,
  exitGuestWorkspace,
  resolveBestBrowserWorkspaceDb,
  registerOfflineSyncAutoRetry,
  saveDesktopToCloud,
  startGuestWorkspace,
  checkAndSyncWithDrive,
  getActiveDesktop,
  getAuthMode,
  getCachedGoogleUser,
  getSavedClientId,
  isCloudUploadActive,
  listCloudDesktops,
  pullDesktopFromCloud,
  restoreFromLocalDcFile,
  saveCurrentDesktopToDrive,
  setAuthMode,
  signInWithGoogle,
  signOutGoogle,
  silentBackgroundSave,
} from './google-drive-sync';
import {
  readRememberedProfileSync,
  loadRememberedProfile,
  saveRememberedProfile,
  type PersistentAuthProfile,
} from '../storage/version-history';
import { ensurePersistentStorage } from '../storage/external-storage';

const AUTO_UNLOCK_KEY = 'study-desktop-auto-unlock-v1';

function InfoTip({ text, place = 'top' }: { text: string; place?: 'top' | 'bottom' }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      tabIndex={0}
      role="note"
      aria-label={text}
      onClick={(e) => {
        e.stopPropagation();
        setOpen((v) => !v);
      }}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 15,
        height: 15,
        borderRadius: '50%',
        border: '1px solid currentColor',
        fontSize: 10,
        fontWeight: 700,
        opacity: 0.72,
        cursor: 'help',
        flexShrink: 0,
        lineHeight: 1,
        marginLeft: 4,
      }}
    >
      i
      {open && (
        <span
          style={{
            position: 'absolute',
            [place === 'top' ? 'bottom' : 'top']: '135%',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(18,18,22,0.92)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            color: '#fff',
            fontSize: 11,
            fontWeight: 400,
            lineHeight: 1.35,
            padding: '6px 9px',
            borderRadius: 8,
            width: 220,
            maxWidth: '75vw',
            whiteSpace: 'normal',
            textAlign: 'left',
            boxShadow: '0 8px 24px rgba(0,0,0,0.38)',
            border: '1px solid rgba(255,255,255,0.16)',
            zIndex: 99999,
            pointerEvents: 'none',
          }}
        >
          {text}
        </span>
      )}
    </span>
  );
}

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
  if (typeof window !== 'undefined' && window.location?.hostname === '127.0.0.1' && !/[?&]login=1\b/.test(window.location.search)) return true;
  return false;
}

export function MacLoginGate(props: { defaultClientId?: string; children: React.ReactNode }) {
  if (isAutomatedTestEnv()) return <>{props.children}</>;
  return <MacLoginGateInner {...props} />;
}

function MacLoginGateInner({
  defaultClientId = '',
  children,
}: {
  defaultClientId?: string;
  children: React.ReactNode;
}) {
  const clientId = getSavedClientId(defaultClientId);
  const [mode, setMode] = useState<AuthMode | null>(() => getAuthMode());
  const [user, setUser] = useState<GoogleUser | null>(() => getCachedGoogleUser());
  const [rememberedProfile, setRememberedProfile] = useState<PersistentAuthProfile>(() => readRememberedProfileSync());
  const [promptingBrowserName, setPromptingBrowserName] = useState(false);
  const [browserNameInput, setBrowserNameInput] = useState('');
  const [bootReady, setBootReady] = useState<boolean>(() => {
    try {
      if (sessionStorage.getItem(AUTO_UNLOCK_KEY) === '1') {
        sessionStorage.removeItem(AUTO_UNLOCK_KEY);
        return true;
      }
    } catch { /* ignore */ }
    return getAuthMode() !== null;
  });
  const [powerState, setPowerState] = useState<'on' | 'restarting' | 'shutdown'>('on');
  const [menuOpen, setMenuOpen] = useState(false);

  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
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

  const hasUnsavedRef = useRef(hasUnsavedChanges);
  hasUnsavedRef.current = hasUnsavedChanges;
  const busyRef = useRef(false);
  const lastAutoRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);

  const setBusySync = useCallback((v: boolean) => {
    busyRef.current = v;
    setBusy(v);
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) window.clearTimeout(id);
      timersRef.current = [];
    };
  }, []);

  // Hydrate persistent lock-screen identity (independent of session tokens) & request durable storage
  useEffect(() => {
    void loadRememberedProfile().then((prof) => setRememberedProfile(prof)).catch(() => {});
    if (mode !== 'guest') {
      void ensurePersistentStorage().catch(() => {});
    }
  }, [mode]);

  // Register online/offline auto-retry sync listener when authenticated
  useEffect(() => {
    if (!bootReady || mode !== 'google' || !clientId.trim()) return;
    return registerOfflineSyncAutoRetry(clientId);
  }, [bootReady, mode, clientId]);

  // Clean up any orphaned Guest Mode DB on lock screen (e.g. after closing a Guest tab)
  useEffect(() => {
    if (bootReady || mode === 'guest') return;
    void cleanupOrphanedGuestWorkspace();
  }, [bootReady, mode]);

  // Live macOS clock on lock screen (minute-aligned tick reduces unnecessary redraws)
  useEffect(() => {
    if (bootReady) return;
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(t);
  }, [bootReady]);

  // Mark workspace dirty on ANY IndexedDB store mutation ('study-change') as well as DOM edits
  useEffect(() => {
    if (!bootReady || mode !== 'google') return;
    const markDirty = () => setHasUnsavedChanges(true);
    window.addEventListener('study-change', markDirty);
    window.addEventListener('input', markDirty, true);
    window.addEventListener('drop', markDirty, true);
    return () => {
      window.removeEventListener('study-change', markDirty);
      window.removeEventListener('input', markDirty, true);
      window.removeEventListener('drop', markDirty, true);
    };
  }, [bootReady, mode]);

  // Accidental close guard while an active Drive upload is running or unsaved Drive changes exist
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isCloudUploadActive() || (mode === 'google' && hasUnsavedRef.current)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [mode]);

  // Silent background auto-save to Google Drive when dirty (every 3 min + on tab hide)
  useEffect(() => {
    if (!bootReady || mode !== 'google' || !clientId.trim()) return;
    const runBg = async () => {
      if (!hasUnsavedRef.current) return;
      const ts = Date.now();
      if (ts - lastAutoRef.current < 60_000) return;
      lastAutoRef.current = ts;
      const savedAt = await silentBackgroundSave(clientId);
      if (savedAt) {
        setLastSavedAt(savedAt);
        setHasUnsavedChanges(false);
      }
    };
    const interval = window.setInterval(() => void runBg(), 180_000);
    const onVis = () => {
      if (document.visibilityState === 'hidden') void runBg();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [bootReady, mode, clientId]);

  const unlockWithLocal = async (providedName?: string) => {
    if (busyRef.current) return;
    // Prompt for user's name on first Browser Mode use only
    if (!rememberedProfile.browserProfile && providedName === undefined) {
      setPromptingBrowserName(true);
      return;
    }
    setError(null);
    setBusySync(true);
    try {
      const cleanName = (providedName ?? rememberedProfile.browserProfile?.name ?? 'Browser User').trim() || 'Browser User';
      const nextBrowserProfile = rememberedProfile.browserProfile ?? {
        id: crypto.randomUUID(),
        name: cleanName,
        createdAt: Date.now(),
      };
      const updatedProf = await saveRememberedProfile({
        lastLoginMethod: 'browser',
        browserProfile: nextBrowserProfile,
      });
      setRememberedProfile(updatedProf);
      setPromptingBrowserName(false);
      const prevDb = activeDbName();
      const targetDb = await resolveBestBrowserWorkspaceDb();
      const localDesktop = getActiveDesktop('local');
      const targetDesktop = targetDb === localDesktop.dbName ? localDesktop : { ...localDesktop, dbName: targetDb };
      if (targetDb !== prevDb) {
        await activateDesktopBeforeBoot(targetDesktop);
        try { sessionStorage.setItem(AUTO_UNLOCK_KEY, '1'); } catch { /* ignore */ }
        setAuthMode('local');
        window.location.reload();
        return;
      }
      setAuthMode('local');
      setMode('local');
      setLastSavedAt(localDesktop.lastCloudSyncAt);
      setHasUnsavedChanges(false);
      setBootReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open browser desktop.');
    } finally {
      setBusySync(false);
    }
  };

  const handleStartGuest = async () => {
    if (busyRef.current) return;
    setError(null);
    setBusySync(true);
    try {
      await startGuestWorkspace();
      try { sessionStorage.setItem(AUTO_UNLOCK_KEY, '1'); } catch { /* ignore */ }
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open Guest Mode.');
    } finally {
      setBusySync(false);
    }
  };

  const handleExitGuest = async () => {
    if (busyRef.current) return;
    setMenuOpen(false);
    setBusySync(true);
    try {
      await exitGuestWorkspace();
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not exit Guest Mode.');
      setBusySync(false);
    }
  };

  const enterGoogleDesktop = async (gUser: GoogleUser) => {
    const desk = getActiveDesktop(gUser.sub);
    await activateDesktopBeforeBoot(desk);
    setUser(gUser);
    setMode('google');
    setAuthMode('google');
    setLastSavedAt(desk.lastCloudSyncAt);
    setHasUnsavedChanges(!desk.lastCloudSyncAt);
    setPendingCloudChoices(null);
    setBootReady(true);
  };

  const handleContinueWithGoogle = async () => {
    if (busyRef.current) return;
    setError(null);
    if (!clientId.trim()) {
      setError('Google Sign-In is not configured (missing GOOGLE_CLIENT_ID).');
      return;
    }
    setBusySync(true);
    try {
      const tok = await signInWithGoogle(clientId);
      setUser(tok.user);
      const cloudEntries = await listCloudDesktops(tok.accessToken);
      const latestEntry = cloudEntries[0];

      if (latestEntry) {
        await pullDesktopFromCloud(latestEntry, tok.user.sub, tok.accessToken, setProgress);
        setMode('google');
        setAuthMode('google');
        setLastSavedAt(latestEntry.manifest.updatedAt);
        setHasUnsavedChanges(false);
        try { sessionStorage.setItem(AUTO_UNLOCK_KEY, '1'); } catch { /* ignore */ }
        window.location.reload();
        return;
      }

      await enterGoogleDesktop(tok.user);
      // Persist Google profile for future lock-screen display
      const savedProf = await saveRememberedProfile({
        lastLoginMethod: 'google',
        googleProfile: tok.user,
      }).catch(() => null);
      if (savedProf) setRememberedProfile(savedProf);
      // Scenario C: Drive is empty — upload existing local workspace as initial cloud backup
      try {
        const desk = getActiveDesktop(tok.user.sub);
        const uploaded = await saveDesktopToCloud(desk, tok.accessToken, setProgress);
        setLastSavedAt(uploaded.updatedAt);
        setHasUnsavedChanges(false);
      } catch {
        // Non-blocking: local workspace stays intact and will retry on next sync
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} You can still click "Use in Browser" to access your local desktop.`
          : 'Google Sign-In failed. You can still use your browser desktop.'
      );
    } finally {
      setBusySync(false);
      setProgress(null);
    }
  };

  const handlePullAndEnter = async (entry: CloudDesktopEntry) => {
    if (!pendingCloudChoices || busyRef.current) return;
    setError(null);
    setBusySync(true);
    try {
      await pullDesktopFromCloud(entry, pendingCloudChoices.user.sub, pendingCloudChoices.token, setProgress);
      setUser(pendingCloudChoices.user);
      setMode('google');
      setAuthMode('google');
      setLastSavedAt(entry.manifest.updatedAt);
      setHasUnsavedChanges(false);
      try {
        sessionStorage.setItem(AUTO_UNLOCK_KEY, '1');
      } catch { /* ignore */ }
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load desktop from Drive.');
    } finally {
      setBusySync(false);
      setProgress(null);
    }
  };

  const handleSaveToDrive = useCallback(async () => {
    if (busyRef.current || mode === 'guest') return;
    setMenuOpen(false);
    setError(null);
    setStatusNote(null);
    if (!clientId.trim()) {
      setError('Google Sign-In is not configured (missing GOOGLE_CLIENT_ID).');
      return;
    }
    setBusySync(true);
    try {
      const res = await saveCurrentDesktopToDrive(clientId, setProgress);
      setUser(res.user);
      setMode('google');
      setLastSavedAt(res.manifest.updatedAt);
      setHasUnsavedChanges(false);
      setStatusNote('Saved to Google Drive');
      scheduleTimer(() => setStatusNote(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save to Drive failed.');
    } finally {
      setBusySync(false);
      setProgress(null);
    }
  }, [clientId, mode, scheduleTimer, setBusySync]);

  const handleCheckSync = useCallback(async () => {
    if (busyRef.current || mode === 'guest') return;
    setMenuOpen(false);
    setError(null);
    setStatusNote(null);
    if (!clientId.trim()) return;
    setBusySync(true);
    try {
      const res = await checkAndSyncWithDrive(clientId, setProgress, hasUnsavedRef.current);
      if (res.status === 'up-to-date') {
        setLastSavedAt(res.lastSavedAt);
        setHasUnsavedChanges(false);
        setStatusNote('Already up to date');
        notifySavedSuccess('Up to date', 'Already synced with Google Drive.');
        scheduleTimer(() => setStatusNote(null), 3500);
      } else if (res.status === 'pulled') {
        setLastSavedAt(res.updatedAt);
        setHasUnsavedChanges(false);
        setStatusNote(`Synced from ${res.deviceLabel} — reloading...`);
        try { sessionStorage.setItem(AUTO_UNLOCK_KEY, '1'); } catch { /* ignore */ }
        scheduleTimer(() => location.reload(), 600);
      } else {
        setLastSavedAt(res.updatedAt);
        setHasUnsavedChanges(false);
        setStatusNote('Synced to Google Drive');
        scheduleTimer(() => setStatusNote(null), 3500);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check Sync failed.');
    } finally {
      setBusySync(false);
      setProgress(null);
    }
  }, [clientId, mode, scheduleTimer, setBusySync]);

  const handleCheckForOsUpdate = useCallback(async () => {
    setMenuOpen(false);
    dismissIslandNotification('os-update-check');
    if (offlinePreparation() === 'update-waiting') {
      openRestartPrompt();
      return;
    }
    const result = await checkOfflineUpdate();
    if (offlinePreparation() === 'update-waiting') {
      openRestartPrompt();
      return;
    }
    pushIslandNotification({
      id: 'os-update-check',
      kind: /update/i.test(result) && !/unchanged|complete/i.test(result) ? 'update' : 'info',
      title: result || 'You are on the latest version.',
      dismissible: true,
    });
  }, []);

  const saveBeforeLeave = async (): Promise<boolean> => {
    if (mode !== 'google' || !hasUnsavedRef.current || !clientId.trim()) return true;
    setBusySync(true);
    try {
      const res = await saveCurrentDesktopToDrive(clientId, setProgress);
      setLastSavedAt(res.manifest.updatedAt);
      setHasUnsavedChanges(false);
      return true;
    } catch (err) {
      setError(
        err instanceof Error
          ? `Sync failed before leaving: ${err.message}`
          : 'Could not save to Google Drive before leaving.'
      );
      return false;
    } finally {
      setBusySync(false);
      setProgress(null);
    }
  };

  const clearSessionAndLock = () => {
    signOutGoogle();
    setUser(null);
    setMode(null);
    setBootReady(false);
  };

  const handleLockScreen = async () => {
    if (busyRef.current) return;
    setMenuOpen(false);
    const saved = await saveBeforeLeave();
    if (!saved) return;
    setBootReady(false);
  };

  const handleSignOut = async () => {
    if (busyRef.current) return;
    setMenuOpen(false);
    const saved = await saveBeforeLeave();
    if (!saved) return;
    clearSessionAndLock();
    location.reload();
  };

  const handleRestart = async () => {
    if (busyRef.current) return;
    setMenuOpen(false);
    const saved = await saveBeforeLeave();
    if (!saved) return;
    clearSessionAndLock();
    setPowerState('restarting');
    scheduleTimer(() => location.reload(), 1000);
  };

  const handleShutdown = async () => {
    if (busyRef.current) return;
    setMenuOpen(false);
    const saved = await saveBeforeLeave();
    if (!saved) return;
    clearSessionAndLock();
    setPowerState('shutdown');
  };

  const isUpToDate = mode === 'google' && lastSavedAt !== null && !hasUnsavedChanges;

  const menuItemStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    padding: '7px 10px',
    borderRadius: '8px',
    border: 'none',
    background: 'transparent',
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: '12.5px',
    fontWeight: 450,
    cursor: 'pointer',
    textAlign: 'left',
  };

  useEffect(() => {
    if (!bootReady || !error) return;
    pushIslandNotification({
      id: 'account-error',
      kind: 'error',
      title: error,
      dismissible: true,
    });
    setError(null);
  }, [bootReady, error]);

  useEffect(() => {
    if (!bootReady) return;
    void cleanupEmptyRetainedWorkspaces();
    if (hasPendingDriveUpdatePrompt()) {
      pushIslandNotification({
        id: 'drive-merge-update',
        kind: 'update',
        title: 'Merged Browser + Google Drive',
        body: 'Browser and Google Drive data are combined here. Tap Update to Drive to sync both.',
        actionLabel: 'Update to Drive',
        onAction: () => {
          dismissIslandNotification('drive-merge-update');
          clearPendingDriveUpdatePrompt();
          window.dispatchEvent(new CustomEvent('study-trigger-drive-sync'));
        },
      });
    }
    const onTriggerSync = () => { void handleSaveToDrive(); };
    window.addEventListener('study-trigger-drive-sync', onTriggerSync);
    return () => { window.removeEventListener('study-trigger-drive-sync', onTriggerSync); };
  }, [bootReady]);

  if (powerState === 'restarting') {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 99999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#000000', color: '#f8fafc', gap: '16px', fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif' }}>
        <RotateCcw size={28} opacity={0.8} />
        <div style={{ fontSize: '13px', opacity: 0.7, letterSpacing: '0.2px' }}>Restarting…</div>
      </div>
    );
  }

  if (powerState === 'shutdown') {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 99999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#000000', color: 'rgba(255,255,255,0.55)', gap: '16px', fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif' }}>
        <button
          type="button"
          onClick={() => setPowerState('on')}
          style={{ width: '58px', height: '58px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.18)', background: 'rgba(255,255,255,0.06)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          title="Turn On Study Desktop"
        >
          <Power size={24} />
        </button>
        <div style={{ fontSize: '12px' }}>Click Power to start Study Desktop</div>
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
          padding: '56px 24px 36px',
          backgroundImage: 'linear-gradient(180deg, rgba(10, 15, 28, 0.34) 0%, rgba(10, 15, 28, 0.18) 50%, rgba(6, 10, 20, 0.58) 100%), url(./lake.svg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          color: '#ffffff',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif',
          userSelect: 'none',
        }}
      >
        <div style={{ textAlign: 'center', textShadow: '0 4px 24px rgba(0, 0, 0, 0.32)' }}>
          <div style={{ fontSize: '20px', fontWeight: 500, opacity: 0.92, letterSpacing: '-0.2px' }}>{dateStr}</div>
          <div style={{ fontSize: '88px', fontWeight: 600, letterSpacing: '-3px', lineHeight: 1.02, opacity: 0.94 }}>{timeStr}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', maxWidth: '280px', marginBottom: '8px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '999px',
              marginBottom: '10px',
              background: 'rgba(255, 255, 255, 0.22)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1.5px solid rgba(255, 255, 255, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
            }}
          >
            {user?.picture ? (
              <img src={user.picture} alt={user.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <User size={24} color="#fff" />
            )}
          </div>

          <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '14px', textShadow: '0 2px 10px rgba(0,0,0,0.4)' }}>
            {user ? user.name : 'Study Desktop'}
          </div>

          {pendingCloudChoices ? (
            <div
              style={{
                width: '100%',
                borderRadius: '16px',
                padding: '12px',
                background: 'rgba(15, 23, 42, 0.56)',
                backdropFilter: 'blur(24px)',
                WebkitBackdropFilter: 'blur(24px)',
                border: '1px solid rgba(255,255,255,0.22)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '11.5px', opacity: 0.85, textAlign: 'center' }}>
                Select a desktop from your Drive (merges safely with local)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '150px', overflowY: 'auto' }}>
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
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: '1px solid rgba(255,255,255,0.18)',
                      background: 'rgba(255,255,255,0.12)',
                      color: '#fff',
                      cursor: 'pointer',
                      fontSize: '12px',
                      textAlign: 'left',
                    }}
                  >
                    <span>
                      <strong>{entry.manifest.desktopName}</strong>
                      <br />
                      <small style={{ opacity: 0.78 }}>{entry.manifest.deviceLabel} · {formatShortTime(entry.manifest.updatedAt)}</small>
                    </span>
                    <CloudDownload size={14} />
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void enterGoogleDesktop(pendingCloudChoices.user)}
                style={{ width: '100%', padding: '7px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.24)', background: 'transparent', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
              >
                Use local copy instead
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', width: '250px' }}>
              {promptingBrowserName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void unlockWithLocal(browserNameInput.trim() || 'Browser User');
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    padding: '12px',
                    borderRadius: '14px',
                    background: 'rgba(15, 23, 42, 0.65)',
                    border: '1px solid rgba(255, 255, 255, 0.22)',
                    backdropFilter: 'blur(20px)',
                    WebkitBackdropFilter: 'blur(20px)',
                  }}
                >
                  <label htmlFor="browser-profile-name-input" style={{ fontSize: '11.5px', color: 'rgba(255,255,255,0.88)', fontWeight: 500 }}>
                    Your name for Browser Workspace
                  </label>
                  <input
                    id="browser-profile-name-input"
                    type="text"
                    value={browserNameInput}
                    onChange={(e) => setBrowserNameInput(e.target.value)}
                    placeholder="e.g. Dinesh"
                    autoFocus
                    maxLength={64}
                    style={{
                      height: '32px',
                      borderRadius: '8px',
                      border: '1px solid rgba(255,255,255,0.28)',
                      background: 'rgba(255,255,255,0.12)',
                      color: '#ffffff',
                      padding: '0 10px',
                      fontSize: '12.5px',
                      outline: 'none',
                    }}
                  />
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="submit"
                      disabled={busy}
                      style={{
                        flex: 1,
                        height: '32px',
                        borderRadius: '999px',
                        border: 'none',
                        background: 'rgba(255,255,255,0.92)',
                        color: '#0f172a',
                        fontWeight: 600,
                        fontSize: '12px',
                        cursor: 'pointer',
                      }}
                    >
                      Continue with Browser
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromptingBrowserName(false)}
                      style={{
                        height: '32px',
                        padding: '0 10px',
                        borderRadius: '999px',
                        border: '1px solid rgba(255,255,255,0.24)',
                        background: 'transparent',
                        color: '#ffffff',
                        fontSize: '11.5px',
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {rememberedProfile.lastLoginMethod === 'browser' && rememberedProfile.browserProfile ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void unlockWithLocal(rememberedProfile.browserProfile?.name)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '7px',
                          width: '100%',
                          height: '36px',
                          borderRadius: '999px',
                          border: '1px solid rgba(255, 255, 255, 0.5)',
                          background: 'rgba(255, 255, 255, 0.92)',
                          color: '#0f172a',
                          fontWeight: 600,
                          fontSize: '12.5px',
                          cursor: 'pointer',
                          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.22)',
                        }}
                      >
                        <HardDrive size={13} />
                        Continue with Browser — {rememberedProfile.browserProfile.name}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleContinueWithGoogle()}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '7px',
                          width: '100%',
                          height: '34px',
                          borderRadius: '999px',
                          border: '1px solid rgba(255, 255, 255, 0.28)',
                          background: 'rgba(255, 255, 255, 0.16)',
                          backdropFilter: 'blur(20px)',
                          WebkitBackdropFilter: 'blur(20px)',
                          color: '#ffffff',
                          fontWeight: 500,
                          fontSize: '12.5px',
                          cursor: 'pointer',
                        }}
                      >
                        <LogIn size={14} />
                        {rememberedProfile.googleProfile?.name
                          ? `Continue with Google — ${rememberedProfile.googleProfile.name}`
                          : 'Continue with Google'}
                        <InfoTip text="Sign in with your Google account to sync your workspace to Google Drive across laptop and mobile." />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleContinueWithGoogle()}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '7px',
                          width: '100%',
                          height: '36px',
                          borderRadius: '999px',
                          border: '1px solid rgba(255, 255, 255, 0.5)',
                          background: 'rgba(255, 255, 255, 0.92)',
                          color: '#0f172a',
                          fontWeight: 600,
                          fontSize: '12.5px',
                          cursor: 'pointer',
                          paddingInline: '12px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.22)',
                        }}
                      >
                        <LogIn size={14} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {rememberedProfile.googleProfile?.name
                            ? `Continue with Google — ${rememberedProfile.googleProfile.name}`
                            : 'Continue with Google'}
                        </span>
                        <InfoTip text="Sign in with your Google account to sync your workspace to Google Drive across laptop and mobile." />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void unlockWithLocal(rememberedProfile.browserProfile?.name)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '7px',
                          width: '100%',
                          height: '34px',
                          borderRadius: '999px',
                          border: '1px solid rgba(255, 255, 255, 0.28)',
                          background: 'rgba(255, 255, 255, 0.16)',
                          backdropFilter: 'blur(20px)',
                          WebkitBackdropFilter: 'blur(20px)',
                          color: '#ffffff',
                          fontWeight: 500,
                          fontSize: '12.5px',
                          cursor: 'pointer',
                        }}
                      >
                        <HardDrive size={13} />
                        {rememberedProfile.browserProfile?.name
                          ? `Continue with Browser — ${rememberedProfile.browserProfile.name}`
                          : 'Use in Browser'}
                        <InfoTip text="Use Study Desktop offline in this browser without signing in. Your existing browser data opens safely." />
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {!pendingCloudChoices && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', width: '250px', marginTop: '9px' }}>
              <button
                type="button"
                disabled={busy}
                onClick={handleStartGuest}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '7px',
                  width: '100%',
                  height: '34px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255, 255, 255, 0.24)',
                  background: 'rgba(255, 255, 255, 0.10)',
                  backdropFilter: 'blur(20px)',
                  WebkitBackdropFilter: 'blur(20px)',
                  color: '#ffffff',
                  fontWeight: 500,
                  fontSize: '12.5px',
                  cursor: 'pointer',
                }}
              >
                <User size={13} />
                Guest Mode (Temporary) <InfoTip text="Opens a fresh temporary workspace like Guest mode. Temporary data is deleted when you exit without touching your saved browser or Drive data." />
              </button>

              <input
                id="study-desktop-dc-restore-input"
                type="file"
                accept=".dc"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setError(null);
                  setBusy(true);
                  void restoreFromLocalDcFile(file, setProgress)
                    .then(() => {
                      try { sessionStorage.setItem(AUTO_UNLOCK_KEY, '1'); } catch {}
                      window.location.reload();
                    })
                    .catch((err) => {
                      setError(err instanceof Error ? err.message : 'Failed to restore .dc file.');
                      setBusy(false);
                      setProgress(null);
                    });
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => document.getElementById('study-desktop-dc-restore-input')?.click()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '7px',
                  width: '100%',
                  height: '34px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255, 255, 255, 0.28)',
                  background: 'rgba(255, 255, 255, 0.14)',
                  backdropFilter: 'blur(20px)',
                  WebkitBackdropFilter: 'blur(20px)',
                  color: '#ffffff',
                  fontWeight: 500,
                  fontSize: '12.5px',
                  cursor: 'pointer',
                }}
              >
                <CloudDownload size={13} />
                Restore from .dc File <InfoTip text="Select a saved .dc backup file from your device to restore your workspace directly." />
              </button>
            </div>
          )}

          {progress && <div style={{ marginTop: '10px', fontSize: '12px', textShadow: '0 1px 6px rgba(0,0,0,0.5)' }}>{progress.message} ({progress.percent}%)</div>}
          {error && (
            <div style={{ marginTop: '10px', display: 'inline-flex', alignItems: 'center', gap: '8px', maxWidth: '300px', padding: '6px 10px', borderRadius: '10px', background: 'rgba(127, 29, 29, 0.72)', border: '1px solid rgba(254, 202, 202, 0.35)', fontSize: '12px', color: '#fecaca', textAlign: 'center', textShadow: '0 1px 4px rgba(0,0,0,0.5)' }}>
              <span>{error}</span>
              <button type="button" aria-label="Dismiss error" onClick={() => setError(null)} style={{ background: 'none', border: 'none', color: '#fecaca', padding: 0, cursor: 'pointer', display: 'inline-flex', flexShrink: 0 }}>
                <X size={13} />
              </button>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '20px', marginTop: '22px', opacity: 0.85 }}>
            <button type="button" disabled={busy} onClick={handleRestart} style={{ background: 'none', border: 'none', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '11.5px', textShadow: '0 1px 4px rgba(0,0,0,0.4)' }}>
              <RotateCcw size={13} /> Restart <InfoTip text="Restarts Study Desktop cleanly without deleting any of your saved data." />
            </button>
            <button type="button" disabled={busy} onClick={handleShutdown} style={{ background: 'none', border: 'none', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '11.5px', textShadow: '0 1px 4px rgba(0,0,0,0.4)' }}>
              <Power size={13} /> Shut Down <InfoTip text="Closes the desktop to a standby screen. Click the Power button to turn it back on." />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const displayProfileName =
    mode === 'guest'
      ? 'Guest Mode (Temporary)'
      : mode === 'google' && user
        ? user.name
        : (rememberedProfile.browserProfile?.name || rememberedProfile.googleProfile?.name || 'D').trim();
  const displayProfileInitial = (mode === 'guest' ? 'G' : (displayProfileName[0] || 'D')).toUpperCase();

  const renderAccountMenuBody = () => (
    <>
      <div style={{ padding: '6px 10px 8px', borderBottom: '1px solid rgba(255,255,255,0.1)', marginBottom: '4px' }}>
        <div style={{ fontSize: '12.5px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {mode === 'guest'
            ? 'Guest Mode (Temporary)'
            : mode === 'google' && user
              ? user.name
              : rememberedProfile.browserProfile?.name
                ? `${rememberedProfile.browserProfile.name} (Browser)`
                : 'Browser Workspace'}
        </div>
        <div style={{ fontSize: '11px', opacity: 0.72, marginTop: '2px' }}>
          {mode === 'guest'
            ? 'Temporary session · Not synced'
            : isUpToDate
              ? `Already up to date · ${formatShortTime(lastSavedAt)}`
              : `Last saved: ${formatShortTime(lastSavedAt)}`}
        </div>
      </div>

      {mode === 'guest' ? (
        <button type="button" role="menuitem" disabled={busy} onClick={handleExitGuest} style={{ ...menuItemStyle, color: '#fde68a' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
            <LogOut size={14} />
            <span>Exit Guest Mode</span>
          </span>
          <InfoTip place="bottom" text="Closes Guest Mode, deletes temporary guest data, and returns to your saved workspace." />
        </button>
      ) : (
        <>
          <button type="button" role="menuitem" disabled={busy} onClick={() => void handleSaveToDrive()} style={menuItemStyle}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
              <CloudUpload size={14} color="#34d399" />
              <span>{mode === 'google' ? (isUpToDate ? 'Sync to Drive (Up to date)' : 'Sync to Drive') : 'Sync to Drive'}</span>
            </span>
            <InfoTip place="bottom" text="Backs up and saves your current desktop data to Google Drive." />
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => void handleCheckForOsUpdate()}
            style={menuItemStyle}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
              <RefreshCw size={13} />
              <span>Check for OS Update</span>
            </span>
            <InfoTip place="bottom" text="Checks for a newer Study Desktop app update without needing Google Drive." />
          </button>
        </>
      )}

      <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '4px 0' }} />

      <button type="button" role="menuitem" disabled={busy} onClick={handleLockScreen} style={menuItemStyle}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
          <Lock size={13} />
          <span>Lock Screen</span>
        </span>
        <InfoTip place="bottom" text="Locks the desktop and returns to the login screen. Your data stays safe." />
      </button>

      {mode !== 'guest' && (
        <button type="button" role="menuitem" disabled={busy} onClick={handleSignOut} style={{ ...menuItemStyle, color: '#fca5a5' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
            <LogOut size={13} />
            <span>Sign Out</span>
          </span>
          <InfoTip place="bottom" text="Logs out of this session and returns to the login screen. Your saved data stays safe." />
        </button>
      )}

      <button type="button" role="menuitem" disabled={busy} onClick={handleRestart} style={menuItemStyle}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
          <RotateCcw size={13} />
          <span>Restart</span>
        </span>
        <InfoTip text="Restarts Study Desktop cleanly without deleting any of your saved data." />
      </button>

      <button type="button" role="menuitem" disabled={busy} onClick={handleShutdown} style={menuItemStyle}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
          <Power size={13} />
          <span>Shut Down</span>
        </span>
        <InfoTip text="Closes the desktop to a standby screen. Click the Power button to turn it back on." />
      </button>
    </>
  );

  const accountMenuApi: AccountMenuApi = {
    mode,
    user,
    profileName: displayProfileName,
    profileInitial: displayProfileInitial,
    busy,
    isUpToDate,
    renderMenuBody: renderAccountMenuBody,
  };

  return (
    <AccountMenuContext.Provider value={accountMenuApi}>
      {children}

      <div
        className="mac-top-account-bar"
        style={{
          position: 'fixed',
          top: 'max(8px, env(safe-area-inset-top))',
          right: 'max(60px, calc(env(safe-area-inset-right) + 52px))',
          zIndex: 9000,
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        {mode === 'guest' && (
          <button
            type="button"
            disabled={busy}
            onClick={handleExitGuest}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 11px',
              borderRadius: '999px',
              border: '1px solid rgba(251, 191, 36, 0.45)',
              background: 'rgba(120, 53, 15, 0.72)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              color: '#fef3c7',
              fontWeight: 500,
              fontSize: '11.5px',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
            }}
          >
            <User size={13} />
            Guest Mode · Exit
          </button>
        )}
        {mode === 'local' && (
          <button
            type="button"
            className="mac-top-save-drive-pill"
            disabled={busy}
            onClick={() => void handleSaveToDrive()}
            title="Sign in with Google and save to your Drive"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 11px',
              borderRadius: '999px',
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(20, 24, 34, 0.72)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              color: '#ffffff',
              fontWeight: 500,
              fontSize: '11.5px',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
            }}
          >
            <CloudUpload size={13} color="#34d399" />
            Save to Drive <InfoTip place="bottom" text="Save your study data to Google Drive to sync across laptop and mobile." />
          </button>
        )}

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title={user ? `${user.name} · Account & System` : 'Account & System'}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '999px',
              border: '1px solid rgba(255,255,255,0.26)',
              background: mode === 'google' ? 'linear-gradient(180deg, #1d74d8, #0d4fa6)' : 'rgba(20, 24, 34, 0.78)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              padding: 0,
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(0,0,0,0.24)',
            }}
          >
            {mode === 'google' && user?.picture ? (
              <img src={user.picture} alt={user.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : mode === 'google' && user?.name ? (
              <span style={{ fontWeight: 700, fontSize: '13px', letterSpacing: '-0.02em' }}>{user.name.trim().charAt(0).toUpperCase()}</span>
            ) : (
              <User size={14} />
            )}
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Account and system menu"
              style={{
                position: 'absolute',
                top: '36px',
                right: 0,
                width: '232px',
                borderRadius: '14px',
                padding: '6px',
                background: 'rgba(24, 28, 40, 0.92)',
                backdropFilter: 'blur(24px)',
                WebkitBackdropFilter: 'blur(24px)',
                border: '1px solid rgba(255,255,255,0.16)',
                boxShadow: '0 16px 40px rgba(0,0,0,0.48)',
                color: '#ffffff',
              }}
            >
              {renderAccountMenuBody()}
            </div>
          )}
        </div>
      </div>

    </AccountMenuContext.Provider>
  );
}

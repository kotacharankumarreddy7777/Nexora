import React from 'react';
import { CloudOff, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { PwaState } from './usePwaSync';

export function PwaStatusBar({ state, onSyncNow, onApplyUpdate }: {
  state: PwaState;
  onSyncNow: () => void;
  onApplyUpdate: () => void;
}) {
  return (
    <div className={'pwa-bar ' + (state.online ? 'online' : 'offline')} role="status" aria-live="polite">
      <span className="pwa-dot" />
      {state.online ? <Wifi size={14} /> : <WifiOff size={14} />}
      <span>
        {state.online ? 'Online' : 'Offline'}
        {state.queued > 0 ? ` · ${state.queued} change${state.queued === 1 ? '' : 's'} queued` : ''}
        {state.lastSync ? ` · synced ${state.lastSync}` : ''}
      </span>
      {state.queued > 0 && (
        <button type="button" className="pwa-btn" onClick={onSyncNow} disabled={state.syncing || !state.online}>
          <RefreshCw size={13} className={state.syncing ? 'spin' : ''} /> {state.syncing ? 'Syncing…' : 'Sync now'}
        </button>
      )}
      {!state.online && <span className="pwa-note"><CloudOff size={13} /> Changes save on this device and sync automatically.</span>}
      {state.updateAvailable && (
        <button type="button" className="pwa-btn update" onClick={onApplyUpdate}>
          Update available — reload
        </button>
      )}
    </div>
  );
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function InstallPrompt() {
  const [deferred, setDeferred] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = React.useState(false);
  const [installed, setInstalled] = React.useState(false);

  React.useEffect(() => {
    const onBefore = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => { setInstalled(true); setDeferred(null); };
    window.addEventListener('beforeinstallprompt', onBefore);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBefore);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return <div className="install-note">NEXORA Workspace is installed. Launch it from your Start menu or desktop.</div>;
  if (!deferred || dismissed) return null;

  const install = async () => {
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch { /* user dismissed */ }
    setDeferred(null);
  };

  return (
    <div className="install-banner" role="dialog" aria-label="Install NEXORA Workspace">
      <div>
        <b>Install NEXORA Workspace</b>
        <small>Run it like a desktop app with offline access. Chrome/Edge: use this button or the install icon in the address bar.</small>
      </div>
      <button type="button" className="btn primary small" onClick={() => void install()}>Install app</button>
      <button type="button" className="btn secondary small" onClick={() => setDismissed(true)}>Later</button>
    </div>
  );
}

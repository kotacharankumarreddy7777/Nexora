import { useEffect, useRef, useState } from 'react';
import { flushQueue, isOnline, loadQueue, type QueuedOp } from './offlineQueue';

export type PwaState = {
  online: boolean;
  queued: number;
  updateAvailable: boolean;
  syncing: boolean;
  lastSync: string;
};

type Sender = (op: QueuedOp) => Promise<void>;

export function usePwaSync(onSynced: () => void) {
  const [online, setOnline] = useState<boolean>(isOnline());
  const [queued, setQueued] = useState<number>(() => loadQueue().length);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState('');
  const waitingRef = useRef<ServiceWorker | null>(null);
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;

  const refreshQueued = () => setQueued(loadQueue().length);

  const runFlush = async (send: Sender) => {
    if (!isOnline()) return;
    setSyncing(true);
    try {
      const result = await flushQueue(send, () => refreshQueued());
      refreshQueued();
      if (result.sent > 0) {
        setLastSync(new Date().toLocaleTimeString());
        onSyncedRef.current();
      }
    } finally { setSyncing(false); }
  };

  useEffect(() => {
    const goOnline = () => { setOnline(true); refreshQueued(); };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'UPDATE_AVAILABLE') setUpdateAvailable(true);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg) return;
      if (reg.waiting) { waitingRef.current = reg.waiting; setUpdateAvailable(true); }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            waitingRef.current = installing;
            setUpdateAvailable(true);
          }
        });
      });
    }).catch(() => {});
    return () => {
      navigator.serviceWorker.removeEventListener('message', onMessage);
    };
  }, []);

  const applyUpdate = () => {
    const waiting = waitingRef.current;
    if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
    setUpdateAvailable(false);
    window.setTimeout(() => window.location.reload(), 400);
  };

  const state: PwaState = { online, queued, updateAvailable, syncing, lastSync };
  return { state, runFlush, applyUpdate, refreshQueued };
}

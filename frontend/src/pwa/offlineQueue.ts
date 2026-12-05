const QUEUE_KEY = 'md1106-offline-queue-v1';
const MAX_QUEUE = 100;

export type QueuedOp = {
  id: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  label: string;
  createdAt: number;
};

export function loadQueue(): QueuedOp[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveQueue(queue: QueuedOp[]): void {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch { /* storage full — drop silently */ }
}

export function enqueue(op: Omit<QueuedOp, 'id' | 'createdAt'>): QueuedOp {
  const queue = loadQueue();
  const item: QueuedOp = { ...op, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), createdAt: Date.now() };
  queue.push(item);
  saveQueue(queue.slice(-MAX_QUEUE));
  return item;
}

export function removeQueued(id: string): void {
  saveQueue(loadQueue().filter((q) => q.id !== id));
}

export function clearQueue(): void { saveQueue([]); }

export function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

// Replay queued writes against the backend. Returns counts; keeps failed ops queued.
export async function flushQueue(
  send: (op: QueuedOp) => Promise<void>,
  onFlushed?: (op: QueuedOp) => void,
): Promise<{ sent: number; remaining: number }> {
  if (!isOnline()) return { sent: 0, remaining: loadQueue().length };
  let sent = 0;
  const queue = [...loadQueue()];
  for (const op of queue) {
    try {
      await send(op);
      removeQueued(op.id);
      sent += 1;
      onFlushed?.(op);
    } catch {
      break; // stop at first failure to preserve order
    }
  }
  return { sent, remaining: loadQueue().length };
}

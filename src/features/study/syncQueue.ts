import type { Json } from '../../lib/database.types';
import { isRetryableError, toUserMessage } from '../../lib/errors';

/**
 * All writes of a study session go through this persistent queue, so studying
 * keeps working offline. Ops are sent strictly in order; a retryable failure
 * (network, 5xx, expired token) pauses the queue, any other failure drops the
 * op and is counted as failed.
 */

export interface SessionStartOp {
  kind: 'session_start';
  id: string;
  filter: Json;
  started_at: string;
}

export interface RateOp {
  kind: 'rate';
  client_id: string;
  card_id: string;
  level_id: string;
  score: number;
  is_top: boolean;
  duration_ms: number | null;
  session_id: string | null;
  reviewed_at: string;
}

export interface UndoOp {
  kind: 'undo';
  /** client_id of the review to undo. */
  client_id: string;
}

export interface SessionEndOp {
  kind: 'session_end';
  id: string;
  ended_at: string;
  card_count: number;
}

export type QueueOp = SessionStartOp | RateOp | UndoOp | SessionEndOp;

export interface SyncSnapshot {
  pending: number;
  failed: number;
  lastError: string | null;
  syncing: boolean;
}

export interface QueueStorage {
  load(): QueueOp[];
  save(ops: QueueOp[]): void;
}

export interface SyncQueue {
  enqueue(op: QueueOp): void;
  /** Removes a not-yet-sent rating. False if it was already sent (or is in flight). */
  cancelRate(clientId: string): boolean;
  flush(): Promise<void>;
  getSnapshot(): SyncSnapshot;
  subscribe(listener: () => void): () => void;
  clearFailed(): void;
  /** Stops sending and persisting (another instance takes over the storage). */
  dispose(): void;
}

export function createSyncQueue(storage: QueueStorage, execute: (op: QueueOp) => Promise<void>): SyncQueue {
  let ops = storage.load();
  let inFlight: QueueOp | null = null;
  let flushing: Promise<void> | null = null;
  let failed = 0;
  let lastError: string | null = null;
  let disposed = false;
  const listeners = new Set<() => void>();
  let snapshot: SyncSnapshot = { pending: ops.length, failed, lastError, syncing: false };

  const emit = () => {
    snapshot = { pending: ops.length, failed, lastError, syncing: flushing !== null };
    for (const l of listeners) l();
  };
  const persist = () => {
    if (disposed) return;
    storage.save(ops);
    emit();
  };

  async function run(): Promise<void> {
    while (ops.length > 0 && !disposed) {
      const op = ops[0]!;
      inFlight = op;
      try {
        await execute(op);
      } catch (err) {
        if (isRetryableError(err)) {
          inFlight = null;
          lastError = toUserMessage(err);
          return;
        }
        failed += 1;
        lastError = toUserMessage(err);
      }
      inFlight = null;
      // The op may have been removed meanwhile only if it wasn't in flight, so
      // it is still the first element.
      if (ops[0] === op) ops = ops.slice(1);
      persist();
    }
    lastError = failed > 0 ? lastError : null;
  }

  function flush(): Promise<void> {
    if (!flushing) {
      flushing = run().finally(() => {
        flushing = null;
        emit();
      });
      emit();
    }
    return flushing;
  }

  return {
    enqueue(op) {
      ops = [...ops, op];
      persist();
      void flush();
    },
    cancelRate(clientId) {
      const idx = ops.findIndex((o) => o.kind === 'rate' && o.client_id === clientId);
      if (idx < 0 || ops[idx] === inFlight) return false;
      ops = ops.filter((_, i) => i !== idx);
      persist();
      return true;
    },
    flush,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clearFailed() {
      failed = 0;
      lastError = null;
      emit();
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}

export function localQueueStorage(key: string): QueueStorage {
  return {
    load() {
      try {
        const raw = localStorage.getItem(key);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? (parsed as QueueOp[]) : [];
      } catch {
        return [];
      }
    },
    save(ops) {
      try {
        if (ops.length === 0) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(ops));
      } catch {
        // Quota exceeded: keep going in memory.
      }
    },
  };
}

import { useSyncExternalStore } from 'react';
import { onResume } from '../../lib/resume';
import { supabase } from '../../lib/supabase';
import { createSyncQueue, localQueueStorage, type QueueOp, type SyncQueue, type SyncSnapshot } from './syncQueue';

async function execute(op: QueueOp): Promise<void> {
  switch (op.kind) {
    case 'session_start': {
      const { error } = await supabase
        .from('study_sessions')
        .upsert({ id: op.id, filter: op.filter, started_at: op.started_at }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
      return;
    }
    case 'rate': {
      const { error } = await supabase.rpc('rate_card', {
        p_card_id: op.card_id,
        p_level_id: op.level_id,
        p_score: op.score,
        p_duration_ms: op.duration_ms,
        p_session_id: op.session_id,
        p_is_top: op.is_top,
        p_reviewed_at: op.reviewed_at,
        p_client_id: op.client_id,
      });
      if (error) throw error;
      return;
    }
    case 'undo': {
      const { data, error } = await supabase.from('reviews').select('id').eq('client_id', op.client_id).maybeSingle();
      if (error) throw error;
      if (!data) return; // never stored (or already undone)
      const res = await supabase.rpc('undo_review', { p_review_id: data.id });
      if (res.error) throw res.error;
      return;
    }
    case 'session_end': {
      const { error } = await supabase
        .from('study_sessions')
        .update({ ended_at: op.ended_at, card_count: op.card_count })
        .eq('id', op.id);
      if (error) throw error;
      return;
    }
  }
}

// One queue per signed-in user. It is created on first use, so writes never
// depend on the layout's effect having run first (effect order, a hot reload
// of this module in development). The layout adds background flushing.
let current: { userId: string; queue: SyncQueue } | null = null;
const listeners = new Set<() => void>();
const IDLE: SyncSnapshot = { pending: 0, failed: 0, lastError: null, syncing: false };
const notify = () => listeners.forEach((l) => l());

function ensureQueue(userId: string): SyncQueue {
  if (current?.userId === userId) return current.queue;
  current?.queue.dispose();
  const queue = createSyncQueue(localQueueStorage(`recall.syncQueue.${userId}`), execute);
  queue.subscribe(notify);
  current = { userId, queue };
  notify();
  return queue;
}

/** Background sync for the signed-in user: now, when back online, and every 30 s. */
export function startSync(userId: string): () => void {
  const flush = () => void ensureQueue(userId).flush();
  flush();
  window.addEventListener('online', flush);
  // Back in the foreground (phone): send what was rated before the app was suspended.
  const stopResume = onResume(flush, 0);
  const timer = window.setInterval(() => {
    if (ensureQueue(userId).getSnapshot().pending > 0) flush();
  }, 30_000);
  return () => {
    window.removeEventListener('online', flush);
    stopResume();
    window.clearInterval(timer);
    // Sign-out or user switch: stop this user's queue. Pending ops stay in
    // localStorage and are sent on the next sign-in.
    if (current?.userId === userId) {
      current.queue.dispose();
      current = null;
      notify();
    }
  };
}

export function getSyncQueue(userId: string): SyncQueue {
  return ensureQueue(userId);
}

export function useSyncStatus(): SyncSnapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current?.queue.getSnapshot() ?? IDLE,
  );
}

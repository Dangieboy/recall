import { describe, expect, it, vi } from 'vitest';
import { createSyncQueue, type QueueOp, type QueueStorage } from './syncQueue';

function memoryStorage(initial: QueueOp[] = []): QueueStorage & { ops: QueueOp[] } {
  const s = {
    ops: initial,
    load: () => s.ops,
    save: (ops: QueueOp[]) => {
      s.ops = ops;
    },
  };
  return s;
}

const rate = (id: string): QueueOp => ({
  kind: 'rate',
  client_id: id,
  card_id: 'c',
  level_id: 'l',
  score: 0,
  is_top: false,
  duration_ms: null,
  session_id: null,
  reviewed_at: '2026-01-01T00:00:00Z',
});

describe('sync queue', () => {
  it('sends ops in order and empties the storage', async () => {
    const sent: string[] = [];
    const storage = memoryStorage();
    const q = createSyncQueue(storage, async (op) => {
      sent.push(op.kind === 'rate' ? op.client_id : op.kind);
    });
    q.enqueue(rate('1'));
    q.enqueue(rate('2'));
    await q.flush();
    expect(sent).toEqual(['1', '2']);
    expect(storage.ops).toEqual([]);
    expect(q.getSnapshot()).toMatchObject({ pending: 0, failed: 0 });
  });

  it('pauses on network errors and resumes later', async () => {
    let online = false;
    const execute = vi.fn(async () => {
      if (!online) throw new TypeError('Failed to fetch');
    });
    const storage = memoryStorage([rate('1')]);
    const q = createSyncQueue(storage, execute);
    await q.flush();
    expect(q.getSnapshot().pending).toBe(1);
    expect(storage.ops).toHaveLength(1);

    online = true;
    await q.flush();
    expect(q.getSnapshot().pending).toBe(0);
  });

  it('drops ops with permanent errors and counts them', async () => {
    const q = createSyncQueue(memoryStorage([rate('1'), rate('2')]), async (op) => {
      if (op.kind === 'rate' && op.client_id === '1') throw { code: 'P0002', message: 'card not found' };
    });
    await q.flush();
    expect(q.getSnapshot()).toMatchObject({ pending: 0, failed: 1 });
    q.clearFailed();
    expect(q.getSnapshot().failed).toBe(0);
  });

  it('cancels unsent ratings but not ones in flight', async () => {
    let release!: () => void;
    const q = createSyncQueue(memoryStorage(), () => new Promise<void>((r) => (release = r)));
    q.enqueue(rate('1')); // starts sending immediately
    q.enqueue(rate('2'));
    expect(q.cancelRate('1')).toBe(false);
    expect(q.cancelRate('2')).toBe(true);
    expect(q.getSnapshot().pending).toBe(1);
    release();
    await q.flush();
    expect(q.getSnapshot().pending).toBe(0);
  });
});

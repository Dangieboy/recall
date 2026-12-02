import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasUnsavedWork, isUpdate, RUNNING_VERSION, versionUrl, watchForUpdates } from './appUpdate';
import { emitResumeForTest, onResume } from './resume';
import { useQuery } from './useQuery';

describe('onResume', () => {
  it('throttles per subscriber', () => {
    let now = 1000;
    const calls: number[] = [];
    const stop = onResume(() => calls.push(now), 30_000, () => now);
    emitResumeForTest(); // too soon after subscribing
    now += 31_000;
    emitResumeForTest();
    now += 5_000;
    emitResumeForTest(); // throttled
    now += 30_000;
    emitResumeForTest();
    stop();
    now += 60_000;
    emitResumeForTest(); // unsubscribed
    expect(calls).toEqual([32_000, 67_000]);
  });

  it('fires on visibility change to visible', () => {
    const fn = vi.fn();
    const stop = onResume(fn, 0);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fn).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('app update', () => {
  it('builds the version URL next to index.html', () => {
    expect(versionUrl('https://x.github.io/recall/#/decks')).toBe('https://x.github.io/recall/version.json');
    expect(versionUrl('https://x.github.io/recall/index.html?code=1#/study')).toBe('https://x.github.io/recall/version.json');
    expect(versionUrl('http://localhost:5173/')).toBe('http://localhost:5173/version.json');
  });

  it('compares versions', () => {
    expect(isUpdate(null, 'a')).toBe(false);
    expect(isUpdate('a', 'a')).toBe(false);
    expect(isUpdate('b', 'a')).toBe(true);
  });

  it('treats the card editor as unsaved work', () => {
    expect(hasUnsavedWork('#/cards/new')).toBe(true);
    expect(hasUnsavedWork('#/cards/123e4567')).toBe(true);
    expect(hasUnsavedWork('#/cards')).toBe(false);
    expect(hasUnsavedWork('#/cards?q=x')).toBe(false);
    expect(hasUnsavedWork('#/study/session')).toBe(false);
  });

  describe('watchForUpdates', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] }));
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      window.location.hash = '';
    });

    const serve = (version: string) =>
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version }), { status: 200 })));

    it('stays quiet while the deployed version is the running one', async () => {
      serve(RUNNING_VERSION);
      const onAvailable = vi.fn();
      const w = watchForUpdates(onAvailable, vi.fn());
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(onAvailable).not.toHaveBeenCalled();
      w.stop();
    });

    it('reports an update and applies it on the next resume', async () => {
      serve('newer-build');
      const onAvailable = vi.fn();
      const reload = vi.fn();
      const w = watchForUpdates(onAvailable, reload);
      await vi.advanceTimersByTimeAsync(5000);
      expect(onAvailable).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(61_000);
      emitResumeForTest();
      expect(reload).toHaveBeenCalledTimes(1);
      w.stop();
    });

    it('does not reload over an open card editor', async () => {
      serve('newer-build');
      const reload = vi.fn();
      window.location.hash = '#/cards/new';
      const w = watchForUpdates(vi.fn(), reload);
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(61_000);
      emitResumeForTest();
      expect(reload).not.toHaveBeenCalled();
      w.stop();
    });

    it('ignores network errors', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
      const onAvailable = vi.fn();
      const w = watchForUpdates(onAvailable, vi.fn());
      await vi.advanceTimersByTimeAsync(5000);
      expect(onAvailable).not.toHaveBeenCalled();
      w.stop();
    });
  });
});

describe('useQuery refetchOnResume', () => {
  function Probe({ fn }: { fn: () => Promise<string> }) {
    const q = useQuery(fn, [], { refetchOnResume: true });
    return (
      <div>
        <span data-testid="data">{q.data ?? '-'}</span>
        <span data-testid="loading">{String(q.loading)}</span>
        <span data-testid="error">{q.error ? 'error' : 'none'}</span>
      </div>
    );
  }

  it('reloads quietly and keeps data when the quiet reload fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const fn = vi.fn<() => Promise<string>>().mockResolvedValueOnce('v1').mockResolvedValueOnce('v2').mockRejectedValueOnce(new Error('offline'));
      render(<Probe fn={fn} />);
      await waitFor(() => expect(screen.getByTestId('data')).toHaveTextContent('v1'));

      vi.setSystemTime(Date.now() + 31_000);
      act(() => emitResumeForTest());
      // No loading flash during a quiet reload.
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
      await waitFor(() => expect(screen.getByTestId('data')).toHaveTextContent('v2'));

      vi.setSystemTime(Date.now() + 31_000);
      act(() => emitResumeForTest());
      await waitFor(() => expect(fn).toHaveBeenCalledTimes(3));
      expect(screen.getByTestId('data')).toHaveTextContent('v2');
      expect(screen.getByTestId('error')).toHaveTextContent('none');
    } finally {
      vi.useRealTimers();
    }
  });
});

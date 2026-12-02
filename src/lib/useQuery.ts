import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { onResume } from './resume';

export interface QueryState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
  setData: (updater: (prev: T | undefined) => T | undefined) => void;
}

export interface QueryOptions {
  /**
   * Reload quietly when the app comes back to the foreground or online, so
   * changes made on another device show up. A failed quiet reload keeps the
   * current data and shows no error.
   */
  refetchOnResume?: boolean;
}

/**
 * Minimal async data hook: runs `fn` when deps change, ignores stale results.
 * Keeps the previous data while reloading so lists don't flash.
 */
export function useQuery<T>(fn: () => Promise<T>, deps: DependencyList, options: QueryOptions = {}): QueryState<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const silentRef = useRef(false);

  useEffect(() => {
    let active = true;
    const silent = silentRef.current;
    silentRef.current = false;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    fnRef.current().then(
      (result) => {
        if (!active) return;
        setDataState(result);
        setError(null);
        setLoading(false);
      },
      (err: unknown) => {
        if (!active) return;
        if (!silent) setError(err);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const refetchOnResume = options.refetchOnResume ?? false;
  useEffect(() => {
    if (!refetchOnResume) return;
    return onResume(() => {
      silentRef.current = true;
      setTick((n) => n + 1);
    });
  }, [refetchOnResume]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const setData = useCallback((updater: (prev: T | undefined) => T | undefined) => setDataState(updater), []);
  return { data, error, loading, reload, setData };
}

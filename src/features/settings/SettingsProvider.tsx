import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { onResume } from '../../lib/resume';
import { DEFAULT_SETTINGS, type Settings } from '../../lib/settings';
import { useAuth } from '../auth/AuthContext';
import { fetchSettings, readCachedSettings, saveSettings, writeCachedSettings } from './settingsApi';
import { SettingsContext, type SettingsState } from './SettingsContext';

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [settings, setSettings] = useState<Settings | null>(() => (userId ? readCachedSettings(userId) : null));
  const [loadError, setLoadError] = useState<unknown>(null);

  // Load on start and again when the app resumes (changes from another device).
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const load = (quiet: boolean) =>
      fetchSettings()
        .then((s) => {
          if (!active) return;
          // Keep the same object if nothing changed: the settings form resets on a new one.
          setSettings((prev) => (prev && JSON.stringify(prev) === JSON.stringify(s) ? prev : s));
          writeCachedSettings(userId, s);
          setLoadError(null);
        })
        .catch((err: unknown) => {
          if (!active || quiet) return;
          setLoadError(err);
          setSettings((prev) => prev ?? DEFAULT_SETTINGS);
        });
    void load(false);
    const stop = onResume(() => void load(true));
    return () => {
      active = false;
      stop();
    };
  }, [userId]);

  const save = useCallback(
    async (next: Settings) => {
      await saveSettings(userId, settings ?? DEFAULT_SETTINGS, next);
      setSettings(next);
      writeCachedSettings(userId, next);
    },
    [userId, settings],
  );

  const value = useMemo<SettingsState | null>(
    () => (settings ? { settings, loadError, save } : null),
    [settings, loadError, save],
  );

  if (!value) return <FullPageSpinner />;
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

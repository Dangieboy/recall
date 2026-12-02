import { createContext, useContext } from 'react';
import type { Settings } from '../../lib/settings';

export interface SettingsState {
  settings: Settings;
  /** Error from loading the server copy (cached/default settings are used meanwhile). */
  loadError: unknown;
  save: (next: Settings) => Promise<void>;
}

export const SettingsContext = createContext<SettingsState | null>(null);

export function useSettings(): SettingsState {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>');
  return ctx;
}

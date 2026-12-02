import type { Json } from '../../lib/database.types';
import { normalizeSettings, remapRemovedLevels, type Settings } from '../../lib/settings';
import { supabase } from '../../lib/supabase';

const cacheKey = (userId: string) => `recall.settings.${userId}`;

export function readCachedSettings(userId: string): Settings | null {
  try {
    const raw = localStorage.getItem(cacheKey(userId));
    return raw ? normalizeSettings(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeCachedSettings(userId: string, settings: Settings): void {
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(settings));
  } catch {
    // ignore quota / private mode
  }
}

export async function fetchSettings(): Promise<Settings> {
  const { data, error } = await supabase.from('user_settings').select('settings').maybeSingle();
  if (error) throw error;
  return normalizeSettings(data?.settings ?? null);
}

/**
 * Saves settings. Cards whose status level was removed from the scale are
 * moved to the remaining level with the nearest score, so filters keep working.
 */
export async function saveSettings(userId: string, previous: Settings, next: Settings): Promise<void> {
  for (const [from, to] of remapRemovedLevels(previous.levels, next.levels)) {
    const { error } = await supabase.from('cards').update({ status_level: to }).eq('status_level', from);
    if (error) throw error;
  }
  const { error } = await supabase
    .from('user_settings')
    .upsert({ user_id: userId, settings: next as unknown as Json }, { onConflict: 'user_id' });
  if (error) throw error;
}

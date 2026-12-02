import type { DailyStatsRow, StudySession } from '../../lib/database.types';
import { supabase } from '../../lib/supabase';

export function userTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export async function fetchDailyStats(days: number): Promise<DailyStatsRow[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase.rpc('review_daily_stats', { p_since: since, p_tz: userTimeZone() });
  if (error) throw error;
  return data ?? [];
}

export async function fetchRecentSessions(limit = 15): Promise<StudySession[]> {
  const { data, error } = await supabase
    .from('study_sessions')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

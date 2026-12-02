import { downloadBlob } from '../../lib/download';
import { fetchAllPages } from '../../lib/postgrest';
import { supabase } from '../../lib/supabase';
import type { Settings } from '../../lib/settings';

/** Downloads all of the user's data as one JSON file (backup). */
export async function exportAllData(settings: Settings): Promise<void> {
  const [decks, cards, reviews, sessions] = await Promise.all([
    fetchAllPages((from, to) => supabase.from('decks').select('*').order('created_at').range(from, to)),
    fetchAllPages((from, to) => supabase.from('cards').select('*').order('created_at').order('id').range(from, to)),
    fetchAllPages((from, to) => supabase.from('reviews').select('*').order('id').range(from, to)),
    fetchAllPages((from, to) => supabase.from('study_sessions').select('*').order('started_at').range(from, to)),
  ]);
  const payload = {
    app: 'recall',
    version: 1,
    exported_at: new Date().toISOString(),
    settings,
    decks,
    cards,
    reviews,
    study_sessions: sessions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `recall-export-${new Date().toISOString().slice(0, 10)}.json`);
}

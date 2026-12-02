import type { Deck, StatusCountRow } from '../../lib/database.types';
import { fetchAllPages } from '../../lib/postgrest';
import { supabase } from '../../lib/supabase';

export async function listDecks(): Promise<Deck[]> {
  return fetchAllPages<Deck>((from, to) => supabase.from('decks').select('*').order('created_at').range(from, to));
}

export async function createDeck(name: string, parentId: string | null): Promise<Deck> {
  const { data, error } = await supabase
    .from('decks')
    .insert({ name: name.trim(), parent_id: parentId })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateDeck(id: string, patch: { name?: string; parent_id?: string | null }): Promise<void> {
  const { error } = await supabase
    .from('decks')
    .update(patch.name !== undefined ? { ...patch, name: patch.name.trim() } : patch)
    .eq('id', id);
  if (error) throw error;
}

/** Deletes the deck, its subdecks and all their cards (FK cascade). */
export async function deleteDeck(id: string): Promise<void> {
  const { error } = await supabase.from('decks').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchStatusCounts(masteredStreak: number): Promise<StatusCountRow[]> {
  const { data, error } = await supabase.rpc('card_status_counts', { p_mastered_streak: masteredStreak });
  if (error) throw error;
  return data ?? [];
}

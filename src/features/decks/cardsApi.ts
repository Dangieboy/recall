import type { Card, ContentFormat, TableInsert, TableUpdate, TagCountRow } from '../../lib/database.types';
import { chunk, fetchAllPages, inList, searchFilter } from '../../lib/postgrest';
import { supabase } from '../../lib/supabase';

/** Which card statuses a query matches. */
export type StatusFilter =
  | { kind: 'all' }
  | { kind: 'new' }
  | { kind: 'level'; levelId: string }
  | { kind: 'mastered' }
  | { kind: 'notMastered' };

export interface CardFilter {
  /** Already expanded to include subdecks. undefined = all decks. */
  deckIds?: string[];
  search?: string;
  status?: StatusFilter;
  tag?: string;
}

// Structural type for the bits of the PostgREST builder we use, so filters
// can be applied to both list and count queries.
interface Filterable<Self> {
  in(column: string, values: readonly string[]): Self;
  or(filters: string): Self;
  is(column: string, value: null): Self;
  eq(column: string, value: string): Self;
  gte(column: string, value: number): Self;
  lt(column: string, value: number): Self;
  contains(column: string, value: string[]): Self;
}

export function applyCardFilter<Q extends Filterable<Q>>(query: Q, filter: CardFilter, masteredStreak: number): Q {
  let q = query;
  if (filter.deckIds) q = q.in('deck_id', filter.deckIds);
  const search = filter.search?.trim();
  if (search) q = q.or(searchFilter(['front', 'back', 'note'], search));
  if (filter.tag) q = q.contains('tags', [filter.tag]);
  const status = filter.status ?? { kind: 'all' };
  switch (status.kind) {
    case 'new':
      q = q.is('status_level', null);
      break;
    case 'level':
      q = q.eq('status_level', status.levelId);
      break;
    case 'mastered':
      q = q.gte('top_streak', masteredStreak);
      break;
    case 'notMastered':
      q = q.lt('top_streak', masteredStreak);
      break;
    case 'all':
      break;
  }
  return q;
}

/** Filter for "status is new or one of these levels" (study setup). */
export function statusSetFilter(includeNew: boolean, levelIds: string[]): string | null {
  const parts: string[] = [];
  if (includeNew) parts.push('status_level.is.null');
  if (levelIds.length > 0) parts.push(`status_level.in.${inList(levelIds)}`);
  return parts.length > 0 ? parts.join(',') : null;
}

export async function listCards(
  filter: CardFilter,
  masteredStreak: number,
  offset: number,
  limit: number,
): Promise<{ cards: Card[]; total: number }> {
  const query = applyCardFilter(supabase.from('cards').select('*', { count: 'exact' }), filter, masteredStreak)
    .order('created_at', { ascending: false })
    .order('id')
    .range(offset, offset + limit - 1);
  const { data, error, count } = await query;
  if (error) throw error;
  return { cards: data ?? [], total: count ?? 0 };
}

export async function getCard(id: string): Promise<Card> {
  const { data, error } = await supabase.from('cards').select('*').eq('id', id).single();
  if (error) throw error;
  return data;
}

/** Cards by id, in the given order. Missing (deleted) ids are skipped. */
export async function fetchCardsByIds(ids: string[]): Promise<Card[]> {
  const unique = [...new Set(ids)];
  const byId = new Map<string, Card>();
  // Keep URLs short: ~150 uuids per request.
  for (const part of chunk(unique, 150)) {
    const { data, error } = await supabase.from('cards').select('*').in('id', part);
    if (error) throw error;
    for (const c of data ?? []) byId.set(c.id, c);
  }
  return unique.map((id) => byId.get(id)).filter((c): c is Card => c !== undefined);
}

export interface CardInput {
  deck_id: string;
  front: string;
  back: string;
  content_format: ContentFormat;
  tags: string[];
  note: string | null;
}

export async function createCard(input: CardInput): Promise<Card> {
  const { data, error } = await supabase.from('cards').insert(input).select().single();
  if (error) throw error;
  return data;
}

export async function updateCard(id: string, patch: TableUpdate<'cards'>): Promise<Card> {
  const { data, error } = await supabase.from('cards').update(patch).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteCards(ids: string[]): Promise<void> {
  for (const part of chunk(ids, 150)) {
    const { error } = await supabase.from('cards').delete().in('id', part);
    if (error) throw error;
  }
}

export async function moveCards(ids: string[], deckId: string): Promise<void> {
  for (const part of chunk(ids, 150)) {
    const { error } = await supabase.from('cards').update({ deck_id: deckId }).in('id', part);
    if (error) throw error;
  }
}

/** Back to "new". The review history stays. */
export async function resetCardStatus(ids: string[]): Promise<void> {
  for (const part of chunk(ids, 150)) {
    const { error } = await supabase
      .from('cards')
      .update({ status_level: null, status_score: null, top_streak: 0 })
      .in('id', part);
    if (error) throw error;
  }
}

export async function fetchTags(): Promise<TagCountRow[]> {
  const { data, error } = await supabase.rpc('card_tags');
  if (error) throw error;
  return data ?? [];
}

export async function fetchCardReviews(cardId: string) {
  const { data, error } = await supabase
    .from('reviews')
    .select('id, level_id, score, duration_ms, reviewed_at')
    .eq('card_id', cardId)
    .order('reviewed_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data ?? [];
}

/** Light-weight rows for picking study cards (no content). */
export interface CardMeta {
  id: string;
  status_score: number | null;
  last_reviewed_at: string | null;
  created_at: string;
}

export async function fetchCardMeta(build: (q: ReturnType<typeof cardMetaBase>) => ReturnType<typeof cardMetaBase>) {
  return fetchAllPages<CardMeta>((from, to) => build(cardMetaBase()).order('id').range(from, to));
}

function cardMetaBase() {
  return supabase.from('cards').select('id, status_score, last_reviewed_at, created_at');
}

/** Inserts many cards in batches of 500. */
export async function insertCards(cards: TableInsert<'cards'>[], onProgress?: (done: number) => void): Promise<number> {
  let done = 0;
  for (const part of chunk(cards, 500)) {
    const { error } = await supabase.from('cards').insert(part);
    if (error) throw error;
    done += part.length;
    onProgress?.(done);
  }
  return done;
}

import type { Card, Json, Review } from '../../lib/database.types';
import { expandDeckSelection } from '../../lib/deckTree';
import type { Deck } from '../../lib/database.types';
import { supabase } from '../../lib/supabase';
import { fetchCardMeta, fetchCardsByIds, statusSetFilter, type CardMeta } from '../decks/cardsApi';
import { createActiveSession, orderCards, type ActiveSession, type StudyFilter } from './session';
import { getSyncQueue } from './sync';

/** Cards matching the filter (light-weight, unordered). */
export async function findStudyCards(filter: StudyFilter, decks: Deck[], masteredStreak: number): Promise<CardMeta[]> {
  if (filter.cardIds) {
    const ids = filter.cardIds;
    if (ids.length === 0) return [];
    const cards = await fetchCardsByIds(ids);
    return cards.map(({ id, status_score, last_reviewed_at, created_at }) => ({
      id,
      status_score,
      last_reviewed_at,
      created_at,
    }));
  }
  const status = statusSetFilter(filter.includeNew, filter.levelIds);
  if (status === null) return [];
  const deckIds = filter.deckIds.length > 0 ? expandDeckSelection(decks, filter.deckIds) : null;
  if (deckIds && deckIds.length === 0) return [];

  return fetchCardMeta((q) => {
    let query = q.or(status);
    if (deckIds) query = query.in('deck_id', deckIds);
    if (filter.excludeMastered) query = query.lt('top_streak', masteredStreak);
    if (filter.tags.length > 0) query = query.overlaps('tags', filter.tags);
    return query;
  });
}

/** Number of cards matching the filter (count only, no rows). */
export async function countStudyCards(filter: StudyFilter, decks: Deck[], masteredStreak: number): Promise<number> {
  if (filter.cardIds) return filter.cardIds.length;
  const status = statusSetFilter(filter.includeNew, filter.levelIds);
  if (status === null) return 0;
  const deckIds = filter.deckIds.length > 0 ? expandDeckSelection(decks, filter.deckIds) : null;
  if (deckIds && deckIds.length === 0) return 0;
  let query = supabase.from('cards').select('id', { count: 'exact', head: true }).or(status);
  if (deckIds) query = query.in('deck_id', deckIds);
  if (filter.excludeMastered) query = query.lt('top_streak', masteredStreak);
  if (filter.tags.length > 0) query = query.overlaps('tags', filter.tags);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

/** Picks and loads the session's cards, persists the session and queues its start. */
export async function startStudySession(
  userId: string,
  filter: StudyFilter,
  decks: Deck[],
  masteredStreak: number,
): Promise<ActiveSession | null> {
  const candidates = await findStudyCards(filter, decks, masteredStreak);
  const ordered = orderCards(candidates, filter.order);
  const picked = filter.limit ? ordered.slice(0, filter.limit) : ordered;
  if (picked.length === 0) return null;

  const cards = await fetchCardsByIds(picked.map((c) => c.id));
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const session = createActiveSession(id, userId, filter, cards, now);
  saveActiveSession(session);
  getSyncQueue(userId).enqueue({ kind: 'session_start', id, filter: filter as unknown as Json, started_at: now });
  return session;
}

// ---------------------------------------------------------------------------
// Persistence of the running session (survives reloads and offline phases)
// ---------------------------------------------------------------------------

const sessionKey = (userId: string) => `recall.activeSession.${userId}`;

export function loadActiveSession(userId: string): ActiveSession | null {
  try {
    const raw = localStorage.getItem(sessionKey(userId));
    if (!raw) return null;
    const s = JSON.parse(raw) as ActiveSession;
    return s.version === 1 && s.userId === userId ? s : null;
  } catch {
    return null;
  }
}

export function saveActiveSession(s: ActiveSession): void {
  try {
    localStorage.setItem(sessionKey(s.userId), JSON.stringify(s));
  } catch {
    // Too big for localStorage: keep the session without card contents;
    // they are fetched again after a reload.
    try {
      localStorage.setItem(sessionKey(s.userId), JSON.stringify({ ...s, cards: {} }));
    } catch {
      // give up silently; the session still works until the tab is closed
    }
  }
}

export function clearActiveSession(userId: string): void {
  try {
    localStorage.removeItem(sessionKey(userId));
  } catch {
    // ignore
  }
}

/** Ends the session: records it on the server (via the queue) and forgets it locally. */
export function finishActiveSession(s: ActiveSession): void {
  const cards = new Set(s.entries.map((e) => e.cardId)).size;
  getSyncQueue(s.userId).enqueue({ kind: 'session_end', id: s.id, ended_at: new Date().toISOString(), card_count: cards });
  clearActiveSession(s.userId);
}

/** Loads card contents missing from a restored session. */
export async function hydrateSessionCards(s: ActiveSession): Promise<ActiveSession> {
  const missing = s.queue.filter((id) => !s.cards[id]);
  if (missing.length === 0) return s;
  const fetched: Card[] = await fetchCardsByIds(missing);
  return { ...s, cards: { ...s.cards, ...Object.fromEntries(fetched.map((c) => [c.id, c])) } };
}

// ---------------------------------------------------------------------------
// Past sessions
// ---------------------------------------------------------------------------

export async function fetchSession(id: string) {
  const { data, error } = await supabase.from('study_sessions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function fetchSessionReviews(sessionId: string): Promise<Review[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('session_id', sessionId)
    .order('reviewed_at')
    .limit(5000);
  if (error) throw error;
  return data ?? [];
}

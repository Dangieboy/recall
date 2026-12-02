import type { Card } from '../../lib/database.types';
import { resolveLevel, topLevel, type RatingLevel, type StudyOrder } from '../../lib/settings';

/** What the user chose on the setup page. Stored with the session. */
export interface StudyFilter {
  /** Selected decks (subdecks are included at query time). Empty = all decks. */
  deckIds: string[];
  includeNew: boolean;
  levelIds: string[];
  excludeMastered: boolean;
  /** Any of these tags. Empty = no tag filter. */
  tags: string[];
  order: StudyOrder;
  limit: number | null;
  repeatFailed: boolean;
  /** Session time limit in minutes; null/absent = no limit. */
  timeLimitMin?: number | null;
  /** Explicit card set (e.g. "repeat weak cards"); overrides the other filters. */
  cardIds?: string[];
}

export interface SessionEntry {
  clientId: string;
  cardId: string;
  levelId: string;
  score: number;
  isTop: boolean;
  prevLevelId: string | null;
  prevScore: number | null;
  prevTopStreak: number;
  prevLastReviewedAt: string | null;
  durationMs: number | null;
  reviewedAt: string;
  /** The card was appended to the queue again because of this rating. */
  requeued: boolean;
}

export interface ActiveSession {
  version: 1;
  id: string;
  userId: string;
  startedAt: string;
  filter: StudyFilter;
  /** Card ids in study order; may contain repeats. */
  queue: string[];
  /** Index of the current card in `queue`. */
  position: number;
  entries: SessionEntry[];
  /** Local copy of the cards, kept up to date with the ratings of this session. */
  cards: Record<string, Card>;
  /**
   * Time spent with the session open and visible. Drives the time limit, so a
   * break (tab hidden, app closed) does not count. Absent in older sessions.
   */
  elapsedMs?: number;
}

export const TIME_LIMIT_MAX_MIN = 240;

/** Parses the minutes field: empty, 0 or invalid = no limit; capped at TIME_LIMIT_MAX_MIN. */
export function parseTimeLimit(value: string): number | null {
  const n = Math.round(Number(value.replace(',', '.')));
  if (!value.trim() || !Number.isFinite(n) || n <= 0) return null;
  return Math.min(n, TIME_LIMIT_MAX_MIN);
}

/** Remaining time in ms, or null when the session has no limit. Never negative. */
export function remainingMs(s: ActiveSession, elapsedMs: number): number | null {
  const min = s.filter.timeLimitMin;
  if (!min || min <= 0) return null;
  return Math.max(0, min * 60_000 - elapsedMs);
}

/** "4:05" / "1:02:03" – remaining time rounded up to the next second. */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function createActiveSession(
  id: string,
  userId: string,
  filter: StudyFilter,
  cards: Card[],
  now: string,
): ActiveSession {
  return {
    version: 1,
    id,
    userId,
    startedAt: now,
    filter,
    queue: cards.map((c) => c.id),
    position: 0,
    entries: [],
    cards: Object.fromEntries(cards.map((c) => [c.id, c])),
    elapsedMs: 0,
  };
}

export function currentCard(s: ActiveSession): Card | null {
  const id = s.queue[s.position];
  return id ? (s.cards[id] ?? null) : null;
}

export function isFinished(s: ActiveSession): boolean {
  return s.position >= s.queue.length;
}

export interface RatingInput {
  clientId: string;
  level: RatingLevel;
  isTop: boolean;
  durationMs: number | null;
  reviewedAt: string;
}

export function applyRating(s: ActiveSession, input: RatingInput): { session: ActiveSession; entry: SessionEntry } {
  const cardId = s.queue[s.position];
  const card = cardId ? s.cards[cardId] : undefined;
  if (!cardId || !card) throw new Error('no current card');
  const requeued = s.filter.repeatFailed && !input.isTop;
  const entry: SessionEntry = {
    clientId: input.clientId,
    cardId,
    levelId: input.level.id,
    score: input.level.score,
    isTop: input.isTop,
    prevLevelId: card.status_level,
    prevScore: card.status_score,
    prevTopStreak: card.top_streak,
    prevLastReviewedAt: card.last_reviewed_at,
    durationMs: input.durationMs,
    reviewedAt: input.reviewedAt,
    requeued,
  };
  const updated: Card = {
    ...card,
    status_level: input.level.id,
    status_score: input.level.score,
    top_streak: input.isTop ? card.top_streak + 1 : 0,
    review_count: card.review_count + 1,
    last_reviewed_at: input.reviewedAt,
  };
  return {
    entry,
    session: {
      ...s,
      queue: requeued ? [...s.queue, cardId] : s.queue,
      position: s.position + 1,
      entries: [...s.entries, entry],
      cards: { ...s.cards, [cardId]: updated },
    },
  };
}

/** Reverts the most recent rating. Undo is LIFO, so a re-queued id is always last. */
export function undoLast(s: ActiveSession): { session: ActiveSession; entry: SessionEntry } | null {
  const entry = s.entries[s.entries.length - 1];
  if (!entry) return null;
  const card = s.cards[entry.cardId];
  const cards = card
    ? {
        ...s.cards,
        [entry.cardId]: {
          ...card,
          status_level: entry.prevLevelId,
          status_score: entry.prevScore,
          top_streak: entry.prevTopStreak,
          review_count: Math.max(0, card.review_count - 1),
          last_reviewed_at: entry.prevLastReviewedAt,
        },
      }
    : s.cards;
  return {
    entry,
    session: {
      ...s,
      queue: entry.requeued ? s.queue.slice(0, -1) : s.queue,
      position: Math.max(0, s.position - 1),
      entries: s.entries.slice(0, -1),
      cards,
    },
  };
}

/** Drops queue entries whose card no longer exists (deleted meanwhile). */
export function pruneMissingCards(s: ActiveSession): ActiveSession {
  const done = s.queue.slice(0, s.position);
  const rest = s.queue.slice(s.position).filter((id) => s.cards[id]);
  return { ...s, queue: [...done, ...rest] };
}

// ---------------------------------------------------------------------------
// Card order
// ---------------------------------------------------------------------------

export interface OrderableCard {
  status_score: number | null;
  last_reviewed_at: string | null;
  created_at: string;
}

export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Orders cards for a session. Ties are broken randomly. */
export function orderCards<T extends OrderableCard>(cards: T[], order: StudyOrder, random = Math.random): T[] {
  const shuffled = shuffle(cards, random);
  const key = (c: T): number => {
    switch (order) {
      case 'weakest':
        return c.status_score ?? -1; // new cards first
      case 'oldest':
        return c.last_reviewed_at ? Date.parse(c.last_reviewed_at) : -Infinity;
      case 'created':
        return Date.parse(c.created_at);
      case 'random':
        return 0;
    }
  };
  // Array.prototype.sort is stable, so the shuffle decides ties.
  return order === 'random' ? shuffled : shuffled.sort((a, b) => key(a) - key(b));
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

/** Common shape of local session entries and stored reviews. */
export interface ReviewLike {
  cardId: string;
  levelId: string;
  score: number;
  prevLevelId: string | null;
  prevScore: number | null;
  durationMs: number | null;
  reviewedAt: string;
}

export interface SessionSummary {
  ratings: number;
  cards: number;
  durationMs: number;
  /** Compared per card: status before the first vs. after the last rating. */
  improved: number;
  worsened: number;
  unchanged: number;
  /** Cards that were rated for the very first time. */
  firstTime: number;
  /** Cards per final level id. */
  finalLevels: Map<string, number>;
  /** Cards whose final rating is below the top level, in the order they were first seen. */
  weakCardIds: string[];
}

export function summarize(reviews: ReviewLike[], levels: RatingLevel[]): SessionSummary {
  const top = topLevel(levels);
  const sorted = [...reviews].sort((a, b) => Date.parse(a.reviewedAt) - Date.parse(b.reviewedAt));
  const byCard = new Map<string, ReviewLike[]>();
  let durationMs = 0;
  for (const r of sorted) {
    const list = byCard.get(r.cardId) ?? [];
    list.push(r);
    byCard.set(r.cardId, list);
    durationMs += r.durationMs ?? 0;
  }

  const summary: SessionSummary = {
    ratings: reviews.length,
    cards: byCard.size,
    durationMs,
    improved: 0,
    worsened: 0,
    unchanged: 0,
    firstTime: 0,
    finalLevels: new Map(),
    weakCardIds: [],
  };

  for (const [cardId, list] of byCard) {
    const first = list[0]!;
    const last = list[list.length - 1]!;
    if (first.prevLevelId === null) summary.firstTime += 1;
    else if (last.score > (first.prevScore ?? 0)) summary.improved += 1;
    else if (last.score < (first.prevScore ?? 0)) summary.worsened += 1;
    else summary.unchanged += 1;

    const level = resolveLevel(levels, last.levelId, last.score);
    if (level) summary.finalLevels.set(level.id, (summary.finalLevels.get(level.id) ?? 0) + 1);
    if (level?.id !== top.id) summary.weakCardIds.push(cardId);
  }
  return summary;
}

export function entryToReview(e: SessionEntry): ReviewLike {
  return {
    cardId: e.cardId,
    levelId: e.levelId,
    score: e.score,
    prevLevelId: e.prevLevelId,
    prevScore: e.prevScore,
    durationMs: e.durationMs,
    reviewedAt: e.reviewedAt,
  };
}

/** A single card's time is capped so a forgotten open tab doesn't skew stats. */
export const MAX_CARD_DURATION_MS = 10 * 60 * 1000;

export function cappedDuration(ms: number): number {
  return Math.max(0, Math.min(MAX_CARD_DURATION_MS, Math.round(ms)));
}

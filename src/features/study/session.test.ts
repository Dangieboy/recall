import { describe, expect, it } from 'vitest';
import type { Card } from '../../lib/database.types';
import { DEFAULT_SETTINGS } from '../../lib/settings';
import {
  applyRating,
  cappedDuration,
  createActiveSession,
  currentCard,
  formatClock,
  isFinished,
  orderCards,
  parseTimeLimit,
  pruneMissingCards,
  remainingMs,
  summarize,
  undoLast,
  type ReviewLike,
  type StudyFilter,
} from './session';

const levels = DEFAULT_SETTINGS.levels;
const [again, hard, , easy] = levels as [(typeof levels)[0], (typeof levels)[0], (typeof levels)[0], (typeof levels)[0]];

function card(id: string, patch: Partial<Card> = {}): Card {
  return {
    id,
    user_id: 'u',
    deck_id: 'd',
    front: id,
    back: '',
    content_format: 'markdown',
    tags: [],
    status_level: null,
    status_score: null,
    top_streak: 0,
    review_count: 0,
    last_reviewed_at: null,
    note: null,
    anki_note_id: null,
    anki_card_ord: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...patch,
  };
}

const filter: StudyFilter = {
  deckIds: [],
  includeNew: true,
  levelIds: [],
  excludeMastered: false,
  tags: [],
  order: 'random',
  limit: null,
  repeatFailed: true,
};

const rate = (level: typeof again, n: number) => ({
  clientId: `c${n}`,
  level,
  isTop: level.id === easy.id,
  durationMs: 1000,
  reviewedAt: `2026-01-01T00:00:0${n}Z`,
});

describe('session state', () => {
  it('rates, re-queues failed cards and finishes', () => {
    let s = createActiveSession('s', 'u', filter, [card('a'), card('b', { top_streak: 2, status_level: 'easy' })], 't');
    expect(currentCard(s)?.id).toBe('a');

    s = applyRating(s, rate(again, 1)).session;
    expect(s.queue).toEqual(['a', 'b', 'a']);
    expect(s.cards.a).toMatchObject({ status_level: 'again', status_score: 0, top_streak: 0, review_count: 1 });

    s = applyRating(s, rate(easy, 2)).session;
    expect(s.cards.b?.top_streak).toBe(3);
    expect(s.queue).toHaveLength(3);

    const { session, entry } = applyRating(s, rate(easy, 3));
    expect(entry.prevLevelId).toBe('again');
    expect(isFinished(session)).toBe(true);
  });

  it('undo restores position, queue and card state exactly', () => {
    const start = createActiveSession('s', 'u', filter, [card('a', { top_streak: 1, status_level: 'easy', status_score: 100 })], 't');
    const rated = applyRating(start, rate(hard, 1)).session;
    const undone = undoLast(rated)!;
    expect(undone.entry.clientId).toBe('c1');
    expect(undone.session).toEqual(start);
    expect(undoLast(start)).toBeNull();
  });

  it('does not re-queue when repeatFailed is off', () => {
    const s = createActiveSession('s', 'u', { ...filter, repeatFailed: false }, [card('a')], 't');
    expect(applyRating(s, rate(again, 1)).session.queue).toEqual(['a']);
  });

  it('prunes cards that disappeared', () => {
    const s = createActiveSession('s', 'u', filter, [card('a'), card('b')], 't');
    delete (s.cards as Record<string, Card>).b;
    expect(pruneMissingCards(s).queue).toEqual(['a']);
  });
});

describe('orderCards', () => {
  const cards = [
    { id: 'x', status_score: 100, last_reviewed_at: '2026-01-03T00:00:00Z', created_at: '2026-01-01T00:00:00Z' },
    { id: 'y', status_score: null, last_reviewed_at: null, created_at: '2026-01-03T00:00:00Z' },
    { id: 'z', status_score: 40, last_reviewed_at: '2026-01-02T00:00:00Z', created_at: '2026-01-02T00:00:00Z' },
  ];
  const ids = (order: Parameters<typeof orderCards>[1]) => orderCards(cards, order).map((c) => c.id);

  it('sorts by the chosen criterion', () => {
    expect(ids('weakest')).toEqual(['y', 'z', 'x']);
    expect(ids('oldest')).toEqual(['y', 'z', 'x']);
    expect(ids('created')).toEqual(['x', 'z', 'y']);
    expect(ids('random').sort()).toEqual(['x', 'y', 'z']);
  });
});

describe('summarize', () => {
  const r = (cardId: string, level: typeof again, prev: typeof again | null, t: number): ReviewLike => ({
    cardId,
    levelId: level.id,
    score: level.score,
    prevLevelId: prev?.id ?? null,
    prevScore: prev?.score ?? null,
    durationMs: 2000,
    reviewedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, t)).toISOString(),
  });

  it('compares the state before the first and after the last rating per card', () => {
    const s = summarize(
      [
        r('a', again, hard, 1), // a: hard → again → easy  => improved
        r('b', hard, easy, 2), // b: easy → hard => worsened
        r('a', easy, again, 3),
        r('c', again, null, 4), // c: new
        r('d', easy, easy, 5), // d: unchanged
      ],
      levels,
    );
    expect(s).toMatchObject({ ratings: 5, cards: 4, durationMs: 10000, improved: 1, worsened: 1, unchanged: 1, firstTime: 1 });
    expect(s.finalLevels.get('easy')).toBe(2);
    expect(s.weakCardIds).toEqual(['b', 'c']);
  });

  it('caps durations', () => {
    expect(cappedDuration(-5)).toBe(0);
    expect(cappedDuration(60 * 60 * 1000)).toBe(10 * 60 * 1000);
  });
});

describe('session time limit', () => {
  it('parses the minutes field', () => {
    expect(parseTimeLimit('')).toBeNull();
    expect(parseTimeLimit('0')).toBeNull();
    expect(parseTimeLimit('-5')).toBeNull();
    expect(parseTimeLimit('abc')).toBeNull();
    expect(parseTimeLimit('15')).toBe(15);
    expect(parseTimeLimit('7,6')).toBe(8);
    expect(parseTimeLimit('999')).toBe(240);
  });

  it('computes the remaining time', () => {
    const base = createActiveSession('s', 'u', filter, [card('a')], '2026-01-01T00:00:00Z');
    expect(remainingMs(base, 10_000)).toBeNull();
    const timed = { ...base, filter: { ...base.filter, timeLimitMin: 2 } };
    expect(remainingMs(timed, 0)).toBe(120_000);
    expect(remainingMs(timed, 119_500)).toBe(500);
    expect(remainingMs(timed, 200_000)).toBe(0);
  });

  it('formats the clock, rounding up', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(500)).toBe('0:01');
    expect(formatClock(65_000)).toBe('1:05');
    expect(formatClock(3_723_000)).toBe('1:02:03');
  });
});


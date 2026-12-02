import type { Deck, StatusCountRow } from '../../lib/database.types';
import { descendantIds } from '../../lib/deckTree';
import { resolveLevel, type RatingLevel } from '../../lib/settings';

export interface DeckCounts {
  total: number;
  mastered: number;
  newCount: number;
  /** Cards per (resolved) level id. */
  byLevel: Record<string, number>;
}

export const emptyCounts = (): DeckCounts => ({ total: 0, mastered: 0, newCount: 0, byLevel: {} });

function add(target: DeckCounts, src: DeckCounts): void {
  target.total += src.total;
  target.mastered += src.mastered;
  target.newCount += src.newCount;
  for (const [k, v] of Object.entries(src.byLevel)) target.byLevel[k] = (target.byLevel[k] ?? 0) + v;
}

/** Counts per deck (own cards only). */
export function aggregateCounts(rows: StatusCountRow[], levels: RatingLevel[]): Map<string, DeckCounts> {
  const out = new Map<string, DeckCounts>();
  for (const r of rows) {
    const c = out.get(r.deck_id) ?? emptyCounts();
    const n = Number(r.card_count);
    c.total += n;
    if (r.mastered) c.mastered += n;
    const level = resolveLevel(levels, r.status_level, null);
    if (!level) c.newCount += n;
    else c.byLevel[level.id] = (c.byLevel[level.id] ?? 0) + n;
    out.set(r.deck_id, c);
  }
  return out;
}

/** Counts per deck including all subdecks. */
export function rollUpCounts(decks: Deck[], own: Map<string, DeckCounts>): Map<string, DeckCounts> {
  const out = new Map<string, DeckCounts>();
  for (const d of decks) {
    const c = emptyCounts();
    for (const id of descendantIds(decks, d.id)) {
      const o = own.get(id);
      if (o) add(c, o);
    }
    out.set(d.id, c);
  }
  return out;
}

export function sumCounts(list: Iterable<DeckCounts>): DeckCounts {
  const c = emptyCounts();
  for (const x of list) add(c, x);
  return c;
}

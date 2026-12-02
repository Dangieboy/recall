import type { SqlJsStatic } from 'sql.js';
import { readCollection, type AnkiCollection } from './collection';
import { openAnkiPackage, type AnkiPackage } from './package';
import { renderAnkiCard } from './template';

export interface PreparedCard {
  noteId: number;
  ord: number;
  deckId: number;
  front: string;
  back: string;
  tags: string[];
  suspended: boolean;
}

export interface PreparedDeck {
  id: number;
  path: string[];
  cardCount: number;
  suspendedCount: number;
}

export interface PreparedImport {
  fileName: string;
  pkg: Pick<AnkiPackage, 'media' | 'extractMedia'>;
  decks: PreparedDeck[];
  cards: PreparedCard[];
  /** Cards Anki would not show (empty front, missing template/cloze). */
  skippedBlank: number;
  noteCount: number;
  notetypeNames: string[];
}

export const FALLBACK_DECK = ['Anki'];

export function prepareFromCollection(
  col: AnkiCollection,
  pkg: PreparedImport['pkg'],
  fileName: string,
): PreparedImport {
  const cards: PreparedCard[] = [];
  const deckStats = new Map<number, PreparedDeck>();
  const usedNotetypes = new Set<string>();
  const usedNotes = new Set<number>();
  let skippedBlank = 0;

  for (const card of col.cards) {
    const note = col.notes.get(card.noteId);
    const notetype = note ? col.notetypes.get(note.notetypeId) : undefined;
    if (!note || !notetype) {
      skippedBlank += 1;
      continue;
    }
    const path = col.decks.get(card.deckId)?.path ?? FALLBACK_DECK;
    const rendered = renderAnkiCard(notetype, note, card, path);
    if (!rendered) {
      skippedBlank += 1;
      continue;
    }
    usedNotetypes.add(notetype.name);
    usedNotes.add(note.id);
    cards.push({
      noteId: note.id,
      ord: card.ord,
      deckId: card.deckId,
      front: rendered.front,
      back: rendered.back,
      tags: note.tags,
      suspended: card.suspended,
    });
    const stats = deckStats.get(card.deckId) ?? { id: card.deckId, path, cardCount: 0, suspendedCount: 0 };
    stats.cardCount += 1;
    if (card.suspended) stats.suspendedCount += 1;
    deckStats.set(card.deckId, stats);
  }

  return {
    fileName,
    pkg,
    cards,
    skippedBlank,
    noteCount: usedNotes.size,
    notetypeNames: [...usedNotetypes].sort(),
    decks: [...deckStats.values()].sort((a, b) => a.path.join('\u0000').localeCompare(b.path.join('\u0000'), 'de')),
  };
}

export async function prepareAnkiImport(file: File, loadSql: () => Promise<SqlJsStatic>): Promise<PreparedImport> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pkg = openAnkiPackage(data);
  const SQL = await loadSql();
  const db = new SQL.Database(pkg.collection);
  let col: AnkiCollection;
  try {
    col = readCollection(db);
  } finally {
    db.close();
  }
  return prepareFromCollection(col, pkg, file.name);
}

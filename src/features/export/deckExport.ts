import type { Card, Deck } from '../../lib/database.types';
import { compareDeckNames, deckPath, descendantIds } from '../../lib/deckTree';
import { downloadBlob, safeFileName } from '../../lib/download';
import { MEDIA_BUCKET } from '../../lib/media';
import { chunk, fetchAllPages } from '../../lib/postgrest';
import { supabase } from '../../lib/supabase';
import { listDecks } from '../decks/decksApi';
import { assignMediaNames, collectMediaPaths, contentToHtml, toAnkiHtml, toCsv } from './exportContent';

export type ExportFormat = 'apkg' | 'csv';

export interface ExportOptions {
  /** null = all decks. */
  rootDeckId: string | null;
  includeSubdecks: boolean;
  format: ExportFormat;
  userId: string;
}

export type ExportPhase = 'cards' | 'media' | 'package';

export interface ExportProgress {
  phase: ExportPhase;
  done: number;
  total: number;
}

export interface ExportResult {
  fileName: string | null;
  cards: number;
  decks: number;
  media: number;
  mediaMissing: number;
}

type ExportCard = Pick<Card, 'id' | 'deck_id' | 'front' | 'back' | 'content_format' | 'tags'>;

const MEDIA_CONCURRENCY = 4;

/** Decks of the export, parents first, with paths relative to the exported deck. */
export function exportDecks(all: Deck[], rootDeckId: string | null, includeSubdecks: boolean): { deck: Deck; path: string[] }[] {
  const ids = rootDeckId ? (includeSubdecks ? descendantIds(all, rootDeckId) : [rootDeckId]) : all.map((d) => d.id);
  const rootDepth = rootDeckId ? deckPath(all, rootDeckId).length - 1 : 0;
  return ids
    .map((id) => deckPath(all, id))
    .filter((path) => path.length > 0)
    .map((path) => ({ deck: path[path.length - 1]!, path: path.slice(rootDepth).map((d) => d.name) }))
    .sort((a, b) => {
      for (let i = 0; i < Math.min(a.path.length, b.path.length); i++) {
        const c = compareDeckNames({ name: a.path[i]! }, { name: b.path[i]! });
        if (c !== 0) return c;
      }
      return a.path.length - b.path.length;
    });
}

async function fetchCards(deckIds: string[], onProgress: (n: number) => void): Promise<ExportCard[]> {
  const cards: ExportCard[] = [];
  for (const part of chunk(deckIds, 100)) {
    const rows = await fetchAllPages<ExportCard>((from, to) =>
      supabase
        .from('cards')
        .select('id, deck_id, front, back, content_format, tags')
        .in('deck_id', part)
        .order('created_at')
        .order('id')
        .range(from, to),
    );
    cards.push(...rows);
    onProgress(cards.length);
  }
  return cards;
}

async function downloadMedia(
  userId: string,
  paths: string[],
  onProgress: (done: number) => void,
): Promise<{ files: Map<string, Uint8Array>; missing: number }> {
  const files = new Map<string, Uint8Array>();
  let missing = 0;
  let done = 0;
  let next = 0;
  async function worker() {
    while (next < paths.length) {
      const path = paths[next++]!;
      try {
        const { data, error } = await supabase.storage.from(MEDIA_BUCKET).download(`${userId}/${path}`);
        if (error || !data) throw error ?? new Error('no data');
        files.set(path, new Uint8Array(await data.arrayBuffer()));
      } catch {
        missing += 1; // deleted or unreachable: the card is exported without it
      }
      onProgress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(MEDIA_CONCURRENCY, paths.length) }, worker));
  return { files, missing };
}

export async function runDeckExport(options: ExportOptions, onProgress: (p: ExportProgress) => void): Promise<ExportResult> {
  const all = await listDecks();
  const root = options.rootDeckId ? all.find((d) => d.id === options.rootDeckId) : null;
  if (options.rootDeckId && !root) throw new Error('deck not found');
  const decks = exportDecks(all, options.rootDeckId, options.includeSubdecks);
  const baseName = safeFileName(root?.name ?? 'Recall', 'Recall');

  onProgress({ phase: 'cards', done: 0, total: 0 });
  const cards = await fetchCards(
    decks.map((d) => d.deck.id),
    (n) => onProgress({ phase: 'cards', done: n, total: 0 }),
  );
  const result: ExportResult = { fileName: null, cards: cards.length, decks: decks.length, media: 0, mediaMissing: 0 };
  if (cards.length === 0) return result;

  // Cards follow the deck order of the export.
  const deckOrder = new Map(decks.map((d, i) => [d.deck.id, i]));
  cards.sort((a, b) => (deckOrder.get(a.deck_id) ?? 0) - (deckOrder.get(b.deck_id) ?? 0));
  const pathOf = new Map(decks.map((d) => [d.deck.id, d.path]));

  if (options.format === 'csv') {
    // One format per column: mixed decks get HTML throughout, otherwise content stays as written.
    const mixed = new Set(cards.map((c) => c.content_format)).size > 1;
    const text = (c: ExportCard, s: string) => (mixed ? contentToHtml(s, c.content_format) : s);
    const rows = [
      ['Vorderseite', 'Rückseite', 'Tags', 'Deck'],
      ...cards.map((c) => [text(c, c.front), text(c, c.back), c.tags.join(' '), (pathOf.get(c.deck_id) ?? []).join('::')]),
    ];
    result.fileName = `${baseName}.csv`;
    downloadBlob(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), result.fileName);
    return result;
  }

  const html = cards.map((c) => ({ card: c, front: contentToHtml(c.front, c.content_format), back: contentToHtml(c.back, c.content_format) }));
  const paths = [...new Set(html.flatMap((h) => [...collectMediaPaths(h.front), ...collectMediaPaths(h.back)]))];
  const names = assignMediaNames(paths);

  onProgress({ phase: 'media', done: 0, total: paths.length });
  const { files, missing } = await downloadMedia(options.userId, paths, (done) =>
    onProgress({ phase: 'media', done, total: paths.length }),
  );
  result.media = files.size;
  result.mediaMissing = missing;

  onProgress({ phase: 'package', done: 0, total: 1 });
  const [{ buildAnkiPackage }, { loadSqlJs }] = await Promise.all([import('./ankiPackage'), import('../import/anki/sqlite')]);
  const bytes = await buildAnkiPackage(await loadSqlJs(), {
    decks: decks.map((d) => ({ id: d.deck.id, path: d.path })),
    notes: html.map((h) => ({
      id: h.card.id,
      deckId: h.card.deck_id,
      front: toAnkiHtml(h.front, names),
      back: toAnkiHtml(h.back, names),
      tags: h.card.tags,
    })),
    media: new Map([...files].map(([path, data]) => [names.get(path)!, data])),
    now: Date.now(),
  });
  result.fileName = `${baseName}.apkg`;
  downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }), result.fileName);
  return result;
}

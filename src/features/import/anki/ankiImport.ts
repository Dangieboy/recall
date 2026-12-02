import type { Deck, TableInsert } from '../../../lib/database.types';
import { listMediaKeys, uploadMedia } from '../../../lib/media';
import { mediaRef, mimeTypeFor, storageKeyFor } from '../../../lib/mediaKeys';
import { chunk, fetchAllPages } from '../../../lib/postgrest';
import { supabase } from '../../../lib/supabase';
import { createDeck, listDecks } from '../../decks/decksApi';
import { rewriteMediaRefs } from './mediaRefs';
import { FALLBACK_DECK, type PreparedImport } from './prepare';

// ---------------------------------------------------------------------------
// Writing to Supabase
// ---------------------------------------------------------------------------

export interface AnkiImportOptions {
  selectedDeckIds: Set<number>;
  /** Our deck under which the Anki deck tree is created; null = top level. */
  parentDeckId: string | null;
  includeSuspended: boolean;
  /** Overwrite content of cards imported earlier (status and history stay). */
  updateExisting: boolean;
}

export type ImportPhase = 'decks' | 'existing' | 'media' | 'cards';

export interface ImportProgress {
  phase: ImportPhase;
  done: number;
  total: number;
}

export interface ImportResult {
  created: number;
  updated: number;
  skippedExisting: number;
  decksCreated: number;
  mediaUploaded: number;
  mediaFailed: number;
  mediaMissing: number;
  firstDeckId: string | null;
}

const deckKey = (parentId: string | null, name: string) => `${parentId ?? ''}\u0000${name.trim().toLowerCase()}`;

export async function runAnkiImport(
  prepared: PreparedImport,
  options: AnkiImportOptions,
  userId: string,
  onProgress: (p: ImportProgress) => void,
): Promise<ImportResult> {
  const cards = prepared.cards.filter(
    (c) => options.selectedDeckIds.has(c.deckId) && (options.includeSuspended || !c.suspended),
  );
  const result: ImportResult = {
    created: 0,
    updated: 0,
    skippedExisting: 0,
    decksCreated: 0,
    mediaUploaded: 0,
    mediaFailed: 0,
    mediaMissing: 0,
    firstDeckId: null,
  };
  if (cards.length === 0) return result;

  // 1. Deck tree: reuse decks with the same name under the same parent.
  const decks = prepared.decks.filter((d) => cards.some((c) => c.deckId === d.id));
  onProgress({ phase: 'decks', done: 0, total: decks.length });
  const existingDecks = new Map<string, Deck>();
  for (const d of await listDecks()) existingDecks.set(deckKey(d.parent_id, d.name), d);
  const ourDeck = new Map<number, { deckId: string; folder: string }>();
  for (const [i, d] of decks.entries()) {
    let parent = options.parentDeckId;
    let rootId: string | null = null;
    for (const part of d.path.length > 0 ? d.path : FALLBACK_DECK) {
      const key = deckKey(parent, part);
      let deck = existingDecks.get(key);
      if (!deck) {
        deck = await createDeck(part, parent);
        existingDecks.set(key, deck);
        result.decksCreated += 1;
      }
      rootId ??= deck.id;
      parent = deck.id;
    }
    ourDeck.set(d.id, { deckId: parent!, folder: rootId! });
    result.firstDeckId ??= rootId;
    onProgress({ phase: 'decks', done: i + 1, total: decks.length });
  }

  // 2. Cards imported before (anki_note_id + ord are unique per user).
  onProgress({ phase: 'existing', done: 0, total: 1 });
  const existing = new Map<string, { id: string; deck_id: string }>();
  const rows = await fetchAllPages<{ id: string; deck_id: string; anki_note_id: number | null; anki_card_ord: number | null }>(
    (from, to) =>
      supabase
        .from('cards')
        .select('id, deck_id, anki_note_id, anki_card_ord')
        .not('anki_note_id', 'is', null)
        .order('id')
        .range(from, to),
  );
  for (const r of rows) existing.set(`${r.anki_note_id}:${r.anki_card_ord}`, { id: r.id, deck_id: r.deck_id });
  onProgress({ phase: 'existing', done: 1, total: 1 });

  // 3. Rewrite media references and collect the files to upload.
  const has = (name: string) => prepared.pkg.media.has(name);
  const uploads = new Map<string, { folder: string; key: string; file: string }>();
  const missing = new Set<string>();
  const inserts: TableInsert<'cards'>[] = [];
  const updates: TableInsert<'cards'>[] = [];

  for (const c of cards) {
    const target = ourDeck.get(c.deckId)!;
    const prev = existing.get(`${c.noteId}:${c.ord}`);
    if (prev && !options.updateExisting) {
      result.skippedExisting += 1;
      continue;
    }
    const srcFor = (file: string) => {
      const key = storageKeyFor(file);
      uploads.set(`${target.folder}/${key}`, { folder: target.folder, key, file });
      return mediaRef(target.folder, key);
    };
    const front = rewriteMediaRefs(c.front, has, srcFor);
    const back = rewriteMediaRefs(c.back, has, srcFor);
    for (const m of [...front.missing, ...back.missing]) missing.add(m);
    const row = { front: front.html, back: back.html, content_format: 'html' as const, tags: c.tags };
    if (prev) updates.push({ ...row, id: prev.id, deck_id: prev.deck_id });
    else inserts.push({ ...row, deck_id: target.deckId, anki_note_id: c.noteId, anki_card_ord: c.ord });
  }
  result.mediaMissing = missing.size;

  // 4. Upload media (skip files already stored by an earlier import).
  const byFolder = new Map<string, { key: string; file: string }[]>();
  for (const u of uploads.values()) {
    const list = byFolder.get(u.folder) ?? [];
    list.push(u);
    byFolder.set(u.folder, list);
  }
  const todo: { folder: string; key: string; file: string }[] = [];
  for (const [folder, list] of byFolder) {
    const stored = await listMediaKeys(userId, folder);
    for (const u of list) if (!stored.has(u.key)) todo.push({ folder, ...u });
  }
  let mediaDone = 0;
  onProgress({ phase: 'media', done: 0, total: todo.length });
  for (const batch of chunk(todo, 24)) {
    const files = prepared.pkg.extractMedia(batch.map((u) => u.file));
    await runWithConcurrency(batch, 4, async (u) => {
      const bytes = files.get(u.file);
      try {
        if (!bytes) throw new Error('missing in package');
        await uploadMedia(userId, u.folder, u.key, bytes, mimeTypeFor(u.file));
        result.mediaUploaded += 1;
      } catch {
        result.mediaFailed += 1;
      }
      mediaDone += 1;
      onProgress({ phase: 'media', done: mediaDone, total: todo.length });
    });
  }

  // 5. Cards.
  const total = inserts.length + updates.length;
  let done = 0;
  onProgress({ phase: 'cards', done, total });
  for (const part of chunk(inserts, 500)) {
    const { error } = await supabase.from('cards').insert(part);
    if (error) throw error;
    result.created += part.length;
    done += part.length;
    onProgress({ phase: 'cards', done, total });
  }
  for (const part of chunk(updates, 500)) {
    const { error } = await supabase.from('cards').upsert(part, { onConflict: 'id' });
    if (error) throw error;
    result.updated += part.length;
    done += part.length;
    onProgress({ phase: 'cards', done, total });
  }
  return result;
}

async function runWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

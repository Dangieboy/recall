import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Deck } from '../../lib/database.types';
import { readCollection } from '../import/anki/collection';
import { openAnkiPackage } from '../import/anki/package';
import { prepareFromCollection } from '../import/anki/prepare';
import { parseDelimited } from '../import/textImport';
import { buildAnkiPackage, stableAnkiId, stableGuid } from './ankiPackage';
import { exportDecks } from './deckExport';
import { assignMediaNames, collectMediaPaths, contentToHtml, toAnkiHtml, toCsv } from './exportContent';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const deck = (id: string, name: string, parent_id: string | null = null): Deck => ({
  id,
  user_id: 'u',
  name,
  parent_id,
  created_at: '2026-01-01T00:00:00Z',
});

describe('export content', () => {
  it('renders markdown and finds media references', () => {
    const html = contentToHtml('**Hund**\n\n![Bild](media:d1/abc-hund.png)', 'markdown');
    expect(html).toContain('<strong>Hund</strong>');
    expect(collectMediaPaths(html)).toEqual(['d1/abc-hund.png']);
    expect(contentToHtml('<b>x</b>', 'html')).toBe('<b>x</b>');
  });

  it('gives media unique flat names', () => {
    const names = assignMediaNames(['d1/a.png', 'd2/a.png', 'd1/b.mp3', 'd1/a.png']);
    expect(names.get('d1/a.png')).toBe('a.png');
    expect(names.get('d2/a.png')).toBe('d2-a.png');
    expect(names.get('d1/b.mp3')).toBe('b.mp3');
    expect(new Set(names.values()).size).toBe(3);
  });

  it('rewrites references the way Anki stores them', () => {
    const names = new Map([
      ['d1/a.png', 'a.png'],
      ['d1/s.mp3', 's.mp3'],
    ]);
    const html = '<img src="media:d1/a.png" alt="x"> <audio controls preload="none" src="media:d1/s.mp3"></audio>';
    expect(toAnkiHtml(html, names)).toBe('<img src="a.png" alt="x"> [sound:s.mp3]');
  });

  it('writes CSV that the text import reads back', () => {
    const rows = [
      ['Vorderseite', 'Rückseite'],
      ['a; b', 'Zeile 1\nZeile 2'],
      ['"zitiert"', ' leer '],
    ];
    const csv = toCsv(rows);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(parseDelimited(csv, ';')).toEqual(rows);
  });
});

describe('exportDecks', () => {
  const decks = [deck('a', 'Sprachen'), deck('b', 'Spanisch', 'a'), deck('c', 'Verben', 'b'), deck('d', 'Geschichte')];

  it('uses paths relative to the exported deck, parents first', () => {
    expect(exportDecks(decks, 'b', true).map((d) => d.path)).toEqual([['Spanisch'], ['Spanisch', 'Verben']]);
    expect(exportDecks(decks, 'b', false).map((d) => d.path)).toEqual([['Spanisch']]);
  });

  it('exports all decks with full paths', () => {
    expect(exportDecks(decks, null, true).map((d) => d.path.join('::'))).toEqual([
      'Geschichte',
      'Sprachen',
      'Sprachen::Spanisch',
      'Sprachen::Spanisch::Verben',
    ]);
  });
});

describe('Anki package', () => {
  it('derives stable ids and GUIDs', () => {
    expect(stableAnkiId('x')).toBe(stableAnkiId('x'));
    expect(stableAnkiId('x')).not.toBe(stableAnkiId('y'));
    expect(stableAnkiId('x')).toBeGreaterThanOrEqual(1e12);
    expect(stableAnkiId('x')).toBeLessThan(2e12);
    expect(stableGuid('card-1')).toBe(stableGuid('card-1'));
    expect(stableGuid('card-1')).not.toBe(stableGuid('card-2'));
  });

  it("round-trips through Recall's Anki importer", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const bytes = await buildAnkiPackage(SQL, {
      decks: [
        { id: 'b', path: ['Spanisch'] },
        { id: 'c', path: ['Spanisch', 'Ver::ben'] },
      ],
      notes: [
        { id: 'n1', deckId: 'b', front: 'el perro <img src="hund.png">', back: '<b>der Hund</b>', tags: ['tiere', 'a1'] },
        { id: 'n2', deckId: 'c', front: 'hablar', back: 'sprechen [sound:hablar.mp3]', tags: [] },
      ],
      media: new Map([['hund.png', png]]),
      now: Date.UTC(2026, 0, 1),
    });

    const pkg = openAnkiPackage(bytes);
    expect([...pkg.media.keys()]).toEqual(['hund.png']);
    expect(pkg.extractMedia(['hund.png']).get('hund.png')).toEqual(png);
    const db = new SQL.Database(pkg.collection);
    const col = readCollection(db);
    db.close();
    const prepared = prepareFromCollection(col, pkg, 'Spanisch.apkg');

    expect(prepared.decks.map((d) => d.path)).toEqual([['Spanisch'], ['Spanisch', 'Ver:ben']]);
    expect(prepared.cards).toHaveLength(2);
    const [first, second] = prepared.cards;
    expect(first).toMatchObject({ front: 'el perro <img src="hund.png">', back: '<b>der Hund</b>', tags: ['tiere', 'a1'], suspended: false });
    expect(second).toMatchObject({ front: 'hablar', back: 'sprechen [sound:hablar.mp3]', tags: [] });
  });
});

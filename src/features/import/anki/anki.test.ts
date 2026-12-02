import { zipSync } from 'fflate';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { readCollection } from './collection';
import { rewriteMediaRefs } from './mediaRefs';
import { isZstd, openAnkiPackage, parseMediaMap } from './package';
import { prepareFromCollection } from './prepare';
import { decodeProto, encodeProto, pbMessages, pbNumber, pbString } from './protobuf';
import { clozeNumbers, isFieldEmpty, renderAnkiCard, renderCloze, stripFrontSide } from './template';
import type { AnkiNotetype } from './collection';

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

// A valid zstd frame made of uncompressed ("raw") blocks – lets us test the
// zstd code path without a compressor dependency.
function zstdRaw(data: Uint8Array): Uint8Array {
  const n = data.length;
  // magic, frame header: single segment + 4-byte content size
  const out: number[] = [0x28, 0xb5, 0x2f, 0xfd, 0xa0, n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  const MAX_BLOCK = 128 * 1024;
  let pos = 0;
  do {
    const size = Math.min(MAX_BLOCK, n - pos);
    const last = pos + size >= n ? 1 : 0;
    const header = (size << 3) | last; // block type 0 = raw
    out.push(header & 0xff, (header >> 8) & 0xff, (header >> 16) & 0xff);
    for (let i = 0; i < size; i++) out.push(data[pos + i]!);
    pos += size;
  } while (pos < n);
  return new Uint8Array(out);
}

const basic: AnkiNotetype = {
  id: 1,
  name: 'Basic (and reversed)',
  isCloze: false,
  fields: ['Front', 'Back'],
  templates: [
    { ord: 0, name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}' },
    { ord: 1, name: 'Card 2', qfmt: '{{Back}}', afmt: '{{FrontSide}}<hr id="answer">{{Front}}' },
  ],
};

const cloze: AnkiNotetype = {
  id: 2,
  name: 'Cloze',
  isCloze: true,
  fields: ['Text', 'Back Extra'],
  templates: [{ ord: 0, name: 'Cloze', qfmt: '{{cloze:Text}}', afmt: '{{cloze:Text}}<br>{{Back Extra}}' }],
};

describe('protobuf', () => {
  it('round-trips strings, numbers and nested messages', () => {
    const inner = encodeProto([
      [1, 'a.jpg'],
      [2, 300],
      [255, 7],
    ]);
    const msg = decodeProto(encodeProto([[1, inner], [1, encodeProto([[1, 'b.mp3']])], [3, 1]]));
    const entries = pbMessages(msg, 1);
    expect(entries.map((e) => pbString(e, 1))).toEqual(['a.jpg', 'b.mp3']);
    expect(pbNumber(entries[0]!, 2)).toBe(300);
    expect(pbNumber(entries[0]!, 255)).toBe(7);
    expect(pbNumber(msg, 3)).toBe(1);
  });
});

describe('template rendering', () => {
  const note = { id: 10, notetypeId: 1, fields: ['Hund', 'dog'], tags: ['tier'] };

  it('renders forward and reverse cards and strips FrontSide from the back', () => {
    expect(renderAnkiCard(basic, note, { id: 1, noteId: 10, deckId: 1, ord: 0, suspended: false }, ['De'])).toEqual({
      front: 'Hund',
      back: 'dog',
    });
    expect(renderAnkiCard(basic, note, { id: 2, noteId: 10, deckId: 1, ord: 1, suspended: false }, ['De'])).toEqual({
      front: 'dog',
      back: 'Hund',
    });
  });

  it('handles sections, special fields and unknown fields', () => {
    const nt: AnkiNotetype = {
      ...basic,
      templates: [
        {
          ord: 0,
          name: 'C',
          qfmt: '{{Front}}{{#Back}} ({{Back}}){{/Back}}{{^Extra}}!{{/Extra}} [{{Deck}}|{{Subdeck}}|{{Tags}}|{{Nope}}]',
          afmt: '{{text:Back}}',
        },
      ],
    };
    const r = renderAnkiCard(
      nt,
      { ...note, fields: ['A', '<b>B</b>'] },
      { id: 1, noteId: 10, deckId: 1, ord: 0, suspended: false },
      ['X', 'Y'],
    );
    expect(r).toEqual({ front: 'A (<b>B</b>)! [X::Y|Y|tier|]', back: 'B' });
  });

  it('skips cards with an empty front', () => {
    expect(
      renderAnkiCard(basic, { ...note, fields: ['<br>', 'x'] }, { id: 1, noteId: 10, deckId: 1, ord: 0, suspended: false }, []),
    ).toBeNull();
  });

  it('renders cloze deletions per card, with hints and nesting', () => {
    const text = 'Die {{c1::Hauptstadt}} von {{c2::Frankreich::Land}} ist {{c1::Paris}}.';
    expect(renderCloze(text, 1, 'front')).toBe(
      'Die <span class="cloze">[...]</span> von Frankreich ist <span class="cloze">[...]</span>.',
    );
    expect(renderCloze(text, 2, 'front')).toBe('Die Hauptstadt von <span class="cloze">[Land]</span> ist Paris.');
    expect(renderCloze(text, 2, 'back')).toBe('Die Hauptstadt von <span class="cloze">Frankreich</span> ist Paris.');
    expect(clozeNumbers(text)).toEqual(new Set([1, 2]));

    const nested = '{{c1::a {{c2::b}} c}}';
    expect(renderCloze(nested, 2, 'front')).toBe('a <span class="cloze">[...]</span> c');
    expect(renderCloze(nested, 1, 'front')).toBe('<span class="cloze">[...]</span>');
    expect(renderCloze('{{c1::offen', 1, 'front')).toBe('{{c1::offen');
  });

  it('only renders cloze cards whose number exists', () => {
    const n = { id: 11, notetypeId: 2, fields: ['{{c1::x}} y', 'extra'], tags: [] };
    expect(renderAnkiCard(cloze, n, { id: 1, noteId: 11, deckId: 1, ord: 0, suspended: false }, [])).toEqual({
      front: '<span class="cloze">[...]</span> y',
      back: '<span class="cloze">x</span> y<br>extra',
    });
    expect(renderAnkiCard(cloze, n, { id: 2, noteId: 11, deckId: 1, ord: 1, suspended: false }, [])).toBeNull();
  });

  it('detects empty fields like Anki', () => {
    expect(isFieldEmpty(' <br/> <div></div>&nbsp;')).toBe(true);
    expect(isFieldEmpty('<img src="a.jpg">')).toBe(false);
  });

  it('keeps content before FrontSide', () => {
    expect(stripFrontSide('x')).toBe('x');
  });
});

describe('media references', () => {
  const files = new Set(['a b.jpg', 'ton.mp3', 'ü.png']);
  const has = (n: string) => files.has(n);

  it('rewrites local sources and sound tags, leaves external URLs', () => {
    const html =
      '<img src="a%20b.jpg"><img src=\'https://x.org/y.png\'><img src=ü.png>[sound:ton.mp3][sound:fehlt.mp3]<img src="weg.gif">';
    const r = rewriteMediaRefs(html, has, (f) => `media:F/${f}`);
    expect(r.html).toBe(
      '<img src="media:F/a b.jpg"><img src=\'https://x.org/y.png\'><img src="media:F/ü.png"><audio controls preload="none" src="media:F/ton.mp3"></audio><img src="weg.gif">',
    );
    expect(r.used.sort()).toEqual(['a b.jpg', 'ton.mp3', 'ü.png']);
    expect(r.missing.sort()).toEqual(['fehlt.mp3', 'weg.gif']);
  });
});

describe('packages', () => {
  function legacyCollection(): Uint8Array {
    const db = new SQL.Database();
    db.run(`
      create table col (id integer primary key, models text, decks text);
      create table notes (id integer primary key, mid integer, flds text, tags text);
      create table cards (id integer primary key, nid integer, did integer, odid integer, ord integer, queue integer);
    `);
    const models = {
      '1': {
        id: 1,
        name: 'Basic',
        type: 0,
        flds: [
          { name: 'Back', ord: 1 },
          { name: 'Front', ord: 0 },
        ],
        tmpls: [{ name: 'Card 1', ord: 0, qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }],
      },
    };
    const decks = { '1': { id: 1, name: 'Default' }, '5': { id: 5, name: 'Sprachen::Spanisch' } };
    db.run('insert into col values (1, ?, ?)', [JSON.stringify(models), JSON.stringify(decks)]);
    db.run('insert into notes values (1700000000000, 1, ?, ?)', ['perro<img src="hund.jpg">\x1fHund', ' tiere  vokabeln ']);
    db.run('insert into notes values (1700000000001, 1, ?, ?)', ['gato\x1fKatze', '']);
    db.run('insert into cards values (1, 1700000000000, 5, 0, 0, 0)');
    db.run('insert into cards values (2, 1700000000001, 99, 5, 0, -1)'); // in filtered deck, suspended
    const bytes = db.export();
    db.close();
    return bytes;
  }

  function modernCollection(): Uint8Array {
    const db = new SQL.Database();
    db.run(`
      create table col (id integer primary key, models text, decks text);
      create table notetypes (id integer primary key, name text, config blob);
      create table fields (ntid integer, ord integer, name text);
      create table templates (ntid integer, ord integer, name text, config blob);
      create table decks (id integer primary key, name text);
      create table notes (id integer primary key, mid integer, flds text, tags text);
      create table cards (id integer primary key, nid integer, did integer, odid integer, ord integer, queue integer);
    `);
    db.run("insert into col values (1, '', '')");
    db.run('insert into notetypes values (7, ?, ?)', ['Lückentext', encodeProto([[1, 1], [3, '.card{}']])]);
    db.run("insert into fields values (7, 0, 'Text'), (7, 1, 'Extra')");
    db.run('insert into templates values (7, 0, ?, ?)', [
      'Cloze',
      encodeProto([
        [1, '{{cloze:Text}}'],
        [2, '{{cloze:Text}}<br>{{Extra}}'],
      ]),
    ]);
    db.run('insert into decks values (3, ?)', ['Geo\x1fEuropa']);
    db.run('insert into notes values (42, 7, ?, ?)', ['{{c1::Paris}} ist in {{c2::Frankreich}}\x1f[sound:p.mp3]', 'geo']);
    db.run('insert into cards values (1, 42, 3, 0, 0, 0), (2, 42, 3, 0, 1, 0)');
    const bytes = db.export();
    db.close();
    return bytes;
  }

  it('reads a legacy .apkg (schema 11, JSON media list)', () => {
    const zip = zipSync({
      'collection.anki2': legacyCollection(),
      media: new TextEncoder().encode(JSON.stringify({ '0': 'hund.jpg' })),
      '0': new Uint8Array([1, 2, 3]),
    });
    const pkg = openAnkiPackage(zip);
    const db = new SQL.Database(pkg.collection);
    const col = readCollection(db);
    db.close();

    expect(col.notetypes.get(1)?.fields).toEqual(['Front', 'Back']);
    expect(col.decks.get(5)?.path).toEqual(['Sprachen', 'Spanisch']);
    expect(col.notes.get(1700000000000)?.tags).toEqual(['tiere', 'vokabeln']);
    expect(col.cards[1]).toMatchObject({ deckId: 5, suspended: true });

    const prepared = prepareFromCollection(col, pkg, 'x.apkg');
    expect(prepared.cards).toHaveLength(2);
    expect(prepared.cards[0]).toMatchObject({ front: 'perro<img src="hund.jpg">', back: 'Hund', noteId: 1700000000000 });
    expect(prepared.decks).toEqual([{ id: 5, path: ['Sprachen', 'Spanisch'], cardCount: 2, suspendedCount: 1 }]);
    expect(pkg.extractMedia(['hund.jpg']).get('hund.jpg')).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('reads a modern .colpkg (schema 18, zstd collection, protobuf media list, zstd media)', () => {
    const mediaList = encodeProto([[1, encodeProto([[1, 'p.mp3'], [2, 2]])]]);
    const zip = zipSync({
      'collection.anki2': legacyCollection(), // dummy for old clients; must be ignored
      'collection.anki21b': zstdRaw(modernCollection()),
      media: zstdRaw(mediaList),
      '0': zstdRaw(new Uint8Array([9, 9])),
    });
    const pkg = openAnkiPackage(zip);
    expect(pkg.media).toEqual(new Map([['p.mp3', '0']]));
    const db = new SQL.Database(pkg.collection);
    const col = readCollection(db);
    db.close();

    expect(col.notetypes.get(7)).toMatchObject({ isCloze: true, fields: ['Text', 'Extra'] });
    const prepared = prepareFromCollection(col, pkg, 'x.colpkg');
    expect(prepared.cards.map((c) => c.front)).toEqual([
      '<span class="cloze">[...]</span> ist in Frankreich',
      'Paris ist in <span class="cloze">[...]</span>',
    ]);
    expect(prepared.cards[0]!.back).toBe('<span class="cloze">Paris</span> ist in Frankreich<br>[sound:p.mp3]');
    expect(prepared.decks[0]?.path).toEqual(['Geo', 'Europa']);
    expect(pkg.extractMedia(['p.mp3']).get('p.mp3')).toEqual(new Uint8Array([9, 9]));
  });

  it('parses media lists and detects zstd', () => {
    expect(parseMediaMap(undefined).size).toBe(0);
    expect(parseMediaMap(new TextEncoder().encode('{"3":"x.png"}'))).toEqual(new Map([['x.png', '3']]));
    expect(isZstd(zstdRaw(new Uint8Array([1])))).toBe(true);
  });

  it('rejects files that are not packages', () => {
    expect(() => openAnkiPackage(new Uint8Array([1, 2, 3]))).toThrow(/notZip/);
    expect(() => openAnkiPackage(zipSync({ 'x.txt': new Uint8Array([1]) }))).toThrow(/noCollection/);
  });
});

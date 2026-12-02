import { zipSync, type Zippable } from 'fflate';
import type { SqlJsStatic } from 'sql.js';
import { stripHtml } from '../../lib/content';

/**
 * Writes an Anki package (.apkg) in the classic format (collection.anki2,
 * schema 11, JSON media map). Every Anki version since 2.1 imports it, and so
 * does Recall's own importer.
 *
 * Ids and GUIDs are derived from Recall ids, so exporting the same deck again
 * updates the notes in Anki instead of duplicating them.
 */

export interface PackageDeck {
  /** Recall deck id. */
  id: string;
  /** Names from the top-level deck of the export down to this deck. */
  path: string[];
}

export interface PackageNote {
  /** Recall card id. */
  id: string;
  deckId: string;
  /** Anki-ready HTML (media references already renamed). */
  front: string;
  back: string;
  tags: string[];
}

export interface PackageInput {
  decks: PackageDeck[];
  notes: PackageNote[];
  /** Package file name → bytes. */
  media: Map<string, Uint8Array>;
  /** ms since epoch. */
  now: number;
}

/** Stable notetype id: Anki reuses the notetype on every import. */
export const NOTETYPE_ID = 1_700_000_000_777;
const NOTETYPE_NAME = 'Recall (Vorder-/Rückseite)';

const SCHEMA = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null,
  ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null,
  models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null,
  usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null,
  flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null,
  mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null,
  ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null,
  odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null,
  ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);
`;

const CSS = `.card {
  font-family: arial, sans-serif;
  font-size: 20px;
  text-align: center;
  color: black;
  background-color: white;
}
.nightMode .card, .night_mode .card { color: #e2e8f0; background-color: #0f172a; }
.cloze { font-weight: bold; color: #4338ca; }
.nightMode .cloze, .night_mode .cloze { color: #a5b4fc; }
img { max-width: 100%; height: auto; }`;

/** 53-bit string hash (cyrb53). */
function hash53(text: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** An id in the range Anki uses (13-digit ms timestamps), stable per input. */
export function stableAnkiId(source: string): number {
  return 1_000_000_000_000 + (hash53(source) % 900_000_000_000);
}

const GUID_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~';

/** Anki-style base91 GUID, stable per Recall card. */
export function stableGuid(cardId: string): string {
  let n = BigInt(hash53(cardId, 1)) * 2_097_152n + BigInt(hash53(cardId, 2) % 2_097_152);
  let out = '';
  do {
    out = GUID_CHARS[Number(n % 91n)]! + out;
    n /= 91n;
  } while (n > 0n);
  return out;
}

/** First 8 hex digits of SHA-1 of the sort field, as Anki computes `csum`. */
async function fieldChecksum(text: string): Promise<number> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));
  return ((digest[0]! << 24) | (digest[1]! << 16) | (digest[2]! << 8) | digest[3]!) >>> 0;
}

/** "::" separates levels in Anki deck names, so it must not appear inside one. */
function ankiDeckName(path: string[]): string {
  return path.map((p) => p.replace(/::+/g, ':').trim() || '_').join('::');
}

function deckJson(id: number, name: string, modS: number) {
  return {
    id,
    name,
    mod: modS,
    usn: -1,
    collapsed: false,
    browserCollapsed: false,
    conf: 1,
    desc: '',
    dyn: 0,
    extendNew: 0,
    extendRev: 0,
    newToday: [0, 0],
    revToday: [0, 0],
    lrnToday: [0, 0],
    timeToday: [0, 0],
  };
}

const DECK_CONF = {
  1: {
    id: 1,
    name: 'Default',
    mod: 0,
    usn: 0,
    maxTaken: 60,
    autoplay: true,
    timer: 0,
    replayq: true,
    dyn: false,
    new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
    lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
    rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
  },
};

export async function buildAnkiPackage(SQL: SqlJsStatic, input: PackageInput): Promise<Uint8Array> {
  const modS = Math.floor(input.now / 1000);
  const db = new SQL.Database();
  try {
    db.run(SCHEMA);

    const deckIds = new Map<string, number>();
    const decks: Record<string, ReturnType<typeof deckJson>> = { 1: deckJson(1, 'Default', modS) };
    const usedNames = new Set<string>();
    for (const d of input.decks) {
      const id = stableAnkiId(`deck:${d.id}`);
      let name = ankiDeckName(d.path);
      // Two sibling decks with the same name would merge in Anki.
      for (let i = 2; usedNames.has(name.toLowerCase()); i++) name = `${ankiDeckName(d.path)} (${i})`;
      usedNames.add(name.toLowerCase());
      deckIds.set(d.id, id);
      decks[id] = deckJson(id, name, modS);
    }
    const firstDeck = input.decks[0] ? deckIds.get(input.decks[0].id)! : 1;

    const model = {
      id: NOTETYPE_ID,
      name: NOTETYPE_NAME,
      type: 0,
      mod: modS,
      usn: -1,
      sortf: 0,
      did: firstDeck,
      tags: [],
      vers: [],
      css: CSS,
      latexPre:
        '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
      latexPost: '\\end{document}',
      latexsvg: false,
      req: [[0, 'any', [0]]],
      flds: ['Front', 'Back'].map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
      tmpls: [
        {
          name: 'Karte 1',
          ord: 0,
          qfmt: '{{Front}}',
          afmt: '{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}',
          bqfmt: '',
          bafmt: '',
          did: null,
          bfont: '',
          bsize: 0,
        },
      ],
    };

    const conf = {
      activeDecks: [firstDeck],
      curDeck: firstDeck,
      newSpread: 0,
      collapseTime: 1200,
      timeLim: 0,
      estTimes: true,
      dueCounts: true,
      curModel: NOTETYPE_ID,
      nextPos: input.notes.length + 1,
      sortType: 'noteFld',
      sortBackwards: false,
      addToCur: true,
    };

    db.run('INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)', [
      modS,
      input.now,
      input.now,
      JSON.stringify(conf),
      JSON.stringify({ [NOTETYPE_ID]: model }),
      JSON.stringify(decks),
      JSON.stringify(DECK_CONF),
      '{}',
    ]);

    const insertNote = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, ?)');
    const insertCard = db.prepare('INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?)');
    try {
      for (const [i, n] of input.notes.entries()) {
        const noteId = stableAnkiId(`note:${n.id}`);
        const sortField = stripHtml(n.front);
        const tags = n.tags.length > 0 ? ` ${n.tags.map((tg) => tg.replace(/\s+/g, '_')).join(' ')} ` : '';
        insertNote.run([noteId, stableGuid(n.id), NOTETYPE_ID, modS, tags, `${n.front}\x1f${n.back}`, sortField, await fieldChecksum(sortField), '']);
        insertCard.run([stableAnkiId(`card:${n.id}`), noteId, deckIds.get(n.deckId) ?? firstDeck, modS, i + 1, '']);
      }
    } finally {
      insertNote.free();
      insertCard.free();
    }

    const files: Zippable = { 'collection.anki2': db.export() };
    const mediaMap: Record<string, string> = {};
    let index = 0;
    for (const [name, bytes] of input.media) {
      mediaMap[String(index)] = name;
      // Images and audio are compressed already.
      files[String(index)] = [bytes, { level: 0 }];
      index += 1;
    }
    files['media'] = new TextEncoder().encode(JSON.stringify(mediaMap));
    return zipSync(files);
  } finally {
    db.close();
  }
}

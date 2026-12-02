import type { Database as SqlDatabase, SqlValue } from 'sql.js';
import { decodeProto, pbNumber, pbString } from './protobuf';

export interface AnkiTemplate {
  ord: number;
  name: string;
  qfmt: string;
  afmt: string;
}

export interface AnkiNotetype {
  id: number;
  name: string;
  isCloze: boolean;
  fields: string[];
  templates: AnkiTemplate[];
}

export interface AnkiDeck {
  id: number;
  /** Hierarchy, e.g. ["Sprachen", "Spanisch"] for "Sprachen::Spanisch". */
  path: string[];
}

export interface AnkiNote {
  id: number;
  notetypeId: number;
  fields: string[];
  tags: string[];
}

export interface AnkiCard {
  id: number;
  noteId: number;
  deckId: number;
  ord: number;
  suspended: boolean;
}

export interface AnkiCollection {
  notetypes: Map<number, AnkiNotetype>;
  decks: Map<number, AnkiDeck>;
  notes: Map<number, AnkiNote>;
  cards: AnkiCard[];
}

type Row = Record<string, SqlValue>;

function all(db: SqlDatabase, sql: string): Row[] {
  const stmt = db.prepare(sql);
  const rows: Row[] = [];
  try {
    while (stmt.step()) rows.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return rows;
}

const num = (v: SqlValue | undefined): number => (typeof v === 'number' ? v : Number(v ?? 0));
const str = (v: SqlValue | undefined): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const bytes = (v: SqlValue | undefined): Uint8Array => (v instanceof Uint8Array ? v : new Uint8Array());

function hasTable(db: SqlDatabase, name: string): boolean {
  return all(db, `select name from sqlite_master where type = 'table' and name = '${name}'`).length > 0;
}

export function readCollection(db: SqlDatabase): AnkiCollection {
  const { notetypes, decks } = hasTable(db, 'notetypes') ? readModernSchema(db) : readLegacySchema(db);

  const notes = new Map<number, AnkiNote>();
  for (const r of all(db, 'select id, mid, flds, tags from notes')) {
    notes.set(num(r.id), {
      id: num(r.id),
      notetypeId: num(r.mid),
      fields: str(r.flds).split('\x1f'),
      tags: str(r.tags).split(/\s+/).filter(Boolean),
    });
  }

  const cards: AnkiCard[] = all(db, 'select id, nid, did, odid, ord, queue from cards order by id').map((r) => ({
    id: num(r.id),
    noteId: num(r.nid),
    // Cards in a filtered deck remember their home deck in odid.
    deckId: num(r.odid) || num(r.did),
    ord: num(r.ord),
    suspended: num(r.queue) === -1,
  }));

  return { notetypes, decks, notes, cards };
}

/** Schema 11: note types and decks are JSON blobs in the col table. */
function readLegacySchema(db: SqlDatabase) {
  const notetypes = new Map<number, AnkiNotetype>();
  const decks = new Map<number, AnkiDeck>();
  const row = all(db, 'select models, decks from col')[0];
  if (!row) return { notetypes, decks };

  const models = JSON.parse(str(row.models) || '{}') as Record<string, LegacyModel>;
  for (const [key, m] of Object.entries(models)) {
    const id = Number(m.id ?? key);
    notetypes.set(id, {
      id,
      name: m.name ?? '',
      isCloze: m.type === 1,
      fields: [...(m.flds ?? [])].sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0)).map((f) => f.name ?? ''),
      templates: (m.tmpls ?? []).map((tpl, i) => ({
        ord: tpl.ord ?? i,
        name: tpl.name ?? '',
        qfmt: tpl.qfmt ?? '',
        afmt: tpl.afmt ?? '',
      })),
    });
  }

  const deckJson = JSON.parse(str(row.decks) || '{}') as Record<string, { id?: number | string; name?: string }>;
  for (const [key, d] of Object.entries(deckJson)) {
    const id = Number(d.id ?? key);
    decks.set(id, { id, path: (d.name ?? '').split('::').filter(Boolean) });
  }
  return { notetypes, decks };
}

interface LegacyModel {
  id?: number | string;
  name?: string;
  type?: number;
  flds?: { name?: string; ord?: number }[];
  tmpls?: { name?: string; ord?: number; qfmt?: string; afmt?: string }[];
}

/** Schema 18: separate tables, configs are protobuf blobs. */
function readModernSchema(db: SqlDatabase) {
  const notetypes = new Map<number, AnkiNotetype>();
  for (const r of all(db, 'select id, name, config from notetypes')) {
    // NotetypeConfig { Kind kind = 1; ... }  Kind: NORMAL = 0, CLOZE = 1
    const config = decodeProto(bytes(r.config));
    notetypes.set(num(r.id), {
      id: num(r.id),
      name: str(r.name),
      isCloze: pbNumber(config, 1) === 1,
      fields: [],
      templates: [],
    });
  }
  for (const r of all(db, 'select ntid, ord, name from fields order by ntid, ord')) {
    notetypes.get(num(r.ntid))?.fields.push(str(r.name));
  }
  for (const r of all(db, 'select ntid, ord, name, config from templates order by ntid, ord')) {
    // Template.Config { string q_format = 1; string a_format = 2; ... }
    const config = decodeProto(bytes(r.config));
    notetypes.get(num(r.ntid))?.templates.push({
      ord: num(r.ord),
      name: str(r.name),
      qfmt: pbString(config, 1),
      afmt: pbString(config, 2),
    });
  }

  const decks = new Map<number, AnkiDeck>();
  for (const r of all(db, 'select id, name from decks')) {
    decks.set(num(r.id), { id: num(r.id), path: str(r.name).split('\x1f').filter(Boolean) });
  }
  return { notetypes, decks };
}

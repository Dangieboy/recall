import type { ContentFormat, TableInsert } from '../../lib/database.types';
import { parseTags } from '../../lib/tags';

export type Delimiter = '\t' | ';' | ',';

/** RFC 4180-style parser: quoted fields, "" escapes, newlines inside quotes. */
export function parseDelimited(text: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

/** Picks the delimiter that splits the first lines most consistently. */
export function detectDelimiter(text: string): Delimiter {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  let best: Delimiter = '\t';
  let bestScore = -1;
  for (const d of ['\t', ';', ','] as const) {
    const counts = lines.map((l) => l.split(d).length - 1);
    const min = counts.length > 0 ? Math.min(...counts) : 0;
    if (min > bestScore) {
      best = d;
      bestScore = min;
    }
  }
  return best;
}

export interface TextImportOptions {
  deckId: string;
  format: ContentFormat;
  hasHeader: boolean;
  /** Column indices; tags is optional. */
  frontCol: number;
  backCol: number;
  tagsCol: number | null;
}

export function rowsToCards(rows: string[][], o: TextImportOptions): TableInsert<'cards'>[] {
  return (o.hasHeader ? rows.slice(1) : rows)
    .map((r) => ({
      deck_id: o.deckId,
      front: (r[o.frontCol] ?? '').trim(),
      back: (r[o.backCol] ?? '').trim(),
      content_format: o.format,
      tags: o.tagsCol !== null ? parseTags(r[o.tagsCol] ?? '') : [],
    }))
    .filter((c) => c.front !== '' || c.back !== '');
}

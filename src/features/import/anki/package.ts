import { unzipSync } from 'fflate';
import { decompress } from 'fzstd';
import { decodeProto, pbMessages, pbNumber, pbString } from './protobuf';

/**
 * Anki packages (.apkg / .colpkg) are zip files:
 *  - collection.anki21b  zstd-compressed SQLite, schema 18 (Anki ≥ 2.1.50)
 *  - collection.anki21   SQLite, schema 11 (2.1.x "legacy 2")
 *  - collection.anki2    SQLite, schema 11 (very old, or a dummy next to anki21b)
 *  - media               JSON {"0": "name.jpg"} (legacy) or zstd protobuf (latest)
 *  - 0, 1, 2, …          media files (zstd-compressed in the latest format)
 */

export class AnkiPackageError extends Error {
  constructor(public readonly reason: 'notZip' | 'noCollection' | 'badMedia') {
    super(`anki package: ${reason}`);
  }
}

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];

export function isZstd(data: Uint8Array): boolean {
  return ZSTD_MAGIC.every((b, i) => data[i] === b);
}

export function maybeZstd(data: Uint8Array): Uint8Array {
  return isZstd(data) ? decompress(data) : data;
}

export interface AnkiPackage {
  /** Raw SQLite database bytes. */
  collection: Uint8Array;
  /** Media file name → zip entry name. */
  media: Map<string, string>;
  /** Extracts (and decompresses) the given media files. */
  extractMedia(names: string[]): Map<string, Uint8Array>;
}

const COLLECTION_FILES = ['collection.anki21b', 'collection.anki21', 'collection.anki2'];

export function openAnkiPackage(data: Uint8Array): AnkiPackage {
  let head: Record<string, Uint8Array>;
  try {
    head = unzipSync(data, { filter: (f) => COLLECTION_FILES.includes(f.name) || f.name === 'media' });
  } catch {
    throw new AnkiPackageError('notZip');
  }
  const name = COLLECTION_FILES.find((n) => head[n]);
  if (!name) throw new AnkiPackageError('noCollection');
  const collection = maybeZstd(head[name]!);
  const media = parseMediaMap(head.media);

  return {
    collection,
    media,
    extractMedia(names) {
      const entryToName = new Map<string, string>();
      for (const n of names) {
        const entry = media.get(n);
        if (entry) entryToName.set(entry, n);
      }
      const files = unzipSync(data, { filter: (f) => entryToName.has(f.name) });
      const out = new Map<string, Uint8Array>();
      for (const [entry, bytes] of Object.entries(files)) {
        const n = entryToName.get(entry);
        if (n) out.set(n, maybeZstd(bytes));
      }
      return out;
    },
  };
}

export function parseMediaMap(bytes: Uint8Array | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!bytes || bytes.length === 0) return map;
  const raw = maybeZstd(bytes);
  const first = raw.findIndex((b) => b !== 0x20 && b !== 0x0a && b !== 0x0d && b !== 0x09);
  if (raw[first] === 0x7b /* { */) {
    try {
      const obj = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>;
      for (const [entry, fileName] of Object.entries(obj)) {
        if (typeof fileName === 'string') map.set(fileName, entry);
      }
      return map;
    } catch {
      throw new AnkiPackageError('badMedia');
    }
  }
  try {
    // message MediaEntries { repeated MediaEntry entries = 1; }
    // message MediaEntry { string name = 1; uint32 size = 2; bytes sha1 = 3; optional uint32 legacy_zip_filename = 255; }
    pbMessages(decodeProto(raw), 1).forEach((entry, index) => {
      const fileName = pbString(entry, 1);
      const legacy = pbNumber(entry, 255);
      if (fileName) map.set(fileName, String(legacy ?? index));
    });
  } catch {
    throw new AnkiPackageError('badMedia');
  }
  return map;
}

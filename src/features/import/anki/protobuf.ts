/**
 * Minimal protobuf reader: enough for the few Anki messages we need
 * (package meta, media list, notetype/template configs).
 */

export type PbValue = number | Uint8Array;
export type PbMessage = Map<number, PbValue[]>;

export function decodeProto(buf: Uint8Array): PbMessage {
  const msg: PbMessage = new Map();
  let pos = 0;

  const readVarint = (): number => {
    let result = 0;
    let factor = 1;
    for (;;) {
      if (pos >= buf.length) throw new Error('protobuf: truncated varint');
      const b = buf[pos++]!;
      result += (b & 0x7f) * factor;
      if ((b & 0x80) === 0) return result;
      factor *= 128;
    }
  };

  while (pos < buf.length) {
    const key = readVarint();
    const field = Math.floor(key / 8);
    const wire = key % 8;
    let value: PbValue;
    switch (wire) {
      case 0:
        value = readVarint();
        break;
      case 1:
        value = buf.subarray(pos, pos + 8);
        pos += 8;
        break;
      case 2: {
        const len = readVarint();
        if (pos + len > buf.length) throw new Error('protobuf: truncated field');
        value = buf.subarray(pos, pos + len);
        pos += len;
        break;
      }
      case 5:
        value = buf.subarray(pos, pos + 4);
        pos += 4;
        break;
      default:
        throw new Error(`protobuf: unsupported wire type ${wire}`);
    }
    const list = msg.get(field);
    if (list) list.push(value);
    else msg.set(field, [value]);
  }
  return msg;
}

const decoder = new TextDecoder();

export function pbString(msg: PbMessage, field: number): string {
  const v = msg.get(field)?.[0];
  return v instanceof Uint8Array ? decoder.decode(v) : '';
}

export function pbNumber(msg: PbMessage, field: number): number | undefined {
  const v = msg.get(field)?.[0];
  return typeof v === 'number' ? v : undefined;
}

export function pbMessages(msg: PbMessage, field: number): PbMessage[] {
  return (msg.get(field) ?? []).filter((v): v is Uint8Array => v instanceof Uint8Array).map(decodeProto);
}

// --- encoder, used by tests to build fixtures ------------------------------

function varint(n: number): number[] {
  const out: number[] = [];
  let v = n;
  while (v >= 128) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

export type PbField = [field: number, value: number | string | Uint8Array];

export function encodeProto(fields: PbField[]): Uint8Array {
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (const [field, value] of fields) {
    if (typeof value === 'number') {
      bytes.push(...varint(field * 8), ...varint(value));
    } else {
      const data = typeof value === 'string' ? encoder.encode(value) : value;
      bytes.push(...varint(field * 8 + 2), ...varint(data.length), ...data);
    }
  }
  return new Uint8Array(bytes);
}

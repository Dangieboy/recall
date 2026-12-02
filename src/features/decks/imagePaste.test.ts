import { describe, expect, it } from 'vitest';
import { imageFileName, imageFilesFrom, imageSnippet, insertAt, replaceMarker, uploadMarker } from './imagePaste';

function transfer(files: File[], text = '', itemsOnly = false) {
  return {
    files: (itemsOnly ? [] : files) as unknown as FileList,
    items: files.map((f) => ({ kind: 'file', type: f.type, getAsFile: () => f })) as unknown as DataTransferItemList,
    getData: (type: string) => (type === 'text/plain' ? text : ''),
  };
}

const png = new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' });
const pdf = new File([new Uint8Array([1])], 'doc.pdf', { type: 'application/pdf' });

describe('imageFilesFrom', () => {
  it('takes a pasted screenshot', () => {
    expect(imageFilesFrom(transfer([png]), 'paste')).toEqual([png]);
  });

  it('falls back to clipboard items', () => {
    expect(imageFilesFrom(transfer([png], '', true), 'paste')).toEqual([png]);
  });

  it('leaves text pastes alone, even with a picture attached (Word, Excel)', () => {
    expect(imageFilesFrom(transfer([png], 'Hallo Welt'), 'paste')).toEqual([]);
  });

  it('ignores non-images and empty data', () => {
    expect(imageFilesFrom(transfer([pdf]), 'drop')).toEqual([]);
    expect(imageFilesFrom(null, 'paste')).toEqual([]);
  });

  it('accepts dropped images regardless of text', () => {
    expect(imageFilesFrom(transfer([png, pdf], 'x'), 'drop')).toEqual([png]);
  });
});

describe('imageFileName', () => {
  const now = new Date(2026, 11, 2, 9, 5, 7);
  it('names clipboard images by date', () => {
    expect(imageFileName({ name: 'image.png', type: 'image/png' }, now)).toBe('screenshot-2026-12-02_09-05-07.png');
    expect(imageFileName({ name: '', type: 'image/jpeg' }, now)).toBe('screenshot-2026-12-02_09-05-07.jpg');
  });
  it('keeps real file names', () => {
    expect(imageFileName({ name: 'Zelle.png', type: 'image/png' }, now)).toBe('Zelle.png');
  });
});

describe('editing helpers', () => {
  it('builds markdown and html snippets', () => {
    expect(imageSnippet('markdown', 'media:d/a.png', 'Screenshot')).toBe('![Screenshot](media:d/a.png)');
    expect(imageSnippet('html', 'media:d/a.png', 'a "b"')).toBe('<img src="media:d/a.png" alt="a b">');
  });

  it('inserts at the selection and reports the caret', () => {
    expect(insertAt('Hallo Welt', 6, 10, 'X')).toEqual({ value: 'Hallo X', caret: 7 });
    expect(insertAt('abc', 99, 99, '!')).toEqual({ value: 'abc!', caret: 4 });
  });

  it('swaps the upload marker, even after more typing', () => {
    const m = uploadMarker('ab12', 'Bild wird hochgeladen …');
    const typed = `Frage ${m} und mehr Text`;
    expect(replaceMarker(typed, m, '![x](y)')).toBe('Frage ![x](y) und mehr Text');
    expect(replaceMarker(typed, m, '')).toBe('Frage  und mehr Text');
    expect(replaceMarker('Marker gelöscht', m, '![x](y)')).toBe('Marker gelöscht\n![x](y)');
  });
});

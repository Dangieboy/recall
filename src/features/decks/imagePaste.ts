import type { ContentFormat } from '../../lib/database.types';

/**
 * Images from a paste or drop. A clipboard that also carries text (copying
 * from Word, Excel, OneNote, web pages) is treated as a text paste: those
 * apps add a picture of the selection that the user doesn't want.
 */
export function imageFilesFrom(data: Pick<DataTransfer, 'files' | 'items' | 'getData'> | null, kind: 'paste' | 'drop'): File[] {
  if (!data) return [];
  if (kind === 'paste' && data.getData('text/plain').trim() !== '') return [];
  const files = [...data.files].filter((f) => f.type.startsWith('image/'));
  if (files.length > 0) return files;
  // Some browsers expose clipboard images only as items.
  return [...data.items]
    .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
    .map((i) => i.getAsFile())
    .filter((f): f is File => f !== null);
}

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

/**
 * Clipboard images arrive as "image.png" (or without a name); give them a
 * readable, dated name. Named files (drag & drop) keep their name.
 */
export function imageFileName(file: Pick<File, 'name' | 'type'>, now: Date): string {
  const generic = !file.name || /^image\.\w+$/i.test(file.name);
  if (!generic) return file.name;
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  return `screenshot-${stamp}.${EXT[file.type] ?? 'png'}`;
}

export function imageSnippet(format: ContentFormat, ref: string, alt: string): string {
  const safeAlt = alt.replace(/[[\]"<>]/g, '');
  return format === 'markdown' ? `![${safeAlt}](${ref})` : `<img src="${ref}" alt="${safeAlt}">`;
}

/** Placeholder shown while an image uploads; replaced by the real reference afterwards. */
export function uploadMarker(id: string, label: string): string {
  return `[${label} #${id}]`;
}

/** Replaces [start, end) of `value` with `text`; returns the new value and caret position. */
export function insertAt(value: string, start: number, end: number, text: string): { value: string; caret: number } {
  const s = Math.max(0, Math.min(start, value.length));
  const e = Math.max(s, Math.min(end, value.length));
  return { value: value.slice(0, s) + text + value.slice(e), caret: s + text.length };
}

/** Swaps a marker for `text` (or removes it). Appends `text` if the marker was deleted meanwhile. */
export function replaceMarker(value: string, marker: string, text: string): string {
  if (value.includes(marker)) return value.replace(marker, text);
  if (!text) return value;
  return value ? `${value}\n${text}` : text;
}

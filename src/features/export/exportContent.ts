import { markdownToHtml, MEDIA_SCHEME } from '../../lib/content';
import type { ContentFormat } from '../../lib/database.types';

const AUDIO_RE = /<audio\b[^>]*?\bsrc\s*=\s*(["'])media:([^"']+)\1[^>]*>(?:\s*<\/audio>)?/gi;
const REF_RE = /\b(src|href)\s*=\s*(["'])media:([^"']+)\2/gi;

/** Card content as HTML (Markdown is rendered); media references are kept. */
export function contentToHtml(content: string, format: ContentFormat): string {
  return format === 'markdown' ? markdownToHtml(content).trim() : content;
}

/** Storage paths (`<folder>/<file>`) of all `media:` references in some HTML. */
export function collectMediaPaths(html: string): string[] {
  const paths = new Set<string>();
  for (const m of html.matchAll(REF_RE)) paths.add(m[3]!);
  return [...paths];
}

/**
 * Gives every storage path a unique flat file name for the package. The stored
 * key is used as is; the same key in two folders gets the folder as prefix.
 */
export function assignMediaNames(paths: string[]): Map<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  for (const path of paths) {
    if (names.has(path)) continue;
    const slash = path.lastIndexOf('/');
    const key = path.slice(slash + 1) || 'media';
    const folder = slash > 0 ? path.slice(0, slash).replace(/[^\w-]+/g, '_').slice(0, 8) : '';
    let name = key;
    if (taken.has(name) && folder) name = `${folder}-${key}`;
    for (let i = 2; taken.has(name); i++) name = `${i}-${key}`;
    taken.add(name);
    names.set(path, name);
  }
  return names;
}

/**
 * Rewrites `media:` references to package file names, the way Anki stores
 * them: `<img src="file.png">` and `[sound:file.mp3]` for audio.
 */
export function toAnkiHtml(html: string, names: Map<string, string>): string {
  const nameOf = (path: string) => names.get(path) ?? path.slice(path.lastIndexOf('/') + 1);
  return html
    .replace(AUDIO_RE, (_m, _q, path: string) => `[sound:${nameOf(path)}]`)
    .replace(REF_RE, (_m, attr: string, _q, path: string) => `${attr}="${nameOf(path).replace(/"/g, '&quot;')}"`);
}

/** True if the content refers to uploaded media. */
export function hasMedia(content: string): boolean {
  return content.includes(MEDIA_SCHEME);
}

/** CSV with quoted fields where needed; UTF-8 BOM so Excel detects the encoding. */
export function toCsv(rows: string[][], delimiter = ';'): string {
  const quote = (field: string) =>
    /["\r\n]/.test(field) || field.includes(delimiter) || /^\s|\s$/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
  return '﻿' + rows.map((r) => r.map(quote).join(delimiter)).join('\r\n') + '\r\n';
}

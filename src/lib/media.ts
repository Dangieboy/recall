import { MEDIA_SCHEME } from './content';
export { mediaRef, mimeTypeFor, storageKeyFor } from './mediaKeys';
import { supabase } from './supabase';

export const MEDIA_BUCKET = 'media';
const SIGNED_URL_TTL_S = 60 * 60;

const urlCache = new Map<string, { url: string; expiresAt: number }>();

export async function uploadMedia(
  userId: string,
  folder: string,
  key: string,
  data: Blob | Uint8Array,
  contentType: string,
): Promise<void> {
  const body = data instanceof Uint8Array ? new Blob([data as Uint8Array<ArrayBuffer>], { type: contentType }) : data;
  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(`${userId}/${folder}/${key}`, body, { contentType, upsert: true });
  if (error) throw error;
}

/** Names of files already stored in `<userId>/<folder>/`. */
export async function listMediaKeys(userId: string, folder: string): Promise<Set<string>> {
  const keys = new Set<string>();
  const limit = 1000;
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await supabase.storage.from(MEDIA_BUCKET).list(`${userId}/${folder}`, { limit, offset });
    if (error) throw error;
    for (const f of data ?? []) keys.add(f.name);
    if (!data || data.length < limit) return keys;
  }
}

async function signedUrls(paths: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const result = new Map<string, string>();
  const missing: string[] = [];
  for (const p of paths) {
    const hit = urlCache.get(p);
    if (hit && hit.expiresAt > now + 60_000) result.set(p, hit.url);
    else missing.push(p);
  }
  if (missing.length > 0) {
    const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrls(missing, SIGNED_URL_TTL_S);
    if (error) throw error;
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) {
        urlCache.set(item.path, { url: item.signedUrl, expiresAt: now + SIGNED_URL_TTL_S * 1000 });
        result.set(item.path, item.signedUrl);
      }
    }
  }
  return result;
}

/**
 * Replaces `media:` references in already sanitized HTML with signed URLs.
 * Unresolvable references are removed so the browser doesn't request them.
 */
export async function resolveMediaInHtml(html: string, userId: string): Promise<string> {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const nodes = [...tpl.content.querySelectorAll<HTMLElement>('[src], a[href]')];
  const refs = new Map<HTMLElement, { attr: 'src' | 'href'; path: string }>();
  for (const node of nodes) {
    const attr = node.hasAttribute('src') ? 'src' : 'href';
    const value = node.getAttribute(attr) ?? '';
    if (value.startsWith(MEDIA_SCHEME)) {
      refs.set(node, { attr, path: `${userId}/${value.slice(MEDIA_SCHEME.length)}` });
    }
  }
  if (refs.size === 0) return html;

  let urls = new Map<string, string>();
  try {
    urls = await signedUrls([...new Set([...refs.values()].map((r) => r.path))]);
  } catch {
    // Offline or storage error: show the card without media.
  }
  for (const [node, { attr, path }] of refs) {
    const url = urls.get(path);
    if (url) node.setAttribute(attr, url);
    else node.removeAttribute(attr);
  }
  return tpl.innerHTML;
}

/** Same as resolveMediaInHtml but synchronous: drops all media sources (placeholder render). */
export function stripMediaSources(html: string): string {
  return html.replace(/\s(src|href)=(["'])media:[^"']*\2/g, '');
}

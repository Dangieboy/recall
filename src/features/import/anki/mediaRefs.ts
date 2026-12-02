import { decodeEntities } from '../../../lib/content';

/** <img src=…>, <audio src=…>, … with quoted or unquoted values. */
const SRC_RE = /(<(?:img|audio|video|source)\b[^>]*?\bsrc\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi;
const SOUND_RE = /\[sound:([^\]]+)\]/g;

function isExternal(src: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src);
}

function safeDecodeUri(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Finds the package file a reference points to (references may be entity- or URL-encoded). */
export function findMediaFile(raw: string, has: (name: string) => boolean): string | null {
  const decoded = decodeEntities(raw);
  for (const candidate of [raw, decoded, safeDecodeUri(decoded), safeDecodeUri(raw)]) {
    if (has(candidate)) return candidate;
  }
  return null;
}

export interface MediaRewrite {
  html: string;
  /** Package file names referenced (and found). */
  used: string[];
  /** References without a file in the package. */
  missing: string[];
}

/**
 * Replaces local media references with `srcFor(fileName)` and turns
 * `[sound:x.mp3]` into an <audio> element.
 */
export function rewriteMediaRefs(
  html: string,
  has: (name: string) => boolean,
  srcFor: (fileName: string) => string,
): MediaRewrite {
  const used = new Set<string>();
  const missing = new Set<string>();
  const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

  let out = html.replace(SRC_RE, (match, prefix: string, dq?: string, sq?: string, bare?: string) => {
    const raw = dq ?? sq ?? bare ?? '';
    if (!raw || isExternal(raw)) return match;
    const file = findMediaFile(raw, has);
    if (!file) {
      missing.add(raw);
      return match;
    }
    used.add(file);
    return `${prefix}"${escapeAttr(srcFor(file))}"`;
  });

  out = out.replace(SOUND_RE, (_match, raw: string) => {
    const file = findMediaFile(raw.trim(), has);
    if (!file) {
      missing.add(raw.trim());
      return '';
    }
    used.add(file);
    return `<audio controls preload="none" src="${escapeAttr(srcFor(file))}"></audio>`;
  });

  return { html: out, used: [...used], missing: [...missing] };
}

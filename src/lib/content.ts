import DOMPurify from 'dompurify';
import { marked } from 'marked';
import type { ContentFormat } from './database.types';

/**
 * Card media lives in the private Storage bucket "media". Card content refers
 * to it as `media:<folder>/<file>` (path relative to the user's folder); the
 * reference is swapped for a signed URL right before display.
 */
export const MEDIA_SCHEME = 'media:';

// Default DOMPurify URI allow-list plus our media: scheme.
const ALLOWED_URI = /^(?:(?:https?|mailto|tel|media):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

let hooksInstalled = false;
function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.getAttribute('href')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

export function sanitizeHtml(html: string): string {
  installHooks();
  return DOMPurify.sanitize(html, {
    ALLOWED_URI_REGEXP: ALLOWED_URI,
    // Global <style> from imported cards would restyle the whole app.
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'],
    ADD_ATTR: ['target'],
  });
}

export function markdownToHtml(markdown: string): string {
  return marked.parse(markdown, { async: false, gfm: true, breaks: true });
}

/** Content as sanitized HTML, ready for dangerouslySetInnerHTML. */
export function renderContent(content: string, format: ContentFormat): string {
  const html = format === 'markdown' ? markdownToHtml(content) : content;
  return sanitizeHtml(html);
}

/** Entity-decoded text of an HTML snippet (no DOM needed). */
export function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, ' ')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** One-line plain-text preview for lists. */
export function toPlainText(content: string, format: ContentFormat, maxLength = 160): string {
  let text: string;
  if (format === 'markdown') {
    text = content
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links
      .replace(/[#>*_`~|-]+/g, ' ');
    text = decodeEntities(text).replace(/\s+/g, ' ').trim();
  } else {
    text = stripHtml(content.replace(/\[sound:[^\]]*\]/g, ' '));
  }
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

export function hasMediaRefs(html: string): boolean {
  return html.includes(`"${MEDIA_SCHEME}`) || html.includes(`'${MEDIA_SCHEME}`);
}

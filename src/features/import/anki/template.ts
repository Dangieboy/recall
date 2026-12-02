import { stripHtml } from '../../../lib/content';
import type { AnkiCard, AnkiNote, AnkiNotetype } from './collection';

/**
 * Renders Anki card templates to static HTML at import time.
 * Supports fields, {{#section}}/{{^inverted}}, FrontSide, special fields and
 * the common filters (cloze, text, hint, type, furigana/kanji/kana, tts).
 */

type TplNode =
  | { t: 'text'; v: string }
  | { t: 'var'; name: string; filters: string[] }
  | { t: 'section'; name: string; inverted: boolean; children: TplNode[] };

export function parseTemplate(src: string): TplNode[] {
  const root: TplNode[] = [];
  const stack: { name: string; children: TplNode[] }[] = [{ name: '', children: root }];
  const re = /\{\{([\s\S]*?)\}\}/g;
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const top = stack[stack.length - 1]!;
    if (m.index > last) top.children.push({ t: 'text', v: src.slice(last, m.index) });
    last = re.lastIndex;
    const tag = (m[1] ?? '').trim();
    const sigil = tag[0];
    if (sigil === '#' || sigil === '^') {
      const node: TplNode = { t: 'section', name: tag.slice(1).trim(), inverted: sigil === '^', children: [] };
      top.children.push(node);
      stack.push({ name: node.name, children: node.children });
    } else if (sigil === '/') {
      const name = tag.slice(1).trim();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.name === name) {
          stack.length = i;
          break;
        }
      }
    } else if (sigil !== '!') {
      const parts = tag.split(':');
      const name = parts.pop()!.trim();
      top.children.push({ t: 'var', name, filters: parts.map((p) => p.trim()) });
    }
  }
  if (last < src.length) stack[stack.length - 1]!.children.push({ t: 'text', v: src.slice(last) });
  return root;
}

/** Anki's notion of an empty field: only whitespace, <br> and <div>. */
export function isFieldEmpty(html: string): boolean {
  return /^(?:\s|&nbsp;|<\/?(?:br|div)\s*\/?>)*$/i.test(html);
}

// ---------------------------------------------------------------------------
// Cloze
// ---------------------------------------------------------------------------

interface Cloze {
  n: number;
  children: ClozeNode[];
  hint: string | null;
}
type ClozeNode = string | Cloze;

export function parseCloze(text: string): ClozeNode[] {
  const root: ClozeNode[] = [];
  const stack: { cloze: Cloze; inHint: boolean }[] = [];
  let buf = '';
  const open = /\{\{c(\d+)::/y;

  const flush = () => {
    if (!buf) return;
    const top = stack[stack.length - 1];
    if (top?.inHint) top.cloze.hint = (top.cloze.hint ?? '') + buf;
    else (top ? top.cloze.children : root).push(buf);
    buf = '';
  };

  let i = 0;
  while (i < text.length) {
    open.lastIndex = i;
    const m = open.exec(text);
    if (m) {
      flush();
      stack.push({ cloze: { n: Number(m[1]), children: [], hint: null }, inHint: false });
      i = open.lastIndex;
    } else if (stack.length > 0 && text.startsWith('}}', i)) {
      flush();
      const { cloze } = stack.pop()!;
      const parent = stack[stack.length - 1];
      (parent ? parent.cloze.children : root).push(cloze);
      i += 2;
    } else if (stack.length > 0 && !stack[stack.length - 1]!.inHint && text.startsWith('::', i)) {
      flush();
      stack[stack.length - 1]!.inHint = true;
      i += 2;
    } else {
      buf += text[i];
      i += 1;
    }
  }
  flush();
  // Unclosed clozes: keep their text literally.
  while (stack.length > 0) {
    const { cloze } = stack.pop()!;
    const literal = `{{c${cloze.n}::${serializeCloze(cloze.children)}${cloze.hint !== null ? `::${cloze.hint}` : ''}`;
    const parent = stack[stack.length - 1];
    (parent ? parent.cloze.children : root).push(literal);
  }
  return root;
}

function serializeCloze(nodes: ClozeNode[]): string {
  return nodes
    .map((n) =>
      typeof n === 'string' ? n : `{{c${n.n}::${serializeCloze(n.children)}${n.hint !== null ? `::${n.hint}` : ''}}}`,
    )
    .join('');
}

export function clozeNumbers(text: string): Set<number> {
  const out = new Set<number>();
  const walk = (nodes: ClozeNode[]) => {
    for (const n of nodes) {
      if (typeof n === 'string') continue;
      out.add(n.n);
      walk(n.children);
    }
  };
  walk(parseCloze(text));
  return out;
}

export function renderCloze(text: string, ord: number, side: 'front' | 'back'): string {
  const render = (nodes: ClozeNode[]): string =>
    nodes
      .map((n) => {
        if (typeof n === 'string') return n;
        if (n.n !== ord) return render(n.children);
        return side === 'front'
          ? `<span class="cloze">[${n.hint ?? '...'}]</span>`
          : `<span class="cloze">${render(n.children)}</span>`;
      })
      .join('');
  return render(parseCloze(text));
}

// ---------------------------------------------------------------------------
// Template rendering
// ---------------------------------------------------------------------------

interface RenderContext {
  fields: Map<string, string>;
  special: Record<string, string>;
  clozeOrd: number;
  side: 'front' | 'back';
  frontSide: string;
}

function lookup(ctx: RenderContext, name: string): string | undefined {
  if (name === 'FrontSide') return ctx.frontSide;
  if (name in ctx.special) return ctx.special[name];
  const direct = ctx.fields.get(name);
  if (direct !== undefined) return direct;
  const lower = name.toLowerCase();
  for (const [k, v] of ctx.fields) if (k.toLowerCase() === lower) return v;
  return undefined;
}

const RUBY = / ?([^ >]+?)\[(.+?)\]/g;

function applyFilters(value: string, filters: string[], ctx: RenderContext): string {
  let out = value;
  // Filters apply right to left: {{text:cloze:Text}} = text(cloze(Text)).
  for (let i = filters.length - 1; i >= 0; i--) {
    const name = (filters[i]!.split(/\s+/)[0] ?? '').toLowerCase();
    switch (name) {
      case 'cloze':
        out = renderCloze(out, ctx.clozeOrd, ctx.side);
        break;
      case 'cloze-only':
        out = '';
        break;
      case 'text':
        out = stripHtml(out);
        break;
      case 'type':
        // Type-in answers: nothing to type here. On the back show the answer,
        // unless it's a cloze (already visible in the cloze field).
        out = ctx.side === 'back' && !filters.includes('cloze') ? out : '';
        break;
      case 'furigana':
        out = out.replace(RUBY, '<ruby><rb>$1</rb><rt>$2</rt></ruby>');
        break;
      case 'kanji':
        out = out.replace(RUBY, '$1');
        break;
      case 'kana':
        out = out.replace(RUBY, '$2');
        break;
      default:
        // hint, tts, unknown add-on filters: show the content.
        break;
    }
  }
  return out;
}

function renderNodes(nodes: TplNode[], ctx: RenderContext): string {
  let out = '';
  for (const node of nodes) {
    if (node.t === 'text') {
      out += node.v;
    } else if (node.t === 'var') {
      out += applyFilters(lookup(ctx, node.name) ?? '', node.filters, ctx);
    } else {
      const value = lookup(ctx, node.name) ?? '';
      if (isFieldEmpty(value) === node.inverted) out += renderNodes(node.children, ctx);
    }
  }
  return out;
}

const templateCache = new Map<string, TplNode[]>();
function parsed(src: string): TplNode[] {
  let nodes = templateCache.get(src);
  if (!nodes) {
    nodes = parseTemplate(src);
    templateCache.set(src, nodes);
  }
  return nodes;
}

const FRONT_MARKER = '\u0000FRONTSIDE\u0000';

/** Removes the repeated question ({{FrontSide}} + <hr id=answer>) from the back. */
export function stripFrontSide(back: string): string {
  const i = back.indexOf(FRONT_MARKER);
  if (i < 0) return back;
  const before = back.slice(0, i);
  const after = back
    .slice(i + FRONT_MARKER.length)
    .replace(/^(?:\s|<br\s*\/?>)*<hr\b[^>]*\bid\s*=\s*["']?answer["']?[^>]*>/i, '');
  return (before + after).split(FRONT_MARKER).join('');
}

export interface RenderedCard {
  front: string;
  back: string;
}

/** Renders one Anki card. null if the card would be blank (Anki wouldn't show it). */
export function renderAnkiCard(
  notetype: AnkiNotetype,
  note: AnkiNote,
  card: AnkiCard,
  deckPath: string[],
): RenderedCard | null {
  const tpl = notetype.isCloze ? notetype.templates[0] : notetype.templates.find((t) => t.ord === card.ord);
  if (!tpl) return null;

  const fields = new Map(notetype.fields.map((name, i) => [name, note.fields[i] ?? '']));
  if (notetype.isCloze) {
    const numbers = new Set<number>();
    for (const value of fields.values()) for (const n of clozeNumbers(value)) numbers.add(n);
    if (!numbers.has(card.ord + 1)) return null;
  }

  const ctx: RenderContext = {
    fields,
    special: {
      Tags: note.tags.join(' '),
      Deck: deckPath.join('::'),
      Subdeck: deckPath[deckPath.length - 1] ?? '',
      Type: notetype.name,
      Card: tpl.name,
      CardFlag: '',
    },
    clozeOrd: card.ord + 1,
    side: 'front',
    frontSide: '',
  };

  const front = renderNodes(parsed(tpl.qfmt), ctx).trim();
  if (isFieldEmpty(front)) return null;
  const back = stripFrontSide(
    renderNodes(parsed(tpl.afmt), { ...ctx, side: 'back', frontSide: FRONT_MARKER }),
  ).trim();
  return { front, back };
}

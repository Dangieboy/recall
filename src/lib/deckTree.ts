import type { Deck } from './database.types';

export interface DeckNode {
  deck: Deck;
  children: DeckNode[];
  depth: number;
}

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

export function compareDeckNames(a: { name: string }, b: { name: string }): number {
  return collator.compare(a.name, b.name);
}

/** Builds a sorted forest. Decks whose parent is missing become roots. */
export function buildDeckTree(decks: Deck[]): DeckNode[] {
  const ids = new Set(decks.map((d) => d.id));
  const byParent = new Map<string | null, Deck[]>();
  for (const d of decks) {
    const parent = d.parent_id && ids.has(d.parent_id) ? d.parent_id : null;
    const list = byParent.get(parent) ?? [];
    list.push(d);
    byParent.set(parent, list);
  }
  const visited = new Set<string>();
  const build = (parent: string | null, depth: number): DeckNode[] =>
    (byParent.get(parent) ?? [])
      .filter((d) => !visited.has(d.id))
      .sort(compareDeckNames)
      .map((deck) => {
        visited.add(deck.id);
        return { deck, depth, children: build(deck.id, depth + 1) };
      });
  return build(null, 0);
}

/** Pre-order list of all nodes (for selects and indented lists). */
export function flattenTree(nodes: DeckNode[]): DeckNode[] {
  const out: DeckNode[] = [];
  const walk = (list: DeckNode[]) => {
    for (const n of list) {
      out.push(n);
      walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** The deck itself plus all decks below it. */
export function descendantIds(decks: Deck[], rootId: string): string[] {
  const children = new Map<string, string[]>();
  for (const d of decks) {
    if (!d.parent_id) continue;
    const list = children.get(d.parent_id) ?? [];
    list.push(d.id);
    children.set(d.parent_id, list);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}

/** Union of the subtrees of several decks. */
export function expandDeckSelection(decks: Deck[], selected: string[]): string[] {
  const all = new Set<string>();
  for (const id of selected) for (const d of descendantIds(decks, id)) all.add(d);
  return [...all];
}

/** Decks from the root down to `id` (inclusive). */
export function deckPath(decks: Deck[], id: string): Deck[] {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const path: Deck[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return path;
}

export function deckPathLabel(decks: Deck[], id: string): string {
  return deckPath(decks, id)
    .map((d) => d.name)
    .join(' › ');
}

/** True if moving `deckId` below `newParentId` would make it its own ancestor. */
export function wouldCreateCycle(decks: Deck[], deckId: string, newParentId: string | null): boolean {
  if (newParentId === null) return false;
  return descendantIds(decks, deckId).includes(newParentId);
}

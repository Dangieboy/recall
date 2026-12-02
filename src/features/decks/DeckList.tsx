import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExportIcon } from '../../components/layout/icons';
import { StatusBar, statusSegments } from '../../components/StatusBar';
import type { Deck } from '../../lib/database.types';
import type { DeckNode } from '../../lib/deckTree';
import { t } from '../../i18n';
import { useSettings } from '../settings/SettingsContext';
import { emptyCounts, type DeckCounts } from './deckStats';

const COLLAPSED_KEY = 'recall.collapsedDecks';

function readCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** Deck tree with counts, status bar and a study shortcut per deck. */
export function DeckList({
  nodes,
  counts,
  onExport,
}: {
  nodes: DeckNode[];
  counts: Map<string, DeckCounts>;
  /** Shows an export button per deck. */
  onExport?: (deck: Deck, hasSubdecks: boolean) => void;
}) {
  const [collapsed, setCollapsed] = useState(readCollapsed);

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // ignore
      }
      return next;
    });
  }

  return (
    <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
      {nodes.map((n) => (
        <DeckRow key={n.deck.id} node={n} counts={counts} collapsed={collapsed} onToggle={toggle} onExport={onExport} baseDepth={nodes[0]?.depth ?? 0} />
      ))}
    </ul>
  );
}

interface DeckRowProps {
  node: DeckNode;
  counts: Map<string, DeckCounts>;
  collapsed: Set<string>;
  onToggle: (id: string) => void;
  onExport?: (deck: Deck, hasSubdecks: boolean) => void;
  baseDepth: number;
}

function DeckRow({ node, counts, collapsed, onToggle, onExport, baseDepth }: DeckRowProps) {
  const { settings } = useSettings();
  const c = counts.get(node.deck.id) ?? emptyCounts();
  const isCollapsed = collapsed.has(node.deck.id);
  const hasChildren = node.children.length > 0;

  return (
    <>
      <li className="flex items-center gap-2 px-3 py-3 sm:px-4" style={{ paddingLeft: `${0.75 + (node.depth - baseDepth) * 1.25}rem` }}>
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggle(node.deck.id)}
            aria-expanded={!isCollapsed}
            aria-label={node.deck.name}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <span aria-hidden="true" className={`transition-transform ${isCollapsed ? '' : 'rotate-90'}`}>
              ›
            </span>
          </button>
        ) : (
          <span className="w-8 shrink-0" />
        )}
        <Link to={`/decks/${node.deck.id}`} className="min-w-0 flex-1 rounded focus-visible:outline-2 focus-visible:outline-indigo-500">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 font-medium break-words">{node.deck.name}</span>
            <span className="shrink-0 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {t.common.cards(c.total)}
              {c.mastered > 0 && ` · ${t.decks.mastered(c.mastered)}`}
            </span>
          </div>
          <div className="mt-2">
            <StatusBar segments={statusSegments(c, settings.levels)} />
          </div>
        </Link>
        <Link
          to={`/study?deck=${node.deck.id}`}
          className="ml-1 inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950"
        >
          {t.decks.study}
        </Link>
        {onExport && (
          <button
            type="button"
            onClick={() => onExport(node.deck, hasChildren)}
            aria-label={t.deckExport.titleDeck(node.deck.name)}
            title={t.deckExport.titleDeck(node.deck.name)}
            className="-ml-1 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 sm:px-3 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ExportIcon className="h-5 w-5" />
            <span className="hidden sm:inline">{t.deckExport.action}</span>
          </button>
        )}
      </li>
      {hasChildren &&
        !isCollapsed &&
        node.children.map((child) => (
          <DeckRow key={child.deck.id} node={child} counts={counts} collapsed={collapsed} onToggle={onToggle} onExport={onExport} baseDepth={baseDepth} />
        ))}
    </>
  );
}

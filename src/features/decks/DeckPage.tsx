import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { StatusBar, StatusLegend, statusSegments } from '../../components/StatusBar';
import { Alert } from '../../components/ui/Alert';
import { EmptyState, Panel } from '../../components/ui/Field';
import { Menu } from '../../components/ui/Menu';
import { Spinner } from '../../components/ui/Spinner';
import type { Deck } from '../../lib/database.types';
import { buildDeckTree, deckPath, flattenTree } from '../../lib/deckTree';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { ExportDialog } from '../export/ExportDialog';
import { useSettings } from '../settings/SettingsContext';
import { CardBrowser } from './CardBrowser';
import { DeckDialogs, type DeckDialogState } from './DeckDialogs';
import { DeckList } from './DeckList';
import { emptyCounts } from './deckStats';
import { useDeckData } from './useDeckData';

const primaryLink =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-500';
const secondaryLink =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:ring-slate-700 dark:hover:bg-slate-700';

export function DeckPage() {
  const { deckId = '' } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { decks, counts, loaded, error, reload } = useDeckData();
  const [dialog, setDialog] = useState<DeckDialogState>(null);
  const [exportTarget, setExportTarget] = useState<{ deck: Deck; hasSubdecks: boolean } | null>(null);

  const deck = decks.find((d) => d.id === deckId);
  const path = useMemo(() => (deck ? deckPath(decks, deck.id) : []), [decks, deck]);
  const subtree = useMemo(() => {
    const node = flattenTree(buildDeckTree(decks)).find((n) => n.deck.id === deckId);
    return node?.children ?? [];
  }, [decks, deckId]);

  if (!loaded) {
    return error !== null ? (
      <Alert tone="error" detail={errorDetail(error)}>
        {toUserMessage(error)}
      </Alert>
    ) : (
      <div className="flex justify-center py-12 text-indigo-600">
        <Spinner />
      </div>
    );
  }
  if (!deck) {
    return (
      <EmptyState
        title={t.decks.notFound}
        action={
          <Link to="/decks" className={secondaryLink}>
            {t.decks.title}
          </Link>
        }
      />
    );
  }

  const c = counts.get(deck.id) ?? emptyCounts();
  const segments = statusSegments(c, settings.levels);

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-sm text-slate-500 dark:text-slate-400">
        <Link to="/decks" className="hover:underline">
          {t.decks.title}
        </Link>
        {path.slice(0, -1).map((p) => (
          <span key={p.id} className="flex items-center gap-1">
            <span aria-hidden="true">›</span>
            <Link to={`/decks/${p.id}`} className="hover:underline">
              {p.name}
            </Link>
          </span>
        ))}
      </nav>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-bold break-words">{deck.name}</h1>
        <div className="flex items-center gap-2">
          <Link to={`/study?deck=${deck.id}`} className={primaryLink}>
            {t.decks.study}
          </Link>
          <Link to={`/cards/new?deck=${deck.id}`} className={secondaryLink}>
            + {t.cards.newCard}
          </Link>
          <Menu
            label={t.decks.actions}
            items={[
              { label: t.decks.newSubdeck, onSelect: () => setDialog({ kind: 'create', parentId: deck.id }) },
              { label: t.common.rename, onSelect: () => setDialog({ kind: 'rename', deck }) },
              { label: t.common.move, onSelect: () => setDialog({ kind: 'move', deck }) },
              { label: t.deckExport.action, onSelect: () => setExportTarget({ deck, hasSubdecks: subtree.length > 0 }) },
              { label: t.common.delete, danger: true, onSelect: () => setDialog({ kind: 'delete', deck }) },
            ]}
          />
        </div>
      </header>

      <Panel className="mb-6">
        <div className="mb-3 flex items-baseline justify-between gap-3 text-sm">
          <span className="font-medium">{t.common.cards(c.total)}</span>
          <span className="text-slate-500 dark:text-slate-400">{t.decks.mastered(c.mastered)}</span>
        </div>
        <StatusBar segments={segments} size="tall" />
        <div className="mt-3">
          <StatusLegend segments={segments} />
        </div>
      </Panel>

      {subtree.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{t.decks.subdecks}</h2>
          <DeckList nodes={subtree} counts={counts} onExport={(d, hasSubdecks) => setExportTarget({ deck: d, hasSubdecks })} />
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{t.cards.title}</h2>
        <CardBrowser decks={decks} scopeDeckId={deck.id} onChanged={reload} />
      </section>

      <ExportDialog
        open={exportTarget !== null}
        deck={exportTarget?.deck ?? null}
        hasSubdecks={exportTarget?.hasSubdecks ?? false}
        onClose={() => setExportTarget(null)}
      />

      <DeckDialogs
        state={dialog}
        decks={decks}
        counts={counts}
        onClose={() => setDialog(null)}
        onDone={(created) => {
          const wasDelete = dialog?.kind === 'delete';
          setDialog(null);
          if (created) navigate(`/decks/${created.id}`);
          else if (wasDelete) navigate(deck.parent_id ? `/decks/${deck.parent_id}` : '/decks', { replace: true });
          else reload();
        }}
      />
    </>
  );
}

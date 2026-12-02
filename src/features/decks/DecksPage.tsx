import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader';
import { StatusBar, statusSegments } from '../../components/StatusBar';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { Spinner } from '../../components/ui/Spinner';
import type { Deck } from '../../lib/database.types';
import { buildDeckTree } from '../../lib/deckTree';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { ExportDialog } from '../export/ExportDialog';
import { useSettings } from '../settings/SettingsContext';
import { DeckDialogs, type DeckDialogState } from './DeckDialogs';
import { DeckList } from './DeckList';
import { sumCounts } from './deckStats';
import { useDeckData } from './useDeckData';

export function DecksPage() {
  const { settings } = useSettings();
  const navigate = useNavigate();
  const { decks, own, counts, loaded, error, reload } = useDeckData();
  const [dialog, setDialog] = useState<DeckDialogState>(null);
  const [exportTarget, setExportTarget] = useState<{ deck: Deck | null; hasSubdecks: boolean } | null>(null);
  const [query, setQuery] = useState('');
  const tree = useMemo(() => buildDeckTree(decks), [decks]);
  const total = useMemo(() => sumCounts(own.values()), [own]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/cards?q=${encodeURIComponent(q)}` : '/cards');
  }

  return (
    <>
      <PageHeader
        title={t.decks.title}
        actions={
          <div className="flex flex-wrap gap-2">
            {decks.length > 0 && (
              <Button variant="secondary" onClick={() => setExportTarget({ deck: null, hasSubdecks: false })}>
                {t.deckExport.exportAll}
              </Button>
            )}
            <Button onClick={() => setDialog({ kind: 'create', parentId: null })}>
              <span aria-hidden="true">+</span> {t.decks.newDeck}
            </Button>
          </div>
        }
      />

      {error !== null && (
        <div className="mb-4">
          <Alert tone="error" detail={errorDetail(error)}>
            {toUserMessage(error)}{' '}
            <button type="button" className="underline" onClick={reload}>
              {t.common.retry}
            </button>
          </Alert>
        </div>
      )}

      {!loaded && error === null && (
        <div className="flex justify-center py-12 text-indigo-600">
          <Spinner />
        </div>
      )}

      {loaded && decks.length === 0 && (
        <EmptyState
          title={t.decks.emptyTitle}
          text={t.decks.emptyText}
          action={
            <>
              <Button onClick={() => setDialog({ kind: 'create', parentId: null })}>{t.decks.newDeck}</Button>
              <Link
                to="/import"
                className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold ring-1 ring-slate-300 hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800"
              >
                {t.decks.importCta}
              </Link>
            </>
          }
        />
      )}

      {loaded && decks.length > 0 && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleSearch} role="search">
            <Input
              label={t.decks.searchLabel}
              hideLabel
              type="search"
              placeholder={t.decks.searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>

          <Link
            to="/cards"
            className="block rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300 dark:bg-slate-900 dark:ring-slate-800 dark:hover:ring-indigo-800"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{t.decks.allCards}</span>
              <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {t.common.cards(total.total)} · {t.decks.mastered(total.mastered)}
              </span>
            </div>
            <div className="mt-2">
              <StatusBar segments={statusSegments(total, settings.levels)} />
            </div>
          </Link>

          <DeckList nodes={tree} counts={counts} onExport={(deck, hasSubdecks) => setExportTarget({ deck, hasSubdecks })} />
        </div>
      )}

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
          setDialog(null);
          if (created) navigate(`/decks/${created.id}`);
          else reload();
        }}
      />
    </>
  );
}

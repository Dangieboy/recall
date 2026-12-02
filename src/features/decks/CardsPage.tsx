import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader';
import { Alert } from '../../components/ui/Alert';
import { Spinner } from '../../components/ui/Spinner';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { CardBrowser } from './CardBrowser';
import { useDeckData } from './useDeckData';

/** All cards across decks (search target of the decks page). */
export function CardsPage() {
  const { decks, loaded, error } = useDeckData();
  return (
    <>
      <nav className="mb-1 text-sm text-slate-500 dark:text-slate-400">
        <Link to="/decks" className="hover:underline">
          {t.decks.title}
        </Link>
      </nav>
      <PageHeader
        title={t.decks.allCards}
        actions={
          decks.length > 0 && (
            <Link
              to="/cards/new"
              className="inline-flex min-h-11 items-center rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-500"
            >
              + {t.cards.newCard}
            </Link>
          )
        }
      />
      {error !== null && (
        <Alert tone="error" detail={errorDetail(error)}>
          {toUserMessage(error)}
        </Alert>
      )}
      {!loaded && error === null ? (
        <div className="flex justify-center py-12 text-indigo-600">
          <Spinner />
        </div>
      ) : (
        loaded && <CardBrowser decks={decks} />
      )}
    </>
  );
}

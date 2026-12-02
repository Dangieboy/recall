import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader';
import { Alert } from '../../components/ui/Alert';
import { EmptyState } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { useQuery } from '../../lib/useQuery';
import { t } from '../../i18n';
import { listDecks } from '../decks/decksApi';
import { AnkiImport } from './AnkiImport';
import { TextImportForm } from './TextImportForm';

type Tab = 'anki' | 'text';

export function ImportPage() {
  const [tab, setTab] = useState<Tab>('anki');
  const decks = useQuery(listDecks, []);

  const tabClass = (active: boolean) =>
    `flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
      active
        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
    }`;

  return (
    <>
      <PageHeader title={t.import.title} />
      <div role="tablist" className="mb-5 flex max-w-sm gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
        <button type="button" role="tab" aria-selected={tab === 'anki'} className={tabClass(tab === 'anki')} onClick={() => setTab('anki')}>
          {t.import.tabAnki}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'text'} className={tabClass(tab === 'text')} onClick={() => setTab('text')}>
          {t.import.tabText}
        </button>
      </div>

      {decks.error !== null && (
        <Alert tone="error" detail={errorDetail(decks.error)}>
          {toUserMessage(decks.error)}
        </Alert>
      )}
      {!decks.data && decks.error === null && (
        <div className="flex justify-center py-12 text-indigo-600">
          <Spinner />
        </div>
      )}
      {decks.data &&
        (tab === 'anki' ? (
          <AnkiImport decks={decks.data} onImported={decks.reload} />
        ) : decks.data.length === 0 ? (
          <EmptyState title={t.editor.noDecks} action={<Link to="/decks" className="underline">{t.decks.title}</Link>} />
        ) : (
          <TextImportForm decks={decks.data} onImported={decks.reload} />
        ))}
    </>
  );
}

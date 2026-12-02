import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Checkbox, Panel } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import type { Deck } from '../../lib/database.types';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { DeckSelect } from '../decks/DeckSelect';
import type { ImportProgress, ImportResult } from './anki/ankiImport';
import type { PreparedImport } from './anki/prepare';

type State =
  | { step: 'idle' }
  | { step: 'analyzing'; fileName: string }
  | { step: 'ready'; prepared: PreparedImport }
  | { step: 'importing'; prepared: PreparedImport; progress: ImportProgress }
  | { step: 'done'; result: ImportResult }
  | { step: 'failed'; error: unknown; partial: boolean };

function packageErrorMessage(err: unknown): string {
  const reason = (err as { reason?: string } | null)?.reason;
  if (reason === 'notZip' || reason === 'noCollection' || reason === 'badMedia') return t.import.errors[reason];
  return toUserMessage(err);
}

export function AnkiImport({ decks, onImported }: { decks: Deck[]; onImported: () => void }) {
  const { user } = useAuth();
  const [state, setState] = useState<State>({ step: 'idle' });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [parentId, setParentId] = useState<string | null>(null);
  const [includeSuspended, setIncludeSuspended] = useState(false);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function analyze(file: File) {
    setState({ step: 'analyzing', fileName: file.name });
    try {
      const [{ prepareAnkiImport }, { loadSqlJs }] = await Promise.all([import('./anki/prepare'), import('./anki/sqlite')]);
      const prepared = await prepareAnkiImport(file, loadSqlJs);
      setSelected(new Set(prepared.decks.map((d) => d.id)));
      setState({ step: 'ready', prepared });
    } catch (err) {
      setState({ step: 'failed', error: err, partial: false });
    }
  }

  async function run(prepared: PreparedImport) {
    if (!user) return;
    setState({ step: 'importing', prepared, progress: { phase: 'decks', done: 0, total: 1 } });
    try {
      const { runAnkiImport } = await import('./anki/ankiImport');
      const result = await runAnkiImport(
        prepared,
        { selectedDeckIds: selected, parentDeckId: parentId, includeSuspended, updateExisting },
        user.id,
        (progress) => setState({ step: 'importing', prepared, progress }),
      );
      setState({ step: 'done', result });
      onImported();
    } catch (err) {
      setState({ step: 'failed', error: err, partial: true });
      onImported();
    }
  }

  const prepared = state.step === 'ready' || state.step === 'importing' ? state.prepared : null;
  const selectedCount = useMemo(() => {
    if (!prepared) return 0;
    return prepared.decks
      .filter((d) => selected.has(d.id))
      .reduce((sum, d) => sum + d.cardCount - (includeSuspended ? 0 : d.suspendedCount), 0);
  }, [prepared, selected, includeSuspended]);
  const suspendedTotal = prepared?.decks.reduce((s, d) => s + d.suspendedCount, 0) ?? 0;

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void analyze(file);
  }

  const reset = () => {
    setState({ step: 'idle' });
    if (fileInput.current) fileInput.current.value = '';
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-slate-600 dark:text-slate-400">{t.import.ankiIntro}</p>

      {(state.step === 'idle' || state.step === 'failed') && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center ${
            dragging ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950' : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          <input
            ref={fileInput}
            type="file"
            accept=".apkg,.colpkg"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void analyze(f);
            }}
          />
          <Button onClick={() => fileInput.current?.click()}>{t.import.chooseFile}</Button>
          <span className="text-sm text-slate-500 dark:text-slate-400">.apkg / .colpkg · {t.import.dropHint}</span>
        </div>
      )}

      {state.step === 'failed' && (
        <Alert tone="error" detail={errorDetail(state.error)}>
          {packageErrorMessage(state.error)}
          {state.partial && <p className="mt-1">{t.import.failedPartially}</p>}
        </Alert>
      )}

      {state.step === 'analyzing' && (
        <Panel className="flex items-center gap-3">
          <span className="text-indigo-600">
            <Spinner size="sm" />
          </span>
          <span className="text-sm">
            {t.import.analyzing} <span className="text-slate-500">{state.fileName}</span>
          </span>
        </Panel>
      )}

      {prepared && (
        <>
          <Panel>
            <h2 className="font-semibold break-all">{prepared.fileName}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {t.import.summary(prepared.cards.length, prepared.noteCount, prepared.pkg.media.size)}
            </p>
            {prepared.notetypeNames.length > 0 && (
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {t.import.notetypes}: {prepared.notetypeNames.join(', ')}
              </p>
            )}
            {prepared.skippedBlank > 0 && <p className="mt-1 text-sm text-slate-500">{t.import.skippedBlank(prepared.skippedBlank)}</p>}
          </Panel>

          <Panel>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-semibold">{t.import.decks}</h2>
              <div className="flex gap-1 text-sm">
                <button type="button" className="rounded px-2 py-1 text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950" onClick={() => setSelected(new Set(prepared.decks.map((d) => d.id)))}>
                  {t.import.selectAll}
                </button>
                <button type="button" className="rounded px-2 py-1 text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950" onClick={() => setSelected(new Set())}>
                  {t.import.selectNone}
                </button>
              </div>
            </div>
            <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
              {prepared.decks.map((d) => (
                <li key={d.id}>
                  <Checkbox
                    label={d.path.join(' › ') || '—'}
                    description={t.common.cards(d.cardCount)}
                    checked={selected.has(d.id)}
                    disabled={state.step === 'importing'}
                    onChange={(e) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(d.id);
                        else next.delete(d.id);
                        return next;
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </Panel>

          <Panel className="flex flex-col gap-4">
            <DeckSelect label={t.import.target} decks={decks} value={parentId} onChange={setParentId} rootLabel={t.import.targetRoot} />
            {suspendedTotal > 0 && (
              <Checkbox
                label={t.import.includeSuspended(suspendedTotal)}
                checked={includeSuspended}
                onChange={(e) => setIncludeSuspended(e.target.checked)}
              />
            )}
            <Checkbox
              label={t.import.updateExisting}
              description={t.import.updateExistingHint}
              checked={updateExisting}
              onChange={(e) => setUpdateExisting(e.target.checked)}
            />
          </Panel>

          {state.step === 'importing' ? (
            <Panel>
              <p className="mb-2 text-sm font-medium" aria-live="polite">
                {t.import.phases[state.progress.phase]}
                {state.progress.total > 1 && ` – ${t.common.number(state.progress.done)} / ${t.common.number(state.progress.total)}`}
              </p>
              <div
                className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={state.progress.total}
                aria-valuenow={state.progress.done}
              >
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{ width: `${state.progress.total ? (state.progress.done / state.progress.total) * 100 : 0}%` }}
                />
              </div>
            </Panel>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void run(prepared)} disabled={selectedCount === 0}>
                {t.import.start(selectedCount)}
              </Button>
              <Button variant="secondary" onClick={reset}>
                {t.common.cancel}
              </Button>
            </div>
          )}
        </>
      )}

      {state.step === 'done' && (
        <Alert tone="success">
          <p className="font-semibold">{t.import.done}</p>
          <ul className="mt-1 list-disc pl-5">
            <li>{t.import.resultCreated(state.result.created)}</li>
            {state.result.updated > 0 && <li>{t.import.resultUpdated(state.result.updated)}</li>}
            {state.result.skippedExisting > 0 && <li>{t.import.resultSkipped(state.result.skippedExisting)}</li>}
            {state.result.decksCreated > 0 && <li>{t.import.resultDecks(state.result.decksCreated)}</li>}
            {state.result.mediaUploaded > 0 && <li>{t.import.resultMedia(state.result.mediaUploaded)}</li>}
            {state.result.mediaFailed > 0 && <li>{t.import.resultMediaFailed(state.result.mediaFailed)}</li>}
            {state.result.mediaMissing > 0 && <li>{t.import.resultMediaMissing(state.result.mediaMissing)}</li>}
          </ul>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link to={state.result.firstDeckId ? `/decks/${state.result.firstDeckId}` : '/decks'} className="font-semibold underline">
              {t.import.toDecks}
            </Link>
            <button type="button" className="underline" onClick={reset}>
              {t.import.another}
            </button>
          </div>
        </Alert>
      )}
    </div>
  );
}

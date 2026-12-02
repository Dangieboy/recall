import { useEffect, useState } from 'react';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Checkbox } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import type { Deck } from '../../lib/database.types';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import type { ExportFormat, ExportProgress, ExportResult } from './deckExport';

const FORMAT_KEY = 'recall.exportFormat';

type State =
  | { step: 'idle' }
  | { step: 'running'; progress: ExportProgress }
  | { step: 'done'; result: ExportResult }
  | { step: 'failed'; error: unknown };

function progressText(p: ExportProgress): string {
  if (p.phase === 'cards') return t.deckExport.phases.cards(p.done);
  if (p.phase === 'media') return t.deckExport.phases.media(p.done, p.total);
  return t.deckExport.phases.package;
}

/** Export one deck (optionally with subdecks) or, with `deck` null, all decks. */
export function ExportDialog({ open, deck, hasSubdecks, onClose }: { open: boolean; deck: Deck | null; hasSubdecks: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const [format, setFormat] = useState<ExportFormat>(() => (localStorage.getItem(FORMAT_KEY) === 'csv' ? 'csv' : 'apkg'));
  const [includeSubdecks, setIncludeSubdecks] = useState(true);
  const [state, setState] = useState<State>({ step: 'idle' });
  const running = state.step === 'running';

  useEffect(() => {
    if (open) setState({ step: 'idle' });
  }, [open]);

  async function start() {
    if (!user) return;
    try {
      localStorage.setItem(FORMAT_KEY, format);
    } catch {
      // ignore
    }
    setState({ step: 'running', progress: { phase: 'cards', done: 0, total: 0 } });
    try {
      const { runDeckExport } = await import('./deckExport');
      const result = await runDeckExport(
        { rootDeckId: deck?.id ?? null, includeSubdecks: hasSubdecks && includeSubdecks, format, userId: user.id },
        (progress) => setState({ step: 'running', progress }),
      );
      setState({ step: 'done', result });
    } catch (error) {
      setState({ step: 'failed', error });
    }
  }

  const formats: { value: ExportFormat; label: string; hint: string }[] = [
    { value: 'apkg', label: t.deckExport.apkg, hint: t.deckExport.apkgHint },
    { value: 'csv', label: t.deckExport.csv, hint: t.deckExport.csvHint },
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={deck ? t.deckExport.titleDeck(deck.name) : t.deckExport.titleAll}
      footer={
        state.step === 'done' ? (
          <Button onClick={onClose}>{t.common.close}</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={running}>
              {t.common.cancel}
            </Button>
            <Button onClick={() => void start()} loading={running}>
              {t.deckExport.start}
            </Button>
          </>
        )
      }
    >
      {state.step === 'done' ? (
        <div className="flex flex-col gap-3">
          {state.result.fileName ? (
            <Alert tone="success">
              {t.deckExport.done(state.result.cards, state.result.fileName)}
              {state.result.media > 0 && <> {t.deckExport.media(state.result.media)}</>}
            </Alert>
          ) : (
            <Alert tone="info">{t.deckExport.empty}</Alert>
          )}
          {state.result.mediaMissing > 0 && <Alert tone="error">{t.deckExport.mediaMissing(state.result.mediaMissing)}</Alert>}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <fieldset disabled={running} className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-300">{t.deckExport.format}</legend>
            {formats.map((f) => (
              <label
                key={f.value}
                className={`flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ${
                  format === f.value
                    ? 'bg-indigo-50 ring-indigo-400 dark:bg-indigo-950 dark:ring-indigo-700'
                    : 'ring-slate-200 hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800'
                }`}
              >
                <input
                  type="radio"
                  name="export-format"
                  value={f.value}
                  checked={format === f.value}
                  onChange={() => setFormat(f.value)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-600"
                />
                <span className="text-sm">
                  <span className="font-medium">{f.label}</span>
                  <span className="mt-0.5 block text-slate-500 dark:text-slate-400">{f.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {deck && hasSubdecks && (
            <Checkbox
              label={t.deckExport.includeSubdecks}
              checked={includeSubdecks}
              disabled={running}
              onChange={(e) => setIncludeSubdecks(e.target.checked)}
            />
          )}

          {state.step === 'running' && (
            <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
              <Spinner size="sm" /> {progressText(state.progress)}
            </p>
          )}
          {state.step === 'failed' && (
            <Alert tone="error" detail={errorDetail(state.error)}>
              {toUserMessage(state.error)}
            </Alert>
          )}
        </div>
      )}
    </Dialog>
  );
}

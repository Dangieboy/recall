import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Checkbox, Panel, Select, Textarea } from '../../components/ui/Field';
import type { ContentFormat, Deck } from '../../lib/database.types';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { insertCards } from '../decks/cardsApi';
import { DeckSelect } from '../decks/DeckSelect';
import { detectDelimiter, parseDelimited, rowsToCards, type Delimiter } from './textImport';

const DELIMITERS: { value: Delimiter; label: string }[] = [
  { value: '\t', label: t.import.delimiters.tab },
  { value: ';', label: t.import.delimiters.semicolon },
  { value: ',', label: t.import.delimiters.comma },
];

export function TextImportForm({ decks, onImported }: { decks: Deck[]; onImported: () => void }) {
  const [text, setText] = useState('');
  const [delimiter, setDelimiter] = useState<Delimiter>('\t');
  const [hasHeader, setHasHeader] = useState(false);
  const [frontCol, setFrontCol] = useState(0);
  const [backCol, setBackCol] = useState(1);
  const [tagsCol, setTagsCol] = useState<number | null>(null);
  const [deckId, setDeckId] = useState<string | null>(decks[0]?.id ?? null);
  const [format, setFormat] = useState<ContentFormat>('markdown');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<{ count: number; deckId: string } | null>(null);

  const rows = useMemo(() => parseDelimited(text, delimiter), [text, delimiter]);
  const columnCount = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
  const cards = useMemo(
    () => (deckId ? rowsToCards(rows, { deckId, format, hasHeader, frontCol, backCol, tagsCol }) : []),
    [rows, deckId, format, hasHeader, frontCol, backCol, tagsCol],
  );

  function setInput(value: string) {
    setText(value);
    setDone(null);
    if (value.trim()) setDelimiter(detectDelimiter(value));
  }

  async function run() {
    setBusy(true);
    setError(null);
    setProgress(0);
    try {
      const count = await insertCards(cards, setProgress);
      setDone({ count, deckId: deckId! });
      setText('');
      onImported();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const sample = (i: number) => (rows[0]?.[i] ?? '').slice(0, 20);
  const columnOptions = Array.from({ length: Math.max(columnCount, 2) }, (_, i) => (
    <option key={i} value={i}>
      {t.import.column(i, sample(i))}
    </option>
  ));

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-slate-600 dark:text-slate-400">{t.import.textIntro}</p>
      <Panel className="flex flex-col gap-4">
        <Textarea label={t.import.textInput} value={text} rows={8} onChange={(e) => setInput(e.target.value)} />
        <label className="text-sm">
          <span className="mb-1 block text-slate-600 dark:text-slate-400">{t.import.textFile}</span>
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/plain,text/csv"
            className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold dark:file:bg-slate-800 dark:file:text-slate-100"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setInput(await f.text());
            }}
          />
        </label>
      </Panel>

      {rows.length > 0 && (
        <Panel className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label={t.import.delimiter} value={delimiter} onChange={(e) => setDelimiter(e.target.value as Delimiter)}>
              {DELIMITERS.map((d) => (
                <option key={d.label} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
            <Select label={t.editor.format} value={format} onChange={(e) => setFormat(e.target.value as ContentFormat)}>
              <option value="markdown">{t.editor.markdown}</option>
              <option value="html">{t.editor.html}</option>
            </Select>
            <Select label={t.import.frontCol} value={frontCol} onChange={(e) => setFrontCol(Number(e.target.value))}>
              {columnOptions}
            </Select>
            <Select label={t.import.backCol} value={backCol} onChange={(e) => setBackCol(Number(e.target.value))}>
              {columnOptions}
            </Select>
            <Select
              label={t.import.tagsCol}
              value={tagsCol ?? ''}
              onChange={(e) => setTagsCol(e.target.value === '' ? null : Number(e.target.value))}
            >
              <option value="">{t.import.noColumn}</option>
              {columnOptions}
            </Select>
            <DeckSelect label={t.import.deck} decks={decks} value={deckId} onChange={setDeckId} required />
          </div>
          <Checkbox label={t.import.hasHeader} checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />

          <div>
            <h3 className="mb-2 text-sm font-semibold">{t.import.preview}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-1 pr-3 font-medium">{t.editor.front}</th>
                    <th className="py-1 pr-3 font-medium">{t.editor.back}</th>
                    <th className="py-1 font-medium">{t.editor.tags}</th>
                  </tr>
                </thead>
                <tbody>
                  {cards.slice(0, 5).map((c, i) => (
                    <tr key={i} className="border-t border-slate-100 align-top dark:border-slate-800">
                      <td className="max-w-48 truncate py-1 pr-3">{c.front}</td>
                      <td className="max-w-48 truncate py-1 pr-3">{c.back}</td>
                      <td className="py-1 text-slate-500">{c.tags?.join(' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {cards.length > 5 && <p className="mt-1 text-sm text-slate-500">{t.import.previewMore(cards.length - 5)}</p>}
            </div>
          </div>

          {error !== null && (
            <Alert tone="error" detail={errorDetail(error)}>
              {toUserMessage(error)}
            </Alert>
          )}
          <div className="flex items-center gap-3">
            <Button onClick={run} loading={busy} disabled={cards.length === 0 || !deckId}>
              {t.import.start(cards.length)}
            </Button>
            {busy && (
              <span className="text-sm text-slate-500 tabular-nums">
                {t.common.number(progress)} / {t.common.number(cards.length)}
              </span>
            )}
          </div>
        </Panel>
      )}

      {done && (
        <Alert tone="success">
          {t.import.textDone(done.count)}{' '}
          <Link to={`/decks/${done.deckId}`} className="font-semibold underline">
            {t.import.toDecks}
          </Link>
        </Alert>
      )}
    </div>
  );
}

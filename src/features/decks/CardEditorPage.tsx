import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CardContent } from '../../components/CardContent';
import { LevelBadge } from '../../components/StatusBar';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { EmptyState, Panel, Select, Textarea } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { Spinner } from '../../components/ui/Spinner';
import { LEVEL_COLOR_HEX, NEW_COLOR_HEX } from '../../components/ui/levelColors';
import type { Card, ContentFormat } from '../../lib/database.types';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { uploadMedia } from '../../lib/media';
import { mediaRef, mimeTypeFor, storageKeyFor } from '../../lib/mediaKeys';
import { isMastered, resolveLevel } from '../../lib/settings';
import { parseTags } from '../../lib/tags';
import { useQuery } from '../../lib/useQuery';
import { t } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { useSettings } from '../settings/SettingsContext';
import { createCard, deleteCards, fetchCardReviews, getCard, resetCardStatus, updateCard } from './cardsApi';
import { DeckSelect } from './DeckSelect';
import { imageFileName, imageFilesFrom, imageSnippet, insertAt, replaceMarker, uploadMarker } from './imagePaste';
import { listDecks } from './decksApi';

type Side = 'front' | 'back';

interface Draft {
  deckId: string | null;
  front: string;
  back: string;
  format: ContentFormat;
  tags: string;
  note: string;
}

const LAST_DECK_KEY = 'recall.lastDeck';

export function CardEditorPage() {
  const { cardId } = useParams();
  const isNew = !cardId;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings } = useSettings();

  const decksQuery = useQuery(listDecks, []);
  const cardQuery = useQuery(() => (cardId ? getCard(cardId) : Promise.resolve(null)), [cardId]);
  const historyQuery = useQuery(() => (cardId ? fetchCardReviews(cardId) : Promise.resolve([])), [cardId]);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<Record<Side, boolean>>({ front: false, back: false });
  const [saving, setSaving] = useState(false);
  const [uploads, setUploads] = useState(0);
  const uploading = uploads > 0;
  const [dropTarget, setDropTarget] = useState<Side | null>(null);
  const [uploadHint, setUploadHint] = useState<string | null>(null);
  // "Wait for the upload" is obsolete once everything is uploaded.
  useEffect(() => {
    if (uploads === 0) setUploadHint((h) => (h === t.editor.waitForUpload ? null : h));
  }, [uploads]);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'reset' | null>(null);
  const lastSide = useRef<Side>('front');
  const refs = { front: useRef<HTMLTextAreaElement>(null), back: useRef<HTMLTextAreaElement>(null) };
  const fileInput = useRef<HTMLInputElement>(null);

  // Initialise the draft once the card (or the deck list for new cards) is there.
  useEffect(() => {
    if (draft) return;
    if (isNew && decksQuery.data) {
      const ids = new Set(decksQuery.data.map((d) => d.id));
      const wanted = params.get('deck') ?? localStorage.getItem(LAST_DECK_KEY);
      setDraft({
        deckId: wanted && ids.has(wanted) ? wanted : (decksQuery.data[0]?.id ?? null),
        front: '',
        back: '',
        format: 'markdown',
        tags: '',
        note: '',
      });
    } else if (cardQuery.data) {
      const c = cardQuery.data;
      setDraft({ deckId: c.deck_id, front: c.front, back: c.back, format: c.content_format, tags: c.tags.join(' '), note: c.note ?? '' });
    }
  }, [draft, isNew, decksQuery.data, cardQuery.data, params]);

  const loadError = decksQuery.error ?? cardQuery.error;
  if (loadError) {
    return cardId && (loadError as { code?: string }).code === 'PGRST116' ? (
      <EmptyState title={t.editor.notFound} action={<Link to="/decks" className="underline">{t.decks.title}</Link>} />
    ) : (
      <Alert tone="error" detail={errorDetail(loadError)}>
        {toUserMessage(loadError)}
      </Alert>
    );
  }
  if (!draft || !decksQuery.data) {
    return (
      <div className="flex justify-center py-12 text-indigo-600">
        <Spinner />
      </div>
    );
  }
  const decks = decksQuery.data;
  if (decks.length === 0) {
    return <EmptyState title={t.editor.noDecks} action={<Link to="/decks" className="underline">{t.decks.title}</Link>} />;
  }

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  async function save(andNew: boolean) {
    if (!draft?.deckId) return;
    if (uploading) {
      setUploadHint(t.editor.waitForUpload);
      return;
    }
    if (!draft.front.trim() && !draft.back.trim()) {
      setError(new Error(t.editor.emptyContent));
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    const fields = {
      deck_id: draft.deckId,
      front: draft.front,
      back: draft.back,
      content_format: draft.format,
      tags: parseTags(draft.tags),
      note: draft.note.trim() || null,
    };
    try {
      localStorage.setItem(LAST_DECK_KEY, draft.deckId);
      if (isNew) {
        const created = await createCard(fields);
        if (andNew) {
          setDraft({ ...draft, front: '', back: '', note: '' });
          setPreview({ front: false, back: false });
          setNotice(t.editor.created);
          refs.front.current?.focus();
        } else {
          navigate(`/decks/${created.deck_id}`);
        }
      } else {
        const updated = await updateCard(cardId!, fields);
        cardQuery.setData(() => updated);
        setNotice(t.common.saved);
      }
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void save(isNew);
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void save(isNew);
    }
  }

  /**
   * Uploads images (pasted screenshots, dropped or picked files) and puts
   * them into `side` at the given selection. A placeholder appears at once,
   * so typing can go on while the upload runs.
   */
  async function insertImages(files: File[], side: Side, selStart?: number, selEnd?: number) {
    if (!user || !draft || files.length === 0) return;
    const deckId = draft.deckId;
    if (!deckId) {
      setUploadHint(t.editor.chooseDeckFirst);
      return;
    }
    setUploadHint(null);
    setError(null);
    const format = draft.format;
    const el = refs[side].current;
    const value = draft[side];
    const start = selStart ?? el?.selectionStart ?? value.length;
    const end = selEnd ?? el?.selectionEnd ?? start;
    const now = new Date();
    const items = files.map((file, i) => {
      const name = imageFileName(file, new Date(now.getTime() + i * 1000));
      return { file, name, marker: uploadMarker(crypto.randomUUID().slice(0, 8), t.editor.uploadingImage) };
    });
    const inserted = insertAt(value, start, end, items.map((it) => it.marker).join('\n'));
    set({ [side]: inserted.value });
    setPreview((p) => ({ ...p, [side]: false }));
    requestAnimationFrame(() => {
      const area = refs[side].current;
      area?.focus();
      area?.setSelectionRange(inserted.caret, inserted.caret);
    });

    setUploads((n) => n + items.length);
    await Promise.all(
      items.map(async (it) => {
        let replacement = '';
        try {
          const key = `${crypto.randomUUID().slice(0, 8)}-${storageKeyFor(it.name)}`;
          await uploadMedia(user.id, deckId, key, it.file, it.file.type || mimeTypeFor(it.name));
          const alt = /^screenshot-/.test(it.name) ? 'Screenshot' : it.name.replace(/\.[^.]+$/, '');
          replacement = imageSnippet(format, mediaRef(deckId, key), alt);
        } catch (err) {
          setError(err);
        } finally {
          setDraft((d) => (d ? { ...d, [side]: replaceMarker(d[side], it.marker, replacement) } : d));
          setUploads((n) => n - 1);
        }
      }),
    );
  }

  function handleImage(file: File) {
    void insertImages([file], lastSide.current).finally(() => {
      if (fileInput.current) fileInput.current.value = '';
    });
  }

  const card: Card | null = cardQuery.data ?? null;
  const level = card ? resolveLevel(settings.levels, card.status_level, card.status_score) : null;

  const sideEditor = (side: Side) => (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{side === 'front' ? t.editor.front : t.editor.back}</span>
        <div className="flex gap-1 text-xs" role="group">
          {[false, true].map((p) => (
            <button
              key={String(p)}
              type="button"
              aria-pressed={preview[side] === p}
              onClick={() => setPreview((prev) => ({ ...prev, [side]: p }))}
              className={`rounded px-2 py-1 ${preview[side] === p ? 'bg-slate-200 font-semibold dark:bg-slate-700' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              {p ? t.editor.preview : t.editor.write}
            </button>
          ))}
        </div>
      </div>
      {preview[side] ? (
        <div className="min-h-32 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <CardContent content={draft[side]} format={draft.format} />
        </div>
      ) : (
        <Textarea
          ref={refs[side]}
          label={side === 'front' ? t.editor.front : t.editor.back}
          className={`min-h-32 ${dropTarget === side ? 'ring-2 ring-indigo-400' : ''}`}
          labelHidden
          value={draft[side]}
          onFocus={() => (lastSide.current = side)}
          onChange={(e) => set({ [side]: e.target.value })}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            const files = imageFilesFrom(e.clipboardData, 'paste');
            if (files.length === 0) return; // plain text paste
            e.preventDefault();
            void insertImages(files, side, e.currentTarget.selectionStart, e.currentTarget.selectionEnd);
          }}
          onDragOver={(e) => {
            if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) {
              e.preventDefault();
              setDropTarget(side);
            }
          }}
          onDragLeave={() => setDropTarget(null)}
          onDrop={(e) => {
            setDropTarget(null);
            const files = imageFilesFrom(e.dataTransfer, 'drop');
            if (files.length === 0) return;
            e.preventDefault();
            void insertImages(files, side, e.currentTarget.selectionStart, e.currentTarget.selectionEnd);
          }}
          rows={side === 'front' ? 4 : 6}
          autoFocus={side === 'front' && isNew}
        />
      )}
    </div>
  );

  return (
    <>
      <nav className="mb-1 text-sm text-slate-500 dark:text-slate-400">
        <Link to={draft.deckId ? `/decks/${draft.deckId}` : '/decks'} className="hover:underline">
          ‹ {decks.find((d) => d.id === draft.deckId)?.name ?? t.decks.title}
        </Link>
      </nav>
      <h1 className="mb-5 text-2xl font-bold">{isNew ? t.editor.newTitle : t.editor.editTitle}</h1>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <DeckSelect label={t.editor.deck} decks={decks} value={draft.deckId} onChange={(id) => set({ deckId: id })} required />
          <Select
            label={t.editor.format}
            hint={draft.format === 'markdown' ? t.editor.markdownHint : undefined}
            value={draft.format}
            onChange={(e) => set({ format: e.target.value as ContentFormat })}
          >
            <option value="markdown">{t.editor.markdown}</option>
            <option value="html">{t.editor.html}</option>
          </Select>
        </div>

        {sideEditor('front')}
        {sideEditor('back')}

        <div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImage(f);
            }}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button variant="secondary" onClick={() => fileInput.current?.click()} loading={uploading}>
              {uploading ? t.editor.uploading : t.editor.insertImage}
            </Button>
            <span className="text-sm text-slate-500 dark:text-slate-400">{t.editor.pasteHint}</span>
          </div>
          {uploadHint && (
            <div className="mt-2">
              <Alert tone="error">{uploadHint}</Alert>
            </div>
          )}
        </div>

        <Input label={t.editor.tags} value={draft.tags} placeholder={t.editor.tagsHint} onChange={(e) => set({ tags: e.target.value })} />
        <Textarea
          label={t.editor.note}
          hint={t.editor.noteHint}
          value={draft.note}
          onChange={(e) => set({ note: e.target.value })}
          onKeyDown={handleKeyDown}
          rows={2}
          className="font-sans"
        />

        {error !== null && (
          <Alert tone="error" detail={errorDetail(error)}>
            {error instanceof Error && error.message === t.editor.emptyContent ? error.message : toUserMessage(error)}
          </Alert>
        )}
        {notice && <Alert tone="success">{notice}</Alert>}

        <div className="flex flex-wrap gap-2">
          {isNew ? (
            <>
              <Button type="submit" loading={saving} disabled={uploading}>
                {t.common.save}
              </Button>
              <Button variant="secondary" onClick={() => void save(true)} disabled={saving || uploading}>
                {t.editor.saveAndNew}
              </Button>
            </>
          ) : (
            <Button type="submit" loading={saving} disabled={uploading}>
              {t.common.save}
            </Button>
          )}
        </div>
      </form>

      {card && (
        <div className="mt-8 flex flex-col gap-4">
          <Panel>
            <h2 className="mb-3 font-semibold">{t.editor.status}</h2>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <LevelBadge level={level} mastered={isMastered(card, settings.masteredStreak)} />
              {card.top_streak > 0 && <span className="text-slate-500 dark:text-slate-400">{t.editor.streak(card.top_streak)}</span>}
            </div>
            <h3 className="mt-5 mb-2 text-sm font-semibold">{t.editor.history}</h3>
            {(historyQuery.data ?? []).length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t.editor.historyEmpty}</p>
            ) : (
              <ol className="flex flex-col gap-1 text-sm">
                {(historyQuery.data ?? []).map((r) => {
                  const l = resolveLevel(settings.levels, r.level_id, r.score);
                  return (
                    <li key={r.id} className="flex items-center gap-2">
                      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: l ? LEVEL_COLOR_HEX[l.color] : NEW_COLOR_HEX }} />
                      <span className="w-40 shrink-0 text-slate-500 tabular-nums dark:text-slate-400">
                        {new Date(r.reviewed_at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                      <span>{l?.label ?? r.level_id}</span>
                      {r.duration_ms !== null && <span className="text-slate-500">· {t.common.duration(r.duration_ms)}</span>}
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setConfirm('reset')} disabled={card.status_level === null}>
              {t.editor.resetStatus}
            </Button>
            <Button variant="danger" onClick={() => setConfirm('delete')}>
              {t.common.delete}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm === 'delete'}
        title={t.editor.deleteTitle}
        message={t.editor.deleteText}
        confirmLabel={t.common.delete}
        danger
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          await deleteCards([cardId!]);
          navigate(`/decks/${draft.deckId}`, { replace: true });
        }}
      />
      <ConfirmDialog
        open={confirm === 'reset'}
        title={t.editor.resetStatus}
        message={t.editor.resetText}
        confirmLabel={t.editor.resetStatus}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          await resetCardStatus([cardId!]);
          cardQuery.reload();
        }}
      />
    </>
  );
}

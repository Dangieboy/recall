import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LevelBadge } from '../../components/StatusBar';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Checkbox, EmptyState, Select } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { Spinner } from '../../components/ui/Spinner';
import { toPlainText } from '../../lib/content';
import type { Deck } from '../../lib/database.types';
import { deckPathLabel, descendantIds } from '../../lib/deckTree';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { isMastered, resolveLevel } from '../../lib/settings';
import { useQuery } from '../../lib/useQuery';
import { t } from '../../i18n';
import { useSettings } from '../settings/SettingsContext';
import { deleteCards, fetchTags, listCards, moveCards, resetCardStatus, type StatusFilter } from './cardsApi';
import { DeckSelect } from './DeckSelect';

const PAGE = 50;

function parseStatus(value: string | null): StatusFilter {
  if (value === 'new' || value === 'mastered' || value === 'notMastered') return { kind: value };
  if (value?.startsWith('level:')) return { kind: 'level', levelId: value.slice(6) };
  return { kind: 'all' };
}

interface CardBrowserProps {
  decks: Deck[];
  /** Restrict to this deck (and optionally its subdecks). */
  scopeDeckId?: string;
  /** Called after cards were moved/deleted/reset, so counts can refresh. */
  onChanged?: () => void;
}

export function CardBrowser({ decks, scopeDeckId, onChanged }: CardBrowserProps) {
  const { settings } = useSettings();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const statusParam = params.get('status') ?? 'all';
  const tag = params.get('tag') ?? '';
  const includeSub = params.get('sub') !== '0';
  const [searchInput, setSearchInput] = useState(q);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<'move' | 'delete' | 'reset' | null>(null);
  const [moveTarget, setMoveTarget] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => setSearchInput(q), [q]);

  const deckIds = useMemo(() => {
    if (!scopeDeckId) return undefined;
    return includeSub ? descendantIds(decks, scopeDeckId) : [scopeDeckId];
  }, [decks, scopeDeckId, includeSub]);

  const filter = useMemo(
    () => ({ deckIds, search: q, status: parseStatus(statusParam), tag: tag || undefined }),
    [deckIds, q, statusParam, tag],
  );

  const list = useQuery(() => listCards(filter, settings.masteredStreak, 0, PAGE), [filter, settings.masteredStreak]);
  const tags = useQuery(fetchTags, []);
  const cards = list.data?.cards ?? [];
  const total = list.data?.total ?? 0;
  const showDeck = !scopeDeckId || includeSub;

  useEffect(() => setSelected(new Set()), [filter]);

  function update(key: string, value: string | null) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    update('q', searchInput.trim());
  }

  async function loadMore() {
    setLoadingMore(true);
    try {
      const more = await listCards(filter, settings.masteredStreak, cards.length, PAGE);
      list.setData((prev) => (prev ? { cards: [...prev.cards, ...more.cards], total: more.total } : more));
    } catch (err) {
      setActionError(err);
    } finally {
      setLoadingMore(false);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function afterBulk() {
    setSelected(new Set());
    setAction(null);
    list.reload();
    onChanged?.();
  }

  async function handleMove() {
    if (!moveTarget) return;
    setMoving(true);
    setActionError(null);
    try {
      await moveCards([...selected], moveTarget);
      afterBulk();
    } catch (err) {
      setActionError(err);
    } finally {
      setMoving(false);
    }
  }

  const allVisibleSelected = cards.length > 0 && cards.every((c) => selected.has(c.id));

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={handleSearch} role="search" className="flex gap-2">
        <div className="flex-1">
          <Input
            label={t.cards.search}
            hideLabel
            type="search"
            placeholder={t.cards.searchPlaceholder}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <Button type="submit" variant="secondary">
          {t.cards.search}
        </Button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select label={t.cards.status} value={statusParam} onChange={(e) => update('status', e.target.value === 'all' ? null : e.target.value)}>
          <option value="all">{t.cards.statusAll}</option>
          <option value="new">{t.common.newStatus}</option>
          {settings.levels.map((l) => (
            <option key={l.id} value={`level:${l.id}`}>
              {l.label}
            </option>
          ))}
          <option value="mastered">{t.cards.statusMastered}</option>
          <option value="notMastered">{t.cards.statusNotMastered}</option>
        </Select>
        <Select label={t.cards.tag} value={tag} onChange={(e) => update('tag', e.target.value)}>
          <option value="">{t.cards.tagAll}</option>
          {(tags.data ?? []).map((tg) => (
            <option key={tg.tag} value={tg.tag}>
              {tg.tag} ({t.common.number(Number(tg.card_count))})
            </option>
          ))}
        </Select>
      </div>

      {scopeDeckId && descendantIds(decks, scopeDeckId).length > 1 && (
        <Checkbox label={t.cards.includeSubdecks} checked={includeSub} onChange={(e) => update('sub', e.target.checked ? null : '0')} />
      )}

      {(list.error !== null || actionError !== null) && (
        <Alert tone="error" detail={errorDetail(list.error ?? actionError)}>
          {toUserMessage(list.error ?? actionError)}
        </Alert>
      )}

      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50 p-2 ring-1 ring-indigo-200 dark:bg-indigo-950 dark:ring-indigo-900">
          <span className="px-2 text-sm font-medium">{t.cards.selected(selected.size)}</span>
          <Button variant="secondary" onClick={() => { setMoveTarget(null); setActionError(null); setAction('move'); }}>
            {t.common.move}
          </Button>
          <Button variant="secondary" onClick={() => setAction('reset')}>
            {t.cards.resetStatus}
          </Button>
          <Button variant="danger" onClick={() => setAction('delete')}>
            {t.common.delete}
          </Button>
          <Button variant="ghost" onClick={() => setSelected(new Set())}>
            {t.cards.clearSelection}
          </Button>
        </div>
      )}

      {list.loading && !list.data ? (
        <div className="flex justify-center py-10 text-indigo-600">
          <Spinner />
        </div>
      ) : cards.length === 0 ? (
        <EmptyState title={q || statusParam !== 'all' || tag ? t.cards.noResults : t.cards.emptyDeck} />
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 text-sm text-slate-500 dark:text-slate-400">
            <Checkbox
              label={t.cards.selectAll}
              checked={allVisibleSelected}
              onChange={(e) => setSelected(e.target.checked ? new Set(cards.map((c) => c.id)) : new Set())}
            />
            <span className="tabular-nums">{t.cards.count(cards.length, total)}</span>
          </div>
          <ul className={`divide-y divide-slate-200 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800 ${list.loading ? 'opacity-60' : ''}`}>
            {cards.map((c) => {
              const level = resolveLevel(settings.levels, c.status_level, c.status_score);
              const front = toPlainText(c.front, c.content_format) || t.cards.emptyFront;
              const back = toPlainText(c.back, c.content_format, 120);
              return (
                <li key={c.id} className="flex items-start gap-3 px-3 py-3 sm:px-4">
                  <input
                    type="checkbox"
                    aria-label={t.cards.selectCard}
                    checked={selected.has(c.id)}
                    onChange={() => toggle(c.id)}
                    className="mt-1 h-5 w-5 shrink-0 accent-indigo-600"
                  />
                  <Link to={`/cards/${c.id}`} className="min-w-0 flex-1">
                    <p className="truncate font-medium">{front}</p>
                    {back && <p className="truncate text-sm text-slate-500 dark:text-slate-400">{back}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <LevelBadge level={level} mastered={isMastered(c, settings.masteredStreak)} />
                      {c.review_count > 0 && <span>{t.cards.reviewCount(c.review_count)}</span>}
                      {showDeck && <span className="truncate">{deckPathLabel(decks, c.deck_id)}</span>}
                      {c.tags.slice(0, 4).map((tg) => (
                        <span key={tg} className="rounded bg-slate-100 px-1.5 dark:bg-slate-800">
                          #{tg}
                        </span>
                      ))}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
          {cards.length < total && (
            <div className="flex justify-center">
              <Button variant="secondary" onClick={loadMore} loading={loadingMore}>
                {t.common.loadMore}
              </Button>
            </div>
          )}
        </>
      )}

      <Dialog
        open={action === 'move'}
        onClose={() => setAction(null)}
        title={t.cards.moveTitle}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)} disabled={moving}>
              {t.common.cancel}
            </Button>
            <Button onClick={handleMove} loading={moving} disabled={!moveTarget}>
              {t.common.move}
            </Button>
          </>
        }
      >
        <DeckSelect label={t.cards.moveTarget} decks={decks} value={moveTarget} onChange={setMoveTarget} required />
        {actionError !== null && action === 'move' && (
          <div className="mt-3">
            <Alert tone="error">{toUserMessage(actionError)}</Alert>
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={action === 'delete'}
        title={t.cards.deleteTitle}
        message={t.cards.deleteText(selected.size)}
        confirmLabel={t.common.delete}
        danger
        onClose={() => setAction(null)}
        onConfirm={async () => {
          await deleteCards([...selected]);
          afterBulk();
        }}
      />
      <ConfirmDialog
        open={action === 'reset'}
        title={t.cards.resetTitle}
        message={t.cards.resetText(selected.size)}
        confirmLabel={t.cards.resetStatus}
        onClose={() => setAction(null)}
        onConfirm={async () => {
          await resetCardStatus([...selected]);
          afterBulk();
        }}
      />
    </div>
  );
}

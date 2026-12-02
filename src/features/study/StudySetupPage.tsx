import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Checkbox, EmptyState, Panel, Select } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { Spinner } from '../../components/ui/Spinner';
import { LEVEL_COLOR_HEX, NEW_COLOR_HEX } from '../../components/ui/levelColors';
import type { Deck } from '../../lib/database.types';
import { buildDeckTree, deckPath, flattenTree } from '../../lib/deckTree';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { STUDY_ORDERS, type Settings, type StudyOrder } from '../../lib/settings';
import { useQuery } from '../../lib/useQuery';
import { t } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { listDecks } from '../decks/decksApi';
import { useSettings } from '../settings/SettingsContext';
import { parseTimeLimit, TIME_LIMIT_MAX_MIN, type StudyFilter } from './session';
import { countStudyCards, finishActiveSession, loadActiveSession, startStudySession } from './studyApi';

const FILTER_KEY = 'recall.studyFilter';
const LIMITS = [10, 20, 30, 50, 100, 200];

function initialFilter(settings: Settings, deckParam: string | null): StudyFilter {
  const defaults: StudyFilter = {
    deckIds: [],
    includeNew: true,
    levelIds: settings.levels.map((l) => l.id),
    excludeMastered: false,
    tags: [],
    order: settings.study.order,
    limit: settings.study.limit,
    repeatFailed: settings.study.repeatFailed,
    timeLimitMin: null,
  };
  let stored: Partial<StudyFilter> = {};
  try {
    stored = JSON.parse(localStorage.getItem(FILTER_KEY) ?? '{}') as Partial<StudyFilter>;
  } catch {
    // ignore
  }
  const levelIds = new Set(settings.levels.map((l) => l.id));
  const merged: StudyFilter = {
    ...defaults,
    ...stored,
    cardIds: undefined,
    // The tag filter is no longer offered; never apply a stale stored one.
    tags: [],
    timeLimitMin: typeof stored.timeLimitMin === 'number' ? parseTimeLimit(String(stored.timeLimitMin)) : null,
    levelIds: (stored.levelIds ?? defaults.levelIds).filter((id) => levelIds.has(id)),
    order: STUDY_ORDERS.includes(stored.order as StudyOrder) ? (stored.order as StudyOrder) : defaults.order,
  };
  if (deckParam) merged.deckIds = [deckParam];
  return merged;
}

/** Chip-style toggle button. */
function Chip({ pressed, onClick, color, children }: { pressed: boolean; onClick: () => void; color?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-sm font-medium ring-1 transition-colors ${
        pressed
          ? 'bg-indigo-50 text-indigo-800 ring-indigo-400 dark:bg-indigo-950 dark:text-indigo-200 dark:ring-indigo-700'
          : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-700'
      }`}
    >
      {color && <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />}
      {children}
    </button>
  );
}

function DeckPicker({ decks, selected, onChange }: { decks: Deck[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const nodes = useMemo(() => flattenTree(buildDeckTree(decks)), [decks]);
  const selectedSet = new Set(selected);
  return (
    <div className="max-h-72 overflow-y-auto rounded-lg ring-1 ring-slate-200 dark:ring-slate-800">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-slate-200 px-3 dark:border-slate-800">
        <input type="checkbox" className="h-5 w-5 accent-indigo-600" checked={selected.length === 0} onChange={() => onChange([])} />
        <span className="text-sm font-medium">{t.study.allDecks}</span>
      </label>
      {nodes.map((n) => {
        // A selected ancestor already includes this deck.
        const viaAncestor = deckPath(decks, n.deck.id)
          .slice(0, -1)
          .some((a) => selectedSet.has(a.id));
        return (
          <label
            key={n.deck.id}
            className="flex min-h-10 cursor-pointer items-center gap-3 px-3"
            style={{ paddingLeft: `${0.75 + n.depth * 1.25}rem` }}
          >
            <input
              type="checkbox"
              className="h-5 w-5 accent-indigo-600"
              checked={viaAncestor || selectedSet.has(n.deck.id)}
              disabled={viaAncestor}
              onChange={(e) =>
                onChange(e.target.checked ? [...selected, n.deck.id] : selected.filter((id) => id !== n.deck.id))
              }
            />
            <span className="truncate text-sm">{n.deck.name}</span>
          </label>
        );
      })}
    </div>
  );
}

export function StudySetupPage() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const decksQuery = useQuery(listDecks, [], { refetchOnResume: true });
  const [filter, setFilter] = useState<StudyFilter>(() => initialFilter(settings, params.get('deck')));
  const [timeLimitText, setTimeLimitText] = useState(() => (filter.timeLimitMin ? String(filter.timeLimitMin) : ''));
  const [count, setCount] = useState<number | null>(null);
  const [countError, setCountError] = useState<unknown>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<unknown>(null);
  const [active, setActive] = useState(() => (user ? loadActiveSession(user.id) : null));
  const decks = decksQuery.data;

  const set = (patch: Partial<StudyFilter>) => setFilter((f) => ({ ...f, ...patch }));

  // Drop selections of decks that no longer exist.
  useEffect(() => {
    if (!decks) return;
    const ids = new Set(decks.map((d) => d.id));
    setFilter((f) => (f.deckIds.every((id) => ids.has(id)) ? f : { ...f, deckIds: f.deckIds.filter((id) => ids.has(id)) }));
  }, [decks]);

  useEffect(() => {
    if (!decks) return;
    let active = true;
    setCount(null);
    setCountError(null);
    const timer = window.setTimeout(() => {
      countStudyCards(filter, decks, settings.masteredStreak).then(
        (n) => active && setCount(n),
        (err: unknown) => active && setCountError(err),
      );
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filter, decks, settings.masteredStreak]);

  async function start() {
    if (!user || !decks) return;
    setStarting(true);
    setStartError(null);
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify({ ...filter, deckIds: params.get('deck') ? [] : filter.deckIds }));
      const session = await startStudySession(user.id, filter, decks, settings.masteredStreak);
      if (session) navigate('/study/session');
      else setCount(0);
    } catch (err) {
      setStartError(err);
    } finally {
      setStarting(false);
    }
  }

  function discardActive() {
    if (!active) return;
    finishActiveSession(active);
    setActive(null);
  }

  const levelChips = settings.levels;
  const allStatuses = filter.includeNew && levelChips.every((l) => filter.levelIds.includes(l.id));

  return (
    <>
      <PageHeader title={t.study.title} />

      {active && (
        <div className="mb-5">
          <Panel className="ring-indigo-300 dark:ring-indigo-800">
            <h2 className="font-semibold">{t.study.resumeTitle}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {t.study.resumeText(active.entries.length, active.queue.length)}
            </p>
            <div className="mt-3 flex gap-2">
              <Button onClick={() => navigate('/study/session')}>{t.study.resume}</Button>
              <Button variant="secondary" onClick={discardActive}>
                {t.study.discard}
              </Button>
            </div>
          </Panel>
        </div>
      )}

      {decksQuery.error !== null && (
        <Alert tone="error" detail={errorDetail(decksQuery.error)}>
          {toUserMessage(decksQuery.error)}
        </Alert>
      )}
      {!decks && decksQuery.error === null && (
        <div className="flex justify-center py-12 text-indigo-600">
          <Spinner />
        </div>
      )}
      {decks && decks.length === 0 && (
        <EmptyState
          title={t.decks.emptyTitle}
          text={t.decks.emptyText}
          action={<Link to="/decks" className="underline">{t.decks.title}</Link>}
        />
      )}

      {decks && decks.length > 0 && (
        <div className="flex flex-col gap-5">
          <Panel>
            <h2 className="mb-1 font-semibold">{t.study.decks}</h2>
            <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">{t.study.decksHint}</p>
            <DeckPicker decks={decks} selected={filter.deckIds} onChange={(deckIds) => set({ deckIds })} />
          </Panel>

          <Panel>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-semibold">{t.study.statuses}</h2>
              <button
                type="button"
                className="inline-flex min-h-10 items-center rounded-lg px-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950"
                onClick={() =>
                  set(allStatuses ? { includeNew: false, levelIds: [] } : { includeNew: true, levelIds: levelChips.map((l) => l.id) })
                }
              >
                {allStatuses ? t.study.selectNone : t.study.selectAll}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Chip pressed={filter.includeNew} color={NEW_COLOR_HEX} onClick={() => set({ includeNew: !filter.includeNew })}>
                {t.common.newStatus}
              </Chip>
              {levelChips.map((l) => {
                const on = filter.levelIds.includes(l.id);
                return (
                  <Chip
                    key={l.id}
                    pressed={on}
                    color={LEVEL_COLOR_HEX[l.color]}
                    onClick={() => set({ levelIds: on ? filter.levelIds.filter((id) => id !== l.id) : [...filter.levelIds, l.id] })}
                  >
                    {l.label}
                  </Chip>
                );
              })}
            </div>
            <div className="mt-4">
              <Checkbox
                label={t.study.excludeMastered}
                description={t.study.excludeMasteredHint(settings.masteredStreak)}
                checked={filter.excludeMastered}
                onChange={(e) => set({ excludeMastered: e.target.checked })}
              />
            </div>
          </Panel>

          <Panel>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label={t.study.order} value={filter.order} onChange={(e) => set({ order: e.target.value as StudyOrder })}>
                {STUDY_ORDERS.map((o) => (
                  <option key={o} value={o}>
                    {t.study.orders[o]}
                  </option>
                ))}
              </Select>
              <Select
                label={t.study.limit}
                value={filter.limit === null ? 'all' : String(filter.limit)}
                onChange={(e) => set({ limit: e.target.value === 'all' ? null : Number(e.target.value) })}
              >
                {[...new Set([...LIMITS, ...(filter.limit ? [filter.limit] : [])])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                <option value="all">{t.study.limitAll}</option>
              </Select>
              <div className="sm:col-span-2">
                <Input
                  label={t.study.timeLimit}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={TIME_LIMIT_MAX_MIN}
                  step={1}
                  placeholder={t.study.timeLimitPlaceholder}
                  value={timeLimitText}
                  onChange={(e) => {
                    setTimeLimitText(e.target.value);
                    set({ timeLimitMin: parseTimeLimit(e.target.value) });
                  }}
                  onBlur={() => setTimeLimitText(filter.timeLimitMin ? String(filter.timeLimitMin) : '')}
                  aria-describedby="time-limit-hint"
                  className="sm:max-w-48"
                />
                <p id="time-limit-hint" className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {t.study.timeLimitHint}
                </p>
              </div>
            </div>
            <div className="mt-4">
              <Checkbox
                label={t.study.repeatFailed}
                description={t.study.repeatFailedHint}
                checked={filter.repeatFailed}
                onChange={(e) => set({ repeatFailed: e.target.checked })}
              />
            </div>
          </Panel>

          {(countError !== null || startError !== null) && (
            <Alert tone="error" detail={errorDetail(startError ?? countError)}>
              {toUserMessage(startError ?? countError)}
            </Alert>
          )}

          <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/95 p-3 shadow-lg ring-1 ring-slate-200 backdrop-blur md:bottom-4 dark:bg-slate-900/95 dark:ring-slate-800">
            <span className="px-1 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
              {count === null ? t.study.counting : count === 0 ? t.study.noCards : t.study.matching(count)}
            </span>
            <Button onClick={start} loading={starting} disabled={!count}>
              {t.study.start(count ? Math.min(count, filter.limit ?? count) : 0)}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

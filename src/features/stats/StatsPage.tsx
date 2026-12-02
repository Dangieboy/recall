import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/layout/PageHeader';
import { StatusBar, StatusLegend, statusSegments } from '../../components/StatusBar';
import { Alert } from '../../components/ui/Alert';
import { EmptyState, Panel } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import { buildDeckTree } from '../../lib/deckTree';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { useQuery } from '../../lib/useQuery';
import { t } from '../../i18n';
import { emptyCounts, sumCounts } from '../decks/deckStats';
import { useDeckData } from '../decks/useDeckData';
import { useSettings } from '../settings/SettingsContext';
import { ActivityChart } from './ActivityChart';
import { isoDay, lastDays, shiftDay, studyStreak, sumSince } from './stats';
import { fetchDailyStats, fetchRecentSessions, userTimeZone } from './statsApi';

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
      <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{sub}</p>}
    </div>
  );
}

export function StatsPage() {
  const { settings } = useSettings();
  const deckData = useDeckData();
  const daily = useQuery(() => fetchDailyStats(366), [], { refetchOnResume: true });
  const sessions = useQuery(() => fetchRecentSessions(15), [], { refetchOnResume: true });

  const today = isoDay(new Date(), userTimeZone());
  const rows = useMemo(() => daily.data ?? [], [daily.data]);
  const points = useMemo(() => lastDays(rows, today, 30), [rows, today]);
  const total = useMemo(() => sumCounts(deckData.own.values()), [deckData.own]);
  const roots = useMemo(() => buildDeckTree(deckData.decks), [deckData.decks]);

  const error = deckData.error ?? daily.error ?? sessions.error;
  if (error) {
    return (
      <>
        <PageHeader title={t.stats.title} />
        <Alert tone="error" detail={errorDetail(error)}>
          {toUserMessage(error)}
        </Alert>
      </>
    );
  }
  if (!deckData.loaded || !daily.data || !sessions.data) {
    return (
      <>
        <PageHeader title={t.stats.title} />
        <div className="flex justify-center py-12 text-indigo-600">
          <Spinner />
        </div>
      </>
    );
  }

  if (total.total === 0 && rows.length === 0) {
    return (
      <>
        <PageHeader title={t.stats.title} />
        <EmptyState title={t.stats.empty} action={<Link to="/decks" className="underline">{t.decks.title}</Link>} />
      </>
    );
  }

  const weekStart = shiftDay(today, -6);
  const monthStart = shiftDay(today, -29);
  const streak = studyStreak(rows, today);
  const segments = statusSegments(total, settings.levels);
  const masteredPct = total.total > 0 ? Math.round((total.mastered / total.total) * 100) : 0;
  const hasActivity = points.some((p) => p.reviews > 0);

  return (
    <>
      <PageHeader title={t.stats.title} />
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Tile label={t.stats.totalCards} value={t.common.number(total.total)} sub={`${t.common.number(total.newCount)} ${t.stats.newCards.toLowerCase()}`} />
          <Tile label={t.stats.mastered} value={t.common.number(total.mastered)} sub={`${masteredPct} %`} />
          <Tile label={t.stats.today} value={t.common.number(sumSince(rows, today, 'review_count'))} />
          <Tile label={t.stats.streak} value={t.stats.days(streak)} />
          <Tile label={t.stats.time7} value={t.common.duration(sumSince(rows, weekStart, 'duration_ms'))} />
          <Tile
            label={t.stats.trend}
            value={`+${t.common.number(sumSince(rows, monthStart, 'improved'))} / −${t.common.number(sumSince(rows, monthStart, 'worsened'))}`}
            sub={`${t.study.improved} / ${t.study.worsened}`}
          />
        </div>

        <Panel>
          <h2 className="mb-3 font-semibold">{t.stats.distribution}</h2>
          <StatusBar segments={segments} size="tall" />
          <div className="mt-3">
            <StatusLegend segments={segments} />
          </div>
        </Panel>

        <Panel>
          <h2 className="mb-1 font-semibold">{t.stats.activity}</h2>
          {hasActivity ? <ActivityChart points={points} /> : <p className="text-sm text-slate-500 dark:text-slate-400">{t.stats.noActivity}</p>}
        </Panel>

        {roots.length > 0 && (
          <Panel>
            <h2 className="mb-3 font-semibold">{t.stats.byDeck}</h2>
            <ul className="flex flex-col gap-4">
              {roots.map((n) => {
                const c = deckData.counts.get(n.deck.id) ?? emptyCounts();
                return (
                  <li key={n.deck.id}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                      <Link to={`/decks/${n.deck.id}`} className="truncate font-medium hover:underline">
                        {n.deck.name}
                      </Link>
                      <span className="shrink-0 text-slate-500 tabular-nums dark:text-slate-400">
                        {t.common.cards(c.total)} · {t.decks.mastered(c.mastered)}
                      </span>
                    </div>
                    <StatusBar segments={statusSegments(c, settings.levels)} />
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}

        <Panel>
          <h2 className="mb-3 font-semibold">{t.stats.sessions}</h2>
          {sessions.data.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.stats.noSessions}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
              {sessions.data.map((s) => (
                <li key={s.id}>
                  <Link to={`/study/sessions/${s.id}`} className="flex items-baseline justify-between gap-3 py-2.5 hover:underline">
                    <span>{new Date(s.started_at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <span className="text-sm text-slate-500 tabular-nums dark:text-slate-400">
                      {s.ended_at ? t.common.cards(s.card_count) : t.stats.notEnded}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

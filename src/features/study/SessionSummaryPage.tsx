import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { StatusBar, StatusLegend, statusSegments } from '../../components/StatusBar';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { EmptyState, Panel } from '../../components/ui/Field';
import { Spinner } from '../../components/ui/Spinner';
import { toPlainText } from '../../lib/content';
import type { Review } from '../../lib/database.types';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { useQuery } from '../../lib/useQuery';
import { t } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { fetchCardsByIds } from '../decks/cardsApi';
import { emptyCounts } from '../decks/deckStats';
import { useSettings } from '../settings/SettingsContext';
import { entryToReview, summarize, type ReviewLike } from './session';
import type { SummaryLocationState } from './StudySessionPage';
import { fetchSession, fetchSessionReviews, startStudySession } from './studyApi';
import { useSyncStatus } from './sync';

function reviewToLike(r: Review): ReviewLike {
  return {
    cardId: r.card_id,
    levelId: r.level_id,
    score: r.score,
    prevLevelId: r.prev_level_id,
    prevScore: r.prev_score,
    durationMs: r.duration_ms,
    reviewedAt: r.reviewed_at,
  };
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
      <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{sub}</p>}
    </div>
  );
}

export function SessionSummaryPage() {
  const { sessionId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings } = useSettings();
  const sync = useSyncStatus();
  const local = (location.state as SummaryLocationState | null)?.entries;
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<unknown>(null);

  const remote = useQuery(async () => {
    if (local) return null;
    const [session, reviews] = await Promise.all([fetchSession(sessionId), fetchSessionReviews(sessionId)]);
    return { session, reviews };
  }, [sessionId, local]);

  const reviews = useMemo<ReviewLike[] | null>(() => {
    if (local) return local.map(entryToReview);
    return remote.data ? remote.data.reviews.map(reviewToLike) : null;
  }, [local, remote.data]);

  const summary = useMemo(() => (reviews ? summarize(reviews, settings.levels) : null), [reviews, settings.levels]);
  const weakIds = summary?.weakCardIds ?? [];
  const weakCards = useQuery(() => (weakIds.length ? fetchCardsByIds(weakIds.slice(0, 50)) : Promise.resolve([])), [weakIds.join(',')]);

  if (remote.error !== null) {
    return (
      <Alert tone="error" detail={errorDetail(remote.error)}>
        {toUserMessage(remote.error)}
      </Alert>
    );
  }
  if (!summary) {
    return (
      <div className="flex justify-center py-12 text-indigo-600">
        <Spinner />
      </div>
    );
  }
  if (!local && !remote.data?.session) {
    return <EmptyState title={t.study.sessionNotFound} action={<Link to="/study" className="underline">{t.study.title}</Link>} />;
  }

  const counts = emptyCounts();
  for (const [id, n] of summary.finalLevels) counts.byLevel[id] = n;
  counts.total = summary.cards;
  const segments = statusSegments(counts, settings.levels).filter((s) => s.key !== 'new');
  const startedAt = remote.data?.session?.started_at;

  async function repeatWeak() {
    if (!user) return;
    setStarting(true);
    setStartError(null);
    try {
      const session = await startStudySession(
        user.id,
        {
          deckIds: [],
          includeNew: true,
          levelIds: settings.levels.map((l) => l.id),
          excludeMastered: false,
          tags: [],
          order: 'random',
          limit: null,
          repeatFailed: settings.study.repeatFailed,
          cardIds: weakIds,
        },
        [],
        settings.masteredStreak,
      );
      if (session) navigate('/study/session');
    } catch (err) {
      setStartError(err);
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-bold">{t.study.summaryTitle}</h1>
        {startedAt && (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {new Date(startedAt).toLocaleString('de-DE', { dateStyle: 'full', timeStyle: 'short' })}
          </p>
        )}
      </header>

      {local && sync.pending > 0 && <Alert tone="info">{t.study.pendingSync}</Alert>}

      {summary.ratings === 0 ? (
        <EmptyState title={t.study.empty} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label={t.study.cards} value={t.common.number(summary.cards)} sub={`${t.common.number(summary.ratings)} ${t.study.ratings}`} />
            <Stat
              label={t.study.time}
              value={t.common.duration(summary.durationMs)}
              sub={summary.cards > 0 ? t.study.perCard(summary.durationMs / summary.cards) : undefined}
            />
            <Stat label={t.study.improved} value={t.common.number(summary.improved)} sub={`${t.common.number(summary.firstTime)} ${t.study.firstTime}`} />
            <Stat label={t.study.worsened} value={t.common.number(summary.worsened)} />
            <Stat label={t.study.unchanged} value={t.common.number(summary.unchanged)} />
          </div>

          <Panel>
            <h2 className="mb-3 font-semibold">{t.study.afterSession}</h2>
            <StatusBar segments={segments} size="tall" />
            <div className="mt-3">
              <StatusLegend segments={segments} />
            </div>
          </Panel>

          <Panel>
            <h2 className="mb-3 font-semibold">{t.study.weakCards}</h2>
            {weakIds.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">{t.study.allTop}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
                {(weakCards.data ?? []).map((c) => (
                  <li key={c.id} className="py-2">
                    <Link to={`/cards/${c.id}`} className="block hover:underline">
                      {toPlainText(c.front, c.content_format) || t.cards.emptyFront}
                    </Link>
                    {c.note && <p className="text-sm text-amber-800 dark:text-amber-300">{c.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}

      {startError !== null && (
        <Alert tone="error" detail={errorDetail(startError)}>
          {toUserMessage(startError)}
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {weakIds.length > 0 && (
          <Button onClick={repeatWeak} loading={starting}>
            {t.study.repeatWeak(weakIds.length)}
          </Button>
        )}
        <Link
          to="/study"
          className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold ring-1 ring-slate-300 hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800"
        >
          {t.study.newSession}
        </Link>
        <Link to="/stats" className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950">
          {t.study.toStats}
        </Link>
      </div>
    </div>
  );
}

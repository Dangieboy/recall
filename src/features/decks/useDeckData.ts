import { useMemo } from 'react';
import { useQuery } from '../../lib/useQuery';
import { useSettings } from '../settings/SettingsContext';
import { aggregateCounts, rollUpCounts } from './deckStats';
import { fetchStatusCounts, listDecks } from './decksApi';

/** All decks plus card counts (own and including subdecks). */
export function useDeckData() {
  const { settings } = useSettings();
  const query = useQuery(async () => {
    const [decks, rows] = await Promise.all([listDecks(), fetchStatusCounts(settings.masteredStreak)]);
    return { decks, own: aggregateCounts(rows, settings.levels) };
  }, [settings.masteredStreak, settings.levels], { refetchOnResume: true });

  const decks = useMemo(() => query.data?.decks ?? [], [query.data]);
  const own = useMemo(() => query.data?.own ?? new Map(), [query.data]);
  const counts = useMemo(() => rollUpCounts(decks, own), [decks, own]);
  return { decks, own, counts, loading: query.loading, error: query.error, reload: query.reload, loaded: query.data !== undefined };
}

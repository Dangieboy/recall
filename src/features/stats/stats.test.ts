import { describe, expect, it } from 'vitest';
import type { DailyStatsRow } from '../../lib/database.types';
import { isoDay, lastDays, niceScale, studyStreak, sumSince } from './stats';

const row = (day: string, n: number): DailyStatsRow => ({
  day,
  review_count: n,
  card_count: n,
  duration_ms: n * 1000,
  improved: 0,
  worsened: 0,
  first_time: 0,
});

describe('stats helpers', () => {
  it('formats days in a time zone', () => {
    expect(isoDay(new Date('2026-03-01T23:30:00Z'), 'Europe/Berlin')).toBe('2026-03-02');
    expect(isoDay(new Date('2026-03-01T23:30:00Z'), 'UTC')).toBe('2026-03-01');
  });

  it('zero-fills the last days across month ends', () => {
    expect(lastDays([row('2026-03-01', 5)], '2026-03-02', 3)).toEqual([
      { day: '2026-02-28', reviews: 0, durationMs: 0 },
      { day: '2026-03-01', reviews: 5, durationMs: 5000 },
      { day: '2026-03-02', reviews: 0, durationMs: 0 },
    ]);
  });

  it('counts the study streak', () => {
    const rows = [row('2026-01-01', 1), row('2026-01-03', 2), row('2026-01-04', 1)];
    expect(studyStreak(rows, '2026-01-04')).toBe(2);
    expect(studyStreak(rows, '2026-01-05')).toBe(2); // today not studied yet
    expect(studyStreak(rows, '2026-01-06')).toBe(0);
    expect(sumSince(rows, '2026-01-03', 'review_count')).toBe(3);
  });

  it('picks clean axis ticks', () => {
    expect(niceScale(0)).toEqual({ max: 4, step: 1 });
    expect(niceScale(37)).toEqual({ max: 40, step: 10 });
    expect(niceScale(130)).toEqual({ max: 150, step: 50 });
  });
});

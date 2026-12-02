import type { DailyStatsRow } from '../../lib/database.types';

/** YYYY-MM-DD of a date in the given time zone. */
export function isoDay(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export interface DayPoint {
  day: string;
  reviews: number;
  durationMs: number;
}

/** The last `days` days up to and including `today`, zero-filled. */
export function lastDays(rows: DailyStatsRow[], today: string, days: number): DayPoint[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: DayPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = shiftDay(today, -i);
    const r = byDay.get(day);
    out.push({ day, reviews: Number(r?.review_count ?? 0), durationMs: Number(r?.duration_ms ?? 0) });
  }
  return out;
}

/** Consecutive study days ending today (or yesterday, if nothing was studied today yet). */
export function studyStreak(rows: DailyStatsRow[], today: string): number {
  const active = new Set(rows.filter((r) => Number(r.review_count) > 0).map((r) => r.day));
  let day = active.has(today) ? today : shiftDay(today, -1);
  let streak = 0;
  while (active.has(day)) {
    streak += 1;
    day = shiftDay(day, -1);
  }
  return streak;
}

export function sumSince(rows: DailyStatsRow[], fromDay: string, key: keyof Omit<DailyStatsRow, 'day'>): number {
  return rows.filter((r) => r.day >= fromDay).reduce((s, r) => s + Number(r[key]), 0);
}

export { shiftDay };

/** Round axis maximum and tick step for a column chart (≤ 4 gridlines). */
export function niceScale(max: number): { max: number; step: number } {
  if (max <= 0) return { max: 4, step: 1 };
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  return { max: Math.ceil(max / step) * step, step: Math.max(1, step) };
}

import type { DeckCounts } from '../features/decks/deckStats';
import type { RatingLevel } from '../lib/settings';
import { t } from '../i18n';
import { inkOn, LEVEL_COLOR_HEX, NEW_COLOR_HEX } from './ui/levelColors';

export interface Segment {
  key: string;
  label: string;
  count: number;
  color: string;
}

/** New first, then levels from lowest to highest – the bar reads "worse → better". */
export function statusSegments(counts: DeckCounts, levels: RatingLevel[]): Segment[] {
  return [
    { key: 'new', label: t.common.newStatus, count: counts.newCount, color: NEW_COLOR_HEX },
    ...levels.map((l) => ({
      key: l.id,
      label: l.label,
      count: counts.byLevel[l.id] ?? 0,
      color: LEVEL_COLOR_HEX[l.color],
    })),
  ];
}

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

function describe(segments: Segment[], total: number): string {
  return segments
    .filter((s) => s.count > 0)
    .map((s) => `${s.label}: ${t.common.number(s.count)} (${pct(s.count, total)} %)`)
    .join(', ');
}

/**
 * Segmented bar – one whole split into parts. Thin (8px, no text) for lists,
 * tall (28px, share printed inside where it fits) for the stats page.
 * Parts are separated by a 2px surface gap; zero parts draw nothing.
 */
export function StatusBar({ segments, size = 'thin' }: { segments: Segment[]; size?: 'thin' | 'tall' }) {
  const total = segments.reduce((sum, s) => sum + s.count, 0);
  const label = `${t.decks.statusBar}: ${describe(segments, total)}`;
  if (total === 0) {
    return <div className={`${size === 'tall' ? 'h-7 rounded' : 'h-2 rounded-full'} bg-slate-100 dark:bg-slate-800`} />;
  }
  return (
    <div role="img" aria-label={label} title={size === 'thin' ? label : undefined} className="flex w-full gap-[2px]">
      {segments
        .filter((s) => s.count > 0)
        .map((s) => {
          const share = pct(s.count, total);
          return (
            <div
              key={s.key}
              title={`${s.label}: ${t.common.number(s.count)} (${share} %)`}
              className={
                size === 'tall'
                  ? 'flex h-7 min-w-[3px] items-center rounded px-1.5 text-xs font-semibold'
                  : 'h-2 min-w-[3px] rounded-full'
              }
              style={{ flexGrow: s.count, flexBasis: 0, backgroundColor: s.color, color: inkOn(s.color) }}
            >
              {/* Only print the share where it comfortably fits. */}
              {size === 'tall' && share >= 15 && <span className="whitespace-nowrap">{share} %</span>}
            </div>
          );
        })}
    </div>
  );
}

/** Legend in block order; counts are printed here, not in the blocks. */
export function StatusLegend({ segments }: { segments: Segment[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
      {segments.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
          <span>{s.label}</span>
          <span className="tabular-nums text-slate-900 dark:text-slate-100">{t.common.number(s.count)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Small colored dot + label for a card's status. */
export function LevelBadge({ level, mastered }: { level: RatingLevel | null; mastered?: boolean }) {
  const color = level ? LEVEL_COLOR_HEX[level.color] : NEW_COLOR_HEX;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      {level ? level.label : t.common.newStatus}
      {mastered && <span className="text-emerald-700 dark:text-emerald-400">· {t.cards.masteredBadge}</span>}
    </span>
  );
}

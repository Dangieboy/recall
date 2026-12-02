import { useState, type CSSProperties } from 'react';
import { t } from '../../i18n';
import { niceScale, type DayPoint } from './stats';

const BAR_COLOR = '#4f46e5';
const fmtDay = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('de-DE', { timeZone: 'UTC', ...opts });

/**
 * Single-series column chart (reviews per day). No legend – the title names
 * the series. Columns ≤ 24px, 4px rounded tops, square at the baseline,
 * hover/focus tooltip per column, and a table view as the accessible fallback.
 */
export function ActivityChart({ points }: { points: DayPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const max = Math.max(0, ...points.map((p) => p.reviews));
  const scale = niceScale(max);
  const ticks = Array.from({ length: Math.round(scale.max / scale.step) + 1 }, (_, i) => i * scale.step);
  const activePoint = active !== null ? points[active] : undefined;
  // Keep the tooltip inside the chart: anchor it left/right near the edges.
  const tooltipPos = (i: number): CSSProperties => {
    const pct = ((i + 0.5) / points.length) * 100;
    if (pct < 30) return { left: `calc(${pct}% - 12px)` };
    if (pct > 70) return { right: `calc(${100 - pct}% - 12px)` };
    return { left: `${pct}%`, translate: '-50% -100%' };
  };

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" onClick={() => setAsTable((v) => !v)} className="text-sm text-indigo-700 hover:underline dark:text-indigo-300" aria-pressed={asTable}>
          {asTable ? t.stats.activity : t.stats.table}
        </button>
      </div>

      {asTable ? (
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-1 font-medium">{t.stats.date}</th>
                <th className="py-1 text-right font-medium">{t.stats.reviews}</th>
                <th className="py-1 text-right font-medium">{t.study.time}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {[...points].reverse().map((p) => (
                <tr key={p.day} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{fmtDay(p.day, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                  <td className="py-1 text-right">{t.common.number(p.reviews)}</td>
                  <td className="py-1 text-right">{p.durationMs ? t.common.duration(p.durationMs) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-2">
          {/* y-axis */}
          <div className="relative h-44 w-8 shrink-0 text-right text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {ticks.map((v) => (
              <span key={v} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${(v / scale.max) * 100}%` }}>
                {t.common.number(v)}
              </span>
            ))}
          </div>
          <div className="relative min-w-0 flex-1">
            {/* gridlines: 1px, solid, recessive */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-44">
              {ticks.map((v) => (
                <div
                  key={v}
                  className="absolute inset-x-0 border-t border-slate-200 dark:border-slate-800"
                  style={{ bottom: `${(v / scale.max) * 100}%` }}
                />
              ))}
            </div>
            {activePoint && active !== null && (
              <div
                role="status"
                className="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
                style={tooltipPos(active)}
              >
                <div className="font-semibold">{fmtDay(activePoint.day, { weekday: 'short', day: 'numeric', month: 'short' })}</div>
                <div>
                  {t.common.number(activePoint.reviews)} {t.stats.reviews}
                  {activePoint.durationMs > 0 && ` · ${t.common.duration(activePoint.durationMs)}`}
                </div>
              </div>
            )}
            <div className="relative flex h-44 items-end" onMouseLeave={() => setActive(null)}>
              {points.map((p, i) => (
                <div
                  key={p.day}
                  tabIndex={0}
                  aria-label={t.stats.activityLabel(fmtDay(p.day, { day: 'numeric', month: 'long' }), p.reviews)}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  // Hit target is the whole slot, larger than the mark.
                  className="flex h-full flex-1 items-end justify-center px-px outline-none focus-visible:bg-indigo-50 dark:focus-visible:bg-indigo-950"
                >
                  <div
                    className="w-full max-w-6 rounded-t"
                    style={{
                      height: p.reviews > 0 ? `max(2px, ${(p.reviews / scale.max) * 100}%)` : 0,
                      backgroundColor: BAR_COLOR,
                      opacity: active === null || active === i ? 1 : 0.55,
                    }}
                  />
                </div>
              ))}
            </div>
            {/* x-axis labels: every 7th day, counted back from today (never two adjacent) */}
            <div className="mt-1 flex text-xs text-slate-500 dark:text-slate-400">
              {points.map((p, i) => (
                <div key={p.day} className="relative flex-1">
                  {(points.length - 1 - i) % 7 === 0 && (
                    <span className={`absolute whitespace-nowrap ${i === points.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}>
                      {fmtDay(p.day, { day: 'numeric', month: 'numeric' })}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="h-4" />
          </div>
        </div>
      )}
    </div>
  );
}

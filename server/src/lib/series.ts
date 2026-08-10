// Pure series helpers shared by the dashboard graph and the per-holding charts.
// Kept dependency-free (no module imports) so any layer can use them without
// creating an import cycle.

// Trend smoothing window in days. The client may override per request within
// these bounds; whatever the window, it is applied to the FULL history so a
// date's trend value is identical whatever range is requested — the trend must
// never re-fit to the visible window.
export const TREND_WINDOW_DEFAULT_DAYS = 91;
export const TREND_WINDOW_MIN_DAYS = 7;
export const TREND_WINDOW_MAX_DAYS = 365;

/** Most points any chart series is downsampled to before it leaves the API. */
export const MAX_GRAPH_POINTS = 400;

/**
 * Centred moving average over the full daily series. Returns one trend value
 * per input row (edges use the partial window). O(n) via prefix sums.
 */
export function computeTrend(values: number[], windowDays = TREND_WINDOW_DEFAULT_DAYS): number[] {
  const half = Math.floor(windowDays / 2);
  const prefix = new Array<number>(values.length + 1);
  prefix[0] = 0;
  for (let i = 0; i < values.length; i++) prefix[i + 1] = prefix[i]! + values[i]!;
  return values.map((_, i) => {
    const lo = Math.max(0, i - half);
    const hi = Math.min(values.length - 1, i + half);
    return Math.round((prefix[hi + 1]! - prefix[lo]!) / (hi - lo + 1));
  });
}

const DAY_MS = 86_400_000;
const dayNum = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const isoOfDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/**
 * Thin a chronological series to at most `max` points, evenly spaced by
 * CALENDAR TIME rather than by array index. The chart renders points on a
 * category axis (equal width per entry), so if the source rows are unevenly
 * dense in time — e.g. sparse yearly legacy points far in the past next to
 * dense daily rows for the last year — returning (or index-striding) them
 * as-is visually squashes the sparse era into a sliver and stretches the
 * dense era across most of the chart, even though each represents a very
 * different span of real time.
 *
 * Each of the (at most) `max` output dates is evenly spaced across the
 * series' full span; it carries the latest real point's values on or before
 * it (never interpolated — every figure shown was actually recorded) but is
 * relabelled with its own grid date, so the category axis sees genuinely
 * even spacing. Always keeps the series' true first and last point (isolated
 * boundary data, e.g. a lone legacy point, must survive) and its own date.
 *
 * `keep`, when given, marks points that must always survive verbatim — own
 * date, own value, never relabelled — regardless of where the time grid
 * lands. User-entered legacy wealth points are sparse ground truth, not
 * samples of a continuous series: even correct time-even sampling can still
 * land a grid point next to (not on) one, in a densely-tracked era where the
 * very next real row carries a different value and would otherwise win the
 * grid slot. They are added on top of a grid that is built over the whole
 * series and budgeted to leave room for them, so preserving them costs a
 * little local spacing accuracy around each one and nothing else.
 */
export function downsample<T extends { date: string }>(points: T[], max: number, keep?: (p: T) => boolean): T[] {
  if (points.length <= 1) return points;
  const kept = keep ? points.filter(keep) : [];
  if (kept.length >= max) return kept;

  // The grid spans the WHOLE series, and every row is a candidate source for
  // it — including the kept ones. Resampling only the non-kept rows would
  // build the grid across just their own (possibly much narrower) span: a
  // portfolio with yearly legacy points going back decades and daily rows for
  // the last year would then spend the entire grid budget on that one year,
  // leaving the decades before it with only their handful of legacy entries.
  // On a category axis (equal width per entry, not per unit of time) that
  // renders 20 years of history as a sliver and the last year as the whole
  // chart — the very squashing this function exists to prevent.
  const grid = resampleByTime(points, max - kept.length);
  if (kept.length === 0) return grid;

  const keptDates = new Set(kept.map((p) => p.date));
  const merged = [...kept, ...grid.filter((p) => !keptDates.has(p.date))];
  merged.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return merged;
}

function resampleByTime<T extends { date: string }>(points: T[], max: number): T[] {
  if (max <= 0) return [];
  if (points.length <= 1) return points;
  const firstDay = dayNum(points[0]!.date);
  const lastDay = dayNum(points[points.length - 1]!.date);
  const span = lastDay - firstDay;
  if (span <= 0) return points; // everything on one calendar day — nothing to spread out
  if (max === 1) return [points[points.length - 1]!]; // just the latest point fits the budget

  const bucketCount = Math.min(max, span + 1); // >= 2 here: max >= 2 and span+1 >= 2 (span > 0)
  const out: T[] = [];
  let cursor = 0;
  for (let b = 0; b < bucketCount; b++) {
    const targetDay = firstDay + Math.round((span * b) / (bucketCount - 1));
    while (cursor + 1 < points.length && dayNum(points[cursor + 1]!.date) <= targetDay) cursor++;
    const source = points[cursor]!;
    out.push(source.date === isoOfDay(targetDay) ? source : { ...source, date: isoOfDay(targetDay) });
  }
  return out;
}

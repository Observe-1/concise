import { describe, expect, it } from 'vitest';
import { SimulatedPriceProvider, holdingValueMinor } from '../../src/modules/market/provider.js';
import { computeTrend, downsample } from '../../src/modules/dashboard/routes.js';
import { addDays } from '../../src/lib/dates.js';

describe('SimulatedPriceProvider', () => {
  const provider = new SimulatedPriceProvider();

  it('is deterministic for the same symbol and date', () => {
    expect(provider.getPriceMinor('BTC', '2026-06-11')).toBe(provider.getPriceMinor('BTC', '2026-06-11'));
    expect(provider.getPriceMinor('btc', '2026-06-11')).toBe(provider.getPriceMinor('BTC', '2026-06-11'));
  });

  it('varies across dates and symbols, always positive', () => {
    const a = provider.getPriceMinor('VWRL', '2026-06-11');
    const b = provider.getPriceMinor('VWRL', '2026-06-12');
    expect(a).not.toBe(b);
    expect(a).toBeGreaterThan(0);
    expect(provider.getPriceMinor('UNKNOWN-SYM', '2026-06-11')).toBeGreaterThan(0);
  });

  it('has no prices before its data begins (2020-01-01)', () => {
    expect(provider.getPriceMinor('BTC', '2019-12-31')).toBeNull();
    expect(provider.getPriceMinor('VWRL', '2010-06-15')).toBeNull();
    expect(provider.getPriceMinor('BTC', '2020-01-01')).toBeGreaterThan(0);
  });

  it('computes holding values from quantity', () => {
    expect(holdingValueMinor(10_000, 2.5)).toBe(25_000);
    expect(holdingValueMinor(333, 0.1)).toBe(33);
  });

  it('resolves known symbols to instrument names, case-insensitively', () => {
    expect(provider.lookupSymbol('vwrl')).toEqual({
      symbol: 'VWRL', name: 'Vanguard FTSE All-World UCITS ETF',
      currency: 'GBP', exchange: 'London Stock Exchange',
    });
    expect(provider.lookupSymbol('XAU')?.name).toMatch(/gold/i);
    expect(provider.lookupSymbol('NOT-A-TICKER')).toBeNull();
  });

  it('knows instruments across several exchanges, with their currencies', () => {
    // The London-listed instrument the user wanted is available.
    expect(provider.lookupSymbol('VUAG')).toMatchObject({
      symbol: 'VUAG', currency: 'GBP', exchange: 'London Stock Exchange',
    });
    expect(provider.lookupSymbol('VOO')?.currency).toBe('USD');
    expect(provider.lookupSymbol('SAP')?.currency).toBe('EUR');
    // instrumentCurrency mirrors the lookup, defaulting unknown symbols to USD.
    expect(provider.instrumentCurrency('vuag')).toBe('GBP');
    expect(provider.instrumentCurrency('WHATEVER')).toBe('USD');
  });

  it('lists a varied instrument set for discovery', () => {
    const list = provider.listInstruments();
    expect(list.length).toBeGreaterThanOrEqual(30);
    const exchanges = new Set(list.map((i) => i.exchange));
    expect(exchanges.has('London Stock Exchange')).toBe(true);
    expect(exchanges.has('NASDAQ')).toBe(true);
    expect(list.some((i) => i.symbol === 'VUAG')).toBe(true);
  });

  it('resolves a well-formed ISIN to a deterministic synthetic fund', async () => {
    const a = await provider.resolveIsin('GB00BD3RZ582');
    const b = await provider.resolveIsin('gb00bd3rz582');
    expect(a).toEqual(b);
    expect(a?.currency).toBe('GBP'); // GB prefix
    expect(a?.symbol).toMatch(/^SIM\d+$/);
  });

  it('guesses currency from the ISIN country prefix', async () => {
    expect((await provider.resolveIsin('US0378331005'))?.currency).toBe('USD');
    expect((await provider.resolveIsin('DE0005140008'))?.currency).toBe('EUR');
  });

  it('rejects a malformed ISIN', async () => {
    expect(await provider.resolveIsin('not-an-isin')).toBeNull();
    expect(await provider.resolveIsin('GB123')).toBeNull();
  });

  it('makes a registered instrument resolvable via lookupSymbol/instrumentCurrency/listInstruments', () => {
    provider.registerInstrument('0P00018XAR.L', {
      name: 'Vanguard FTSE Global All Cp Idx £ Acc', currency: 'GBP', exchange: 'London',
    });
    expect(provider.lookupSymbol('0p00018xar.l')).toEqual({
      symbol: '0P00018XAR.L', name: 'Vanguard FTSE Global All Cp Idx £ Acc', currency: 'GBP', exchange: 'London',
    });
    expect(provider.instrumentCurrency('0P00018XAR.L')).toBe('GBP');
    expect(provider.listInstruments().some((i) => i.symbol === '0P00018XAR.L')).toBe(true);
  });

  it('has no live FX source — primeFxRates is a no-op and fxRateLive is always null', async () => {
    await expect(provider.primeFxRates(['GBP', 'EUR'])).resolves.toBeUndefined();
    expect(provider.fxRateLive('GBP')).toBeNull();
    expect(provider.fxRateLive('USD')).toBeNull();
  });
});

describe('computeTrend', () => {
  /** Consecutive daily dates, the shape a fully-tracked series has. */
  const daily = (n: number, start = '2020-01-01') =>
    Array.from({ length: n }, (_, i) => addDays(start, i));

  it('preserves length and flattens noise around a constant level', () => {
    const flat = new Array(200).fill(1000);
    expect(computeTrend(flat, daily(200))).toEqual(flat);

    const noisy = Array.from({ length: 200 }, (_, i) => 1000 + (i % 2 === 0 ? 50 : -50));
    const trend = computeTrend(noisy, daily(200));
    expect(trend).toHaveLength(200);
    // interior trend values hug the mean far more tightly than the raw series
    for (const v of trend.slice(50, 150)) expect(Math.abs(v - 1000)).toBeLessThan(5);
  });

  it('follows a linear drift', () => {
    const rising = Array.from({ length: 300 }, (_, i) => i * 100);
    const trend = computeTrend(rising, daily(300));
    expect(trend[250]!).toBeGreaterThan(trend[50]!);
    // centred window → interior trend matches the line exactly
    expect(trend[150]).toBe(15_000);
  });

  // BUG-005: snapshot rows are not always one per calendar day. A portfolio
  // with yearly legacy wealth points beside a densely-tracked recent era mixes
  // both in one array, and windowing by ROW INDEX then averages a 2020 point
  // together with rows from 2026 — the trend stops describing its own date,
  // collapsing to a near-constant line far above the values it smooths.
  it('windows by calendar days, not row count, on a mixed-density series', () => {
    const values: number[] = [];
    const dates: string[] = [];
    // 25 yearly legacy points climbing 5k -> 57.6k …
    for (let y = 2001; y <= 2025; y++) {
      dates.push(`${y}-07-14`);
      values.push(Math.round(5_000_00 + ((y - 2001) / 24) * 52_600_00));
    }
    // … then ~13 months of daily rows at a much higher, flat level.
    for (let d = '2025-07-15'; d <= '2026-08-10'; d = addDays(d, 1)) {
      dates.push(d);
      values.push(61_000_00);
    }

    const trend = computeTrend(values, dates, 50);

    // A yearly point is alone inside a 50-day window, so its trend is itself —
    // never dragged toward the distant dense era.
    for (let i = 0; i < 24; i++) expect(trend[i]).toBe(values[i]);

    // The trend must still RISE across the legacy era, not sit flat: the old
    // row-indexed window gave every legacy point almost the same average.
    expect(trend[20]!).toBeGreaterThan(trend[5]!);

    // Deep inside the dense era a 50-day window is 51 daily rows of one value.
    const mid = dates.indexOf('2026-01-15');
    expect(trend[mid]).toBe(61_000_00);
  });

  // On a contiguous daily series, "window by N days" and "window by N rows"
  // are the same thing by definition — so the date arithmetic behind the day
  // window (integer days_from_civil, not Date parsing) must reproduce the
  // row-indexed result exactly. Spans leap days and a century boundary, where
  // a hand-rolled calendar conversion is most likely to drift.
  it('matches a row-indexed window exactly on a contiguous daily series', () => {
    for (const from of ['1999-11-15', '2024-01-10', '2100-02-20']) {
      const n = 400;
      const dates = Array.from({ length: n }, (_, i) => addDays(from, i));
      const values = Array.from({ length: n }, (_, i) => 1000 + i * 7);
      const half = Math.floor(91 / 2);
      const expected = values.map((_, i) => {
        const lo = Math.max(0, i - half);
        const hi = Math.min(n - 1, i + half);
        let sum = 0;
        for (let k = lo; k <= hi; k++) sum += values[k]!;
        return Math.round(sum / (hi - lo + 1));
      });
      expect(computeTrend(values, dates, 91), `daily series from ${from}`).toEqual(expected);
    }
    // Leap day is a real day, not skipped: 2024-02-29 sits between its neighbours.
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
  });
});

describe('downsample', () => {
  // Real callers always pass HistoryPointDto-shaped rows (a `date` field plus
  // whatever else); a minimal stand-in is enough to exercise the algorithm.
  const point = (date: string) => ({ date, v: date });
  const dailySeries = (start: string, days: number) =>
    Array.from({ length: days }, (_, i) => point(addDays(start, i)));

  it('returns short series unchanged', () => {
    const series = dailySeries('2026-01-01', 3);
    expect(downsample(series, 5)).toEqual(series);
  });

  it('caps length and always keeps both endpoints, staying in ascending unique-date order', () => {
    const series = dailySeries('2023-01-01', 1000);
    const out = downsample(series, 400);
    expect(out.length).toBeLessThanOrEqual(400);
    expect(out[0]).toBe(series[0]); // isolated early points (legacy wealth) must survive
    expect(out[out.length - 1]).toBe(series[999]);
    expect([...out].every((p, i, arr) => i === 0 || p.date > arr[i - 1]!.date)).toBe(true);
  });

  // BUG-003: the chart places points on a category axis (equal width per
  // entry, not per unit of time), so a series that mixes sparse old points
  // with dense recent ones must be resampled evenly across calendar time —
  // otherwise the sparse era collapses to a sliver and the dense era eats
  // most of the chart, however many points each era actually contains.
  it('spreads sparse legacy points and dense recent points evenly across calendar time', () => {
    // 9 yearly legacy points (2016-2024) + ~330 daily rows for the last year:
    // 340 raw rows total, comfortably under the 400 cap on their own, so a
    // naive "return as-is when under the cap" would leave them exactly this
    // lopsided (330 rows for 1 of the 10 years, 9 for the other 9).
    const legacy = Array.from({ length: 9 }, (_, i) => point(`${2016 + i}-01-01`));
    const dense = dailySeries('2025-07-15', 331);
    const series = [...legacy, ...dense];
    expect(series.length).toBeLessThan(400);

    const out = downsample(series, 400);

    // Roughly 9/10 of the total span (2016-01-01..2026-06-11) predates the
    // dense era's start — the resampled series should reflect that, not the
    // 9-vs-330 point-count split of the raw rows.
    const beforeDenseEra = out.filter((p) => p.date < '2025-07-15').length;
    expect(beforeDenseEra / out.length).toBeGreaterThan(0.7);

    // Every date is still unique and ascending (required for the chart's
    // ReferenceLine lookups), and both true endpoints survive.
    expect([...out].every((p, i, arr) => i === 0 || p.date > arr[i - 1]!.date)).toBe(true);
    expect(out[0]!.date).toBe('2016-01-01');
    expect(out[out.length - 1]!.date).toBe(dense[dense.length - 1]!.date);
  });

  // BUG-003 v0.1, fix 5.3: even correct time-even sampling can still land a
  // grid point next to (not on) a legacy point inside a densely-tracked era,
  // where the very next real row carries a different value and would
  // otherwise win the grid slot. `keep` guarantees they survive regardless.
  it('with a `keep` predicate, always preserves every matching point verbatim, however densely it is surrounded', () => {
    const dense = dailySeries('2001-07-15', 9134); // ~25 years, daily
    const legacyDays = Array.from({ length: 25 }, (_, i) => Math.floor((i * 9134) / 25));
    const points = dense.map((p, i) => (legacyDays.includes(i) ? { ...p, v: 'legacy' } : p));

    const out = downsample(points, 400, (p) => p.v === 'legacy');

    // Assert on DATES, not on a count of rows carrying the marker value: grid
    // points forward-fill from whichever row precedes them, so a relabelled
    // copy of a kept row legitimately carries its value at a different date.
    // Every kept row appearing at its OWN date is the actual contract.
    for (const day of legacyDays) {
      expect(out.some((p) => p.date === dense[day]!.date && p.v === 'legacy')).toBe(true);
    }
    expect(out.length).toBeLessThanOrEqual(400);
    expect([...out].every((p, i, arr) => i === 0 || p.date > arr[i - 1]!.date)).toBe(true);
  });

  // BUG-004: preserving the kept rows must not cost even spacing. Building the
  // grid from only the NON-kept rows spans just their own era, so a portfolio
  // with decades of yearly legacy points and one dense recent year spends the
  // whole budget on that year — 94% of the timeline rendered in 5% of the
  // chart's width on a category axis.
  it('keeps every year the same width when sparse kept points sit beside a dense recent era', () => {
    const legacy = Array.from({ length: 20 }, (_, i) => ({ date: `${2006 + i}-06-11`, v: 'legacy' }));
    const dense = dailySeries('2025-06-11', 366).map((p) => ({ date: p.date, v: 'computed' }));
    const points = [...legacy, ...dense];

    const out = downsample(points, 400, (p) => p.v === 'legacy');

    // The pre-tracking era is ~95% of the timeline, so it must get ~95% of the
    // chart's entries — not the ~5% a per-era grid would have given it.
    const widthShare = out.filter((p) => p.date < '2025-06-11').length / out.length;
    expect(widthShare).toBeGreaterThan(0.9);

    // Even spacing: no gap between adjacent output points is wildly larger
    // than the median (a year-long jump next to daily points is the symptom).
    const days = out.map((p) => Math.floor(Date.parse(`${p.date}T00:00:00Z`) / 86_400_000));
    const gaps = days.slice(1).map((d, i) => d - days[i]!).sort((a, b) => a - b);
    const median = gaps[Math.floor(gaps.length / 2)]!;
    expect(gaps[gaps.length - 1]!).toBeLessThanOrEqual(median * 2);

    // …and the kept points still all survive.
    for (const l of legacy) expect(out.some((p) => p.date === l.date)).toBe(true);
    expect(out.length).toBeLessThanOrEqual(400);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { createUser, csrf, loginAgent, makeTestWorld, type TestWorld } from '../helpers.js';
import { seed } from '../../src/db/seed.js';
import { repairPhantomSnapshots, repairPreHistoryZeroSnapshots } from '../../src/db/repair.js';

describe('dashboard API', () => {
  let world: TestWorld;
  let agent: Awaited<ReturnType<typeof loginAgent>>;

  beforeEach(async () => {
    world = makeTestWorld();
    seed(world.ctx.db, world.ctx.now);
    agent = await loginAgent(world.app, 'demo', 'demo');
  });

  it('summarises totals and category breakdowns', async () => {
    const res = await agent.get('/api/dashboard/summary');
    expect(res.status).toBe(200);
    const { assetsMinor, liabilitiesMinor, netWorthMinor, assetsByCategory, liabilitiesByCategory } = res.body;
    expect(netWorthMinor).toBe(assetsMinor - liabilitiesMinor);
    expect(assetsMinor).toBeGreaterThan(0);
    expect(liabilitiesMinor).toBeGreaterThan(0);

    const categories = assetsByCategory.map((c: { category: string }) => c.category);
    expect(categories).toContain('cash');
    expect(categories).toContain('property');
    const cash = assetsByCategory.find((c: { category: string }) => c.category === 'cash');
    expect(cash.count).toBe(3);

    const catSum = assetsByCategory.reduce((s: number, c: { totalMinor: number }) => s + c.totalMinor, 0);
    expect(catSum).toBe(assetsMinor);
    expect(liabilitiesByCategory.length).toBe(4);
  });

  it('summary matches todays snapshot', async () => {
    const res = await agent.get('/api/dashboard/summary');
    const snap = world.ctx.db
      .prepare("SELECT * FROM snapshots WHERE snapshot_date = '2026-06-11'")
      .get() as { assets_minor: number; liabilities_minor: number };
    expect(res.body.assetsMinor).toBe(snap.assets_minor);
    expect(res.body.liabilitiesMinor).toBe(snap.liabilities_minor);
  });

  it('summary supports historical view via asOf and matches that days snapshot', async () => {
    const res = await agent.get('/api/dashboard/summary?asOf=2025-06-11');
    expect(res.status).toBe(200);
    const snap = world.ctx.db
      .prepare("SELECT * FROM snapshots WHERE snapshot_date = '2025-06-11'")
      .get() as { assets_minor: number; liabilities_minor: number };
    expect(res.body.assetsMinor).toBe(snap.assets_minor);
    expect(res.body.liabilitiesMinor).toBe(snap.liabilities_minor);
    expect(res.body.netWorthMinor).toBe(snap.assets_minor - snap.liabilities_minor);

    await agent.get('/api/dashboard/summary?asOf=06-11-2025').expect(400);
  });

  it('reports portfolio percent change over a range, N/A beyond the history', async () => {
    const res = await agent.get('/api/dashboard/changes?range=1Y');
    expect(res.status).toBe(200);
    expect(res.body.range).toBe('1Y');

    // Matches a hand computation from the snapshot series.
    const snap = (d: string) => world.ctx.db
      .prepare('SELECT net_worth_minor AS n FROM snapshots WHERE snapshot_date <= ? ORDER BY snapshot_date DESC LIMIT 1')
      .get(d) as { n: number };
    const base = snap('2025-06-11').n;
    const end = snap('2026-06-11').n;
    const expected = Math.round(((end - base) / base) * 100 * 100) / 100;
    expect(res.body.netWorthChangePct).toBe(expected);
    expect(typeof res.body.assetsChangePct).toBe('number');

    // 20Y is well within the 45-year demo history → a real percentage, measured
    // from that day's snapshot (not N/A).
    const twenty = await agent.get('/api/dashboard/changes?range=20Y');
    const base20 = snap('2006-06-11').n;
    const expected20 = base20 > 0 ? Math.round(((end - base20) / base20) * 100 * 100) / 100 : null;
    expect(twenty.body.netWorthChangePct).toBe(expected20);

    // ALL measures from the earliest snapshot (null if its net worth was ≤ 0).
    const all = await agent.get('/api/dashboard/changes?range=ALL');
    const earliest = world.ctx.db
      .prepare('SELECT net_worth_minor AS n FROM snapshots ORDER BY snapshot_date LIMIT 1')
      .get() as { n: number };
    const expectedAll = earliest.n > 0 ? Math.round(((end - earliest.n) / earliest.n) * 100 * 100) / 100 : null;
    expect(all.body.netWorthChangePct).toBe(expectedAll);

    await agent.get('/api/dashboard/changes?range=NOPE').expect(400);
  });

  it('projects a prediction series: history slice + future values', async () => {
    const res = await agent.get('/api/dashboard/prediction?range=1Y');
    expect(res.status).toBe(200);
    expect(res.body.range).toBe('1Y');
    expect(res.body.today).toBe('2026-06-11');

    const pts = res.body.points as { date: string; netWorthMinor: number }[];
    expect(pts.length).toBeGreaterThan(10);
    expect(pts.length).toBeLessThanOrEqual(400);
    // ascending dates
    expect(pts.every((p, i, arr) => i === 0 || p.date > arr[i - 1]!.date)).toBe(true);
    // a small slice of history (~1/10 year) precedes today …
    expect(pts.some((p) => p.date < '2026-06-11')).toBe(true);
    expect(pts[0]!.date >= '2026-05-01').toBe(true);
    // … and a full year of projected future follows, ending at the horizon
    expect(pts.some((p) => p.date > '2026-06-11')).toBe(true);
    expect(pts[pts.length - 1]!.date).toBe('2027-06-11');

    // ALL has no bounded future; unknown ranges rejected
    await agent.get('/api/dashboard/prediction?range=ALL').expect(400);
    await agent.get('/api/dashboard/prediction?range=NOPE').expect(400);
  });

  it('prediction mode summary projects every total + breakdown to the horizon', async () => {
    const live = await agent.get('/api/dashboard/summary');
    const projected = await agent.get('/api/dashboard/summary?predict=1&range=1Y');
    expect(projected.status).toBe(200);

    // The projected summary differs from today's live one (a year of growth),
    // and its net worth equals the prediction graph's final (horizon) point —
    // the surrounding cards now agree with the chart's last value.
    expect(projected.body.netWorthMinor).not.toBe(live.body.netWorthMinor);
    const pred = await agent.get('/api/dashboard/prediction?range=1Y');
    const last = pred.body.points[pred.body.points.length - 1];
    expect(last.date).toBe('2027-06-11');
    expect(projected.body.assetsMinor).toBe(last.assetsMinor);
    expect(projected.body.liabilitiesMinor).toBe(last.liabilitiesMinor);
    expect(projected.body.netWorthMinor).toBe(last.netWorthMinor);

    // The projected breakdowns are coherent (sum to the projected totals).
    const catSum = projected.body.assetsByCategory.reduce(
      (s: number, c: { totalMinor: number }) => s + c.totalMinor, 0,
    );
    expect(catSum).toBe(projected.body.assetsMinor);
    expect(projected.body.assetsByCategory.length).toBeGreaterThan(0);
  });

  it('prediction mode summary honours a pinned view-as date, and falls back otherwise', async () => {
    // A future view-as date projects to that date (between today and horizon).
    const live = await agent.get('/api/dashboard/summary');
    const horizon = await agent.get('/api/dashboard/summary?predict=1&range=1Y');
    const mid = await agent.get('/api/dashboard/summary?predict=1&range=1Y&asOf=2026-12-11');
    expect(mid.body.assetsMinor).not.toBe(live.body.assetsMinor);
    expect(mid.body.assetsMinor).not.toBe(horizon.body.assetsMinor);

    // predict has no bounded future for ALL, and a non-future asOf isn't a
    // projection — both fall back to the live (real) summary.
    const all = await agent.get('/api/dashboard/summary?predict=1&range=ALL');
    expect(all.body.netWorthMinor).toBe(live.body.netWorthMinor);
    const todayAsOf = await agent.get('/api/dashboard/summary?predict=1&range=1Y&asOf=2026-06-11');
    expect(todayAsOf.body.netWorthMinor).toBe(live.body.netWorthMinor);
  });

  it('prediction mode percentages are projected growth from today', async () => {
    const live = await agent.get('/api/dashboard/summary');
    const projected = await agent.get('/api/dashboard/summary?predict=1&range=1Y');
    const changes = await agent.get('/api/dashboard/changes?predict=1&range=1Y');
    expect(changes.status).toBe(200);
    expect(changes.body.range).toBe('1Y');

    const expectedPct = (e: number, b: number) =>
      b > 0 ? Math.round(((e - b) / b) * 100 * 100) / 100 : null;
    expect(changes.body.netWorthChangePct)
      .toBe(expectedPct(projected.body.netWorthMinor, live.body.netWorthMinor));
    expect(changes.body.assetsChangePct)
      .toBe(expectedPct(projected.body.assetsMinor, live.body.assetsMinor));
  });

  it('prediction scales the history slice to the range (10Y → ~1Y history)', async () => {
    const res = await agent.get('/api/dashboard/prediction?range=10Y');
    const pts = res.body.points as { date: string }[];
    // history reaches about a year back, future to ~10 years on
    expect(pts[0]!.date < '2025-07-11').toBe(true);
    expect(pts[0]!.date > '2025-05-11').toBe(true);
    expect(pts[pts.length - 1]!.date).toBe('2036-06-11');
  });

  it('serves history for each range preset', async () => {
    for (const [range, expectedDays] of [
      ['1M', 31], ['3M', 93], ['6M', 183], ['1Y', 366],
    ] as const) {
      const res = await agent.get(`/api/dashboard/history?range=${range}`);
      expect(res.status).toBe(200);
      expect(res.body.range).toBe(range);
      const points = res.body.points;
      expect(points.length).toBeGreaterThan(20);
      expect(points.length).toBeLessThanOrEqual(Math.min(expectedDays + 1, 400));
      // ascending dates, last point is today
      expect(points[points.length - 1].date).toBe('2026-06-11');
      expect([...points].every((p, i, arr) => i === 0 || p.date > arr[i - 1]!.date)).toBe(true);
    }
  });

  it('downsamples long ranges to at most 400 points and keeps today', async () => {
    const res = await agent.get('/api/dashboard/history?range=ALL');
    expect(res.body.points.length).toBeLessThanOrEqual(400);
    expect(res.body.points[res.body.points.length - 1].date).toBe('2026-06-11');
  });

  it('accepts the extended 10Y and 20Y ranges', async () => {
    for (const range of ['10Y', '20Y'] as const) {
      const res = await agent.get(`/api/dashboard/history?range=${range}`);
      expect(res.status).toBe(200);
      expect(res.body.range).toBe(range);
      expect(res.body.points.length).toBeGreaterThan(0);
      expect(res.body.points[res.body.points.length - 1].date).toBe('2026-06-11');
    }
  });

  it('returns a trend that is stable across range changes (no per-window re-fit)', async () => {
    const all = await agent.get('/api/dashboard/history?range=ALL');
    const oneMonth = await agent.get('/api/dashboard/history?range=1M');
    const fiveYears = await agent.get('/api/dashboard/history?range=5Y');

    type Point = { date: string; trendMinor: number; netWorthMinor: number };
    const trendByDate = new Map<string, number>(
      (all.body.points as Point[]).map((p) => [p.date, p.trendMinor]),
    );
    for (const res of [oneMonth, fiveYears]) {
      for (const p of res.body.points as Point[]) {
        expect(typeof p.trendMinor).toBe('number');
        if (trendByDate.has(p.date)) {
          expect(p.trendMinor).toBe(trendByDate.get(p.date)); // identical, not re-fitted
        }
      }
    }
  });

  it('applies a custom trend rolling-average window', async () => {
    const def = await agent.get('/api/dashboard/history?range=1Y');
    const tight = await agent.get('/api/dashboard/history?range=1Y&trendWindow=7');
    expect(def.body.trendWindow).toBe(91);
    expect(tight.body.trendWindow).toBe(7);

    type Point = { date: string; trendMinor: number; netWorthMinor: number };
    const defPoints = def.body.points as Point[];
    const tightPoints = tight.body.points as Point[];
    // Same series, different smoothing: dates and net worth identical,
    // trend values different.
    expect(tightPoints.map((p) => p.date)).toEqual(defPoints.map((p) => p.date));
    expect(tightPoints.map((p) => p.netWorthMinor)).toEqual(defPoints.map((p) => p.netWorthMinor));
    expect(tightPoints.map((p) => p.trendMinor)).not.toEqual(defPoints.map((p) => p.trendMinor));
  });

  it('expresses history in real terms (today’s money) on ?real=1', async () => {
    const nominal = await agent.get('/api/dashboard/history?range=ALL');
    const real = await agent.get('/api/dashboard/history?range=ALL&real=1');
    expect(real.status).toBe(200);

    type Point = { date: string; netWorthMinor: number; assetsMinor: number };
    const nPts = nominal.body.points as Point[];
    const rPts = real.body.points as Point[];
    // Same dates, same downsampling — only the values are deflated.
    expect(rPts.map((p) => p.date)).toEqual(nPts.map((p) => p.date));

    // Today's point is unchanged: the real factor at the reference date is 1.
    const lastN = nPts[nPts.length - 1]!;
    const lastR = rPts[rPts.length - 1]!;
    expect(lastR.date).toBe('2026-06-11');
    expect(lastR.netWorthMinor).toBe(lastN.netWorthMinor);
    expect(lastR.assetsMinor).toBe(lastN.assetsMinor);

    // A past point with positive net worth is deflated UP — past money is worth
    // more in today's terms — so its real value exceeds nominal. Such a point
    // exists (net worth has been positive for years in the seed); the very first
    // snapshot can be negative (early mortgage), where the sign would flip.
    const i = nPts.findIndex((p) => p.netWorthMinor > 0 && p.date < '2026-06-11');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(rPts[i]!.netWorthMinor).toBeGreaterThan(nPts[i]!.netWorthMinor);
  });

  it('reports inflation-adjusted (real) percent change, below nominal', async () => {
    const nominal = await agent.get('/api/dashboard/changes?range=1Y');
    const real = await agent.get('/api/dashboard/changes?range=1Y&real=1');
    expect(real.status).toBe(200);
    expect(real.body.range).toBe('1Y');
    // The 1Y base snapshot exists and is positive, so both percentages are
    // numbers; deflating the base up to today (factor > 1) strictly reduces the
    // measured growth, so real < nominal regardless of the growth direction.
    expect(typeof nominal.body.netWorthChangePct).toBe('number');
    expect(typeof real.body.netWorthChangePct).toBe('number');
    expect(real.body.netWorthChangePct).toBeLessThan(nominal.body.netWorthChangePct);
  });

  it('keeps a custom trend window stable across range changes', async () => {
    const all = await agent.get('/api/dashboard/history?range=ALL&trendWindow=30');
    const oneMonth = await agent.get('/api/dashboard/history?range=1M&trendWindow=30');
    type Point = { date: string; trendMinor: number };
    const trendByDate = new Map<string, number>(
      (all.body.points as Point[]).map((p) => [p.date, p.trendMinor]),
    );
    for (const p of oneMonth.body.points as Point[]) {
      if (trendByDate.has(p.date)) expect(p.trendMinor).toBe(trendByDate.get(p.date));
    }
  });

  it('rejects invalid trend windows', async () => {
    for (const bad of ['3', '400', 'abc', '1.5']) {
      await agent.get(`/api/dashboard/history?range=1M&trendWindow=${bad}`).expect(400);
    }
  });

  it('YTD starts on Jan 1', async () => {
    const res = await agent.get('/api/dashboard/history?range=YTD');
    expect(res.body.points[0].date >= '2026-01-01').toBe(true);
  });

  it('rejects unknown ranges', async () => {
    await agent.get('/api/dashboard/history?range=2W').expect(400);
  });

  it('keeps users isolated', async () => {
    const { createUser } = await import('../helpers.js');
    createUser(world.ctx, 'empty', 'password123');
    const emptyAgent = await loginAgent(world.app, 'empty', 'password123');
    const res = await emptyAgent.get('/api/dashboard/summary');
    expect(res.body.assetsMinor).toBe(0);
    expect(res.body.netWorthMinor).toBe(0);
    const history = await emptyAgent.get('/api/dashboard/history?range=ALL');
    expect(history.body.points).toHaveLength(0);
  });
});

// BUG-003 v0.1: repairPhantomSnapshots used to recompute from a user's
// earliest SNAPSHOT (including legacy wealth points, often decades before
// they owned anything), writing a real £0.00 computed row for every day in
// between — which then swamped the sparse legacy points during downsampling,
// collapsing the legacy era to a flat zero line. Runs both one-time repairs
// exactly as a real server restart would, then checks the actual endpoint.
describe('legacy wealth survives the phantom-snapshot repair (BUG-003)', () => {
  it('keeps every legacy point visible in /history?range=20Y', async () => {
    const world = makeTestWorld();
    createUser(world.ctx, 'legacy', 'password123');
    const agent = await loginAgent(world.app, 'legacy', 'password123');

    const legacyDates: string[] = [];
    for (let y = 2006; y <= 2025; y++) {
      const date = `${y}-06-11`;
      legacyDates.push(date);
      await csrf(agent.post('/api/history/legacy')).send({ date, netWorthMinor: y * 1000 }).expect(201);
    }
    // Real tracking starts today, decades after the legacy era.
    await csrf(agent.post('/api/assets')).send({ category: 'cash', name: 'Checking', valueMinor: 5_000_00 });

    // Simulate what every server restart does.
    repairPhantomSnapshots(world.ctx.db, world.ctx.now);
    repairPreHistoryZeroSnapshots(world.ctx.db);

    const res = await agent.get('/api/dashboard/history?range=20Y');
    expect(res.status).toBe(200);
    const dates = new Set((res.body.points as { date: string }[]).map((p) => p.date));
    for (const d of legacyDates) expect(dates.has(d)).toBe(true);

    // The BUG-001 fix must still hold: no phantom non-zero computed rows
    // before the holding's first (and only) valuation.
    const phantom = world.ctx.db
      .prepare(
        `SELECT COUNT(*) AS n FROM snapshots
         WHERE user_id = (SELECT id FROM users WHERE username = 'legacy')
           AND source = 'computed' AND assets_minor > 0
           AND snapshot_date < (SELECT MIN(substr(recorded_at,1,10)) FROM asset_valuations)`,
      )
      .get() as { n: number };
    expect(phantom.n).toBe(0);
  });

  // BUG-003 §5.3: the case that actually stresses downsampling — a handful of
  // yearly legacy points sitting next to a DENSE recent era (a backdated
  // holding produces one computed row per day), so the legacy rows are
  // outnumbered ~20:1 and a blind stride would drop most of them. They are
  // user-entered ground truth, so every one inside the window must survive
  // whatever else is in the series and however the series is thinned.
  it('keeps every legacy point even when swamped by a year of daily computed rows', async () => {
    const world = makeTestWorld();
    createUser(world.ctx, 'dense', 'password123');
    const agent = await loginAgent(world.app, 'dense', 'password123');

    const legacyYears: number[] = [];
    for (let y = 2006; y <= 2025; y++) {
      legacyYears.push(y);
      await csrf(agent.post('/api/history/legacy'))
        .send({ date: `${y}-06-11`, netWorthMinor: y * 1000 }).expect(201);
    }
    // Backdated a year: ~366 daily computed rows against 20 yearly legacy rows.
    await csrf(agent.post('/api/assets'))
      .send({ category: 'cash', name: 'Savings', valueMinor: 61_000_00, asOf: '2025-06-11' }).expect(201);

    repairPhantomSnapshots(world.ctx.db, world.ctx.now);
    repairPreHistoryZeroSnapshots(world.ctx.db);

    const computed = world.ctx.db
      .prepare(
        `SELECT COUNT(*) AS n FROM snapshots
         WHERE user_id = (SELECT id FROM users WHERE username = 'dense') AND source = 'computed'`,
      )
      .get() as { n: number };
    expect(computed.n).toBeGreaterThan(300); // the legacy rows really are outnumbered

    // Each range keeps every legacy point that falls inside its own window.
    for (const [range, from] of [['10Y', 2016], ['20Y', 2006], ['ALL', 0]] as const) {
      const res = await agent.get(`/api/dashboard/history?range=${range}`);
      expect(res.status).toBe(200);
      const dates = new Set((res.body.points as { date: string }[]).map((p) => p.date));
      const expected = legacyYears.filter((y) => y >= from);
      expect(expected.length).toBeGreaterThan(0);
      for (const y of expected) {
        expect(dates.has(`${y}-06-11`), `${range} dropped legacy point ${y}-06-11`).toBe(true);
      }
    }
  });
});

describe('market symbol lookup', () => {
  it('resolves, normalises, and rejects symbols', async () => {
    const world = makeTestWorld();
    seed(world.ctx.db, world.ctx.now);
    const agent = await loginAgent(world.app, 'demo', 'demo');

    const known = await agent.get('/api/market/lookup?symbol=vwrl');
    expect(known.status).toBe(200);
    expect(known.body).toMatchObject({
      symbol: 'VWRL', name: 'Vanguard FTSE All-World UCITS ETF',
      currency: 'GBP', exchange: 'London Stock Exchange',
    });
    expect(known.body.priceMinor).toBeGreaterThan(0); // current price attached

    await agent.get('/api/market/lookup?symbol=ZZZZZ').expect(404);
    await agent.get('/api/market/lookup').expect(400);
  });
});

describe('market refresh', () => {
  it('reprices market assets once per day', async () => {
    const world = makeTestWorld();
    seed(world.ctx.db, world.ctx.now);
    const agent = await loginAgent(world.app, 'demo', 'demo');

    const first = await csrf(agent.post('/api/market/refresh'));
    expect(first.status).toBe(200);
    expect(first.body.updated).toBe(7); // 4 market + 2 property-index + 1 depreciating vehicle

    const second = await csrf(agent.post('/api/market/refresh'));
    expect(second.body.updated).toBe(0); // already priced today

    world.advanceDays(1);
    const nextDay = await csrf(agent.post('/api/market/refresh'));
    expect(nextDay.body.updated).toBe(7);
  });
});

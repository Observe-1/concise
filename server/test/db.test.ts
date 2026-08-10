import { describe, expect, it, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { repairPhantomSnapshots, repairPreHistoryZeroSnapshots } from '../src/db/repair.js';
import { seed } from '../src/db/seed.js';

function freshDb(): DatabaseSync {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

describe('schema', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = freshDb();
  });

  it('applies migrations idempotently', () => {
    expect(migrate(db)).toEqual([]);
  });

  it('enforces unique usernames case-insensitively', () => {
    db.prepare("INSERT INTO users (username, password_hash, display_name) VALUES ('alice', 'x', 'A')").run();
    expect(() =>
      db.prepare("INSERT INTO users (username, password_hash, display_name) VALUES ('Alice', 'x', 'A2')").run(),
    ).toThrow(/UNIQUE/);
  });

  it('rejects invalid asset categories', () => {
    const userId = insertUser(db);
    expect(() =>
      db.prepare("INSERT INTO assets (user_id, category, name) VALUES (?, 'yachts', 'Boat')").run(userId),
    ).toThrow(/CHECK/);
  });

  it('requires symbol and quantity for market-valued assets', () => {
    const userId = insertUser(db);
    expect(() =>
      db.prepare(
        "INSERT INTO assets (user_id, category, name, valuation_mode) VALUES (?, 'crypto', 'BTC', 'market')",
      ).run(userId),
    ).toThrow(/CHECK/);
  });

  it('rejects negative valuations', () => {
    const userId = insertUser(db);
    const assetId = insertAsset(db, userId);
    expect(() =>
      db.prepare(
        "INSERT INTO asset_valuations (asset_id, value_minor, source) VALUES (?, -100, 'manual')",
      ).run(assetId),
    ).toThrow(/CHECK/);
  });

  it('cascades valuations when an asset is deleted', () => {
    const userId = insertUser(db);
    const assetId = insertAsset(db, userId);
    db.prepare("INSERT INTO asset_valuations (asset_id, value_minor, source) VALUES (?, 100, 'manual')").run(assetId);
    db.prepare('DELETE FROM assets WHERE id = ?').run(assetId);
    const rows = db.prepare('SELECT COUNT(*) AS n FROM asset_valuations').get() as { n: number };
    expect(rows.n).toBe(0);
  });

  it('requires recurring transactions to target exactly one of asset/liability', () => {
    const userId = insertUser(db);
    const assetId = insertAsset(db, userId);
    const liabilityId = db
      .prepare("INSERT INTO liabilities (user_id, category, name) VALUES (?, 'loan', 'Loan')")
      .run(userId).lastInsertRowid as number;
    const insert = db.prepare(
      `INSERT INTO recurring_transactions (user_id, name, asset_id, liability_id, amount_minor, cadence, next_run_on)
       VALUES (?, 'r', ?, ?, 100, 'monthly', '2026-01-01')`,
    );
    expect(() => insert.run(userId, null, null)).toThrow(/CHECK/);
    expect(() => insert.run(userId, assetId, liabilityId)).toThrow(/CHECK/);
    expect(() => insert.run(userId, assetId, null)).not.toThrow();
  });

  it('enforces one snapshot per user per day', () => {
    const userId = insertUser(db);
    const insert = db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor)
       VALUES (?, '2026-01-01', 100, 50, 50)`,
    );
    insert.run(userId);
    expect(() => insert.run(userId)).toThrow(/UNIQUE/);
  });

  it('rejects calendar-invalid snapshot dates', () => {
    const userId = insertUser(db);
    expect(() =>
      db.prepare(
        `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor)
         VALUES (?, '2024-04-31', 100, 50, 50)`,
      ).run(userId),
    ).toThrow(/CHECK/);
  });
});

describe('repairPhantomSnapshots', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = freshDb();
  });

  it('recomputes orphaned snapshots from the first valuation onward, leaving legacy rows and earlier days untouched', () => {
    const userId = insertUser(db);
    const assetId = insertAsset(db, userId);
    db.prepare("INSERT INTO asset_valuations (asset_id, value_minor, source, recorded_at) VALUES (?, 500, 'manual', '2026-01-01T12:00:00.000Z')")
      .run(assetId);

    // Simulate the leftover of BUG-001: a computed snapshot from before the
    // asset's first valuation still carries a (now-deleted) holding's value.
    const insertSnap = db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source)
       VALUES (?, ?, ?, 0, ?, ?)`,
    );
    insertSnap.run(userId, '2025-01-01', 999, 999, 'computed'); // pre-tracking — out of this repair's range now (BUG-003)
    insertSnap.run(userId, '2026-01-01', 999, 999, 'computed'); // wrong, should recompute to 500
    insertSnap.run(userId, '2026-06-11', 500, 500, 'computed'); // already correct
    insertSnap.run(userId, '2025-06-01', 42, 42, 'legacy'); // legacy point must survive untouched

    repairPhantomSnapshots(db, () => new Date('2026-06-11T10:00:00Z'));

    const snap = (d: string) => db.prepare('SELECT assets_minor, source FROM snapshots WHERE snapshot_date = ?')
      .get(d) as { assets_minor: number; source: string };
    // Predates the asset's first valuation — left exactly as found, not
    // recomputed to zero (that is repairPreHistoryZeroSnapshots's job).
    expect(snap('2025-01-01')).toEqual({ assets_minor: 999, source: 'computed' });
    expect(snap('2026-01-01')).toEqual({ assets_minor: 500, source: 'computed' });
    expect(snap('2026-06-11')).toEqual({ assets_minor: 500, source: 'computed' });
    expect(snap('2025-06-01')).toEqual({ assets_minor: 42, source: 'legacy' });
  });

  it('is skipped entirely for a user with legacy points but no holding ever added', () => {
    const userId = insertUser(db);
    db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source)
       VALUES (?, '2010-01-01', 500, 0, 500, 'legacy')`,
    ).run(userId);

    repairPhantomSnapshots(db, () => new Date('2026-06-11T10:00:00Z'));

    // No computed rows created for the decades between the legacy point and today.
    const computed = db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE user_id = ? AND source = 'computed'")
      .get(userId) as { n: number };
    expect(computed.n).toBe(0);
  });

  it('runs only once per install', () => {
    const userId = insertUser(db);
    db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor)
       VALUES (?, '2025-01-01', 999, 0, 999)`,
    ).run(userId);

    repairPhantomSnapshots(db, () => new Date('2026-06-11T10:00:00Z'));
    // Corrupt it again after the repair has already run and completed.
    db.prepare("UPDATE snapshots SET assets_minor = 777, net_worth_minor = 777 WHERE snapshot_date = '2025-01-01'").run();
    repairPhantomSnapshots(db, () => new Date('2026-06-11T10:00:00Z'));

    const snap = db.prepare("SELECT assets_minor FROM snapshots WHERE snapshot_date = '2025-01-01'")
      .get() as { assets_minor: number };
    expect(snap.assets_minor).toBe(777); // second call was a no-op
  });
});

describe('repairPreHistoryZeroSnapshots', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = freshDb();
  });

  it('deletes computed rows before the first valuation, leaving legacy rows and later rows intact (BUG-003)', () => {
    const userId = insertUser(db);
    const assetId = insertAsset(db, userId);
    db.prepare("INSERT INTO asset_valuations (asset_id, value_minor, source, recorded_at) VALUES (?, 500, 'manual', '2025-07-15T12:00:00.000Z')")
      .run(assetId);

    const insertSnap = db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source)
       VALUES (?, ?, ?, 0, ?, ?)`,
    );
    // The exact leftover shape from the original (pre-BUG-003-fix) repair:
    // years of £0.00 computed rows before real tracking began.
    insertSnap.run(userId, '2020-01-01', 0, 0, 'computed');
    insertSnap.run(userId, '2024-11-11', 0, 0, 'computed');
    insertSnap.run(userId, '2025-07-14', 0, 0, 'computed'); // day before the first valuation
    insertSnap.run(userId, '2025-07-15', 500, 500, 'computed'); // the first valuation's own day
    insertSnap.run(userId, '2026-06-11', 500, 500, 'computed');
    insertSnap.run(userId, '2021-01-01', 20_000_00, 20_000_00, 'legacy'); // must survive untouched

    repairPreHistoryZeroSnapshots(db);

    const dates = (db.prepare("SELECT snapshot_date, source FROM snapshots WHERE user_id = ? ORDER BY snapshot_date")
      .all(userId) as { snapshot_date: string; source: string }[]);
    expect(dates).toEqual([
      { snapshot_date: '2021-01-01', source: 'legacy' },
      { snapshot_date: '2025-07-15', source: 'computed' },
      { snapshot_date: '2026-06-11', source: 'computed' },
    ]);
  });

  it('deletes every computed row for a user with no valuation at all', () => {
    const userId = insertUser(db);
    const insertSnap = db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source)
       VALUES (?, ?, 0, 0, 0, ?)`,
    );
    insertSnap.run(userId, '2020-01-01', 'computed');
    insertSnap.run(userId, '2021-01-01', 'legacy');

    repairPreHistoryZeroSnapshots(db);

    const rows = db.prepare('SELECT snapshot_date, source FROM snapshots WHERE user_id = ?')
      .all(userId) as { snapshot_date: string; source: string }[];
    expect(rows).toEqual([{ snapshot_date: '2021-01-01', source: 'legacy' }]);
  });

  it('runs only once per install', () => {
    const userId = insertUser(db);
    const assetId = insertAsset(db, userId);
    db.prepare("INSERT INTO asset_valuations (asset_id, value_minor, source, recorded_at) VALUES (?, 500, 'manual', '2026-01-01T12:00:00.000Z')")
      .run(assetId);
    db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source)
       VALUES (?, '2020-01-01', 0, 0, 0, 'computed')`,
    ).run(userId);

    repairPreHistoryZeroSnapshots(db);
    // Re-introduce a pre-history row after the repair has already run.
    db.prepare(
      `INSERT INTO snapshots (user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source)
       VALUES (?, '2019-01-01', 0, 0, 0, 'computed')`,
    ).run(userId);
    repairPreHistoryZeroSnapshots(db);

    const row = db.prepare("SELECT 1 AS x FROM snapshots WHERE snapshot_date = '2019-01-01'").get();
    expect(row).toBeDefined(); // second call was a no-op — it wasn't cleaned up
  });
});

describe('seed', () => {
  it('creates the demo account with portfolio, history and snapshots', () => {
    const db = freshDb();
    const now = () => new Date('2026-06-11T10:00:00Z');
    seed(db, now);

    const user = db.prepare("SELECT id FROM users WHERE username = 'demo'").get() as { id: number };
    expect(user).toBeDefined();

    const counts = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(counts('SELECT COUNT(*) AS n FROM assets')).toBe(17);
    expect(counts('SELECT COUNT(*) AS n FROM liabilities')).toBe(8);
    expect(counts('SELECT COUNT(*) AS n FROM recurring_transactions')).toBe(10);
    expect(counts('SELECT COUNT(*) AS n FROM goals')).toBe(4);
    expect(counts('SELECT COUNT(*) AS n FROM snapshots')).toBe(16437); // 45 years daily
    expect(counts('SELECT COUNT(*) AS n FROM asset_valuations')).toBeGreaterThan(500);
    // precious metals entry with a metal sub-selection
    const gold = db.prepare("SELECT metal FROM assets WHERE category = 'precious_metals'").get() as
      { metal: string };
    expect(gold.metal).toBe('gold');

    // Today's snapshot must equal the sum of latest valuations.
    const snap = db
      .prepare("SELECT * FROM snapshots WHERE snapshot_date = '2026-06-11'")
      .get() as { assets_minor: number; liabilities_minor: number; net_worth_minor: number };
    expect(snap.net_worth_minor).toBe(snap.assets_minor - snap.liabilities_minor);
    expect(snap.assets_minor).toBeGreaterThan(0);
    expect(snap.liabilities_minor).toBeGreaterThan(0);
    // The demo user ends up substantially wealthy: net worth over £6M.
    expect(snap.net_worth_minor).toBeGreaterThan(600_000_000);

    // Recurring schedules start in the future (seeded values are current).
    const overdue = db
      .prepare("SELECT COUNT(*) AS n FROM recurring_transactions WHERE next_run_on <= '2026-06-11'")
      .get() as { n: number };
    expect(overdue.n).toBe(0);
  });

  it('is repeatable (resets the demo account)', () => {
    const db = freshDb();
    const now = () => new Date('2026-06-11T10:00:00Z');
    seed(db, now);
    seed(db, now);
    const n = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE username = 'demo'").get() as { n: number }).n;
    expect(n).toBe(1);
    const assets = (db.prepare('SELECT COUNT(*) AS n FROM assets').get() as { n: number }).n;
    expect(assets).toBe(17);
  });
});

function insertUser(db: DatabaseSync): number {
  return db
    .prepare("INSERT INTO users (username, password_hash, display_name) VALUES ('u1', 'x', 'U')")
    .run().lastInsertRowid as number;
}

function insertAsset(db: DatabaseSync, userId: number): number {
  return db
    .prepare("INSERT INTO assets (user_id, category, name) VALUES (?, 'cash', 'Cash')")
    .run(userId).lastInsertRowid as number;
}

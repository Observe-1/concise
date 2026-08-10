import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from './connection.js';
import { todayISO } from '../lib/dates.js';
import { recomputeSnapshotRange } from '../modules/snapshots/service.js';

/** Tracked in schema_migrations like a migration, so it only ever runs once. */
const REPAIR_ID = 'data-repair-0001-phantom-snapshots';
const PREHISTORY_REPAIR_ID = 'data-repair-0002-prehistory-zero-snapshots';

/** A user's earliest-ever valuation across every current holding, or
 *  undefined if they have never had one (recompute has nothing to anchor on). */
function firstValuationDate(db: DatabaseSync, userId: number): string | undefined {
  const row = db.prepare(
    `SELECT MIN(d) AS d FROM (
       SELECT MIN(v.recorded_at) AS d FROM asset_valuations v
         JOIN assets a ON a.id = v.asset_id WHERE a.user_id = ?
       UNION ALL
       SELECT MIN(v.recorded_at) AS d FROM liability_valuations v
         JOIN liabilities l ON l.id = v.liability_id WHERE l.user_id = ?
     )`,
  ).get(userId, userId) as { d: string | null };
  return row.d?.slice(0, 10);
}

/**
 * One-time repair for installs created before the deleteHolding fix: deleting
 * a holding used to rewrite only today's snapshot, so every earlier computed
 * snapshot kept the deleted holding's value baked in forever (BUG-001).
 * Recomputing each user's full computed range re-derives every total from the
 * valuations that actually exist now, so a deleted holding's contribution
 * disappears; legacy rows are untouched (recomputeSnapshotRange's upsert never
 * overwrites source='legacy'). Safe to run on unaffected installs too — for a
 * user who never deleted a holding this reproduces the same totals already
 * stored, at the one-time cost of recomputing them.
 *
 * Starts no earlier than the user's first-ever valuation, not their earliest
 * snapshot, and is skipped entirely for a user with no valuation at all (e.g.
 * legacy wealth points only, no holding ever added — nothing to recompute).
 * For anyone with legacy wealth points, MIN(snapshot_date) is often decades
 * before they owned anything trackable, and recomputing that whole span would
 * write a real (£0.00) computed row for every one of those days — correct per
 * recomputeSnapshotRange's contract (every day in range gets a row), but
 * those days were never meant to be in range at all. The zero rows then swamp
 * the sparse legacy points when the chart downsamples, collapsing the legacy
 * era to a flat zero line (see BUG-003 v0.1, "legacy wealth points vanish
 * after the phantom-snapshot repair"). Installs that already ran the
 * original (unbounded) version of this repair are cleaned up separately by
 * repairPreHistoryZeroSnapshots below, since this one only ever runs once.
 */
export function repairPhantomSnapshots(db: DatabaseSync, now: () => Date): void {
  const already = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get(REPAIR_ID);
  if (already) return;
  withTransaction(db, () => {
    const today = todayISO(now);
    const users = db.prepare('SELECT DISTINCT user_id FROM snapshots').all() as { user_id: number }[];
    for (const { user_id: userId } of users) {
      const row = db
        .prepare('SELECT MIN(snapshot_date) AS min FROM snapshots WHERE user_id = ?')
        .get(userId) as { min: string | null };
      if (!row.min) continue;
      const first = firstValuationDate(db, userId);
      if (!first) continue; // no holding ever existed — nothing to (re)compute
      const from = first > row.min ? first : row.min;
      recomputeSnapshotRange(db, userId, from, today);
    }
    db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(REPAIR_ID);
  });
}

/**
 * One-time cleanup for installs that already ran the original, unbounded
 * repairPhantomSnapshots (BUG-001 fix, v2.1.1): that version recomputed from
 * each user's earliest SNAPSHOT — including legacy wealth points, sometimes
 * decades before they owned anything trackable — writing a real £0.00
 * computed row for every day before their first holding ever existed
 * (BUG-003 v0.1). Deletes any computed snapshot dated before the user's
 * first-ever valuation; legacy rows are never touched. A user with no
 * valuation at all (nothing left to anchor on) has every computed row
 * removed. Runs once, tracked separately from repairPhantomSnapshots so it
 * still applies to installs where that repair has already run.
 */
export function repairPreHistoryZeroSnapshots(db: DatabaseSync): void {
  const already = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get(PREHISTORY_REPAIR_ID);
  if (already) return;
  withTransaction(db, () => {
    const users = db.prepare('SELECT DISTINCT user_id FROM snapshots').all() as { user_id: number }[];
    const delBefore = db.prepare(
      `DELETE FROM snapshots WHERE user_id = ? AND source != 'legacy' AND snapshot_date < ?`,
    );
    const delAll = db.prepare(`DELETE FROM snapshots WHERE user_id = ? AND source != 'legacy'`);
    for (const { user_id: userId } of users) {
      const first = firstValuationDate(db, userId);
      if (first) delBefore.run(userId, first);
      else delAll.run(userId);
    }
    db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(PREHISTORY_REPAIR_ID);
  });
}

import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from './connection.js';
import { todayISO } from '../lib/dates.js';
import { recomputeSnapshotRange } from '../modules/snapshots/service.js';

/** Tracked in schema_migrations like a migration, so it only ever runs once. */
const REPAIR_ID = 'data-repair-0001-phantom-snapshots';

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
      if (row.min) recomputeSnapshotRange(db, userId, row.min, today);
    }
    db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(REPAIR_ID);
  });
}

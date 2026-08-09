-- Guards against calendar-invalid snapshot_date values (e.g. '2024-04-31'),
-- which used to slip past dateStringSchema's Date.parse-based check (it
-- silently rolls overflow into the next month instead of rejecting it) and
-- corrupt date-range queries. SQLite's date() returns NULL for such strings,
-- so it never equals the original text. Existing invalid rows are dropped
-- during the rebuild — they were never a real calendar day. SQLite cannot
-- add a CHECK to an existing column, so the table is rebuilt.

CREATE TABLE snapshots_new (
  id                INTEGER PRIMARY KEY,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot_date     TEXT NOT NULL CHECK (snapshot_date = date(snapshot_date)),
  assets_minor      INTEGER NOT NULL,
  liabilities_minor INTEGER NOT NULL,
  net_worth_minor   INTEGER NOT NULL,
  source            TEXT NOT NULL DEFAULT 'computed' CHECK (source IN ('computed', 'legacy')),
  UNIQUE (user_id, snapshot_date)
);

INSERT INTO snapshots_new (id, user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source)
SELECT id, user_id, snapshot_date, assets_minor, liabilities_minor, net_worth_minor, source
FROM snapshots
WHERE snapshot_date = date(snapshot_date);

DROP TABLE snapshots;
ALTER TABLE snapshots_new RENAME TO snapshots;
CREATE INDEX idx_snapshots_user_date ON snapshots(user_id, snapshot_date);

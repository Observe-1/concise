-- Per-user preferred date display format, applied throughout the web app.
-- 'US' (MM/DD/YYYY) matches the existing default currency (USD).

ALTER TABLE settings ADD COLUMN date_format TEXT NOT NULL DEFAULT 'US'
  CHECK (date_format IN ('US','GB','ISO','DE','JP','IN'));

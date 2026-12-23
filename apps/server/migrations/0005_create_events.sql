CREATE TABLE events (
  id TEXT PRIMARY KEY,
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('timed', 'all_day')),
  start_utc TEXT,
  end_utc TEXT,
  timezone TEXT,
  start_date TEXT,
  end_date TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (
    (
      kind = 'timed'
      AND start_utc IS NOT NULL
      AND end_utc IS NOT NULL
      AND timezone IS NOT NULL
      AND start_date IS NULL
      AND end_date IS NULL
    )
    OR (
      kind = 'all_day'
      AND start_date IS NOT NULL
      AND end_date IS NOT NULL
      AND start_utc IS NULL
      AND end_utc IS NULL
      AND timezone IS NULL
    )
  ),
  UNIQUE (calendar_id, uid)
);

CREATE INDEX events_calendar ON events (calendar_id);
CREATE INDEX events_timed_range ON events (start_utc, end_utc);
CREATE INDEX events_allday_range ON events (start_date, end_date);

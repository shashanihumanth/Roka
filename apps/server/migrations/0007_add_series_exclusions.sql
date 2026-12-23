CREATE TABLE series_exclusions (
  series_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  occurrence_start TEXT NOT NULL,
  detached_event_id TEXT REFERENCES events (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (series_id, occurrence_start)
);

CREATE INDEX series_exclusions_detached ON series_exclusions (detached_event_id);

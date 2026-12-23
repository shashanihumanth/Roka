ALTER TABLE events ADD COLUMN recurrence_frequency TEXT
  CHECK (recurrence_frequency IS NULL OR recurrence_frequency IN ('daily', 'weekly', 'monthly', 'yearly'));

ALTER TABLE events ADD COLUMN recurrence_interval INTEGER
  CHECK (recurrence_interval IS NULL OR recurrence_interval >= 1);

ALTER TABLE events ADD COLUMN recurrence_weekdays TEXT;

ALTER TABLE events ADD COLUMN recurrence_end_kind TEXT
  CHECK (recurrence_end_kind IS NULL OR recurrence_end_kind IN ('never', 'until', 'after'));

ALTER TABLE events ADD COLUMN recurrence_end_date TEXT;

ALTER TABLE events ADD COLUMN recurrence_count INTEGER
  CHECK (recurrence_count IS NULL OR recurrence_count >= 1);

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  display_timezone TEXT,
  week_start TEXT NOT NULL DEFAULT 'monday' CHECK (week_start IN ('monday', 'sunday')),
  time_format TEXT NOT NULL DEFAULT '24h' CHECK (time_format IN ('12h', '24h')),
  default_view TEXT NOT NULL DEFAULT 'week' CHECK (default_view IN ('day', 'week', 'month', 'agenda'))
);

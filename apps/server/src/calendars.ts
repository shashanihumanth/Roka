import type { CalendarColorToken, CalendarSummary } from '@roka/core';
import type { Db } from './db.js';

interface CalendarRow {
  id: string;
  name: string;
  color: string;
  visible: number;
  event_count: number;
}

const SELECT_CALENDARS = `
SELECT c.id, c.name, c.color, c.visible, COUNT(e.id) AS event_count
FROM calendars c
LEFT JOIN events e ON e.calendar_id = c.id
GROUP BY c.id
ORDER BY c.created_at, c.id`;

export function listCalendars(db: Db): CalendarSummary[] {
  return db
    .prepare<[], CalendarRow>(SELECT_CALENDARS)
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color as CalendarColorToken,
      visible: row.visible === 1,
      eventCount: row.event_count,
    }));
}

export function calendarExists(db: Db, id: string): boolean {
  const row = db
    .prepare<[string], { present: number }>('SELECT 1 AS present FROM calendars WHERE id = ?')
    .get(id);
  return row !== undefined;
}

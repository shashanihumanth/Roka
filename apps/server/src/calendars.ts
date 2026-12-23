import type { CalendarColorToken, CalendarSummary } from '@roka/core';
import type { Db } from './db.js';

interface CalendarRow {
  id: string;
  name: string;
  color: string;
  visible: number;
}

const SELECT_CALENDARS = `
SELECT id, name, color, visible
FROM calendars
ORDER BY created_at, id`;

export function listCalendars(db: Db): CalendarSummary[] {
  return db
    .prepare<[], CalendarRow>(SELECT_CALENDARS)
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color as CalendarColorToken,
      visible: row.visible === 1,
      eventCount: 0,
    }));
}

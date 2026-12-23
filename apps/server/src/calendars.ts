import { randomUUID } from 'node:crypto';
import type {
  CalendarColorToken,
  CalendarCreateFields,
  CalendarPatch,
  CalendarSummary,
} from '@roka/core';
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

const SELECT_CALENDAR = `
SELECT c.id, c.name, c.color, c.visible, COUNT(e.id) AS event_count
FROM calendars c
LEFT JOIN events e ON e.calendar_id = c.id
WHERE c.id = ?
GROUP BY c.id`;

function mapRow(row: CalendarRow): CalendarSummary {
  return {
    id: row.id,
    name: row.name,
    color: row.color as CalendarColorToken,
    visible: row.visible === 1,
    eventCount: row.event_count,
  };
}

export function listCalendars(db: Db): CalendarSummary[] {
  return db.prepare<[], CalendarRow>(SELECT_CALENDARS).all().map(mapRow);
}

export function getCalendar(db: Db, id: string): CalendarSummary | undefined {
  const row = db.prepare<[string], CalendarRow>(SELECT_CALENDAR).get(id);
  return row === undefined ? undefined : mapRow(row);
}

export function calendarExists(db: Db, id: string): boolean {
  const row = db
    .prepare<[string], { present: number }>('SELECT 1 AS present FROM calendars WHERE id = ?')
    .get(id);
  return row !== undefined;
}

export function createCalendar(db: Db, fields: CalendarCreateFields): CalendarSummary {
  const id = randomUUID();
  db.prepare<[string, string, string, number]>(
    'INSERT INTO calendars (id, name, color, visible) VALUES (?, ?, ?, ?)',
  ).run(id, fields.name, fields.color, fields.visible ? 1 : 0);
  return getCalendar(db, id) as CalendarSummary;
}

export function updateCalendar(
  db: Db,
  id: string,
  patch: CalendarPatch,
): CalendarSummary | undefined {
  if (!calendarExists(db, id)) {
    return undefined;
  }
  const assignments: string[] = [];
  const values: (string | number)[] = [];
  if (patch.name !== undefined) {
    assignments.push('name = ?');
    values.push(patch.name);
  }
  if (patch.color !== undefined) {
    assignments.push('color = ?');
    values.push(patch.color);
  }
  if (patch.visible !== undefined) {
    assignments.push('visible = ?');
    values.push(patch.visible ? 1 : 0);
  }
  db.prepare<unknown[]>(
    `UPDATE calendars
     SET ${assignments.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
  ).run(...values, id);
  return getCalendar(db, id);
}

export type DeleteCalendarResult =
  { ok: true; removedEvents: number } | { ok: false; reason: 'not_found' | 'last_calendar' };

export function deleteCalendar(db: Db, id: string): DeleteCalendarResult {
  return db.transaction((): DeleteCalendarResult => {
    if (!calendarExists(db, id)) {
      return { ok: false, reason: 'not_found' };
    }
    const calendarCount = db
      .prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM calendars')
      .get()?.count;
    if ((calendarCount ?? 0) <= 1) {
      return { ok: false, reason: 'last_calendar' };
    }
    const removedEvents =
      db
        .prepare<[string], { count: number }>(
          'SELECT COUNT(*) AS count FROM events WHERE calendar_id = ?',
        )
        .get(id)?.count ?? 0;
    db.prepare<[string]>('DELETE FROM calendars WHERE id = ?').run(id);
    return { ok: true, removedEvents };
  })();
}

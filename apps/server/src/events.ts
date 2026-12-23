import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import type {
  EventCreateFields,
  EventOccurrence,
  EventRecord,
  EventUpdateFields,
} from '@roka/core';
import type { Db } from './db.js';

interface EventRow {
  id: string;
  calendar_id: string;
  uid: string;
  title: string;
  description: string;
  location: string;
  kind: string;
  start_utc: string | null;
  end_utc: string | null;
  timezone: string | null;
  start_date: string | null;
  end_date: string | null;
}

type EventInsert =
  | {
      id: string;
      uid: string;
      calendarId: string;
      title: string;
      description: string;
      location: string;
      kind: 'timed';
      startUtc: string;
      endUtc: string;
      timezone: string;
    }
  | {
      id: string;
      uid: string;
      calendarId: string;
      title: string;
      description: string;
      location: string;
      kind: 'all_day';
      startDate: string;
      endDate: string;
    };

const SELECT_EVENT_COLUMNS = `
id, calendar_id, uid, title, description, location, kind,
start_utc, end_utc, timezone, start_date, end_date`;

const SELECT_EVENT = `SELECT ${SELECT_EVENT_COLUMNS} FROM events WHERE id = ?`;

const SELECT_OCCURRENCES = `
SELECT ${SELECT_EVENT_COLUMNS}
FROM events
WHERE (kind = 'timed' AND start_utc < ? AND end_utc > ?)
   OR (kind = 'all_day' AND start_date < ? AND end_date > ?)
ORDER BY COALESCE(start_utc, start_date), id`;

function mapRow(row: EventRow): EventRecord {
  if (row.kind === 'timed') {
    return {
      id: row.id,
      uid: row.uid,
      calendarId: row.calendar_id,
      title: row.title,
      description: row.description,
      location: row.location,
      kind: 'timed',
      startUtc: row.start_utc ?? '',
      endUtc: row.end_utc ?? '',
      timezone: row.timezone ?? 'UTC',
      isSeries: false,
    };
  }
  return {
    id: row.id,
    uid: row.uid,
    calendarId: row.calendar_id,
    title: row.title,
    description: row.description,
    location: row.location,
    kind: 'all_day',
    startDate: row.start_date ?? '',
    endDate: row.end_date ?? '',
    isSeries: false,
  };
}

function mapOccurrence(row: EventRow): EventOccurrence {
  const common = {
    eventId: row.id,
    calendarId: row.calendar_id,
    title: row.title,
    description: row.description,
    location: row.location,
    isSeries: false,
  };
  if (row.kind === 'timed') {
    const startUtc = row.start_utc ?? '';
    return {
      ...common,
      occurrenceStart: startUtc,
      kind: 'timed',
      startUtc,
      endUtc: row.end_utc ?? '',
      timezone: row.timezone ?? 'UTC',
    };
  }
  const startDate = row.start_date ?? '';
  return {
    ...common,
    occurrenceStart: startDate,
    kind: 'all_day',
    startDate,
    endDate: row.end_date ?? '',
  };
}

function insertEvent(db: Db, event: EventInsert): void {
  if (event.kind === 'timed') {
    db.prepare(
      `INSERT INTO events
        (id, calendar_id, uid, title, description, location, kind,
         start_utc, end_utc, timezone, start_date, end_date)
       VALUES (?, ?, ?, ?, ?, ?, 'timed', ?, ?, ?, NULL, NULL)`,
    ).run(
      event.id,
      event.calendarId,
      event.uid,
      event.title,
      event.description,
      event.location,
      event.startUtc,
      event.endUtc,
      event.timezone,
    );
    return;
  }
  db.prepare(
    `INSERT INTO events
      (id, calendar_id, uid, title, description, location, kind,
       start_utc, end_utc, timezone, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, 'all_day', NULL, NULL, NULL, ?, ?)`,
  ).run(
    event.id,
    event.calendarId,
    event.uid,
    event.title,
    event.description,
    event.location,
    event.startDate,
    event.endDate,
  );
}

export function getEvent(db: Db, id: string): EventRecord | undefined {
  const row = db.prepare<[string], EventRow>(SELECT_EVENT).get(id);
  return row === undefined ? undefined : mapRow(row);
}

export function listOccurrences(
  db: Db,
  from: string,
  to: string,
  displayTimezone: string,
): EventOccurrence[] {
  const rangeStart = DateTime.fromISO(from, { zone: displayTimezone }).startOf('day').toUTC();
  const rangeEnd = DateTime.fromISO(to, { zone: displayTimezone }).startOf('day').toUTC();
  const rows = db
    .prepare<[string, string, string, string], EventRow>(SELECT_OCCURRENCES)
    .all(rangeEnd.toISO() ?? '', rangeStart.toISO() ?? '', to, from);
  return rows.map(mapOccurrence);
}

export function createEvent(db: Db, fields: EventCreateFields): EventRecord {
  const id = randomUUID();
  const uid = `${randomUUID()}@roka.local`;
  if (fields.kind === 'timed') {
    insertEvent(db, {
      id,
      uid,
      calendarId: fields.calendarId,
      title: fields.title,
      description: fields.description,
      location: fields.location,
      kind: 'timed',
      startUtc: fields.startUtc,
      endUtc: fields.endUtc,
      timezone: fields.timezone,
    });
  } else {
    insertEvent(db, {
      id,
      uid,
      calendarId: fields.calendarId,
      title: fields.title,
      description: fields.description,
      location: fields.location,
      kind: 'all_day',
      startDate: fields.startDate,
      endDate: fields.endDate,
    });
  }
  return getEvent(db, id) as EventRecord;
}

export function updateEvent(
  db: Db,
  id: string,
  fields: EventUpdateFields,
): EventRecord | undefined {
  if (fields.kind === 'timed') {
    db.prepare(
      `UPDATE events
       SET calendar_id = ?, title = ?, description = ?, location = ?, kind = 'timed',
           start_utc = ?, end_utc = ?, timezone = ?, start_date = NULL, end_date = NULL,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).run(
      fields.calendarId,
      fields.title,
      fields.description,
      fields.location,
      fields.startUtc,
      fields.endUtc,
      fields.timezone,
      id,
    );
  } else {
    db.prepare(
      `UPDATE events
       SET calendar_id = ?, title = ?, description = ?, location = ?, kind = 'all_day',
           start_utc = NULL, end_utc = NULL, timezone = NULL, start_date = ?, end_date = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).run(
      fields.calendarId,
      fields.title,
      fields.description,
      fields.location,
      fields.startDate,
      fields.endDate,
      id,
    );
  }
  return getEvent(db, id);
}

export function deleteEvent(db: Db, id: string): EventRecord | undefined {
  const existing = getEvent(db, id);
  if (existing === undefined) {
    return undefined;
  }
  db.prepare<[string]>('DELETE FROM events WHERE id = ?').run(id);
  return existing;
}

export function restoreEvent(db: Db, event: EventRecord): EventRecord {
  if (event.kind === 'timed') {
    insertEvent(db, {
      id: event.id,
      uid: event.uid,
      calendarId: event.calendarId,
      title: event.title,
      description: event.description,
      location: event.location,
      kind: 'timed',
      startUtc: event.startUtc,
      endUtc: event.endUtc,
      timezone: event.timezone,
    });
  } else {
    insertEvent(db, {
      id: event.id,
      uid: event.uid,
      calendarId: event.calendarId,
      title: event.title,
      description: event.description,
      location: event.location,
      kind: 'all_day',
      startDate: event.startDate,
      endDate: event.endDate,
    });
  }
  return getEvent(db, event.id) as EventRecord;
}

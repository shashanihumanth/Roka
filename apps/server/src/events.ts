import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import {
  generateRecurrenceDates,
  resolveSeriesOccurrence,
  seriesStartDate,
  type EventCreateFields,
  type EventOccurrence,
  type EventRecord,
  type EventSearchResult,
  type EventTiming,
  type EventUpdateFields,
  type RecurrenceEnd,
  type RecurrenceFrequency,
  type RecurrenceRule,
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
  recurrence_frequency: string | null;
  recurrence_interval: number | null;
  recurrence_weekdays: string | null;
  recurrence_end_kind: string | null;
  recurrence_end_date: string | null;
  recurrence_count: number | null;
}

type EventInsert = {
  id: string;
  uid: string;
  calendarId: string;
  title: string;
  description: string;
  location: string;
  recurrence: RecurrenceRule | null;
} & EventTiming;

const SELECT_EVENT_COLUMNS = `
id, calendar_id, uid, title, description, location, kind,
start_utc, end_utc, timezone, start_date, end_date,
recurrence_frequency, recurrence_interval, recurrence_weekdays,
recurrence_end_kind, recurrence_end_date, recurrence_count`;

const SELECT_EVENT = `SELECT ${SELECT_EVENT_COLUMNS} FROM events WHERE id = ?`;

const SELECT_STANDALONE_OCCURRENCES = `
SELECT ${SELECT_EVENT_COLUMNS}
FROM events
WHERE recurrence_frequency IS NULL
  AND (
    (kind = 'timed' AND start_utc < ? AND end_utc > ?)
    OR (kind = 'all_day' AND start_date < ? AND end_date > ?)
  )
ORDER BY COALESCE(start_utc, start_date), id`;

const SELECT_SERIES = `
SELECT ${SELECT_EVENT_COLUMNS}
FROM events
WHERE recurrence_frequency IS NOT NULL
ORDER BY id`;

const SELECT_SEARCH_ROWS = `
SELECT e.id, e.calendar_id, e.uid, e.title, e.description, e.location, e.kind,
  e.start_utc, e.end_utc, e.timezone, e.start_date, e.end_date,
  e.recurrence_frequency, e.recurrence_interval, e.recurrence_weekdays,
  e.recurrence_end_kind, e.recurrence_end_date, e.recurrence_count,
  c.name AS calendar_name
FROM events e
JOIN calendars c ON c.id = e.calendar_id
ORDER BY e.id`;

const MAX_SEARCH_DATE = '9999-12-31';

const RECURRENCE_FREQUENCIES: readonly RecurrenceFrequency[] = [
  'daily',
  'weekly',
  'monthly',
  'yearly',
];

const RECURRENCE_END_KINDS: readonly string[] = ['never', 'until', 'after'];

interface RecurrenceColumns {
  frequency: string | null;
  interval: number | null;
  weekdays: string | null;
  endKind: string | null;
  endDate: string | null;
  count: number | null;
}

function recurrenceColumns(rule: RecurrenceRule | null): RecurrenceColumns {
  if (rule === null) {
    return {
      frequency: null,
      interval: null,
      weekdays: null,
      endKind: null,
      endDate: null,
      count: null,
    };
  }
  return {
    frequency: rule.frequency,
    interval: rule.interval,
    weekdays:
      rule.frequency === 'weekly' && rule.weekdays !== null ? rule.weekdays.join(',') : null,
    endKind: rule.end.kind,
    endDate: rule.end.kind === 'until' ? rule.end.date : null,
    count: rule.end.kind === 'after' ? rule.end.count : null,
  };
}

function mapRecurrence(row: EventRow): RecurrenceRule | null {
  const frequency = row.recurrence_frequency;
  const endKind = row.recurrence_end_kind;
  if (
    frequency === null ||
    !(RECURRENCE_FREQUENCIES as readonly string[]).includes(frequency) ||
    endKind === null ||
    !RECURRENCE_END_KINDS.includes(endKind)
  ) {
    return null;
  }

  const weekdays =
    frequency === 'weekly' && row.recurrence_weekdays !== null && row.recurrence_weekdays !== ''
      ? row.recurrence_weekdays
          .split(',')
          .filter((part) => part.length > 0)
          .map((part) => Number(part))
      : null;

  let end: RecurrenceEnd;
  if (endKind === 'until') {
    end = { kind: 'until', date: row.recurrence_end_date ?? '' };
  } else if (endKind === 'after') {
    end = { kind: 'after', count: row.recurrence_count ?? 1 };
  } else {
    end = { kind: 'never' };
  }

  return {
    frequency: frequency as RecurrenceFrequency,
    interval: row.recurrence_interval ?? 1,
    weekdays,
    end,
  };
}

function mapRow(row: EventRow): EventRecord {
  const recurrence = mapRecurrence(row);
  const common = {
    id: row.id,
    uid: row.uid,
    calendarId: row.calendar_id,
    title: row.title,
    description: row.description,
    location: row.location,
    isSeries: recurrence !== null,
    recurrence,
  };
  if (row.kind === 'timed') {
    return {
      ...common,
      kind: 'timed',
      startUtc: row.start_utc ?? '',
      endUtc: row.end_utc ?? '',
      timezone: row.timezone ?? 'UTC',
    };
  }
  return {
    ...common,
    kind: 'all_day',
    startDate: row.start_date ?? '',
    endDate: row.end_date ?? '',
  };
}

function timingOf(record: EventRecord): EventTiming {
  if (record.kind === 'timed') {
    return {
      kind: 'timed',
      startUtc: record.startUtc,
      endUtc: record.endUtc,
      timezone: record.timezone,
    };
  }
  return { kind: 'all_day', startDate: record.startDate, endDate: record.endDate };
}

function occurrenceFromRecord(record: EventRecord, timing: EventTiming): EventOccurrence {
  const common = {
    eventId: record.id,
    calendarId: record.calendarId,
    title: record.title,
    description: record.description,
    location: record.location,
    isSeries: record.isSeries,
    recurrence: record.recurrence,
  };
  if (timing.kind === 'timed') {
    return {
      ...common,
      occurrenceStart: timing.startUtc,
      kind: 'timed',
      startUtc: timing.startUtc,
      endUtc: timing.endUtc,
      timezone: timing.timezone,
    };
  }
  return {
    ...common,
    occurrenceStart: timing.startDate,
    kind: 'all_day',
    startDate: timing.startDate,
    endDate: timing.endDate,
  };
}

function mapOccurrence(row: EventRow): EventOccurrence {
  const record = mapRow(row);
  return occurrenceFromRecord(record, timingOf(record));
}

function insertEvent(db: Db, event: EventInsert): void {
  const recurrence = recurrenceColumns(event.recurrence);
  if (event.kind === 'timed') {
    db.prepare(
      `INSERT INTO events
        (id, calendar_id, uid, title, description, location, kind,
         start_utc, end_utc, timezone, start_date, end_date,
         recurrence_frequency, recurrence_interval, recurrence_weekdays,
         recurrence_end_kind, recurrence_end_date, recurrence_count)
       VALUES (?, ?, ?, ?, ?, ?, 'timed', ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)`,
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
      recurrence.frequency,
      recurrence.interval,
      recurrence.weekdays,
      recurrence.endKind,
      recurrence.endDate,
      recurrence.count,
    );
    return;
  }
  db.prepare(
    `INSERT INTO events
      (id, calendar_id, uid, title, description, location, kind,
       start_utc, end_utc, timezone, start_date, end_date,
       recurrence_frequency, recurrence_interval, recurrence_weekdays,
       recurrence_end_kind, recurrence_end_date, recurrence_count)
     VALUES (?, ?, ?, ?, ?, ?, 'all_day', NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    event.id,
    event.calendarId,
    event.uid,
    event.title,
    event.description,
    event.location,
    event.startDate,
    event.endDate,
    recurrence.frequency,
    recurrence.interval,
    recurrence.weekdays,
    recurrence.endKind,
    recurrence.endDate,
    recurrence.count,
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
  const rangeStartIso = rangeStart.toISO() ?? '';
  const rangeEndIso = rangeEnd.toISO() ?? '';
  const rangeStartMs = rangeStart.toMillis();
  const rangeEndMs = rangeEnd.toMillis();

  const standaloneRows = db
    .prepare<[string, string, string, string], EventRow>(SELECT_STANDALONE_OCCURRENCES)
    .all(rangeEndIso, rangeStartIso, to, from);
  const occurrences = standaloneRows.map(mapOccurrence);

  const seriesRows = db.prepare<[], EventRow>(SELECT_SERIES).all();
  for (const row of seriesRows) {
    const record = mapRow(row);
    const rule = record.recurrence;
    if (rule === null) {
      continue;
    }
    const startDate = seriesStartDate(record);

    if (record.kind === 'timed') {
      const durationMs =
        DateTime.fromISO(record.endUtc, { zone: 'utc' }).toMillis() -
        DateTime.fromISO(record.startUtc, { zone: 'utc' }).toMillis();
      const searchFrom = DateTime.fromMillis(rangeStartMs - Math.max(0, durationMs), {
        zone: record.timezone,
      })
        .minus({ days: 1 })
        .toISODate();
      const searchTo = DateTime.fromMillis(rangeEndMs, { zone: record.timezone })
        .plus({ days: 1 })
        .toISODate();
      if (searchFrom === null || searchTo === null) {
        continue;
      }
      for (const occurrenceDate of generateRecurrenceDates(rule, startDate, searchFrom, searchTo)) {
        const timing = resolveSeriesOccurrence(record, occurrenceDate.date);
        if (timing.kind !== 'timed') {
          continue;
        }
        const startMs = DateTime.fromISO(timing.startUtc, { zone: 'utc' }).toMillis();
        const endMs = DateTime.fromISO(timing.endUtc, { zone: 'utc' }).toMillis();
        if (endMs <= rangeStartMs || startMs >= rangeEndMs) {
          continue;
        }
        occurrences.push(occurrenceFromRecord(record, timing));
      }
      continue;
    }

    const seriesStart = DateTime.fromISO(record.startDate, { zone: 'utc' });
    const seriesEnd = DateTime.fromISO(record.endDate, { zone: 'utc' });
    const daySpan = Math.max(1, Math.round(seriesEnd.diff(seriesStart, 'days').days));
    const searchFrom = DateTime.fromISO(from, { zone: 'utc' }).minus({ days: daySpan }).toISODate();
    const searchTo = DateTime.fromISO(to, { zone: 'utc' }).minus({ days: 1 }).toISODate();
    if (searchFrom === null || searchTo === null) {
      continue;
    }
    for (const occurrenceDate of generateRecurrenceDates(rule, startDate, searchFrom, searchTo)) {
      const timing = resolveSeriesOccurrence(record, occurrenceDate.date);
      if (timing.kind !== 'all_day') {
        continue;
      }
      if (timing.endDate <= from || timing.startDate >= to) {
        continue;
      }
      occurrences.push(occurrenceFromRecord(record, timing));
    }
  }

  occurrences.sort(
    (left, right) =>
      left.occurrenceStart.localeCompare(right.occurrenceStart) ||
      left.eventId.localeCompare(right.eventId),
  );
  return occurrences;
}

interface SearchRow extends EventRow {
  calendar_name: string;
}

function occurrenceStartMs(occurrence: EventOccurrence, displayTimezone: string): number {
  if (occurrence.kind === 'timed') {
    return DateTime.fromISO(occurrence.startUtc, { zone: 'utc' }).toMillis();
  }
  return DateTime.fromISO(occurrence.startDate, { zone: displayTimezone })
    .startOf('day')
    .toMillis();
}

function isOccurrenceUpcoming(
  occurrence: EventOccurrence,
  displayTimezone: string,
  now: DateTime,
): boolean {
  if (occurrence.kind === 'timed') {
    return DateTime.fromISO(occurrence.endUtc, { zone: 'utc' }).toMillis() > now.toMillis();
  }
  const today = now.setZone(displayTimezone).toISODate() ?? '';
  return occurrence.endDate > today;
}

function searchHorizon(fromDate: string, rule: RecurrenceRule): string {
  const from = DateTime.fromISO(fromDate, { zone: 'utc' });
  let candidate: DateTime;
  switch (rule.frequency) {
    case 'daily':
      candidate = from.plus({ days: rule.interval + 2 });
      break;
    case 'weekly':
      candidate = from.plus({ days: rule.interval * 7 + 14 });
      break;
    case 'monthly':
      candidate = from.plus({ months: rule.interval * 12 + 24 });
      break;
    case 'yearly':
      candidate = from.plus({ years: rule.interval * 4 + 8 });
      break;
  }
  const date = candidate.toISODate();
  if (date === null || date > MAX_SEARCH_DATE) {
    return MAX_SEARCH_DATE;
  }
  return date;
}

function nextSeriesOccurrence(
  record: EventRecord,
  rule: RecurrenceRule,
  displayTimezone: string,
  now: DateTime,
): EventOccurrence | null {
  const seriesStart = seriesStartDate(record);
  const startDay = DateTime.fromISO(seriesStart, { zone: 'utc' }).startOf('day');

  if (record.kind === 'timed') {
    const durationMs = Math.max(
      0,
      DateTime.fromISO(record.endUtc, { zone: 'utc' }).toMillis() -
        DateTime.fromISO(record.startUtc, { zone: 'utc' }).toMillis(),
    );
    const fromDate = DateTime.fromMillis(now.toMillis() - durationMs, { zone: record.timezone })
      .minus({ days: 1 })
      .toISODate();
    if (fromDate === null) {
      return null;
    }
    const searchFrom = fromDate < seriesStart ? seriesStart : fromDate;
    const searchTo = searchHorizon(searchFrom, rule);
    for (const occurrenceDate of generateRecurrenceDates(rule, seriesStart, searchFrom, searchTo)) {
      const timing = resolveSeriesOccurrence(record, occurrenceDate.date);
      if (timing.kind !== 'timed') {
        continue;
      }
      if (DateTime.fromISO(timing.endUtc, { zone: 'utc' }).toMillis() > now.toMillis()) {
        return occurrenceFromRecord(record, timing);
      }
    }
    return null;
  }

  const today = now.setZone(displayTimezone).toISODate();
  if (today === null) {
    return null;
  }
  const seriesEnd = DateTime.fromISO(record.endDate, { zone: 'utc' });
  const daySpan = Math.max(1, Math.round(seriesEnd.diff(startDay, 'days').days));
  const fromDate = DateTime.fromISO(today, { zone: 'utc' }).minus({ days: daySpan }).toISODate();
  if (fromDate === null) {
    return null;
  }
  const searchFrom = fromDate < seriesStart ? seriesStart : fromDate;
  const searchTo = searchHorizon(searchFrom, rule);
  for (const occurrenceDate of generateRecurrenceDates(rule, seriesStart, searchFrom, searchTo)) {
    const timing = resolveSeriesOccurrence(record, occurrenceDate.date);
    if (timing.kind !== 'all_day') {
      continue;
    }
    if (timing.endDate > today) {
      return occurrenceFromRecord(record, timing);
    }
  }
  return null;
}

function compareSearchResults(
  left: EventSearchResult,
  right: EventSearchResult,
  displayTimezone: string,
): number {
  if (left.upcoming !== right.upcoming) {
    return left.upcoming ? -1 : 1;
  }
  const leftMs =
    left.occurrence === null ? null : occurrenceStartMs(left.occurrence, displayTimezone);
  const rightMs =
    right.occurrence === null ? null : occurrenceStartMs(right.occurrence, displayTimezone);
  if (leftMs !== null && rightMs !== null && leftMs !== rightMs) {
    return left.upcoming ? leftMs - rightMs : rightMs - leftMs;
  }
  if (leftMs === null && rightMs !== null) {
    return 1;
  }
  if (leftMs !== null && rightMs === null) {
    return -1;
  }
  return left.title.localeCompare(right.title) || left.eventId.localeCompare(right.eventId);
}

/**
 * Searches titles, locations, and descriptions of every stored event and
 * series across all calendars, including hidden ones. A series appears once,
 * with its next upcoming occurrence. Upcoming results come first in ascending
 * occurrence order, followed by results with no upcoming occurrence.
 */
export function searchEvents(
  db: Db,
  query: string,
  displayTimezone: string,
  now: DateTime = DateTime.now(),
): EventSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [];
  }

  const rows = db.prepare<[], SearchRow>(SELECT_SEARCH_ROWS).all();
  const results: EventSearchResult[] = [];
  for (const row of rows) {
    const fields = [row.title, row.location, row.description];
    if (!fields.some((field) => field.toLowerCase().includes(needle))) {
      continue;
    }
    const record = mapRow(row);
    const rule = record.recurrence;
    const base = {
      eventId: record.id,
      calendarId: record.calendarId,
      calendarName: row.calendar_name,
      title: record.title,
      kind: record.kind,
      isSeries: rule !== null,
      location: record.location,
      description: record.description,
    };
    if (rule === null) {
      const occurrence = occurrenceFromRecord(record, timingOf(record));
      results.push({
        ...base,
        occurrence,
        upcoming: isOccurrenceUpcoming(occurrence, displayTimezone, now),
      });
      continue;
    }
    const occurrence = nextSeriesOccurrence(record, rule, displayTimezone, now);
    results.push({ ...base, occurrence, upcoming: occurrence !== null });
  }

  results.sort((left, right) => compareSearchResults(left, right, displayTimezone));
  return results;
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
      recurrence: fields.recurrence,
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
      recurrence: fields.recurrence,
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
  const recurrence = recurrenceColumns(fields.recurrence);
  if (fields.kind === 'timed') {
    db.prepare(
      `UPDATE events
       SET calendar_id = ?, title = ?, description = ?, location = ?, kind = 'timed',
           start_utc = ?, end_utc = ?, timezone = ?, start_date = NULL, end_date = NULL,
           recurrence_frequency = ?, recurrence_interval = ?, recurrence_weekdays = ?,
           recurrence_end_kind = ?, recurrence_end_date = ?, recurrence_count = ?,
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
      recurrence.frequency,
      recurrence.interval,
      recurrence.weekdays,
      recurrence.endKind,
      recurrence.endDate,
      recurrence.count,
      id,
    );
  } else {
    db.prepare(
      `UPDATE events
       SET calendar_id = ?, title = ?, description = ?, location = ?, kind = 'all_day',
           start_utc = NULL, end_utc = NULL, timezone = NULL, start_date = ?, end_date = ?,
           recurrence_frequency = ?, recurrence_interval = ?, recurrence_weekdays = ?,
           recurrence_end_kind = ?, recurrence_end_date = ?, recurrence_count = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).run(
      fields.calendarId,
      fields.title,
      fields.description,
      fields.location,
      fields.startDate,
      fields.endDate,
      recurrence.frequency,
      recurrence.interval,
      recurrence.weekdays,
      recurrence.endKind,
      recurrence.endDate,
      recurrence.count,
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
      recurrence: event.recurrence,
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
      recurrence: event.recurrence,
      kind: 'all_day',
      startDate: event.startDate,
      endDate: event.endDate,
    });
  }
  return getEvent(db, event.id) as EventRecord;
}

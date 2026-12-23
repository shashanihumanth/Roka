import type { CalendarSummary } from './calendars.js';
import type { EventRecord, EventTiming } from './events.js';
import type { RecurrenceRule } from './recurrence.js';

/**
 * A calendar event in the library-neutral shape used by the iCalendar
 * adapter. Exclusions hold occurrence identities: a UTC instant for a timed
 * series and an ISO date for an all-day series.
 */
export interface ICalendarEventData {
  uid: string;
  title: string;
  description: string;
  location: string;
  timing: EventTiming;
  recurrence: RecurrenceRule | null;
  exclusions: string[];
}

/** Maps a stored event and its excluded occurrence dates to adapter fields. */
export function eventToICalendarData(
  record: EventRecord,
  excludedOccurrences: readonly string[],
): ICalendarEventData {
  const timing: EventTiming =
    record.kind === 'timed'
      ? {
          kind: 'timed',
          startUtc: record.startUtc,
          endUtc: record.endUtc,
          timezone: record.timezone,
        }
      : { kind: 'all_day', startDate: record.startDate, endDate: record.endDate };
  return {
    uid: record.uid,
    title: record.title,
    description: record.description,
    location: record.location,
    timing,
    recurrence: record.recurrence,
    exclusions: [...excludedOccurrences].sort(),
  };
}

const MAX_FILENAME_STEM_LENGTH = 80;

/**
 * Reduces a calendar name to a filename-safe ASCII stem that cannot break a
 * download header or a zip entry path.
 */
export function sanitiseFilenamePart(value: string): string {
  const stem = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_FILENAME_STEM_LENGTH)
    .replace(/-+$/g, '');
  return stem.length > 0 ? stem : 'calendar';
}

/** The download filename for one calendar's `.ics` export. */
export function calendarExportFilename(calendarName: string): string {
  return `${sanitiseFilenamePart(calendarName)}.ics`;
}

/** What happened to one uploaded file during an import. */
export interface ImportFileReport {
  /** The uploaded file's name, or the `.ics` entry's name inside a `.zip`. */
  filename: string;
  /** The calendar the file went into; null when the file failed. */
  calendar: CalendarSummary | null;
  /** Count of events added to the calendar. */
  created: number;
  /** Count of VEVENTs skipped because their UID is already in the calendar or repeats in the file. */
  skipped: number;
  /** Count of VEVENTs skipped because their recurrence or timed timezone cannot be represented. */
  unsupported: number;
  /** Why the whole file could not be imported, or null when it was read. */
  error: string | null;
  /** Details about ignored iCalendar parts and skipped unsupported events. */
  notes: string[];
}

/** The result of `POST /api/import`, with per-file details and totals. */
export interface ImportReport {
  files: ImportFileReport[];
  /** Calendars created from files, in import order. */
  createdCalendars: CalendarSummary[];
  created: number;
  skipped: number;
  unsupported: number;
}

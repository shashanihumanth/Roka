import type { EventRecord, EventTiming } from './events.js';
import type { RecurrenceRule } from './recurrence.js';

/**
 * A calendar event in the library-neutral shape used by the iCalendar
 * adapter. Exclusion dates are local occurrence dates in the event timezone.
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
  excludedDates: readonly string[],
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
    exclusions: [...excludedDates].sort(),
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

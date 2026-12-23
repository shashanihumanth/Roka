import { getVtimezoneComponent } from '@touch4it/ical-timezones';
import { ICalCalendar, type ICalEventData, type ICalRepeatingOptions } from 'ical-generator';
import { DateTime } from 'luxon';
import ical, { type VEvent } from 'node-ical';
import {
  isValidTimeZone,
  resolveSeriesOccurrence,
  type EventTiming,
  type ICalendarEventData,
  type RecurrenceEnd,
  type RecurrenceFrequency,
  type RecurrenceRule,
} from '@roka/core';

/** One calendar ready for serialisation to iCalendar. */
export interface CalendarExport {
  name: string;
  events: ICalendarEventData[];
}

/** The supported contents read back from an iCalendar file. */
export interface ParsedCalendar {
  name: string | null;
  events: ICalendarEventData[];
}

const WEEKDAY_CODES: Readonly<Record<number, string>> = {
  1: 'MO',
  2: 'TU',
  3: 'WE',
  4: 'TH',
  5: 'FR',
  6: 'SA',
  7: 'SU',
};

const ISO_WEEKDAYS: Readonly<Record<string, number>> = {
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
  SU: 7,
};

/**
 * Removes the TZURL pointer that the bundled timezone definitions carry, so
 * the exported file never invites another application to fetch a URL.
 */
function vtimezoneFor(timezone: string): string | null {
  const component = getVtimezoneComponent(timezone);
  if (component === null) {
    return null;
  }
  return component
    .replace(/^TZURL:.*(?:\r?\n|$)/gm, '')
    .replace(/^TZID:.*(?:\r?\n|$)/m, `TZID:${timezone}\r\n`);
}

function repeatingFor(
  rule: RecurrenceRule,
  timing: EventTiming,
  exclusions: readonly string[],
): ICalRepeatingOptions {
  const repeating: ICalRepeatingOptions = {
    freq: rule.frequency.toUpperCase() as ICalRepeatingOptions['freq'],
    interval: rule.interval,
  };
  if (rule.weekdays !== null) {
    repeating.byDay = rule.weekdays.map(
      (weekday) => WEEKDAY_CODES[weekday] ?? 'MO',
    ) as unknown as NonNullable<ICalRepeatingOptions['byDay']>;
  }
  if (rule.end.kind === 'after') {
    repeating.count = rule.end.count;
  } else if (rule.end.kind === 'until') {
    repeating.until =
      timing.kind === 'all_day'
        ? DateTime.fromISO(rule.end.date, { zone: 'utc' })
        : DateTime.fromISO(rule.end.date, { zone: timing.timezone }).endOf('day');
  }
  if (exclusions.length > 0) {
    repeating.exclude = exclusions.map((date) => {
      if (timing.kind === 'all_day') {
        return DateTime.fromISO(date, { zone: 'utc' });
      }
      const occurrence = resolveSeriesOccurrence(timing, date);
      if (occurrence.kind !== 'timed') {
        throw new Error(`The excluded occurrence "${date}" could not be resolved.`);
      }
      return DateTime.fromISO(occurrence.startUtc, { zone: 'utc' }).setZone(timing.timezone);
    });
  }
  return repeating;
}

function eventFor(event: ICalendarEventData): ICalEventData {
  const common = {
    id: event.uid,
    summary: event.title,
    description: event.description.length > 0 ? event.description : null,
    location: event.location.length > 0 ? event.location : null,
  };
  if (event.timing.kind === 'all_day') {
    const repeating =
      event.recurrence === null
        ? null
        : repeatingFor(event.recurrence, event.timing, event.exclusions);
    return {
      ...common,
      allDay: true,
      start: DateTime.fromISO(event.timing.startDate, { zone: 'utc' }),
      end: DateTime.fromISO(event.timing.endDate, { zone: 'utc' }),
      ...(repeating === null ? {} : { repeating }),
    };
  }
  const repeating =
    event.recurrence === null
      ? null
      : repeatingFor(event.recurrence, event.timing, event.exclusions);
  return {
    ...common,
    timezone: event.timing.timezone,
    start: DateTime.fromISO(event.timing.startUtc, { zone: 'utc' }).setZone(event.timing.timezone),
    end: DateTime.fromISO(event.timing.endUtc, { zone: 'utc' }).setZone(event.timing.timezone),
    ...(repeating === null ? {} : { repeating }),
  };
}

/** Writes one calendar as an RFC 5545 iCalendar file with CRLF line endings. */
export function writeICalendar(calendar: CalendarExport): string {
  const generator = new ICalCalendar({
    name: calendar.name,
    prodId: { company: 'Roka', product: 'Roka', language: 'EN' },
  });
  generator.timezone({ name: null, generator: vtimezoneFor });
  for (const event of calendar.events) {
    generator.createEvent(eventFor(event));
  }
  return generator.toString();
}

function parameterText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'object' && value !== null && 'val' in value) {
    const text = value.val;
    if (typeof text === 'string') {
      return text;
    }
  }
  return '';
}

function localDateString(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localDateOfInstant(date: Date, timezone: string): string {
  const formatted = DateTime.fromJSDate(date, { zone: 'utc' }).setZone(timezone).toISODate();
  if (formatted === null) {
    throw new Error('The occurrence date could not be read from the iCalendar file.');
  }
  return formatted;
}

function timezoneFor(start: Date & { tz?: string }): string {
  const timezone = start.tz;
  if (timezone === undefined || timezone === 'Etc/UTC') {
    return 'UTC';
  }
  if (!isValidTimeZone(timezone)) {
    throw new Error(`The iCalendar timezone "${timezone}" is not an IANA time zone.`);
  }
  return timezone;
}

function untilDate(raw: unknown, timing: EventTiming): string {
  let value: DateTime;
  if (typeof raw === 'string') {
    value = DateTime.fromISO(raw, { zone: 'utc' });
  } else if (raw instanceof Date) {
    value = DateTime.fromJSDate(raw, { zone: 'utc' });
  } else {
    throw new Error('The recurrence UNTIL value could not be read.');
  }
  if (!value.isValid) {
    throw new Error('The recurrence UNTIL value could not be read.');
  }
  const date =
    timing.kind === 'all_day'
      ? value.setZone('utc').toISODate()
      : value.setZone(timing.timezone).toISODate();
  if (date === null) {
    throw new Error('The recurrence UNTIL date could not be read.');
  }
  return date;
}

function frequencyOf(raw: unknown): RecurrenceFrequency {
  if (typeof raw === 'string') {
    const frequency = raw.toLowerCase();
    if (
      frequency === 'daily' ||
      frequency === 'weekly' ||
      frequency === 'monthly' ||
      frequency === 'yearly'
    ) {
      return frequency;
    }
  }
  throw new Error('The iCalendar recurrence frequency is not supported.');
}

function recurrenceFor(event: VEvent, timing: EventTiming): RecurrenceRule | null {
  const rule = event.rrule;
  if (rule === undefined) {
    return null;
  }
  const options = rule.options;
  const frequency = frequencyOf(options['freq']);
  const rawInterval = options['interval'];
  const interval = typeof rawInterval === 'number' ? rawInterval : 1;
  if (!Number.isInteger(interval) || interval < 1) {
    throw new Error('The iCalendar recurrence interval is not supported.');
  }

  let weekdays: number[] | null = null;
  if (frequency === 'weekly') {
    const rawDays = options['byday'] ?? options['byweekday'];
    const days =
      typeof rawDays === 'string'
        ? [rawDays]
        : Array.isArray(rawDays)
          ? (rawDays as unknown[])
          : [];
    const parsed = new Set<number>();
    for (const day of days) {
      if (typeof day !== 'string') {
        throw new Error('The iCalendar recurrence weekday is not supported.');
      }
      const weekday = ISO_WEEKDAYS[day.toUpperCase()];
      if (weekday === undefined) {
        throw new Error('The iCalendar recurrence weekday is not supported.');
      }
      parsed.add(weekday);
    }
    weekdays = parsed.size > 0 ? [...parsed].sort((left, right) => left - right) : null;
  }

  let end: RecurrenceEnd;
  const rawCount = options['count'];
  if (typeof rawCount === 'number') {
    end = { kind: 'after', count: rawCount };
  } else if (options['until'] !== undefined) {
    end = { kind: 'until', date: untilDate(options['until'], timing) };
  } else {
    end = { kind: 'never' };
  }

  return { frequency, interval, weekdays, end };
}

function exclusionsFor(event: VEvent, timing: EventTiming): string[] {
  if (event.exdate === undefined) {
    return [];
  }
  const dates = new Set<string>();
  for (const value of Object.values(event.exdate)) {
    if (value === undefined) {
      continue;
    }
    dates.add(
      timing.kind === 'all_day'
        ? localDateString(value)
        : localDateOfInstant(value, timing.timezone),
    );
  }
  return [...dates].sort();
}

function parseEvent(event: VEvent): ICalendarEventData {
  if (event.uid.length === 0) {
    throw new Error('A VEVENT in the iCalendar file is missing its UID.');
  }
  const common = {
    uid: event.uid,
    title: parameterText(event.summary),
    description: parameterText(event.description),
    location: parameterText(event.location),
  };

  let timing: EventTiming;
  if (event.datetype === 'date') {
    if (event.end === undefined) {
      throw new Error('An all-day VEVENT in the iCalendar file is missing its end date.');
    }
    timing = {
      kind: 'all_day',
      startDate: localDateString(event.start),
      endDate: localDateString(event.end),
    };
  } else {
    if (event.end === undefined) {
      throw new Error('A timed VEVENT in the iCalendar file is missing its end.');
    }
    timing = {
      kind: 'timed',
      startUtc: event.start.toISOString(),
      endUtc: event.end.toISOString(),
      timezone: timezoneFor(event.start),
    };
  }

  return {
    ...common,
    timing,
    recurrence: recurrenceFor(event, timing),
    exclusions: exclusionsFor(event, timing),
  };
}

/**
 * Reads the supported iCalendar fields back into the adapter's domain shape.
 * Excluded occurrences and detached events are ordinary EXDATEs and standalone
 * VEVENTs here; the import ticket turns them into Roka records.
 */
export function parseICalendar(text: string): ParsedCalendar {
  const data = ical.sync.parseICS(text);
  const events: ICalendarEventData[] = [];
  for (const component of Object.values(data)) {
    if (component === undefined || component.type !== 'VEVENT') {
      continue;
    }
    events.push(parseEvent(component));
  }
  return { name: data.vcalendar?.['WR-CALNAME'] ?? null, events };
}

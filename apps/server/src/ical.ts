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

/** A whole-file problem that prevents an uploaded iCalendar file from being read. */
export class ICalendarImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ICalendarImportError';
  }
}

/** A single event whose recurrence or timed timezone Roka cannot represent. */
class UnsupportedICalendarEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedICalendarEventError';
  }
}

/** One VEVENT read from an imported file, before it becomes a Roka record. */
export interface ImportedICalendarEvent {
  outcome: 'event' | 'unsupported';
  uid: string | null;
  title: string;
  hasRecurrenceId: boolean;
  recurrenceId: Date | null;
  reason: string | null;
  event: ICalendarEventData | null;
}

/** The supported parts of an uploaded iCalendar file. */
export interface ImportedICalendar {
  name: string | null;
  events: ImportedICalendarEvent[];
  ignored: {
    valarm: number;
    attendee: number;
    attach: number;
  };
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
    throw new UnsupportedICalendarEventError(
      `The iCalendar timezone "${timezone}" is not an IANA time zone.`,
    );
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
    throw new UnsupportedICalendarEventError('The recurrence UNTIL value could not be read.');
  }
  if (!value.isValid) {
    throw new UnsupportedICalendarEventError('The recurrence UNTIL value could not be read.');
  }
  const date =
    timing.kind === 'all_day'
      ? value.setZone('utc').toISODate()
      : value.setZone(timing.timezone).toISODate();
  if (date === null) {
    throw new UnsupportedICalendarEventError('The recurrence UNTIL date could not be read.');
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
  throw new UnsupportedICalendarEventError('The iCalendar recurrence frequency is not supported.');
}

const IGNORED_RRULE_OPTIONS = new Set([
  'tzid',
  'freq',
  'interval',
  'count',
  'until',
  'byDay',
  'byweekday',
  'wkst',
  'dtstart',
  'strict',
  'maxIterations',
  'maxCandidateEvaluations',
  'includeDtstart',
  'cache',
  'rDate',
  'exDate',
  'allDay',
]);

function checkSupportedOptions(
  options: Record<string, unknown>,
  frequency: RecurrenceFrequency,
  interval: number,
): void {
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined || IGNORED_RRULE_OPTIONS.has(key)) {
      continue;
    }
    throw new UnsupportedICalendarEventError(
      `The iCalendar recurrence option "${key}" is not supported.`,
    );
  }
  if (options['count'] !== undefined && options['until'] !== undefined) {
    throw new UnsupportedICalendarEventError(
      'A recurrence rule with both COUNT and UNTIL is not supported.',
    );
  }
  const weekStart = options['wkst'];
  if (
    frequency === 'weekly' &&
    interval > 1 &&
    typeof weekStart === 'string' &&
    weekStart.toUpperCase() !== 'MO' &&
    weekStart.toUpperCase() !== 'MONDAY'
  ) {
    throw new UnsupportedICalendarEventError(
      'A weekly recurrence with a non-Monday week start and an interval is not supported.',
    );
  }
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
    throw new UnsupportedICalendarEventError('The iCalendar recurrence interval is not supported.');
  }
  checkSupportedOptions(options, frequency, interval);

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
        throw new UnsupportedICalendarEventError(
          'The iCalendar recurrence weekday is not supported.',
        );
      }
      const weekday = ISO_WEEKDAYS[day.toUpperCase()];
      if (weekday === undefined) {
        throw new UnsupportedICalendarEventError(
          'The iCalendar recurrence weekday is not supported.',
        );
      }
      parsed.add(weekday);
    }
    weekdays = parsed.size > 0 ? [...parsed].sort((left, right) => left - right) : null;
  } else if (options['byDay'] !== undefined || options['byweekday'] !== undefined) {
    throw new UnsupportedICalendarEventError(
      'A recurrence BYDAY is only supported for weekly series.',
    );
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
  if (!(event.start instanceof Date) || Number.isNaN(event.start.getTime())) {
    throw new Error('A VEVENT in the iCalendar file is missing its start.');
  }
  const common = {
    uid: event.uid,
    title: parameterText(event.summary),
    description: parameterText(event.description),
    location: parameterText(event.location),
  };

  let timing: EventTiming;
  if (event.datetype === 'date') {
    const startDate = localDateString(event.start);
    const endDate =
      event.end instanceof Date && !Number.isNaN(event.end.getTime())
        ? localDateString(event.end)
        : nextDateString(startDate);
    timing = {
      kind: 'all_day',
      startDate,
      endDate,
    };
  } else {
    if (!(event.end instanceof Date) || Number.isNaN(event.end.getTime())) {
      throw new UnsupportedICalendarEventError(
        'A timed VEVENT in the iCalendar file is missing its end.',
      );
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

function nextDateString(date: string): string {
  const next = DateTime.fromISO(date, { zone: 'utc' }).plus({ days: 1 }).toISODate();
  if (next === null) {
    throw new Error('An all-day VEVENT date could not be read.');
  }
  return next;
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

interface RawICalendarComponent {
  name: string;
  lines: string[];
}

interface RawICalendarStructure {
  properties: string[];
  components: RawICalendarComponent[];
}

const TIME_PROPERTIES = new Set(['DTSTART', 'DTEND', 'EXDATE', 'RECURRENCE-ID']);

/** Joins RFC 5545 folded lines back into logical lines. */
function unfoldICalendar(text: string): string[] {
  const raw = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lines: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
      continue;
    }
    lines.push(line);
  }
  return lines;
}

function readICalendarStructure(text: string): RawICalendarStructure {
  const properties: string[] = [];
  const components: RawICalendarComponent[] = [];
  const stack: { name: string; lines: string[] }[] = [];
  let sawCalendar = false;

  for (const line of unfoldICalendar(text)) {
    if (line.length === 0) {
      continue;
    }
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:')) {
      stack.push({ name: line.slice(6).trim().toUpperCase(), lines: [line] });
      continue;
    }
    if (upper.startsWith('END:')) {
      const name = line.slice(4).trim().toUpperCase();
      const frame = stack.pop();
      if (frame === undefined || frame.name !== name) {
        throw new ICalendarImportError('The file could not be read as iCalendar.');
      }
      frame.lines.push(line);
      if (stack.length === 0) {
        if (frame.name !== 'VCALENDAR') {
          throw new ICalendarImportError('The file could not be read as iCalendar.');
        }
        sawCalendar = true;
        continue;
      }
      const parent = stack[stack.length - 1];
      if (parent === undefined) {
        throw new ICalendarImportError('The file could not be read as iCalendar.');
      }
      if (parent.name === 'VCALENDAR') {
        components.push({ name: frame.name, lines: frame.lines });
      } else {
        parent.lines.push(...frame.lines);
      }
      continue;
    }
    const frame = stack[stack.length - 1];
    if (frame === undefined) {
      continue;
    }
    if (frame.name === 'VCALENDAR') {
      properties.push(line);
    } else {
      frame.lines.push(line);
    }
  }

  if (stack.length > 0 || !sawCalendar) {
    throw new ICalendarImportError('The file could not be read as iCalendar.');
  }
  return { properties, components };
}

function propertyName(line: string): string {
  const colon = line.indexOf(':');
  if (colon < 0) {
    return '';
  }
  return (line.slice(0, colon).split(';')[0] ?? '').trim().toUpperCase();
}

function findPropertyLine(lines: readonly string[], name: string): string | undefined {
  const upperName = name.toUpperCase();
  return lines.find((line) => propertyName(line) === upperName);
}

function propertyValue(line: string): string {
  const colon = line.indexOf(':');
  return colon < 0 ? '' : line.slice(colon + 1);
}

function countProperty(lines: readonly string[], name: string): number {
  const upperName = name.toUpperCase();
  return lines.filter((line) => propertyName(line) === upperName).length;
}

function countBeginComponent(lines: readonly string[], name: string): number {
  const needle = `BEGIN:${name.toUpperCase()}`;
  return lines.filter((line) => line.trim().toUpperCase() === needle).length;
}

function unescapeICalendarText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_match, code: string) =>
    code.toLowerCase() === 'n' ? '\n' : code,
  );
}

/** Returns whether a timed date-time property has neither a zone nor a UTC marker. */
function isFloatingTimedLine(line: string): boolean {
  const colon = line.indexOf(':');
  if (colon < 0) {
    return false;
  }
  const head = line.slice(0, colon);
  if (!TIME_PROPERTIES.has(propertyName(line))) {
    return false;
  }
  const value = line.slice(colon + 1).trim();
  const firstValue = value.split(',')[0] ?? value;
  if (!/^\d{8}T\d{6}/.test(firstValue)) {
    return false;
  }
  if (/[zZ]$/.test(firstValue)) {
    return false;
  }
  return !/;TZID=/i.test(head);
}

function addTimezoneToLine(line: string, timezone: string): string {
  const colon = line.indexOf(':');
  if (colon < 0) {
    return line;
  }
  return `${line.slice(0, colon)};TZID=${timezone}:${line.slice(colon + 1)}`;
}

function wrapEventComponent(
  lines: readonly string[],
  vtimezoneBlocks: readonly RawICalendarComponent[],
): string {
  const referencedZones = new Set<string>();
  for (const line of lines) {
    const colon = line.indexOf(':');
    const match = /(?:^|;)TZID=(?:"([^"]+)"|([^;:]+))/i.exec(line.slice(0, colon));
    const zone = match?.[1] ?? match?.[2]?.trim();
    if (zone !== undefined && zone.length > 0) {
      referencedZones.add(zone);
    }
  }
  const vtimezones = vtimezoneBlocks.filter((block) => {
    const tzidLine = findPropertyLine(block.lines, 'TZID');
    const tzid = tzidLine === undefined ? '' : propertyValue(tzidLine).trim().replace(/^"|"$/g, '');
    return referencedZones.has(tzid);
  });
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Roka//iCalendar import//EN',
    ...vtimezones.flatMap((block) => block.lines),
    ...lines,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

interface ParsedImportComponent extends ImportedICalendarEvent {
  ignored: {
    valarm: number;
    attendee: number;
    attach: number;
  };
}

function parseImportComponent(
  lines: readonly string[],
  vtimezoneBlocks: readonly RawICalendarComponent[],
  calendarTimezone: string | null,
): ParsedImportComponent {
  const ignored = {
    valarm: countBeginComponent(lines, 'VALARM'),
    attendee: countProperty(lines, 'ATTENDEE'),
    attach: countProperty(lines, 'ATTACH'),
  };
  const uidLine = findPropertyLine(lines, 'UID');
  const rawUid =
    uidLine === undefined ? null : unescapeICalendarText(propertyValue(uidLine).trim());
  const uid = rawUid === null || rawUid.length === 0 ? null : rawUid;
  const summaryLine = findPropertyLine(lines, 'SUMMARY');
  const title =
    summaryLine === undefined ? '' : unescapeICalendarText(propertyValue(summaryLine).trim());
  const recurrenceIdLine = findPropertyLine(lines, 'RECURRENCE-ID');
  const hasRecurrenceId = recurrenceIdLine !== undefined;
  const base = { uid, title, hasRecurrenceId, ignored };

  if (uid === null) {
    return {
      ...base,
      outcome: 'unsupported',
      recurrenceId: null,
      reason: 'The event is missing its UID.',
      event: null,
    };
  }

  const floatingLines = lines.filter(isFloatingTimedLine);
  const floatingWithoutZone = floatingLines.length > 0 && calendarTimezone === null;
  const componentLines =
    floatingWithoutZone || calendarTimezone === null || floatingLines.length === 0
      ? lines
      : lines.map((line) =>
          isFloatingTimedLine(line) ? addTimezoneToLine(line, calendarTimezone) : line,
        );

  let parsed: VEvent | undefined;
  try {
    const data = ical.sync.parseICS(wrapEventComponent(componentLines, vtimezoneBlocks));
    for (const component of Object.values(data)) {
      if (component !== undefined && component.type === 'VEVENT') {
        parsed = component;
        break;
      }
    }
  } catch {
    parsed = undefined;
  }
  if (parsed === undefined) {
    return {
      ...base,
      outcome: 'unsupported',
      recurrenceId: null,
      reason: 'The event could not be read from the iCalendar file.',
      event: null,
    };
  }

  const rawRecurrenceId = parsed.recurrenceid;
  const recurrenceId =
    hasRecurrenceId && rawRecurrenceId instanceof Date && !Number.isNaN(rawRecurrenceId.getTime())
      ? rawRecurrenceId
      : null;

  const reasons: string[] = [];
  if (floatingWithoutZone) {
    reasons.push('The timed event has no timezone and the file has no usable X-WR-TIMEZONE.');
  }
  if (hasRecurrenceId && recurrenceId === null) {
    reasons.push('The RECURRENCE-ID date could not be read.');
  }
  if (
    recurrenceIdLine !== undefined &&
    /RANGE=/i.test(recurrenceIdLine.slice(0, recurrenceIdLine.indexOf(':')))
  ) {
    reasons.push('A RECURRENCE-ID with RANGE is not supported.');
  }
  if (countProperty(lines, 'RDATE') > 0 || countProperty(lines, 'EXRULE') > 0) {
    reasons.push('RDATE and EXRULE are not supported.');
  }
  const rawRruleCount = countProperty(lines, 'RRULE');
  if (rawRruleCount > 1) {
    reasons.push('Multiple RRULE properties are not supported.');
  } else if (rawRruleCount === 1 && !parsed.rrule) {
    reasons.push('The recurrence rule is not valid or supported.');
  }

  if (reasons.length === 0) {
    try {
      const event = parseEvent(parsed);
      if (event.timing.kind === 'timed' && event.timing.timezone === 'UTC') {
        const startZone = (parsed.start as (Date & { tz?: string }) | undefined)?.tz;
        if (startZone === undefined) {
          reasons.push('The timed event has no timezone and the file has no usable X-WR-TIMEZONE.');
        }
      }
      if (reasons.length === 0 && hasRecurrenceId && event.recurrence !== null) {
        reasons.push('An occurrence override cannot carry its own recurrence rule.');
      }
      if (reasons.length === 0) {
        return {
          ...base,
          outcome: 'event',
          recurrenceId,
          reason: null,
          event,
        };
      }
    } catch (error) {
      reasons.push(
        error instanceof Error
          ? error.message
          : 'The event could not be read from the iCalendar file.',
      );
    }
  }

  return {
    ...base,
    outcome: 'unsupported',
    recurrenceId,
    reason: reasons.join(' '),
    event: null,
  };
}

/**
 * Reads an uploaded iCalendar file one VEVENT at a time so duplicate UIDs,
 * RECURRENCE-ID overrides, and unsupported events can be reported separately.
 * Structural problems throw `ICalendarImportError`; event problems are returned
 * as unsupported outcomes rather than guessed.
 */
export function parseICalendarForImport(
  text: string,
  options: { maxEvents?: number } = {},
): ImportedICalendar {
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const structure = readICalendarStructure(cleaned);
  const vtimezoneBlocks = structure.components.filter(
    (component) => component.name === 'VTIMEZONE',
  );
  const veventBlocks = structure.components.filter((component) => component.name === 'VEVENT');
  const maxEvents = options.maxEvents ?? 5000;
  if (veventBlocks.length > maxEvents) {
    throw new ICalendarImportError(
      `This file has more than ${maxEvents.toLocaleString('en-US')} events.`,
    );
  }

  const nameLine = findPropertyLine(structure.properties, 'X-WR-CALNAME');
  const nameValue =
    nameLine === undefined ? '' : unescapeICalendarText(propertyValue(nameLine).trim());
  const timezoneLine = findPropertyLine(structure.properties, 'X-WR-TIMEZONE');
  const timezoneValue =
    timezoneLine === undefined
      ? ''
      : unescapeICalendarText(propertyValue(timezoneLine).trim()).replace(/^"|"$/g, '');
  const calendarTimezone =
    timezoneValue.length > 0 && isValidTimeZone(timezoneValue) ? timezoneValue : null;

  const ignored = { valarm: 0, attendee: 0, attach: 0 };
  const events: ImportedICalendarEvent[] = [];
  for (const block of veventBlocks) {
    const parsed = parseImportComponent(block.lines, vtimezoneBlocks, calendarTimezone);
    ignored.valarm += parsed.ignored.valarm;
    ignored.attendee += parsed.ignored.attendee;
    ignored.attach += parsed.ignored.attach;
    events.push({
      outcome: parsed.outcome,
      uid: parsed.uid,
      title: parsed.title,
      hasRecurrenceId: parsed.hasRecurrenceId,
      recurrenceId: parsed.recurrenceId,
      reason: parsed.reason,
      event: parsed.event,
    });
  }

  return { name: nameValue.length > 0 ? nameValue : null, events, ignored };
}

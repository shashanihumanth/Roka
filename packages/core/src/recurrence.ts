import { DateTime } from 'luxon';
import { isValidIsoDate } from './date.js';
import type { EventTiming, ValidationResult } from './events.js';

/** The frequencies a recurrence rule may use. */
export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

/** How an end condition stops a series. */
export const RECURRENCE_END_KINDS = ['never', 'until', 'after'] as const;
export type RecurrenceEndKind = (typeof RECURRENCE_END_KINDS)[number];

export type RecurrenceEnd =
  { kind: 'never' } | { kind: 'until'; date: string } | { kind: 'after'; count: number };

/**
 * The pattern that generates a series' occurrences. `weekdays` holds ISO
 * weekday numbers (1 = Monday, 7 = Sunday) for weekly series only.
 */
export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays: number[] | null;
  end: RecurrenceEnd;
}

export interface RecurrenceOccurrenceDate {
  date: string;
  ordinal: number;
}

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecurrenceFrequency(value: unknown): value is RecurrenceFrequency {
  return typeof value === 'string' && (RECURRENCE_FREQUENCIES as readonly string[]).includes(value);
}

/**
 * Validates a recurrence rule supplied through the API. `null` means a
 * standalone event. A weekly rule without weekdays repeats on the start date's
 * weekday. A date-only end condition must not fall before the series start.
 */
export function validateRecurrenceRule(
  value: unknown,
  seriesStartDate: string,
): ValidationResult<RecurrenceRule | null> {
  if (value === null) {
    return { ok: true, value: null };
  }
  if (!isJsonRecord(value)) {
    return { ok: false, error: 'recurrence must be a rule object or null.' };
  }

  for (const key of Object.keys(value)) {
    if (!['frequency', 'interval', 'weekdays', 'end'].includes(key)) {
      return { ok: false, error: `Unknown recurrence field "${key}".` };
    }
  }

  const frequency = value['frequency'];
  if (!isRecurrenceFrequency(frequency)) {
    return {
      ok: false,
      error: 'recurrence.frequency must be "daily", "weekly", "monthly", or "yearly".',
    };
  }

  const interval = value['interval'];
  if (typeof interval !== 'number' || !Number.isInteger(interval) || interval < 1) {
    return { ok: false, error: 'recurrence.interval must be a whole number of at least 1.' };
  }

  let weekdays: number[] | null = null;
  const rawWeekdays = value['weekdays'];
  if (frequency === 'weekly') {
    if (rawWeekdays === undefined || rawWeekdays === null) {
      weekdays = [weekdayOfDate(seriesStartDate)];
    } else {
      if (!Array.isArray(rawWeekdays) || rawWeekdays.length === 0) {
        return {
          ok: false,
          error: 'recurrence.weekdays must list at least one weekday for a weekly series.',
        };
      }
      const seen = new Set<number>();
      const parsed: number[] = [];
      for (const rawDay of rawWeekdays) {
        if (typeof rawDay !== 'number' || !Number.isInteger(rawDay) || rawDay < 1 || rawDay > 7) {
          return {
            ok: false,
            error: 'recurrence.weekdays must contain ISO weekday numbers from 1 to 7.',
          };
        }
        if (seen.has(rawDay)) {
          return { ok: false, error: 'recurrence.weekdays must not repeat a weekday.' };
        }
        seen.add(rawDay);
        parsed.push(rawDay);
      }
      weekdays = parsed.sort((left, right) => left - right);
    }
  } else if (rawWeekdays !== undefined && rawWeekdays !== null) {
    return { ok: false, error: 'recurrence.weekdays is only allowed for weekly series.' };
  }

  const end = validateRecurrenceEnd(value['end'], seriesStartDate);
  if (!end.ok) {
    return end;
  }

  return { ok: true, value: { frequency, interval, weekdays, end: end.value } };
}

function validateRecurrenceEnd(
  value: unknown,
  seriesStartDate: string,
): ValidationResult<RecurrenceEnd> {
  if (!isJsonRecord(value)) {
    return { ok: false, error: 'recurrence.end must be an object with a kind.' };
  }
  const kind = value['kind'];
  if (kind === 'never') {
    const unknown = rejectEndKeys(value, ['kind']);
    if (unknown !== undefined) {
      return { ok: false, error: unknown };
    }
    return { ok: true, value: { kind: 'never' } };
  }
  if (kind === 'until') {
    const unknown = rejectEndKeys(value, ['kind', 'date']);
    if (unknown !== undefined) {
      return { ok: false, error: unknown };
    }
    const date = value['date'];
    if (typeof date !== 'string' || !isValidIsoDate(date)) {
      return {
        ok: false,
        error: 'recurrence.end.date must be a valid YYYY-MM-DD date for an until condition.',
      };
    }
    if (date < seriesStartDate) {
      return {
        ok: false,
        error: 'recurrence.end.date must be on or after the series start date.',
      };
    }
    return { ok: true, value: { kind: 'until', date } };
  }
  if (kind === 'after') {
    const unknown = rejectEndKeys(value, ['kind', 'count']);
    if (unknown !== undefined) {
      return { ok: false, error: unknown };
    }
    const count = value['count'];
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
      return {
        ok: false,
        error: 'recurrence.end.count must be a whole number of at least 1.',
      };
    }
    return { ok: true, value: { kind: 'after', count } };
  }
  return { ok: false, error: 'recurrence.end.kind must be "never", "until", or "after".' };
}

function rejectEndKeys(record: JsonRecord, allowed: string[]): string | undefined {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      return `Unknown recurrence end field "${key}".`;
    }
  }
  return undefined;
}

function weekdayOfDate(date: string): number {
  const parsed = DateTime.fromISO(date, { zone: 'utc' });
  if (!parsed.isValid) {
    throw new Error(`Invalid calendar date "${date}".`);
  }
  return parsed.weekday;
}

function utcDate(value: string): DateTime {
  const parsed = DateTime.fromISO(value, { zone: 'utc' });
  if (!parsed.isValid) {
    throw new Error(`Invalid calendar date "${value}".`);
  }
  return parsed.startOf('day');
}

function isoDate(date: DateTime): string {
  const formatted = date.toISODate();
  if (formatted === null) {
    throw new Error('The calendar date could not be formatted.');
  }
  return formatted;
}

function daysBetween(from: DateTime, to: DateTime): number {
  return Math.round(to.diff(from, 'days').days);
}

/** The local date on which a series starts, in its own event timezone. */
export function seriesStartDate(timing: EventTiming): string {
  if (timing.kind === 'all_day') {
    return timing.startDate;
  }
  const local = DateTime.fromISO(timing.startUtc, { zone: 'utc' }).setZone(timing.timezone);
  const formatted = local.toISODate();
  if (formatted === null) {
    throw new Error('The series start date could not be determined.');
  }
  return formatted;
}

/**
 * Lists a series' occurrence dates in the inclusive local date range
 * `[fromDate, toDate]`, with their one-based ordinal in the series.
 */
export function generateRecurrenceDates(
  rule: RecurrenceRule,
  seriesStart: string,
  fromDate: string,
  toDate: string,
): RecurrenceOccurrenceDate[] {
  const start = utcDate(seriesStart);
  const requestedFrom = utcDate(fromDate);
  const to = utcDate(toDate);
  const from = requestedFrom < start ? start : requestedFrom;
  if (from > to) {
    return [];
  }
  if (rule.end.kind === 'until' && rule.end.date < isoDate(from)) {
    return [];
  }

  switch (rule.frequency) {
    case 'daily':
      return dailyOccurrences(rule, start, from, to);
    case 'weekly':
      return weeklyOccurrences(rule, start, from, to);
    case 'monthly':
      return monthlyOccurrences(rule, start, from, to);
    case 'yearly':
      return yearlyOccurrences(rule, start, from, to);
  }
}

function endStops(rule: RecurrenceRule, date: string, ordinal: number): boolean {
  if (rule.end.kind === 'until') {
    return date > rule.end.date;
  }
  if (rule.end.kind === 'after') {
    return ordinal > rule.end.count;
  }
  return false;
}

function dailyOccurrences(
  rule: RecurrenceRule,
  start: DateTime,
  from: DateTime,
  to: DateTime,
): RecurrenceOccurrenceDate[] {
  const deltaDays = daysBetween(start, from);
  const firstIndex = deltaDays <= 0 ? 0 : Math.ceil(deltaDays / rule.interval);
  const occurrences: RecurrenceOccurrenceDate[] = [];
  for (let index = firstIndex; ; index += 1) {
    const date = start.plus({ days: index * rule.interval });
    if (date > to) {
      break;
    }
    const dateString = isoDate(date);
    const ordinal = index + 1;
    if (endStops(rule, dateString, ordinal)) {
      break;
    }
    occurrences.push({ date: dateString, ordinal });
  }
  return occurrences;
}

function mondayOfWeek(date: DateTime): DateTime {
  return date.minus({ days: date.weekday - 1 });
}

function weekdaysForRule(rule: RecurrenceRule, start: DateTime): number[] {
  const weekdays = rule.weekdays ?? [];
  if (weekdays.length === 0) {
    return [start.weekday];
  }
  return [...weekdays].sort((left, right) => left - right);
}

function countWeeklyBefore(
  rule: RecurrenceRule,
  start: DateTime,
  startWeek: DateTime,
  weekdays: number[],
  date: DateTime,
): number {
  const targetWeek = mondayOfWeek(date);
  const weeksSinceStart = Math.round(daysBetween(startWeek, targetWeek) / 7);
  if (weeksSinceStart < 0) {
    return 0;
  }
  let count = 0;
  if (weeksSinceStart > 0) {
    const fullWeeks = Math.ceil(weeksSinceStart / rule.interval);
    const startWeekCount = weekdays.filter(
      (weekday) => startWeek.plus({ days: weekday - 1 }) >= start,
    ).length;
    count += startWeekCount + (fullWeeks - 1) * weekdays.length;
  }
  if (weeksSinceStart % rule.interval === 0) {
    count += weekdays.filter((weekday) => {
      const candidate = targetWeek.plus({ days: weekday - 1 });
      return candidate >= start && candidate < date;
    }).length;
  }
  return count;
}

function weeklyOccurrences(
  rule: RecurrenceRule,
  start: DateTime,
  from: DateTime,
  to: DateTime,
): RecurrenceOccurrenceDate[] {
  const weekdays = weekdaysForRule(rule, start);
  const startWeek = mondayOfWeek(start);
  const fromWeek = mondayOfWeek(from);
  const weeksSinceStart = Math.max(0, Math.round(daysBetween(startWeek, fromWeek) / 7));
  const firstWeekIndex = Math.floor(weeksSinceStart / rule.interval);
  const occurrences: RecurrenceOccurrenceDate[] = [];

  for (let index = firstWeekIndex; ; index += 1) {
    const weekStart = startWeek.plus({ days: index * rule.interval * 7 });
    if (weekStart > to) {
      break;
    }
    for (const weekday of weekdays) {
      const date = weekStart.plus({ days: weekday - 1 });
      if (date < start || date < from) {
        continue;
      }
      if (date > to) {
        break;
      }
      const dateString = isoDate(date);
      const ordinal = countWeeklyBefore(rule, start, startWeek, weekdays, date) + 1;
      if (endStops(rule, dateString, ordinal)) {
        return occurrences;
      }
      occurrences.push({ date: dateString, ordinal });
    }
  }
  return occurrences;
}

function monthlyOccurrences(
  rule: RecurrenceRule,
  start: DateTime,
  from: DateTime,
  to: DateTime,
): RecurrenceOccurrenceDate[] {
  const startMonth = start.startOf('month');
  const toMonth = to.startOf('month');
  const occurrences: RecurrenceOccurrenceDate[] = [];
  let ordinal = 0;

  for (let index = 0; ; index += 1) {
    const month = startMonth.plus({ months: index * rule.interval });
    if (month > toMonth) {
      break;
    }
    if (start.day > (month.daysInMonth ?? 0)) {
      continue;
    }
    const date = month.set({ day: start.day });
    ordinal += 1;
    const dateString = isoDate(date);
    if (endStops(rule, dateString, ordinal)) {
      break;
    }
    if (date < from) {
      continue;
    }
    if (date > to) {
      break;
    }
    occurrences.push({ date: dateString, ordinal });
  }
  return occurrences;
}

function yearlyOccurrences(
  rule: RecurrenceRule,
  start: DateTime,
  from: DateTime,
  to: DateTime,
): RecurrenceOccurrenceDate[] {
  const occurrences: RecurrenceOccurrenceDate[] = [];
  let ordinal = 0;

  for (let index = 0; ; index += 1) {
    const year = start.year + index * rule.interval;
    if (year > to.year) {
      break;
    }
    const date = DateTime.fromObject(
      { year, month: start.month, day: start.day },
      { zone: 'utc' },
    ).startOf('day');
    if (!date.isValid) {
      continue;
    }
    ordinal += 1;
    const dateString = isoDate(date);
    if (endStops(rule, dateString, ordinal)) {
      break;
    }
    if (date < from) {
      continue;
    }
    if (date > to) {
      break;
    }
    occurrences.push({ date: dateString, ordinal });
  }
  return occurrences;
}

interface LocalTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

/**
 * Resolves a wall-clock time in an IANA zone. A time in a DST gap moves forward
 * by the gap, and an ambiguous time resolves to the earlier instant.
 */
function resolveZonedTime(zone: string, parts: LocalTimeParts): DateTime {
  const asUtc = DateTime.fromObject(parts, { zone: 'utc' });
  const offsets = new Set<number>();
  for (const deltaHours of [-48, -24, 0, 24, 48]) {
    const probe = DateTime.fromMillis(asUtc.toMillis() + deltaHours * 3_600_000, { zone });
    if (probe.isValid) {
      offsets.add(probe.offset);
    }
  }

  let earliest: DateTime | undefined;
  for (const offset of offsets) {
    const candidate = DateTime.fromMillis(asUtc.toMillis() - offset * 60_000, { zone });
    if (
      candidate.year !== parts.year ||
      candidate.month !== parts.month ||
      candidate.day !== parts.day ||
      candidate.hour !== parts.hour ||
      candidate.minute !== parts.minute ||
      candidate.second !== parts.second ||
      candidate.millisecond !== parts.millisecond
    ) {
      continue;
    }
    if (earliest === undefined || candidate.toMillis() < earliest.toMillis()) {
      earliest = candidate;
    }
  }
  if (earliest !== undefined) {
    return earliest;
  }
  // The local time falls in a DST gap; Luxon moves it forward by the gap.
  return DateTime.fromObject(parts, { zone });
}

/** Resolves one series occurrence's timed or all-day fields from its local date. */
export function resolveSeriesOccurrence(timing: EventTiming, occurrenceDate: string): EventTiming {
  if (timing.kind === 'all_day') {
    const start = utcDate(timing.startDate);
    const end = utcDate(timing.endDate);
    const daySpan = Math.max(1, Math.round(end.diff(start, 'days').days));
    const occurrenceEnd = isoDate(utcDate(occurrenceDate).plus({ days: daySpan }));
    return { kind: 'all_day', startDate: occurrenceDate, endDate: occurrenceEnd };
  }

  const anchorStart = DateTime.fromISO(timing.startUtc, { zone: 'utc' }).setZone(timing.timezone);
  const anchorEnd = DateTime.fromISO(timing.endUtc, { zone: 'utc' }).setZone(timing.timezone);
  const daySpan = daysBetween(anchorStart.startOf('day'), anchorEnd.startOf('day'));
  const date = utcDate(occurrenceDate);
  const localStart = resolveZonedTime(timing.timezone, {
    year: date.year,
    month: date.month,
    day: date.day,
    hour: anchorStart.hour,
    minute: anchorStart.minute,
    second: anchorStart.second,
    millisecond: anchorStart.millisecond,
  });
  const endDate = date.plus({ days: daySpan });
  const localEnd = resolveZonedTime(timing.timezone, {
    year: endDate.year,
    month: endDate.month,
    day: endDate.day,
    hour: anchorEnd.hour,
    minute: anchorEnd.minute,
    second: anchorEnd.second,
    millisecond: anchorEnd.millisecond,
  });
  const startUtc = localStart.toUTC().toISO();
  const endUtc = localEnd.toUTC().toISO();
  if (startUtc === null || endUtc === null) {
    throw new Error('The series occurrence could not be resolved.');
  }
  return { kind: 'timed', startUtc, endUtc, timezone: timing.timezone };
}

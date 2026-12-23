import { DateTime } from 'luxon';
import type { EventOccurrence, Settings } from '@roka/core';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;
const HOUR_HEIGHT = 70;

export function parseDateParam(value: string | undefined, timeZone: string): DateTime | undefined {
  if (value === undefined || !ISO_DATE.test(value)) {
    return undefined;
  }
  const date = DateTime.fromISO(value, { zone: timeZone });
  if (!date.isValid || date.toISODate() !== value) {
    return undefined;
  }
  return date.startOf('day');
}

export function parseMonthParam(value: string | undefined, timeZone: string): DateTime | undefined {
  if (value === undefined || !ISO_MONTH.test(value)) {
    return undefined;
  }
  const month = DateTime.fromISO(`${value}-01`, { zone: timeZone });
  if (!month.isValid || month.toFormat('yyyy-MM') !== value) {
    return undefined;
  }
  return month.startOf('month');
}

export function todayIn(timeZone: string, now: DateTime): DateTime {
  return now.setZone(timeZone).startOf('day');
}

function weekStartWeekday(weekStart: Settings['weekStart']): number {
  return weekStart === 'monday' ? 1 : 7;
}

export function startOfWeek(selected: DateTime, weekStart: Settings['weekStart']): DateTime {
  const offset = (selected.weekday - weekStartWeekday(weekStart) + 7) % 7;
  return selected.startOf('day').minus({ days: offset });
}

export function weekDaysFor(selected: DateTime, weekStart: Settings['weekStart']): DateTime[] {
  const start = startOfWeek(selected, weekStart);
  return Array.from({ length: 7 }, (_, index) => start.plus({ days: index }));
}

export function monthGridFor(month: DateTime, weekStart: Settings['weekStart']): DateTime[] {
  const first = month.startOf('month');
  const last = month.endOf('month').startOf('day');
  const gridStart = startOfWeek(first, weekStart);
  const endOffset = (last.weekday - weekStartWeekday(weekStart) + 7) % 7;
  const gridEnd = last.plus({ days: 6 - endOffset });
  const dayCount = Math.round(gridEnd.diff(gridStart, 'days').days) + 1;
  return Array.from({ length: dayCount }, (_, index) => gridStart.plus({ days: index }));
}

/** The six-week grid the Month view shows for a month, starting on the week's first day. */
export function monthViewDays(month: DateTime, weekStart: Settings['weekStart']): DateTime[] {
  const start = startOfWeek(month.startOf('month'), weekStart);
  return Array.from({ length: 42 }, (_, index) => start.plus({ days: index }));
}

function utcDate(day: DateTime): Date {
  return new Date(Date.UTC(day.year, day.month - 1, day.day, 12));
}

export function formatDateRange(first: DateTime, last: DateTime): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatRange(utcDate(first), utcDate(last));
}

export function formatWeekRange(days: DateTime[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) {
    return '';
  }
  return formatDateRange(first, last);
}

export function formatDayRange(day: DateTime): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate(day));
}

export function formatMonthTitle(month: DateTime): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate(month));
}

export function formatWeekdayShort(day: DateTime): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(utcDate(day));
}

export function formatWeekdayNarrow(day: DateTime): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'narrow',
    timeZone: 'UTC',
  }).format(utcDate(day));
}

export function formatDayLabel(day: DateTime): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate(day));
}

export function formatHourLabel(hour: number, timeFormat: Settings['timeFormat']): string {
  const date = new Date(Date.UTC(2026, 0, 1, hour, 0, 0));
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: timeFormat === '12h',
    timeZone: 'UTC',
  }).format(date);
}

export function formatClockTime(now: DateTime, timeFormat: Settings['timeFormat']): string {
  const zone = now.zoneName ?? 'UTC';
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12h',
    timeZone: zone,
  }).format(now.toJSDate());
}

export function formatGmtOffset(now: DateTime): string {
  const zone = now.zoneName ?? 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    timeZoneName: 'shortOffset',
  }).formatToParts(now.toJSDate());
  return parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
}

/** Formats a search result's occurrence for the result list. */
export function formatSearchOccurrence(
  occurrence: EventOccurrence,
  timeZone: string,
  timeFormat: Settings['timeFormat'],
): string {
  if (occurrence.kind === 'all_day') {
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(DateTime.fromISO(occurrence.startDate, { zone: 'utc' }).toJSDate());
  }
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: timeFormat === '12h',
    timeZone,
  }).format(DateTime.fromISO(occurrence.startUtc, { zone: 'utc' }).setZone(timeZone).toJSDate());
}

export function hourHeight(): number {
  return HOUR_HEIGHT;
}

import { strToU8, zipSync } from 'fflate';
import {
  calendarExportFilename,
  eventToICalendarData,
  sanitiseFilenamePart,
  type ICalendarEventData,
} from '@roka/core';
import { getCalendar, listCalendars } from './calendars.js';
import type { Db } from './db.js';
import { listCalendarExportEntries } from './events.js';
import { writeICalendar } from './ical.js';

/** A file download produced by the export endpoints. */
export interface ExportFile {
  filename: string;
  contentType: string;
  body: string | Uint8Array;
}

function calendarEvents(db: Db, calendarId: string): ICalendarEventData[] {
  return listCalendarExportEntries(db, calendarId).map(({ record, excludedOccurrences }) =>
    eventToICalendarData(record, excludedOccurrences),
  );
}

/** Writes one calendar as an `.ics` download, or returns undefined when it is missing. */
export function exportCalendarFile(db: Db, calendarId: string): ExportFile | undefined {
  const calendar = getCalendar(db, calendarId);
  if (calendar === undefined) {
    return undefined;
  }
  return {
    filename: calendarExportFilename(calendar.name),
    contentType: 'text/calendar; charset=utf-8',
    body: writeICalendar({ name: calendar.name, events: calendarEvents(db, calendar.id) }),
  };
}

/** Writes every calendar as a zip with one uniquely named `.ics` file per calendar. */
export function exportAllCalendarsFile(db: Db): ExportFile {
  const entries: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();
  for (const calendar of listCalendars(db)) {
    const stem = sanitiseFilenamePart(calendar.name);
    let name = `${stem}.ics`;
    let suffix = 2;
    while (usedNames.has(name.toLowerCase())) {
      name = `${stem}-${suffix}.ics`;
      suffix += 1;
    }
    usedNames.add(name.toLowerCase());
    entries[name] = strToU8(
      writeICalendar({ name: calendar.name, events: calendarEvents(db, calendar.id) }),
    );
  }
  return {
    filename: 'roka-calendars.zip',
    contentType: 'application/zip',
    body: zipSync(entries),
  };
}

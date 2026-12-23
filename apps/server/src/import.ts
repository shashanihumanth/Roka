import { randomUUID } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import {
  CALENDAR_COLOR_TOKENS,
  validateEventCreate,
  type CalendarColorToken,
  type CalendarSummary,
  type EventCreateFields,
  type ImportFileReport,
  type ImportReport,
  type ICalendarEventData,
} from '@roka/core';
import { createCalendar, getCalendar, listCalendars } from './calendars.js';
import type { Db } from './db.js';
import { addSeriesExclusion, calendarEventUids, createImportedEvent } from './events.js';
import {
  ICalendarImportError,
  localDateString,
  parseICalendarForImport,
  type ImportedICalendarEvent,
} from './ical.js';

/** Largest multipart upload, across all files in the request. */
export const MAX_IMPORT_UPLOAD_BYTES = 20 * 1024 * 1024;
/** Largest number of entries in a `.zip` upload, including directories. */
export const MAX_IMPORT_ZIP_ENTRIES = 200;
/** Largest total uncompressed size of the `.ics` entries in a `.zip` upload. */
export const MAX_IMPORT_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
/** Largest number of VEVENTs read from one `.ics` file. */
export const MAX_IMPORT_VEVENTS = 5000;

const MAX_CALENDAR_NAME_LENGTH = 80;

/** A problem with the upload as a whole, answered with an HTTP error. */
export class ImportRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ImportRequestError';
  }
}

/** One uploaded file part, already read into memory. */
export interface ImportUploadFile {
  filename: string;
  data: Uint8Array;
}

/** The files and optional target calendar of one import request. */
export interface ImportRequest {
  targetCalendarId: string | null;
  files: ImportUploadFile[];
}

interface PreparedImport {
  targetCalendarId: string | null;
  files: ImportUploadFile[];
}

function zipEntryBasename(name: string): string {
  return name.split('/').pop() ?? name;
}

function isImportableZipEntry(name: string): boolean {
  if (name.endsWith('/') || name.startsWith('__MACOSX/')) {
    return false;
  }
  const base = zipEntryBasename(name);
  if (base.startsWith('.') || base.startsWith('._')) {
    return false;
  }
  return base.toLowerCase().endsWith('.ics');
}

function expandZip(data: Uint8Array): ImportUploadFile[] {
  let entries = 0;
  let uncompressedBytes = 0;
  let tooManyEntries = false;
  let tooLarge = false;
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(data, {
      filter: (file) => {
        entries += 1;
        if (entries > MAX_IMPORT_ZIP_ENTRIES) {
          tooManyEntries = true;
          return false;
        }
        uncompressedBytes += file.originalSize;
        if (uncompressedBytes > MAX_IMPORT_ZIP_UNCOMPRESSED_BYTES) {
          tooLarge = true;
          return false;
        }
        return isImportableZipEntry(file.name);
      },
    });
  } catch (error) {
    if (error instanceof ImportRequestError) {
      throw error;
    }
    throw new ImportRequestError(400, 'invalid_import', 'The .zip file could not be read.');
  }
  if (tooManyEntries) {
    throw new ImportRequestError(
      400,
      'zip_too_many_entries',
      `A .zip file can contain at most ${MAX_IMPORT_ZIP_ENTRIES} entries.`,
    );
  }
  if (tooLarge) {
    throw new ImportRequestError(
      413,
      'zip_too_large',
      `The unpacked contents of a .zip file can be at most ${MAX_IMPORT_ZIP_UNCOMPRESSED_BYTES / (1024 * 1024)} MiB.`,
    );
  }
  const files = Object.entries(extracted).map(([filename, entry]) => ({
    filename,
    data: entry,
  }));
  if (files.length === 0) {
    throw new ImportRequestError(
      400,
      'invalid_import',
      'The .zip file does not contain any .ics files.',
    );
  }
  return files;
}

function prepareImport(request: ImportRequest): PreparedImport {
  if (request.files.length === 0) {
    throw new ImportRequestError(
      400,
      'invalid_import',
      'Choose at least one .ics or .zip file to import.',
    );
  }
  const lowerNames = request.files.map((file) => file.filename.toLowerCase());
  const zipCount = lowerNames.filter((name) => name.endsWith('.zip')).length;
  const icsCount = lowerNames.filter((name) => name.endsWith('.ics')).length;
  if (zipCount > 0) {
    if (request.files.length !== 1 || zipCount !== 1) {
      throw new ImportRequestError(
        400,
        'invalid_import',
        'Upload either one .zip file or one or more .ics files.',
      );
    }
    if (request.targetCalendarId !== null) {
      throw new ImportRequestError(
        400,
        'invalid_import',
        'A target calendar can only be used with a single .ics file.',
      );
    }
    const zip = request.files[0];
    if (zip === undefined) {
      throw new ImportRequestError(400, 'invalid_import', 'Choose a .zip file to import.');
    }
    return { targetCalendarId: null, files: expandZip(zip.data) };
  }
  if (icsCount !== request.files.length) {
    throw new ImportRequestError(
      400,
      'invalid_import',
      'Only .ics files and one .zip file can be imported.',
    );
  }
  if (request.targetCalendarId !== null && request.files.length !== 1) {
    throw new ImportRequestError(
      400,
      'invalid_import',
      'A target calendar can only be used with a single .ics file.',
    );
  }
  return { targetCalendarId: request.targetCalendarId, files: request.files };
}

function filenameStem(filename: string): string {
  const base = zipEntryBasename(filename);
  const stem = base.replace(/\.(?:ics|zip)$/i, '').trim();
  return stem.length > 0 ? stem : 'Imported calendar';
}

function truncateCalendarName(name: string): string {
  if (name.length <= MAX_CALENDAR_NAME_LENGTH) {
    return name;
  }
  const clipped = name.slice(0, MAX_CALENDAR_NAME_LENGTH).trimEnd();
  return clipped.length > 0 ? clipped : name.slice(0, MAX_CALENDAR_NAME_LENGTH);
}

function calendarNameFor(filename: string, icalName: string | null): string {
  const preferred = icalName === null ? '' : icalName.trim();
  const name = preferred.length > 0 ? preferred : filenameStem(filename);
  return truncateCalendarName(name);
}

function uniqueCalendarName(db: Db, desired: string): string {
  const used = new Set(listCalendars(db).map((calendar) => calendar.name.trim().toLowerCase()));
  if (!used.has(desired.toLowerCase())) {
    return desired;
  }
  let suffix = 2;
  for (;;) {
    const suffixText = ` ${suffix}`;
    const maxBaseLength = MAX_CALENDAR_NAME_LENGTH - suffixText.length;
    const base =
      desired.length > maxBaseLength ? desired.slice(0, maxBaseLength).trimEnd() : desired;
    const candidate = `${base.length > 0 ? base : 'Imported calendar'}${suffixText}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
    suffix += 1;
  }
}

function nextCalendarColor(db: Db): CalendarColorToken {
  const counts = new Map<CalendarColorToken, number>(
    CALENDAR_COLOR_TOKENS.map((token) => [token, 0]),
  );
  for (const calendar of listCalendars(db)) {
    counts.set(calendar.color, (counts.get(calendar.color) ?? 0) + 1);
  }
  let chosen: CalendarColorToken = 'blue';
  let fewest = Number.POSITIVE_INFINITY;
  for (const token of CALENDAR_COLOR_TOKENS) {
    const count = counts.get(token) ?? 0;
    if (count < fewest) {
      fewest = count;
      chosen = token;
    }
  }
  return chosen;
}

function fieldsForEvent(event: ICalendarEventData, calendarId: string): Record<string, unknown> {
  const common = {
    calendarId,
    title: event.title,
    description: event.description,
    location: event.location,
    recurrence: event.recurrence,
  };
  if (event.timing.kind === 'timed') {
    return {
      ...common,
      kind: 'timed',
      startUtc: event.timing.startUtc,
      endUtc: event.timing.endUtc,
    };
  }
  return {
    ...common,
    kind: 'all_day',
    startDate: event.timing.startDate,
    endDate: event.timing.endDate,
  };
}

function validationTimezone(event: ICalendarEventData): string {
  return event.timing.kind === 'timed' ? event.timing.timezone : 'UTC';
}

function validateImportedEvent(
  event: ICalendarEventData,
  calendarId: string,
): { ok: true; value: EventCreateFields } | { ok: false; error: string } {
  return validateEventCreate(fieldsForEvent(event, calendarId), validationTimezone(event));
}

function overrideOccurrenceStart(
  override: ImportedICalendarEvent,
  masterEvent: ICalendarEventData,
): string | null {
  if (override.recurrenceId === null) {
    return null;
  }
  if (masterEvent.timing.kind === 'all_day') {
    return localDateString(override.recurrenceId);
  }
  return override.recurrenceId.toISOString();
}

function eventLabel(event: ImportedICalendarEvent): string {
  const title = event.title.trim();
  const id = event.uid;
  if (title.length > 0 && id !== null) {
    return `"${title}" (${id})`;
  }
  if (title.length > 0) {
    return `"${title}"`;
  }
  if (id !== null) {
    return id;
  }
  return 'An event';
}

function unsupportedNote(event: ImportedICalendarEvent, reason: string): string {
  return `Skipped ${eventLabel(event)}: ${reason}`;
}

function listInEnglish(parts: readonly string[]): string {
  if (parts.length <= 1) {
    return parts[0] ?? '';
  }
  if (parts.length === 2) {
    return `${parts[0]} and ${parts[1]}`;
  }
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

function ignoredNotes(ignored: { valarm: number; attendee: number; attach: number }): string[] {
  const parts: string[] = [];
  if (ignored.valarm > 0) {
    parts.push(`${ignored.valarm} VALARM`);
  }
  if (ignored.attendee > 0) {
    parts.push(`${ignored.attendee} ATTENDEE`);
  }
  if (ignored.attach > 0) {
    parts.push(`${ignored.attach} ATTACH`);
  }
  return parts.length === 0 ? [] : [`Ignored ${listInEnglish(parts)}.`];
}

interface EventGroup {
  uid: string | null;
  components: ImportedICalendarEvent[];
}

function groupEvents(events: readonly ImportedICalendarEvent[]): EventGroup[] {
  const groups: EventGroup[] = [];
  const byUid = new Map<string, EventGroup>();
  for (const event of events) {
    if (event.uid === null) {
      groups.push({ uid: null, components: [event] });
      continue;
    }
    let group = byUid.get(event.uid);
    if (group === undefined) {
      group = { uid: event.uid, components: [] };
      byUid.set(event.uid, group);
      groups.push(group);
    }
    group.components.push(event);
  }
  return groups;
}

interface ImportedFileOutcome {
  calendar: CalendarSummary;
  created: number;
  skipped: number;
  unsupported: number;
  notes: string[];
}

function importParsedFile(
  db: Db,
  filename: string,
  parsed: ReturnType<typeof parseICalendarForImport>,
  targetCalendarId: string | null,
): ImportedFileOutcome {
  const notes: string[] = [];
  let calendarId: string;
  if (targetCalendarId !== null) {
    calendarId = targetCalendarId;
  } else {
    const name = uniqueCalendarName(db, calendarNameFor(filename, parsed.name));
    calendarId = createCalendar(db, {
      name,
      color: nextCalendarColor(db),
      visible: true,
    }).id;
  }
  const existingUids = calendarEventUids(db, calendarId);
  let created = 0;
  let skipped = 0;
  let unsupported = 0;

  const importOverridesAsStandalone = (
    overrides: readonly ImportedICalendarEvent[],
    seenStarts: Set<string>,
  ): void => {
    for (const override of overrides) {
      if (override.outcome !== 'event' || override.event === null) {
        unsupported += 1;
        notes.push(unsupportedNote(override, override.reason ?? 'The event could not be read.'));
        continue;
      }
      if (override.event.recurrence !== null) {
        unsupported += 1;
        notes.push(
          unsupportedNote(override, 'An occurrence override cannot carry its own recurrence rule.'),
        );
        continue;
      }
      const seenStart = override.recurrenceId === null ? null : override.recurrenceId.toISOString();
      if (seenStart !== null && seenStarts.has(seenStart)) {
        skipped += 1;
        continue;
      }
      const validation = validateImportedEvent(override.event, calendarId);
      if (!validation.ok) {
        unsupported += 1;
        notes.push(unsupportedNote(override, validation.error));
        continue;
      }
      createImportedEvent(db, `${randomUUID()}@roka.local`, validation.value);
      created += 1;
      if (seenStart !== null) {
        seenStarts.add(seenStart);
      }
    }
  };

  for (const group of groupEvents(parsed.events)) {
    if (group.uid === null) {
      const component = group.components[0];
      if (component !== undefined) {
        unsupported += 1;
        notes.push(unsupportedNote(component, component.reason ?? 'The event could not be read.'));
      }
      continue;
    }
    if (existingUids.has(group.uid)) {
      skipped += group.components.length;
      continue;
    }
    const masters = group.components.filter((component) => !component.hasRecurrenceId);
    const overrides = group.components.filter((component) => component.hasRecurrenceId);
    if (masters.length === 0) {
      importOverridesAsStandalone(overrides, new Set<string>());
      continue;
    }
    const firstMaster = masters[0];
    if (firstMaster === undefined) {
      continue;
    }
    skipped += masters.length - 1;

    if (firstMaster.outcome !== 'event' || firstMaster.event === null) {
      unsupported += 1;
      notes.push(
        unsupportedNote(firstMaster, firstMaster.reason ?? 'The event could not be read.'),
      );
      importOverridesAsStandalone(overrides, new Set<string>());
      continue;
    }
    const masterEvent = firstMaster.event;
    const masterValidation = validateImportedEvent(masterEvent, calendarId);
    if (!masterValidation.ok) {
      unsupported += 1;
      notes.push(unsupportedNote(firstMaster, masterValidation.error));
      importOverridesAsStandalone(overrides, new Set<string>());
      continue;
    }
    const master = createImportedEvent(db, group.uid, masterValidation.value);
    created += 1;
    existingUids.add(group.uid);

    if (masterEvent.recurrence === null) {
      importOverridesAsStandalone(overrides, new Set<string>());
      continue;
    }

    const seenOverrideStarts = new Set<string>();
    for (const override of overrides) {
      const occurrenceStart = overrideOccurrenceStart(override, masterEvent);
      if (override.outcome !== 'event' || override.event === null) {
        unsupported += 1;
        notes.push(unsupportedNote(override, override.reason ?? 'The event could not be read.'));
        if (occurrenceStart !== null) {
          addSeriesExclusion(db, master.id, occurrenceStart, null);
        }
        continue;
      }
      if (occurrenceStart === null) {
        unsupported += 1;
        notes.push(unsupportedNote(override, 'The RECURRENCE-ID date could not be read.'));
        continue;
      }
      if (seenOverrideStarts.has(occurrenceStart)) {
        skipped += 1;
        continue;
      }
      seenOverrideStarts.add(occurrenceStart);
      if (override.event.recurrence !== null) {
        unsupported += 1;
        notes.push(
          unsupportedNote(override, 'An occurrence override cannot carry its own recurrence rule.'),
        );
        addSeriesExclusion(db, master.id, occurrenceStart, null);
        continue;
      }
      const overrideValidation = validateImportedEvent(override.event, calendarId);
      if (!overrideValidation.ok) {
        unsupported += 1;
        notes.push(unsupportedNote(override, overrideValidation.error));
        addSeriesExclusion(db, master.id, occurrenceStart, null);
        continue;
      }
      const detached = createImportedEvent(
        db,
        `${randomUUID()}@roka.local`,
        overrideValidation.value,
      );
      created += 1;
      addSeriesExclusion(db, master.id, occurrenceStart, detached.id);
    }

    for (const exclusionStart of masterEvent.exclusions) {
      addSeriesExclusion(db, master.id, exclusionStart, null);
    }
  }

  const calendar = getCalendar(db, calendarId);
  if (calendar === undefined) {
    throw new Error('The imported calendar could not be read.');
  }
  return { calendar, created, skipped, unsupported, notes };
}

function failureReport(filename: string, notes: string[], error: unknown): ImportFileReport {
  return {
    filename,
    calendar: null,
    created: 0,
    skipped: 0,
    unsupported: 0,
    error:
      error instanceof ICalendarImportError || error instanceof ImportRequestError
        ? error.message
        : 'The file could not be imported.',
    notes,
  };
}

/**
 * Imports one or more `.ics` files, or one `.zip` of them. With a target
 * calendar the single file's events join that calendar; otherwise every file
 * creates its own calendar. Each file runs in its own transaction, and events
 * whose UID is already present are never updated.
 */
export function importFiles(db: Db, request: ImportRequest): ImportReport {
  const prepared = prepareImport(request);
  if (prepared.targetCalendarId !== null) {
    if (getCalendar(db, prepared.targetCalendarId) === undefined) {
      throw new ImportRequestError(404, 'calendar_not_found', 'That calendar does not exist.');
    }
  }

  const files: ImportFileReport[] = [];
  const createdCalendars: CalendarSummary[] = [];
  let createdTotal = 0;
  let skippedTotal = 0;
  let unsupportedTotal = 0;

  for (const file of prepared.files) {
    let parsed: ReturnType<typeof parseICalendarForImport>;
    try {
      parsed = parseICalendarForImport(strFromU8(file.data), {
        maxEvents: MAX_IMPORT_VEVENTS,
      });
    } catch (error) {
      files.push(failureReport(file.filename, [], error));
      continue;
    }
    const notes = ignoredNotes(parsed.ignored);
    try {
      const outcome = db.transaction(() =>
        importParsedFile(db, file.filename, parsed, prepared.targetCalendarId),
      )();
      const result: ImportFileReport = {
        filename: file.filename,
        calendar: outcome.calendar,
        created: outcome.created,
        skipped: outcome.skipped,
        unsupported: outcome.unsupported,
        error: null,
        notes: [...notes, ...outcome.notes],
      };
      files.push(result);
      createdTotal += outcome.created;
      skippedTotal += outcome.skipped;
      unsupportedTotal += outcome.unsupported;
      if (prepared.targetCalendarId === null) {
        createdCalendars.push(outcome.calendar);
      }
    } catch (error) {
      files.push(failureReport(file.filename, notes, error));
    }
  }

  return {
    files,
    createdCalendars,
    created: createdTotal,
    skipped: skippedTotal,
    unsupported: unsupportedTotal,
  };
}

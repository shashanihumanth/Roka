import { isValidTimeZone } from './timezone.js';
import { isValidIsoDate, normaliseInstant } from './date.js';
import { seriesStartDate, validateRecurrenceRule, type RecurrenceRule } from './recurrence.js';

export { isValidIsoDate, normaliseInstant } from './date.js';

/** The two kinds of stored event. */
export const EVENT_KINDS = ['timed', 'all_day'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface TimedEventTiming {
  kind: 'timed';
  startUtc: string;
  endUtc: string;
  timezone: string;
}

export interface AllDayEventTiming {
  kind: 'all_day';
  startDate: string;
  endDate: string;
}

export type EventTiming = TimedEventTiming | AllDayEventTiming;

interface EventCommon {
  id: string;
  uid: string;
  calendarId: string;
  title: string;
  description: string;
  location: string;
  isSeries: boolean;
  recurrence: RecurrenceRule | null;
  /** How many detached standalone events still belong to this series. */
  detachedEventCount: number;
}

/** A timed standalone event or series master as stored. */
export type TimedEventRecord = EventCommon & TimedEventTiming;

/** An all-day standalone event or series master as stored. */
export type AllDayEventRecord = EventCommon & AllDayEventTiming;

/** A standalone event or series master as stored. */
export type EventRecord = TimedEventRecord | AllDayEventRecord;

interface OccurrenceCommon {
  eventId: string;
  /** The occurrence's local date in the event timezone, or its start date. */
  occurrenceDate: string;
  occurrenceStart: string;
  calendarId: string;
  title: string;
  description: string;
  location: string;
  isSeries: boolean;
  recurrence: RecurrenceRule | null;
}

/** A single timed occurrence, as listed by `GET /api/events`. */
export type TimedEventOccurrence = OccurrenceCommon & TimedEventTiming;

/** A single all-day occurrence, as listed by `GET /api/events`. */
export type AllDayEventOccurrence = OccurrenceCommon & AllDayEventTiming;

/** A single occurrence of an event, as listed by `GET /api/events`. */
export type EventOccurrence = TimedEventOccurrence | AllDayEventOccurrence;

/**
 * A matching event returned by `GET /api/events/search`. A standalone event is
 * returned once with its own occurrence; a series is returned once with its
 * next upcoming occurrence, or with a null occurrence when none is upcoming.
 */
export interface EventSearchResult {
  eventId: string;
  calendarId: string;
  calendarName: string;
  title: string;
  kind: EventKind;
  isSeries: boolean;
  location: string;
  description: string;
  occurrence: EventOccurrence | null;
  upcoming: boolean;
}

/** Complete fields written when creating an event. */
export type EventCreateFields = {
  calendarId: string;
  title: string;
  description: string;
  location: string;
  recurrence: RecurrenceRule | null;
} & EventTiming;

/** Complete fields written when updating an event. */
export type EventUpdateFields = EventCreateFields;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** The part of a series an edit or delete applies to. */
export const OCCURRENCE_SCOPES = ['this', 'following', 'all'] as const;
export type OccurrenceScope = (typeof OCCURRENCE_SCOPES)[number];

/**
 * Validates the scope and occurrence identity supplied with an occurrence edit
 * or delete. `all` is the default, and `this` and `following` need the
 * occurrence's original start: a UTC instant for a timed series or an ISO date
 * for an all-day series.
 */
export function validateOccurrenceScope(
  scope: unknown,
  occurrenceStart: unknown,
  kind: EventKind,
): ValidationResult<{ scope: OccurrenceScope; occurrenceStart: string | null }> {
  const value = scope === undefined ? 'all' : scope;
  if (!(OCCURRENCE_SCOPES as readonly unknown[]).includes(value)) {
    return { ok: false, error: 'scope must be "this", "following", or "all".' };
  }
  const parsedScope = value as OccurrenceScope;
  if (parsedScope === 'all') {
    if (occurrenceStart !== undefined && occurrenceStart !== null) {
      if (kind === 'timed') {
        if (normaliseInstant(occurrenceStart) === undefined) {
          return {
            ok: false,
            error: 'occurrenceStart must be a valid ISO 8601 instant for a timed series.',
          };
        }
      } else if (typeof occurrenceStart !== 'string' || !isValidIsoDate(occurrenceStart)) {
        return {
          ok: false,
          error: 'occurrenceStart must be a valid YYYY-MM-DD date for an all-day series.',
        };
      }
    }
    return { ok: true, value: { scope: 'all', occurrenceStart: null } };
  }
  if (kind === 'timed') {
    const normalized = normaliseInstant(occurrenceStart);
    if (normalized === undefined) {
      return {
        ok: false,
        error: 'occurrenceStart must be a valid ISO 8601 instant for a timed series.',
      };
    }
    return { ok: true, value: { scope: parsedScope, occurrenceStart: normalized } };
  }
  if (typeof occurrenceStart !== 'string' || !isValidIsoDate(occurrenceStart)) {
    return {
      ok: false,
      error: 'occurrenceStart must be a valid YYYY-MM-DD date for an all-day series.',
    };
  }
  return { ok: true, value: { scope: parsedScope, occurrenceStart } };
}

const CREATE_KEYS = new Set([
  'calendarId',
  'title',
  'description',
  'location',
  'kind',
  'startUtc',
  'endUtc',
  'startDate',
  'endDate',
  'recurrence',
]);
type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validates `from` and `to` of the occurrence listing: a half-open local date range. */
export function validateDateRange(
  from: unknown,
  to: unknown,
): ValidationResult<{
  from: string;
  to: string;
}> {
  if (typeof from !== 'string' || !isValidIsoDate(from)) {
    return { ok: false, error: 'from must be a valid YYYY-MM-DD date.' };
  }
  if (typeof to !== 'string' || !isValidIsoDate(to)) {
    return { ok: false, error: 'to must be a valid YYYY-MM-DD date.' };
  }
  if (to <= from) {
    return { ok: false, error: 'to must be after from.' };
  }
  return { ok: true, value: { from, to } };
}

function validateCommonFields(record: JsonRecord): ValidationResult<{
  calendarId: string;
  title: string;
  description: string;
  location: string;
}> {
  const calendarId = record['calendarId'];
  if (
    typeof calendarId !== 'string' ||
    calendarId.length === 0 ||
    calendarId.trim() !== calendarId
  ) {
    return { ok: false, error: 'calendarId must be a calendar identifier.' };
  }

  const title = 'title' in record ? record['title'] : '';
  if (typeof title !== 'string') {
    return { ok: false, error: 'title must be a string.' };
  }

  const description = 'description' in record ? record['description'] : '';
  if (typeof description !== 'string') {
    return { ok: false, error: 'description must be a string.' };
  }

  const location = 'location' in record ? record['location'] : '';
  if (typeof location !== 'string') {
    return { ok: false, error: 'location must be a string.' };
  }

  return { ok: true, value: { calendarId, title, description, location } };
}

function validateTiming(
  record: JsonRecord,
  kind: EventKind,
  timezone: string,
): ValidationResult<EventTiming> {
  if (kind === 'timed') {
    if ('startDate' in record || 'endDate' in record) {
      return { ok: false, error: 'startDate and endDate are not allowed for a timed event.' };
    }
    const startUtc = normaliseInstant(record['startUtc']);
    const endUtc = normaliseInstant(record['endUtc']);
    if (startUtc === undefined) {
      return { ok: false, error: 'startUtc must be a valid ISO 8601 instant with an offset.' };
    }
    if (endUtc === undefined) {
      return { ok: false, error: 'endUtc must be a valid ISO 8601 instant with an offset.' };
    }
    if (endUtc <= startUtc) {
      return { ok: false, error: 'A timed event must end after it starts.' };
    }
    if (!isValidTimeZone(timezone)) {
      return { ok: false, error: 'timezone must be a valid IANA time zone.' };
    }
    return { ok: true, value: { kind, startUtc, endUtc, timezone } };
  }

  if ('startUtc' in record || 'endUtc' in record) {
    return { ok: false, error: 'startUtc and endUtc are not allowed for an all-day event.' };
  }
  const startDate = record['startDate'];
  const endDate = record['endDate'];
  if (typeof startDate !== 'string' || !isValidIsoDate(startDate)) {
    return { ok: false, error: 'startDate must be a valid YYYY-MM-DD date.' };
  }
  if (typeof endDate !== 'string' || !isValidIsoDate(endDate)) {
    return { ok: false, error: 'endDate must be a valid YYYY-MM-DD date.' };
  }
  if (endDate <= startDate) {
    return { ok: false, error: 'An all-day event must end after it starts.' };
  }
  return { ok: true, value: { kind, startDate, endDate } };
}

function rejectUnknownKeys(record: JsonRecord, allowed: Set<string>): string | undefined {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      return `Unknown event field "${key}".`;
    }
  }
  return undefined;
}

/**
 * Validates a `POST /api/events` body. New timed events take the supplied
 * display timezone as their event timezone; all-day events are date-only.
 */
export function validateEventCreate(
  input: unknown,
  defaultTimezone: string,
): ValidationResult<EventCreateFields> {
  if (!isJsonRecord(input)) {
    return { ok: false, error: 'An event must be a JSON object.' };
  }
  const unknownKey = rejectUnknownKeys(input, CREATE_KEYS);
  if (unknownKey !== undefined) {
    return { ok: false, error: unknownKey };
  }
  const common = validateCommonFields(input);
  if (!common.ok) {
    return common;
  }
  const kind = input['kind'];
  if (kind !== 'timed' && kind !== 'all_day') {
    return { ok: false, error: 'kind must be "timed" or "all_day".' };
  }
  const timing = validateTiming(input, kind, defaultTimezone);
  if (!timing.ok) {
    return timing;
  }
  const recurrence = validateRecurrenceRule(
    'recurrence' in input ? input['recurrence'] : null,
    seriesStartDate(timing.value),
  );
  if (!recurrence.ok) {
    return recurrence;
  }
  return { ok: true, value: { ...common.value, ...timing.value, recurrence: recurrence.value } };
}

/**
 * Validates a `PATCH /api/events/:id` body against the stored event. A timed
 * event keeps its event timezone; switching from all-day to timed takes the
 * supplied display timezone.
 */
export function validateEventUpdate(
  input: unknown,
  existing: EventRecord,
  defaultTimezone: string,
): ValidationResult<EventUpdateFields> {
  if (!isJsonRecord(input)) {
    return { ok: false, error: 'An event must be a JSON object.' };
  }
  if (Object.keys(input).length === 0) {
    return { ok: false, error: 'At least one event field is required.' };
  }
  const unknownKey = rejectUnknownKeys(input, CREATE_KEYS);
  if (unknownKey !== undefined) {
    return { ok: false, error: unknownKey };
  }

  const kind = 'kind' in input ? input['kind'] : existing.kind;
  if (kind !== 'timed' && kind !== 'all_day') {
    return { ok: false, error: 'kind must be "timed" or "all_day".' };
  }

  const mergedCommon = {
    calendarId: 'calendarId' in input ? input['calendarId'] : existing.calendarId,
    title: 'title' in input ? input['title'] : existing.title,
    description: 'description' in input ? input['description'] : existing.description,
    location: 'location' in input ? input['location'] : existing.location,
  };
  const common = validateCommonFields(mergedCommon);
  if (!common.ok) {
    return common;
  }

  let timing: ValidationResult<EventTiming>;
  if (kind !== existing.kind) {
    timing = validateTiming(input, kind, defaultTimezone);
  } else if (existing.kind === 'timed') {
    timing = validateTiming(
      {
        startUtc: 'startUtc' in input ? input['startUtc'] : existing.startUtc,
        endUtc: 'endUtc' in input ? input['endUtc'] : existing.endUtc,
        ...('startDate' in input ? { startDate: input['startDate'] } : {}),
        ...('endDate' in input ? { endDate: input['endDate'] } : {}),
      },
      kind,
      existing.timezone,
    );
  } else {
    timing = validateTiming(
      {
        startDate: 'startDate' in input ? input['startDate'] : existing.startDate,
        endDate: 'endDate' in input ? input['endDate'] : existing.endDate,
        ...('startUtc' in input ? { startUtc: input['startUtc'] } : {}),
        ...('endUtc' in input ? { endUtc: input['endUtc'] } : {}),
      },
      kind,
      defaultTimezone,
    );
  }
  if (!timing.ok) {
    return timing;
  }
  const recurrence = validateRecurrenceRule(
    'recurrence' in input ? input['recurrence'] : existing.recurrence,
    seriesStartDate(timing.value),
  );
  if (!recurrence.ok) {
    return recurrence;
  }
  return { ok: true, value: { ...common.value, ...timing.value, recurrence: recurrence.value } };
}

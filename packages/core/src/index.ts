/**
 * Response body of `GET /api/health`.
 *
 * `schemaVersion` is the highest migration version applied to the local
 * database, which makes the migration runner observable through the API.
 */
export interface HealthResponse {
  status: 'ok';
  schemaVersion: number;
}

/** Allowed values for the day a week starts on. */
export const WEEK_STARTS = ['monday', 'sunday'] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];

/** Allowed values for the clock used to display times. */
export const TIME_FORMATS = ['12h', '24h'] as const;
export type TimeFormat = (typeof TIME_FORMATS)[number];

/** Views a calendar can open in. */
export const CALENDAR_VIEWS = ['day', 'week', 'month', 'agenda'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

/** Colour tokens available to calendars. */
export const CALENDAR_COLOR_TOKENS = ['blue', 'green', 'amber', 'violet'] as const;
export type CalendarColorToken = (typeof CALENDAR_COLOR_TOKENS)[number];

/** The single settings row for this Roka installation. */
export interface Settings {
  displayTimezone: string | null;
  weekStart: WeekStart;
  timeFormat: TimeFormat;
  defaultView: CalendarView;
}

/** Fields that `PATCH /api/settings` may change. */
export interface SettingsPatch {
  displayTimezone?: string;
  weekStart?: WeekStart;
  timeFormat?: TimeFormat;
  defaultView?: CalendarView;
}

/** A calendar as listed by `GET /api/calendars`. */
export interface CalendarSummary {
  id: string;
  name: string;
  color: CalendarColorToken;
  visible: boolean;
  eventCount: number;
}

/** The first-run settings: Monday week start, 24-hour clock, Week view, unset timezone. */
export const DEFAULT_SETTINGS: Settings = {
  displayTimezone: null,
  weekStart: 'monday',
  timeFormat: '24h',
  defaultView: 'week',
};

/** Returns whether a value is an IANA time zone identifier this runtime understands. */
export function isValidTimeZone(value: string): boolean {
  if (value.length === 0 || value !== value.trim()) {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export type SettingsPatchResult = { ok: true; value: SettingsPatch } | { ok: false; error: string };

const SETTINGS_PATCH_KEYS = new Set(['displayTimezone', 'weekStart', 'timeFormat', 'defaultView']);

/** Validates a `PATCH /api/settings` body and returns the fields to apply. */
export function validateSettingsPatch(input: unknown): SettingsPatchResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, error: 'Settings must be a JSON object.' };
  }

  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 0) {
    return { ok: false, error: 'At least one setting is required.' };
  }

  for (const key of keys) {
    if (!SETTINGS_PATCH_KEYS.has(key)) {
      return { ok: false, error: `Unknown setting "${key}".` };
    }
  }

  const patch: SettingsPatch = {};

  if ('displayTimezone' in record) {
    const value = record['displayTimezone'];
    if (typeof value !== 'string') {
      return { ok: false, error: 'displayTimezone must be a valid IANA time zone.' };
    }
    const zone = value.trim();
    if (!isValidTimeZone(zone)) {
      return { ok: false, error: 'displayTimezone must be a valid IANA time zone.' };
    }
    patch.displayTimezone = zone;
  }

  if ('weekStart' in record) {
    const value = record['weekStart'];
    if (!isOneOf(WEEK_STARTS, value)) {
      return { ok: false, error: 'weekStart must be "monday" or "sunday".' };
    }
    patch.weekStart = value;
  }

  if ('timeFormat' in record) {
    const value = record['timeFormat'];
    if (!isOneOf(TIME_FORMATS, value)) {
      return { ok: false, error: 'timeFormat must be "12h" or "24h".' };
    }
    patch.timeFormat = value;
  }

  if ('defaultView' in record) {
    const value = record['defaultView'];
    if (!isOneOf(CALENDAR_VIEWS, value)) {
      return { ok: false, error: 'defaultView must be "day", "week", "month", or "agenda".' };
    }
    patch.defaultView = value;
  }

  return { ok: true, value: patch };
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

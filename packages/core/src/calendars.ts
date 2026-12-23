import type { ValidationResult } from './events.js';

/** Colour tokens available to calendars. */
export const CALENDAR_COLOR_TOKENS = ['blue', 'green', 'amber', 'violet'] as const;
export type CalendarColorToken = (typeof CALENDAR_COLOR_TOKENS)[number];

/** A calendar as listed by `GET /api/calendars`. */
export interface CalendarSummary {
  id: string;
  name: string;
  color: CalendarColorToken;
  visible: boolean;
  eventCount: number;
}

/** Complete fields written when creating a calendar. */
export interface CalendarCreateFields {
  name: string;
  color: CalendarColorToken;
  visible: boolean;
}

/** Fields that `PATCH /api/calendars/:id` may change. */
export interface CalendarPatch {
  name?: string;
  color?: CalendarColorToken;
  visible?: boolean;
}

const CALENDAR_NAME_MAX_LENGTH = 80;
const CREATE_KEYS = new Set(['name', 'color', 'visible']);
const PATCH_KEYS = CREATE_KEYS;

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(record: JsonRecord, allowed: Set<string>): string | undefined {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      return `Unknown calendar field "${key}".`;
    }
  }
  return undefined;
}

function isCalendarColorToken(value: unknown): value is CalendarColorToken {
  return typeof value === 'string' && (CALENDAR_COLOR_TOKENS as readonly string[]).includes(value);
}

function validateName(value: unknown): ValidationResult<string> {
  if (typeof value !== 'string') {
    return { ok: false, error: 'name must be a string.' };
  }
  const name = value.trim();
  if (name.length < 1 || name.length > CALENDAR_NAME_MAX_LENGTH) {
    return { ok: false, error: 'name must be 1 to 80 characters.' };
  }
  return { ok: true, value: name };
}

function validateColor(value: unknown): ValidationResult<CalendarColorToken> {
  if (!isCalendarColorToken(value)) {
    return { ok: false, error: 'color must be "blue", "green", "amber", or "violet".' };
  }
  return { ok: true, value };
}

function validateVisible(value: unknown): ValidationResult<boolean> {
  if (typeof value !== 'boolean') {
    return { ok: false, error: 'visible must be true or false.' };
  }
  return { ok: true, value };
}

/**
 * Validates a `POST /api/calendars` body. A new calendar is visible unless the
 * body says otherwise; its name is stored trimmed and may repeat.
 */
export function validateCalendarCreate(input: unknown): ValidationResult<CalendarCreateFields> {
  if (!isJsonRecord(input)) {
    return { ok: false, error: 'A calendar must be a JSON object.' };
  }
  const unknownKey = rejectUnknownKeys(input, CREATE_KEYS);
  if (unknownKey !== undefined) {
    return { ok: false, error: unknownKey };
  }

  const name = validateName(input['name']);
  if (!name.ok) {
    return name;
  }
  const color = validateColor(input['color']);
  if (!color.ok) {
    return color;
  }
  let visible = true;
  if ('visible' in input) {
    const parsedVisible = validateVisible(input['visible']);
    if (!parsedVisible.ok) {
      return parsedVisible;
    }
    visible = parsedVisible.value;
  }
  return { ok: true, value: { name: name.value, color: color.value, visible } };
}

/** Validates a `PATCH /api/calendars/:id` body and returns the fields to apply. */
export function validateCalendarPatch(input: unknown): ValidationResult<CalendarPatch> {
  if (!isJsonRecord(input)) {
    return { ok: false, error: 'A calendar must be a JSON object.' };
  }
  if (Object.keys(input).length === 0) {
    return { ok: false, error: 'At least one calendar field is required.' };
  }
  const unknownKey = rejectUnknownKeys(input, PATCH_KEYS);
  if (unknownKey !== undefined) {
    return { ok: false, error: unknownKey };
  }

  const patch: CalendarPatch = {};
  if ('name' in input) {
    const name = validateName(input['name']);
    if (!name.ok) {
      return name;
    }
    patch.name = name.value;
  }
  if ('color' in input) {
    const color = validateColor(input['color']);
    if (!color.ok) {
      return color;
    }
    patch.color = color.value;
  }
  if ('visible' in input) {
    const visible = validateVisible(input['visible']);
    if (!visible.ok) {
      return visible;
    }
    patch.visible = visible.value;
  }
  return { ok: true, value: patch };
}

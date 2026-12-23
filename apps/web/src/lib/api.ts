import type {
  CalendarCreateFields,
  CalendarPatch,
  CalendarSummary,
  EventOccurrence,
  EventRecord,
  EventSearchResult,
  OccurrenceScope,
  RecurrenceRule,
  Settings,
  SettingsPatch,
} from '@roka/core';
import { resolveDisplayTimeZone } from './timezone';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (!response.ok) {
    let message = `Roka returned HTTP ${response.status}.`;
    try {
      const payload = (await response.json()) as { error?: unknown };
      if (typeof payload.error === 'string' && payload.error.length > 0) {
        message = payload.error;
      }
    } catch {
      // The response was not JSON; keep the status-based message.
    }
    throw new ApiError(message, response.status);
  }
  return response;
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

interface SettingsResponse {
  settings: Settings;
  serverTimeZone: string | null;
}

async function fetchSettingsWithServerZone(): Promise<SettingsResponse> {
  const response = await request('/api/settings');
  const settings = await readJson<Settings>(response);
  return {
    settings,
    serverTimeZone: response.headers.get('x-roka-server-timezone'),
  };
}

export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  const response = await request('/api/settings', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return readJson<Settings>(response);
}

/**
 * Loads settings and, on first run, stores the resolved display timezone:
 * the browser's zone when it can report one, otherwise the server's zone.
 */
export async function loadSettings(): Promise<Settings> {
  const { settings, serverTimeZone } = await fetchSettingsWithServerZone();
  if (settings.displayTimezone !== null) {
    return settings;
  }
  return updateSettings({
    displayTimezone: resolveDisplayTimeZone(serverTimeZone),
  });
}

export async function fetchCalendars(): Promise<CalendarSummary[]> {
  const response = await request('/api/calendars');
  return readJson<CalendarSummary[]>(response);
}

export async function createCalendar(input: CalendarCreateFields): Promise<CalendarSummary> {
  const response = await request('/api/calendars', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<CalendarSummary>(response);
}

export async function updateCalendar(id: string, patch: CalendarPatch): Promise<CalendarSummary> {
  const response = await request(`/api/calendars/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return readJson<CalendarSummary>(response);
}

export interface DeleteCalendarResult {
  removedEvents: number;
}

export async function deleteCalendar(id: string): Promise<DeleteCalendarResult> {
  const response = await request(`/api/calendars/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return readJson<DeleteCalendarResult>(response);
}

/** The fields the event dialog sends when creating or updating an event. */
export type EventWriteInput = {
  calendarId: string;
  title: string;
  description: string;
  location: string;
  recurrence: RecurrenceRule | null;
} & (
  | { kind: 'timed'; startUtc: string; endUtc: string }
  | { kind: 'all_day'; startDate: string; endDate: string }
);

export async function fetchEvents(from: string, to: string): Promise<EventOccurrence[]> {
  const response = await request(
    `/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  return readJson<EventOccurrence[]>(response);
}

export async function fetchEvent(id: string): Promise<EventRecord> {
  const response = await request(`/api/events/${encodeURIComponent(id)}`);
  return readJson<EventRecord>(response);
}

export async function searchEvents(query: string): Promise<EventSearchResult[]> {
  const response = await request(`/api/events/search?q=${encodeURIComponent(query)}`);
  return readJson<EventSearchResult[]>(response);
}

export async function createEvent(input: EventWriteInput): Promise<EventRecord> {
  const response = await request('/api/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<EventRecord>(response);
}

/** A partial event edit; omitted fields keep their stored values. */
export type EventPatchInput = {
  calendarId?: string;
  title?: string;
  description?: string;
  location?: string;
  recurrence?: RecurrenceRule | null;
} & (
  | { kind?: 'timed'; startUtc?: string; endUtc?: string }
  | { kind?: 'all_day'; startDate?: string; endDate?: string }
);

function occurrenceQuery(scope?: OccurrenceScope, occurrenceDate?: string): string {
  if (scope === undefined || scope === 'all') {
    return '';
  }
  const params = new URLSearchParams({ scope, occurrence: occurrenceDate ?? '' });
  return `?${params.toString()}`;
}

export async function updateEvent(
  id: string,
  input: EventWriteInput | EventPatchInput,
  scope?: OccurrenceScope,
  occurrenceDate?: string,
): Promise<EventRecord> {
  const response = await request(
    `/api/events/${encodeURIComponent(id)}${occurrenceQuery(scope, occurrenceDate)}`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return readJson<EventRecord>(response);
}

export interface DeleteEventResult {
  undoToken: string;
  expiresAt: string;
}

export async function deleteEvent(
  id: string,
  scope?: OccurrenceScope,
  occurrenceDate?: string,
): Promise<DeleteEventResult> {
  const response = await request(
    `/api/events/${encodeURIComponent(id)}${occurrenceQuery(scope, occurrenceDate)}`,
    { method: 'DELETE' },
  );
  return readJson<DeleteEventResult>(response);
}

export async function undoDelete(token: string): Promise<EventRecord> {
  const response = await request(`/api/undo/${encodeURIComponent(token)}`, { method: 'POST' });
  return readJson<EventRecord>(response);
}

/** A downloaded export file and the filename the server chose for it. */
export interface ExportDownload {
  blob: Blob;
  filename: string;
}

function filenameFromDisposition(disposition: string | null, fallback: string): string {
  if (disposition === null) {
    return fallback;
  }
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return match?.[1] ?? fallback;
}

async function downloadExport(path: string, fallbackFilename: string): Promise<ExportDownload> {
  const response = await request(path);
  return {
    blob: await response.blob(),
    filename: filenameFromDisposition(
      response.headers.get('content-disposition'),
      fallbackFilename,
    ),
  };
}

export function exportCalendarFile(id: string): Promise<ExportDownload> {
  return downloadExport(`/api/calendars/${encodeURIComponent(id)}/export.ics`, 'calendar.ics');
}

export function exportAllCalendarsFile(): Promise<ExportDownload> {
  return downloadExport('/api/export.zip', 'roka-calendars.zip');
}

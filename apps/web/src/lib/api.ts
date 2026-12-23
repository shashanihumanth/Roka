import type {
  CalendarCreateFields,
  CalendarPatch,
  CalendarSummary,
  EventOccurrence,
  EventRecord,
  EventSearchResult,
  ImportReport,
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

function occurrenceQuery(scope?: OccurrenceScope, occurrenceStart?: string): string {
  if (scope === undefined || scope === 'all') {
    return '';
  }
  const params = new URLSearchParams({ scope, occurrenceStart: occurrenceStart ?? '' });
  return `?${params.toString()}`;
}

/** The response of a scoped series edit: the original series and the event it produced. */
export interface ScopedEventUpdate {
  event: EventRecord;
  series: EventRecord | null;
}

export type EventUpdateResult = EventRecord | ScopedEventUpdate;

/** The event produced by an edit, whether the API returned one event or a scoped pair. */
export function eventFromUpdateResult(result: EventUpdateResult): EventRecord {
  return 'event' in result && 'series' in result ? result.event : result;
}

export async function updateEvent(
  id: string,
  input: EventWriteInput | EventPatchInput,
  scope?: OccurrenceScope,
  occurrenceStart?: string,
): Promise<EventUpdateResult> {
  const response = await request(
    `/api/events/${encodeURIComponent(id)}${occurrenceQuery(scope, occurrenceStart)}`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return readJson<EventUpdateResult>(response);
}

export interface DeleteEventResult {
  undoToken: string;
  expiresAt: string;
}

export async function deleteEvent(
  id: string,
  scope?: OccurrenceScope,
  occurrenceStart?: string,
): Promise<DeleteEventResult> {
  const response = await request(
    `/api/events/${encodeURIComponent(id)}${occurrenceQuery(scope, occurrenceStart)}`,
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

/** How an import upload is progressing. */
export interface ImportProgress {
  phase: 'uploading' | 'importing';
  /** Fraction of the upload sent, from 0 to 1. */
  percent: number;
}

/**
 * Uploads one or more .ics files, or one .zip, to `POST /api/import`. The
 * target calendar applies only when the upload is a single .ics file.
 */
export function importFiles(
  files: readonly File[],
  targetCalendarId: string | null,
  onProgress?: (progress: ImportProgress) => void,
): Promise<ImportReport> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    if (targetCalendarId !== null) {
      form.append('calendarId', targetCalendarId);
    }
    for (const file of files) {
      form.append('files', file, file.name);
    }
    const request = new XMLHttpRequest();
    request.open('POST', '/api/import');
    request.responseType = 'json';
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.({ phase: 'uploading', percent: Math.min(1, event.loaded / event.total) });
      }
    });
    request.upload.addEventListener('load', () => {
      onProgress?.({ phase: 'importing', percent: 1 });
    });
    request.addEventListener('load', () => {
      if (request.status >= 200 && request.status < 300) {
        resolve(request.response as ImportReport);
        return;
      }
      const payload = request.response as { error?: unknown } | null;
      const message =
        payload !== null &&
        typeof payload === 'object' &&
        typeof payload.error === 'string' &&
        payload.error.length > 0
          ? payload.error
          : `Roka returned HTTP ${request.status}.`;
      reject(new ApiError(message, request.status));
    });
    request.addEventListener('error', () => {
      reject(new ApiError('Roka could not reach its local server.', 0));
    });
    request.addEventListener('abort', () => {
      reject(new ApiError('The import was cancelled.', 0));
    });
    onProgress?.({ phase: 'uploading', percent: 0 });
    request.send(form);
  });
}

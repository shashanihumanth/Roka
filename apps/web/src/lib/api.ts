import type { CalendarSummary, Settings, SettingsPatch } from '@roka/core';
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

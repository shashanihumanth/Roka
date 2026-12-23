import { afterEach, describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import type { CalendarSummary, EventRecord } from '@roka/core';
import { parseICalendar } from '../src/ical.js';
import { startServer, type TestServer } from './helpers/server.js';

const servers: TestServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop();
  }
});

async function start(): Promise<TestServer> {
  const server = await startServer();
  servers.push(server);
  return server;
}

async function createCalendar(server: TestServer, body: unknown): Promise<CalendarSummary> {
  const response = await fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as CalendarSummary;
}

async function createEvent(server: TestServer, body: unknown): Promise<EventRecord> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as EventRecord;
}

function patchEvent(server: TestServer, id: string, body: unknown, query = ''): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events/${id}${query}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}

function deleteEvent(server: TestServer, id: string, query = ''): Promise<Response> {
  return fetch(`${server.baseUrl}/api/events/${id}${query}`, {
    method: 'DELETE',
    headers: { origin: server.baseUrl },
  });
}

async function patchSettings(server: TestServer, body: unknown): Promise<void> {
  const response = await fetch(`${server.baseUrl}/api/settings`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
}

function exportCalendar(server: TestServer, id: string): Promise<Response> {
  return fetch(`${server.baseUrl}/api/calendars/${encodeURIComponent(id)}/export.ics`);
}

describe('GET /api/calendars/:id/export.ics', () => {
  it('downloads one calendar as an .ics with safe headers, text escaping, and no colours or settings', async () => {
    const server = await start();
    await patchSettings(server, { displayTimezone: 'Europe/London', timeFormat: '12h' });
    const calendar = await createCalendar(server, { name: 'Work / Home 2026', color: 'green' });
    await createEvent(server, {
      calendarId: calendar.id,
      title: 'Planning, review; notes',
      description: 'Line one\nLine two, with comma; and \\ slash',
      location: 'Room 1',
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-25',
    });

    const response = await exportCalendar(server, calendar.id);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="Work-Home-2026.ics"',
    );
    const text = await response.text();
    expect(text).toContain('BEGIN:VCALENDAR');
    expect(text).toContain('X-WR-CALNAME:Work / Home 2026');
    expect(text).not.toContain('X-APPLE-CALENDAR-COLOR');
    expect(text).not.toContain('X-WR-TIMEZONE');
    expect(text).not.toContain('Europe/London');
    expect(text).not.toContain('COLOR:');

    const parsed = parseICalendar(text);
    expect(parsed.name).toBe('Work / Home 2026');
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0]).toMatchObject({
      title: 'Planning, review; notes',
      description: 'Line one\nLine two, with comma; and \\ slash',
      location: 'Room 1',
      timing: { kind: 'all_day', startDate: '2026-12-24', endDate: '2026-12-25' },
      recurrence: null,
      exclusions: [],
    });
  });

  it('writes series rules, exclusions, detached events, all-day dates, and timed event timezones with VTIMEZONE definitions', async () => {
    const server = await start();
    await patchSettings(server, { displayTimezone: 'Europe/Paris' });
    const series = await createEvent(server, {
      calendarId: 'personal',
      title: 'Standup',
      description: 'Daily; sync',
      location: 'Room 1',
      kind: 'timed',
      startUtc: '2026-03-02T08:00:00.000Z',
      endUtc: '2026-03-02T08:30:00.000Z',
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 3],
        end: { kind: 'until', date: '2026-03-31' },
      },
    });
    expect(
      (await deleteEvent(server, series.id, '?scope=this&occurrenceStart=2026-03-04T08:00:00.000Z'))
        .status,
    ).toBe(200);
    expect(
      (
        await patchEvent(
          server,
          series.id,
          { title: 'Standup planning' },
          '?scope=this&occurrenceStart=2026-03-09T08:00:00.000Z',
        )
      ).status,
    ).toBe(200);
    const tripEvent = await createEvent(server, {
      calendarId: 'personal',
      title: 'Trip',
      kind: 'all_day',
      startDate: '2026-04-01',
      endDate: '2026-04-04',
      recurrence: { frequency: 'yearly', interval: 1, end: { kind: 'after', count: 2 } },
    });
    expect(
      (await deleteEvent(server, tripEvent.id, '?scope=this&occurrenceStart=2027-04-01')).status,
    ).toBe(200);
    await createEvent(server, {
      calendarId: 'personal',
      title: 'Forever',
      kind: 'all_day',
      startDate: '2026-05-01',
      endDate: '2026-05-02',
      recurrence: { frequency: 'monthly', interval: 1, end: { kind: 'never' } },
    });

    const response = await exportCalendar(server, 'personal');

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('BEGIN:VTIMEZONE');
    expect(text).toContain('TZID:Europe/Paris');
    expect(text).not.toContain('TZURL:');
    expect(text).toContain('DTSTART;TZID=Europe/Paris:20260302T090000');
    expect(text).toContain('EXDATE;TZID=Europe/Paris:20260304T090000');
    expect(text).toContain('DTSTART;VALUE=DATE:20260401');
    expect(text).toContain('DTEND;VALUE=DATE:20260404');
    expect(text).toContain('EXDATE;VALUE=DATE:20270401');
    expect(text).toContain('RRULE:FREQ=WEEKLY');
    expect(text).toContain('UNTIL=20260331T215959Z');
    expect(text).toContain('BYDAY=MO,WE');

    const parsed = parseICalendar(text);
    const master = parsed.events.find((event) => event.uid === series.uid);
    expect(master).toMatchObject({
      title: 'Standup',
      description: 'Daily; sync',
      location: 'Room 1',
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 3],
        end: { kind: 'until', date: '2026-03-31' },
      },
      timing: {
        kind: 'timed',
        startUtc: '2026-03-02T08:00:00.000Z',
        endUtc: '2026-03-02T08:30:00.000Z',
        timezone: 'Europe/Paris',
      },
    });
    expect(master?.exclusions.sort()).toEqual([
      '2026-03-04T08:00:00.000Z',
      '2026-03-09T08:00:00.000Z',
    ]);

    const detached = parsed.events.find((event) => event.title === 'Standup planning');
    expect(detached).toBeDefined();
    expect(detached?.uid).not.toBe(series.uid);
    expect(detached?.recurrence).toBeNull();
    expect(detached?.timing).toEqual({
      kind: 'timed',
      startUtc: '2026-03-09T08:00:00.000Z',
      endUtc: '2026-03-09T08:30:00.000Z',
      timezone: 'Europe/Paris',
    });

    const trip = parsed.events.find((event) => event.title === 'Trip');
    expect(trip).toMatchObject({
      timing: { kind: 'all_day', startDate: '2026-04-01', endDate: '2026-04-04' },
      recurrence: {
        frequency: 'yearly',
        interval: 1,
        weekdays: null,
        end: { kind: 'after', count: 2 },
      },
      exclusions: ['2027-04-01'],
    });

    const forever = parsed.events.find((event) => event.title === 'Forever');
    expect(forever).toMatchObject({
      timing: { kind: 'all_day', startDate: '2026-05-01', endDate: '2026-05-02' },
      recurrence: {
        frequency: 'monthly',
        interval: 1,
        weekdays: null,
        end: { kind: 'never' },
      },
      exclusions: [],
    });
  });

  it('returns a JSON 404 for an unknown calendar', async () => {
    const server = await start();
    const response = await exportCalendar(server, 'missing');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: 'That calendar does not exist.',
      code: 'calendar_not_found',
    });
  });

  it('matches each VTIMEZONE TZID to the event timezone, including UTC and zone aliases', async () => {
    const server = await start();
    await patchSettings(server, { displayTimezone: 'UTC' });
    await createEvent(server, {
      calendarId: 'personal',
      title: 'UTC meeting',
      kind: 'timed',
      startUtc: '2026-12-24T10:00:00.000Z',
      endUtc: '2026-12-24T11:00:00.000Z',
    });
    await patchSettings(server, { displayTimezone: 'Asia/Calcutta' });
    const kolkata = await createCalendar(server, { name: 'Kolkata', color: 'amber' });
    await createEvent(server, {
      calendarId: kolkata.id,
      title: 'Local meeting',
      kind: 'timed',
      startUtc: '2026-12-24T10:00:00.000Z',
      endUtc: '2026-12-24T11:00:00.000Z',
    });

    const utcText = await (await exportCalendar(server, 'personal')).text();
    expect(utcText).toContain('DTSTART:20261224T100000Z');
    expect(utcText).not.toContain('BEGIN:VTIMEZONE');
    expect(parseICalendar(utcText).events[0]?.timing).toEqual({
      kind: 'timed',
      startUtc: '2026-12-24T10:00:00.000Z',
      endUtc: '2026-12-24T11:00:00.000Z',
      timezone: 'UTC',
    });

    const localText = await (await exportCalendar(server, kolkata.id)).text();
    expect(localText).toContain('TZID:Asia/Calcutta');
    expect(localText).not.toContain('TZID:Asia/Kolkata');
    expect(parseICalendar(localText).events[0]?.timing).toEqual({
      kind: 'timed',
      startUtc: '2026-12-24T10:00:00.000Z',
      endUtc: '2026-12-24T11:00:00.000Z',
      timezone: 'Asia/Calcutta',
    });
  });
});

describe('GET /api/export.zip', () => {
  it('downloads one .ics per calendar with unique safe filenames, including hidden calendars', async () => {
    const server = await start();
    const first = await createCalendar(server, { name: 'Work / Home', color: 'green' });
    const second = await createCalendar(server, {
      name: 'Work : Home',
      color: 'amber',
      visible: false,
    });
    await createEvent(server, {
      calendarId: first.id,
      title: 'On first',
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-25',
    });
    await createEvent(server, {
      calendarId: second.id,
      title: 'On second',
      kind: 'all_day',
      startDate: '2026-12-26',
      endDate: '2026-12-27',
    });

    const response = await fetch(`${server.baseUrl}/api/export.zip`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="roka-calendars.zip"',
    );
    const entries = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual([
      'Personal.ics',
      'Work-Home-2.ics',
      'Work-Home.ics',
    ]);
    const parsed = Object.fromEntries(
      Object.entries(entries).map(([name, data]) => [name, parseICalendar(strFromU8(data))]),
    );
    expect(parsed['Personal.ics']?.name).toBe('Personal');
    expect(parsed['Personal.ics']?.events).toEqual([]);
    expect(parsed['Work-Home.ics']).toMatchObject({
      name: 'Work / Home',
      events: [{ title: 'On first' }],
    });
    expect(parsed['Work-Home-2.ics']).toMatchObject({
      name: 'Work : Home',
      events: [{ title: 'On second' }],
    });
    for (const data of Object.values(entries)) {
      const text = strFromU8(data);
      expect(text).not.toContain('X-APPLE-CALENDAR-COLOR');
      expect(text).not.toContain('COLOR:');
    }
  });
});

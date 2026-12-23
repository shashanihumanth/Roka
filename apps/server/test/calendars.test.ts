import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CalendarSummary, EventOccurrence } from '@roka/core';
import { startServer, type TestServer } from './helpers/server.js';

const servers: TestServer[] = [];
const dataDirs: string[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop();
  }
  for (const dataDir of dataDirs.splice(0)) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

async function start(dataDir?: string): Promise<TestServer> {
  const server = await startServer(dataDir === undefined ? {} : { dataDir });
  servers.push(server);
  return server;
}

async function freshDataDir(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), 'roka-calendars-'));
  dataDirs.push(dataDir);
  return dataDir;
}

function postCalendar(server: TestServer, body: unknown): Promise<Response> {
  return fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}

function patchCalendar(server: TestServer, id: string, body: unknown): Promise<Response> {
  return fetch(`${server.baseUrl}/api/calendars/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
}

function deleteCalendar(server: TestServer, id: string): Promise<Response> {
  return fetch(`${server.baseUrl}/api/calendars/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { origin: server.baseUrl },
  });
}

async function listCalendars(server: TestServer): Promise<CalendarSummary[]> {
  const response = await fetch(`${server.baseUrl}/api/calendars`);
  expect(response.status).toBe(200);
  return (await response.json()) as CalendarSummary[];
}

async function createCalendar(server: TestServer, body: unknown): Promise<CalendarSummary> {
  const response = await postCalendar(server, body);
  expect(response.status).toBe(201);
  return (await response.json()) as CalendarSummary;
}

async function postEvent(server: TestServer, body: unknown): Promise<void> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
}

async function listOccurrences(
  server: TestServer,
  from: string,
  to: string,
): Promise<EventOccurrence[]> {
  const response = await fetch(
    `${server.baseUrl}/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as EventOccurrence[];
}

describe('POST /api/calendars', () => {
  it('creates a visible calendar with a trimmed name and palette colour, and lists it after Personal', async () => {
    const server = await start();

    const created = await createCalendar(server, {
      name: '  Work  ',
      color: 'green',
    });

    expect(created).toMatchObject({
      name: 'Work',
      color: 'green',
      visible: true,
      eventCount: 0,
    });
    expect(typeof created.id).toBe('string');
    expect(created.id.length).toBeGreaterThan(0);

    const calendars = await listCalendars(server);
    expect(calendars.map((calendar) => calendar.name)).toEqual(['Personal', 'Work']);
    expect(calendars[1]).toEqual(created);
  });

  it('accepts an explicit visibility and persists hidden calendars across a restart', async () => {
    const dataDir = await freshDataDir();
    const first = await start(dataDir);
    const created = await createCalendar(first, {
      name: 'Travel',
      color: 'violet',
      visible: false,
    });
    expect(created.visible).toBe(false);
    await first.stop();
    servers.splice(servers.indexOf(first), 1);

    const second = await start(dataDir);
    const calendars = await listCalendars(second);
    expect(calendars.find((calendar) => calendar.id === created.id)).toEqual(created);
  });

  it('allows names to repeat and accepts names at the 80 character boundary', async () => {
    const server = await start();
    const longestName = 'a'.repeat(80);

    await createCalendar(server, { name: 'Work', color: 'green' });
    await createCalendar(server, { name: 'Work', color: 'amber' });
    const longest = await createCalendar(server, { name: longestName, color: 'violet' });

    expect(longest.name).toBe(longestName);
    const names = (await listCalendars(server)).map((calendar) => calendar.name);
    expect(names.filter((name) => name === 'Work')).toHaveLength(2);
  });

  it('rejects invalid calendar bodies without storing anything', async () => {
    const server = await start();
    const invalidBodies: unknown[] = [
      [],
      'Work',
      {},
      { name: 'Work' },
      { color: 'green' },
      { name: '', color: 'green' },
      { name: '   ', color: 'green' },
      { name: 'a'.repeat(81), color: 'green' },
      { name: 42, color: 'green' },
      { name: 'Work', color: 'red' },
      { name: 'Work', color: 42 },
      { name: 'Work', color: 'green', visible: 'yes' },
      { name: 'Work', color: 'green', unknownField: true },
      { name: 'Work', color: 'green', eventCount: 5 },
    ];

    for (const body of invalidBodies) {
      const response = await postCalendar(server, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      const payload = (await response.json()) as { error?: unknown; code?: unknown };
      expect(typeof payload.error, JSON.stringify(body)).toBe('string');
      expect((payload.error as string).length, JSON.stringify(body)).toBeGreaterThan(0);
    }

    expect(await listCalendars(server)).toHaveLength(1);
  });
});

describe('PATCH /api/calendars/:id', () => {
  it('updates the trimmed name, colour and visibility and returns the calendar', async () => {
    const server = await start();
    const created = await createCalendar(server, { name: 'Work', color: 'green' });

    const renamed = await patchCalendar(server, created.id, { name: '  Studio  ' });
    expect(renamed.status).toBe(200);
    await expect(renamed.json()).resolves.toMatchObject({
      id: created.id,
      name: 'Studio',
      color: 'green',
      visible: true,
      eventCount: 0,
    });

    const recoloured = await patchCalendar(server, created.id, { color: 'amber' });
    expect(recoloured.status).toBe(200);
    await expect(recoloured.json()).resolves.toMatchObject({ color: 'amber' });

    const hidden = await patchCalendar(server, created.id, { visible: false });
    expect(hidden.status).toBe(200);
    await expect(hidden.json()).resolves.toMatchObject({ visible: false });

    const calendars = await listCalendars(server);
    expect(calendars.find((calendar) => calendar.id === created.id)).toMatchObject({
      name: 'Studio',
      color: 'amber',
      visible: false,
    });
  });

  it('persists visibility changed through PATCH across a restart', async () => {
    const dataDir = await freshDataDir();
    const first = await start(dataDir);
    const patch = await patchCalendar(first, 'personal', { visible: false });
    expect(patch.status).toBe(200);
    await first.stop();
    servers.splice(servers.indexOf(first), 1);

    const second = await start(dataDir);
    const personal = (await listCalendars(second)).find((calendar) => calendar.id === 'personal');
    expect(personal?.visible).toBe(false);
  });

  it('rejects invalid patches, empty bodies and unknown calendars', async () => {
    const server = await start();
    const invalidBodies: unknown[] = [
      [],
      'Work',
      {},
      { name: '' },
      { name: '   ' },
      { name: 'a'.repeat(81) },
      { name: 42 },
      { color: 'red' },
      { color: 42 },
      { visible: 'yes' },
      { unknownField: true },
      { name: 'Work', unknownField: true },
    ];

    for (const body of invalidBodies) {
      const response = await patchCalendar(server, 'personal', body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      const payload = (await response.json()) as { error?: unknown };
      expect(typeof payload.error, JSON.stringify(body)).toBe('string');
    }

    const missing = await patchCalendar(server, 'missing', { name: 'Work' });
    expect(missing.status).toBe(404);

    const personal = (await listCalendars(server))[0];
    expect(personal).toMatchObject({ name: 'Personal', color: 'blue', visible: true });
  });
});

describe('DELETE /api/calendars/:id', () => {
  it('removes the calendar, cascades to its events, and reports the removed stored-event count', async () => {
    const server = await start();
    const work = await createCalendar(server, { name: 'Work', color: 'green' });
    await postEvent(server, {
      calendarId: work.id,
      title: 'Standup',
      kind: 'timed',
      startUtc: '2026-12-23T09:00:00.000Z',
      endUtc: '2026-12-23T10:00:00.000Z',
    });
    await postEvent(server, {
      calendarId: work.id,
      title: 'Offsite',
      kind: 'all_day',
      startDate: '2026-12-24',
      endDate: '2026-12-26',
    });
    await postEvent(server, {
      calendarId: 'personal',
      title: 'Keep me',
      kind: 'timed',
      startUtc: '2026-12-23T11:00:00.000Z',
      endUtc: '2026-12-23T12:00:00.000Z',
    });

    const response = await deleteCalendar(server, work.id);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ removedEvents: 2 });

    expect((await listCalendars(server)).map((calendar) => calendar.id)).toEqual(['personal']);
    const occurrences = await listOccurrences(server, '2026-12-21', '2026-12-28');
    expect(occurrences.map((occurrence) => occurrence.title)).toEqual(['Keep me']);
    expect((await deleteCalendar(server, work.id)).status).toBe(404);
  });

  it('refuses to delete the last calendar with a 409 and leaves it in place', async () => {
    const server = await start();

    const response = await deleteCalendar(server, 'personal');
    expect(response.status).toBe(409);
    const payload = (await response.json()) as { error?: unknown; code?: unknown };
    expect(payload.code).toBe('last_calendar');
    expect(typeof payload.error).toBe('string');
    expect((payload.error as string).length).toBeGreaterThan(0);

    expect(await listCalendars(server)).toHaveLength(1);
  });

  it('allows deleting one of two calendars and then blocks deleting the remaining one', async () => {
    const server = await start();
    const work = await createCalendar(server, { name: 'Work', color: 'green' });

    expect((await deleteCalendar(server, work.id)).status).toBe(200);
    expect((await deleteCalendar(server, 'personal')).status).toBe(409);
    expect(await listCalendars(server)).toHaveLength(1);
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import type { CalendarSummary, EventRecord, EventSearchResult } from '@roka/core';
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

async function createCalendar(
  server: TestServer,
  body: Record<string, unknown>,
): Promise<CalendarSummary> {
  const response = await fetch(`${server.baseUrl}/api/calendars`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as CalendarSummary;
}

async function createEvent(
  server: TestServer,
  body: Record<string, unknown>,
): Promise<EventRecord> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as EventRecord;
}

async function search(server: TestServer, query: string): Promise<EventSearchResult[]> {
  const response = await fetch(
    `${server.baseUrl}/api/events/search?q=${encodeURIComponent(query)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as EventSearchResult[];
}

function timedEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    calendarId: 'personal',
    title: 'Design review',
    kind: 'timed',
    startUtc: '2099-03-02T10:00:00.000Z',
    endUtc: '2099-03-02T11:00:00.000Z',
    ...overrides,
  };
}

describe('search API', () => {
  it('matches titles, locations, and descriptions across all calendars including hidden ones', async () => {
    const server = await start();
    const personalEvent = await createEvent(
      server,
      timedEvent({
        title: 'Design review',
        location: 'Studio',
        description: 'Bring the sketches',
      }),
    );

    const hiddenCalendar = await createCalendar(server, {
      name: 'Archive',
      color: 'green',
      visible: false,
    });
    const hiddenEvent = await createEvent(
      server,
      timedEvent({
        calendarId: hiddenCalendar.id,
        title: 'Archive planning',
        startUtc: '2099-04-02T10:00:00.000Z',
        endUtc: '2099-04-02T11:00:00.000Z',
      }),
    );

    const byTitle = await search(server, 'design');
    expect(byTitle).toHaveLength(1);
    expect(byTitle[0]).toMatchObject({
      eventId: personalEvent.id,
      calendarId: 'personal',
      calendarName: 'Personal',
      title: 'Design review',
      isSeries: false,
      upcoming: true,
    });
    expect(byTitle[0]?.occurrence).toMatchObject({
      eventId: personalEvent.id,
      occurrenceStart: '2099-03-02T10:00:00.000Z',
    });

    const byLocation = await search(server, 'STUDIO');
    expect(byLocation.map((result) => result.eventId)).toEqual([personalEvent.id]);

    const byDescription = await search(server, 'sketches');
    expect(byDescription.map((result) => result.eventId)).toEqual([personalEvent.id]);

    const hidden = await search(server, 'archive');
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toMatchObject({
      eventId: hiddenEvent.id,
      calendarId: hiddenCalendar.id,
      calendarName: 'Archive',
    });
  });

  it('returns an empty list for a blank query or when nothing matches', async () => {
    const server = await start();
    await createEvent(server, timedEvent());

    await expect(search(server, '')).resolves.toEqual([]);
    await expect(search(server, '   ')).resolves.toEqual([]);
    await expect(search(server, 'nothing like this')).resolves.toEqual([]);
  });

  it('lists upcoming matches first in ascending occurrence order, then matches with no upcoming occurrence', async () => {
    const server = await start();
    const later = await createEvent(
      server,
      timedEvent({
        title: 'Plan later',
        startUtc: '2099-05-10T10:00:00.000Z',
        endUtc: '2099-05-10T11:00:00.000Z',
      }),
    );
    const sooner = await createEvent(
      server,
      timedEvent({
        title: 'Plan sooner',
        startUtc: '2099-05-01T10:00:00.000Z',
        endUtc: '2099-05-01T11:00:00.000Z',
      }),
    );
    const recurring = await createEvent(
      server,
      timedEvent({
        title: 'Plan recurring',
        startUtc: '2099-06-01T10:00:00.000Z',
        endUtc: '2099-06-01T11:00:00.000Z',
        recurrence: {
          frequency: 'daily',
          interval: 1,
          end: { kind: 'never' },
        },
      }),
    );
    const longAgo = await createEvent(
      server,
      timedEvent({
        title: 'Plan long ago',
        startUtc: '2000-01-01T10:00:00.000Z',
        endUtc: '2000-01-01T11:00:00.000Z',
      }),
    );
    const ended = await createEvent(
      server,
      timedEvent({
        title: 'Plan ended',
        startUtc: '2000-02-01T10:00:00.000Z',
        endUtc: '2000-02-01T11:00:00.000Z',
        recurrence: {
          frequency: 'daily',
          interval: 1,
          end: { kind: 'until', date: '2000-02-05' },
        },
      }),
    );

    const results = await search(server, 'plan');

    expect(results.map((result) => result.eventId)).toEqual([
      sooner.id,
      later.id,
      recurring.id,
      longAgo.id,
      ended.id,
    ]);
    expect(results.slice(0, 3).every((result) => result.upcoming)).toBe(true);
    expect(results.slice(3).every((result) => !result.upcoming)).toBe(true);

    const recurringResult = results.find((result) => result.eventId === recurring.id);
    expect(recurringResult).toMatchObject({
      isSeries: true,
      upcoming: true,
    });
    expect(recurringResult?.occurrence?.eventId).toBe(recurring.id);
    expect(results.filter((result) => result.eventId === recurring.id)).toHaveLength(1);

    const endedResult = results.find((result) => result.eventId === ended.id);
    expect(endedResult).toMatchObject({ isSeries: true, upcoming: false, occurrence: null });
  });

  it('returns the next occurrence of a series rather than its first', async () => {
    const server = await start();
    const settings = await fetch(`${server.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: server.baseUrl },
      body: JSON.stringify({ displayTimezone: 'UTC' }),
    });
    expect(settings.status).toBe(200);

    const now = new Date();
    const seriesStart = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000);
    seriesStart.setUTCMinutes(0, 0, 0);
    const startUtc = seriesStart.toISOString();
    const endUtc = new Date(seriesStart.getTime() + 60 * 60 * 1000).toISOString();
    const weekday = seriesStart.getUTCDay() === 0 ? 7 : seriesStart.getUTCDay();
    const series = await createEvent(
      server,
      timedEvent({
        title: 'Weekly planning',
        startUtc,
        endUtc,
        recurrence: {
          frequency: 'weekly',
          interval: 1,
          weekdays: [weekday],
          end: { kind: 'never' },
        },
      }),
    );

    const results = await search(server, 'weekly planning');

    expect(results).toHaveLength(1);
    const result = results[0];
    expect(result?.eventId).toBe(series.id);
    expect(result?.occurrence?.occurrenceStart).not.toBe(startUtc);
    const occurrence = result?.occurrence;
    expect(occurrence).not.toBeNull();
    if (occurrence === null || occurrence === undefined || occurrence.kind !== 'timed') {
      throw new Error('Expected a timed occurrence for the series.');
    }
    const occurrenceStart = new Date(occurrence.startUtc).getTime();
    expect(occurrenceStart).toBeGreaterThanOrEqual(now.getTime() - 2 * 60 * 60 * 1000);
    expect(occurrenceStart).toBeLessThanOrEqual(now.getTime() + 8 * 24 * 60 * 60 * 1000);
    expect(result?.upcoming).toBe(true);
  });

  it('returns all-day events and all-day series with their occurrence dates', async () => {
    const server = await start();
    const allDay = await createEvent(server, {
      calendarId: 'personal',
      title: 'Summer trip planning',
      kind: 'all_day',
      startDate: '2099-07-01',
      endDate: '2099-07-04',
    });
    const allDaySeries = await createEvent(server, {
      calendarId: 'personal',
      title: 'Summer trip check-in',
      kind: 'all_day',
      startDate: '2099-07-01',
      endDate: '2099-07-02',
      recurrence: { frequency: 'weekly', interval: 1, end: { kind: 'never' } },
    });

    const results = await search(server, 'summer trip');

    expect(results.map((result) => result.eventId).sort()).toEqual(
      [allDay.id, allDaySeries.id].sort(),
    );
    const allDayResult = results.find((result) => result.eventId === allDay.id);
    const allDaySeriesResult = results.find((result) => result.eventId === allDaySeries.id);
    expect(allDayResult).toMatchObject({
      kind: 'all_day',
      isSeries: false,
      upcoming: true,
      occurrence: {
        kind: 'all_day',
        startDate: '2099-07-01',
        endDate: '2099-07-04',
      },
    });
    expect(allDaySeriesResult).toMatchObject({
      kind: 'all_day',
      isSeries: true,
      upcoming: true,
      occurrence: {
        kind: 'all_day',
        startDate: '2099-07-01',
        endDate: '2099-07-02',
      },
    });
  });
});

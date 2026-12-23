import { readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import type { CalendarSummary, EventOccurrence, EventRecord, ImportReport } from '@roka/core';
import { startServer, type TestServer } from './helpers/server.js';

const FIXTURES = resolve(import.meta.dirname, '../../../fixtures/icalendar');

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

async function fixture(name: string): Promise<Buffer> {
  return readFile(resolve(FIXTURES, name));
}

interface UploadFile {
  filename: string;
  data: string | Uint8Array;
}

interface UploadOptions {
  fields?: Record<string, string>;
  headers?: Record<string, string>;
}

function upload(
  server: TestServer,
  files: UploadFile[],
  options: UploadOptions = {},
): Promise<Response> {
  const form = new FormData();
  for (const [name, value] of Object.entries(options.fields ?? {})) {
    form.append(name, value);
  }
  for (const file of files) {
    form.append(
      'files',
      new Blob([typeof file.data === 'string' ? file.data : Buffer.from(file.data)]),
      file.filename,
    );
  }
  return fetch(`${server.baseUrl}/api/import`, {
    method: 'POST',
    headers: { origin: server.baseUrl, ...options.headers },
    body: form,
  });
}

async function importReport(response: Response): Promise<ImportReport> {
  expect(response.status).toBe(200);
  return (await response.json()) as ImportReport;
}

async function listCalendars(server: TestServer): Promise<CalendarSummary[]> {
  const response = await fetch(`${server.baseUrl}/api/calendars`);
  expect(response.status).toBe(200);
  return (await response.json()) as CalendarSummary[];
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

async function eventsBetween(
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

async function getEvent(server: TestServer, id: string): Promise<EventRecord> {
  const response = await fetch(`${server.baseUrl}/api/events/${encodeURIComponent(id)}`);
  expect(response.status).toBe(200);
  return (await response.json()) as EventRecord;
}

function eventShape(occurrence: EventOccurrence) {
  if (occurrence.kind === 'timed') {
    return {
      title: occurrence.title,
      description: occurrence.description,
      location: occurrence.location,
      kind: occurrence.kind,
      startUtc: occurrence.startUtc,
      endUtc: occurrence.endUtc,
      timezone: occurrence.timezone,
      recurrence: occurrence.recurrence,
      occurrenceDate: occurrence.occurrenceDate,
    };
  }
  return {
    title: occurrence.title,
    description: occurrence.description,
    location: occurrence.location,
    kind: occurrence.kind,
    startDate: occurrence.startDate,
    endDate: occurrence.endDate,
    recurrence: occurrence.recurrence,
    occurrenceDate: occurrence.occurrenceDate,
  };
}

describe('POST /api/import', () => {
  it('imports a single .ics into a new calendar named from a trimmed X-WR-CALNAME', async () => {
    const server = await start();

    const response = await upload(server, [
      { filename: 'single.ics', data: await fixture('single.ics') },
    ]);
    const report = await importReport(response);

    expect(report.files).toHaveLength(1);
    const file = report.files[0];
    expect(file?.filename).toBe('single.ics');
    expect(file?.error).toBeNull();
    expect(file?.created).toBe(2);
    expect(file?.skipped).toBe(0);
    expect(file?.unsupported).toBe(0);
    expect(file?.calendar).toMatchObject({ name: 'Travel 2026', color: 'green', visible: true });
    expect(file?.notes.join('\n')).toMatch(/1 VALARM/);
    expect(file?.notes.join('\n')).toMatch(/1 ATTENDEE/);
    expect(file?.notes.join('\n')).toMatch(/1 ATTACH/);
    expect(report.createdCalendars).toHaveLength(1);
    expect(report.created).toBe(2);
    expect(report.skipped).toBe(0);
    expect(report.unsupported).toBe(0);

    const calendars = await listCalendars(server);
    expect(calendars.map((calendar) => [calendar.name, calendar.color])).toEqual([
      ['Personal', 'blue'],
      ['Travel 2026', 'green'],
    ]);
    expect(calendars[1]?.eventCount).toBe(2);

    const occurrences = await eventsBetween(server, '2026-12-24', '2026-12-28');
    expect(occurrences).toHaveLength(2);
    const timed = occurrences.find((occurrence) => occurrence.title === 'Train to Lyon');
    expect(timed).toMatchObject({
      kind: 'timed',
      description: 'Platform 4\nBring the tickets',
      location: 'Gare de Lyon',
      startUtc: '2026-12-24T09:00:00.000Z',
      endUtc: '2026-12-24T10:30:00.000Z',
      timezone: 'UTC',
      isSeries: false,
    });
    const allDay = occurrences.find((occurrence) => occurrence.title === 'Winter break');
    expect(allDay).toMatchObject({
      kind: 'all_day',
      startDate: '2026-12-25',
      endDate: '2026-12-27',
    });
    const stored = await getEvent(server, timed?.eventId ?? '');
    expect(stored.uid).toBe('fixture-single-timed@example.com');
  });

  it('falls back to the file name when X-WR-CALNAME is absent', async () => {
    const server = await start();

    const report = await importReport(
      await upload(server, [{ filename: 'home.ics', data: await fixture('home.ics') }]),
    );

    expect(report.files[0]?.calendar).toMatchObject({ name: 'home', color: 'green' });
    expect(report.files[0]?.created).toBe(1);
  });

  it('imports into an existing calendar and skips every UID that is already there', async () => {
    const server = await start();

    const first = await importReport(
      await upload(server, [{ filename: 'single.ics', data: await fixture('single.ics') }], {
        fields: { calendarId: 'personal' },
      }),
    );
    expect(first.files[0]?.calendar).toMatchObject({ id: 'personal', name: 'Personal' });
    expect(first.files[0]?.created).toBe(2);
    expect(first.createdCalendars).toEqual([]);
    expect((await listCalendars(server)).length).toBe(1);

    const second = await importReport(
      await upload(server, [{ filename: 'single.ics', data: await fixture('single.ics') }], {
        fields: { calendarId: 'personal' },
      }),
    );
    expect(second.files[0]?.created).toBe(0);
    expect(second.files[0]?.skipped).toBe(2);
    expect(second.files[0]?.unsupported).toBe(0);
    expect(second.files[0]?.calendar).toMatchObject({ id: 'personal', eventCount: 2 });

    const occurrences = await eventsBetween(server, '2026-12-24', '2026-12-28');
    expect(occurrences).toHaveLength(2);
    expect(occurrences.map((occurrence) => occurrence.title).sort()).toEqual([
      'Train to Lyon',
      'Winter break',
    ]);
  });

  it('skips a UID repeated within one file, keeping the first VEVENT', async () => {
    const server = await start();

    const report = await importReport(
      await upload(server, [{ filename: 'duplicates.ics', data: await fixture('duplicates.ics') }]),
    );

    expect(report.files[0]).toMatchObject({ created: 1, skipped: 1, unsupported: 0 });
    expect(report.files[0]?.calendar).toMatchObject({ name: 'Duplicates' });
    const occurrences = await eventsBetween(server, '2026-12-24', '2026-12-27');
    expect(occurrences.map((occurrence) => occurrence.title)).toEqual(['First copy']);
  });

  it('creates one uniquely named calendar per file with the next unused palette colour', async () => {
    const server = await start();

    const report = await importReport(
      await upload(server, [
        { filename: 'work.ics', data: await fixture('work.ics') },
        { filename: 'home.ics', data: await fixture('home.ics') },
        { filename: 'work-again.ics', data: await fixture('work.ics') },
      ]),
    );

    expect(report.files.map((file) => file.calendar?.name)).toEqual(['Work', 'home', 'Work 2']);
    expect(report.files.map((file) => file.calendar?.color)).toEqual(['green', 'amber', 'violet']);
    expect(report.createdCalendars).toHaveLength(3);
    expect(report.created).toBe(5);
    const calendars = await listCalendars(server);
    expect(calendars.map((calendar) => calendar.name)).toEqual([
      'Personal',
      'Work',
      'home',
      'Work 2',
    ]);
  });

  it('rejects a target calendar for more than one .ics file', async () => {
    const server = await start();

    const response = await upload(
      server,
      [
        { filename: 'work.ics', data: await fixture('work.ics') },
        { filename: 'home.ics', data: await fixture('home.ics') },
      ],
      { fields: { calendarId: 'personal' } },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'invalid_import' });
    expect((await listCalendars(server)).map((calendar) => calendar.name)).toEqual(['Personal']);
    expect(await eventsBetween(server, '2026-12-01', '2026-12-31')).toEqual([]);
  });

  it('imports every .ics inside a .zip as its own new calendar', async () => {
    const server = await start();

    const report = await importReport(
      await upload(server, [{ filename: 'bundle.zip', data: await fixture('bundle.zip') }]),
    );

    expect(report.files.map((file) => file.filename).sort()).toEqual(['home.ics', 'work.ics']);
    expect(
      report.files.every((file) => file.created === (file.filename === 'work.ics' ? 2 : 1)),
    ).toBe(true);
    expect(report.files.map((file) => file.calendar?.name).sort()).toEqual(['Work', 'home']);
    expect(report.createdCalendars).toHaveLength(2);
    expect((await listCalendars(server)).map((calendar) => calendar.name)).toEqual([
      'Personal',
      'Work',
      'home',
    ]);
  });

  it('rejects a target calendar for a .zip upload', async () => {
    const server = await start();

    const response = await upload(
      server,
      [{ filename: 'bundle.zip', data: await fixture('bundle.zip') }],
      { fields: { calendarId: 'personal' } },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'invalid_import' });
  });

  it('supports recurrence, overrides, DURATION, floating times, X-WR-TIMEZONE, and VTIMEZONE', async () => {
    const server = await start();

    const report = await importReport(
      await upload(server, [{ filename: 'google.ics', data: await fixture('google.ics') }]),
    );

    const file = report.files[0];
    expect(file).toMatchObject({ created: 5, skipped: 0, unsupported: 2, error: null });
    expect(file?.calendar).toMatchObject({ name: 'Team' });
    expect(file?.notes.join('\n')).toMatch(/1 VALARM/);
    expect(file?.notes.join('\n')).toMatch(/1 ATTENDEE/);
    expect(file?.notes.join('\n')).toMatch(/1 ATTACH/);
    expect(file?.notes.join('\n')).toMatch(/First Monday/);
    expect(file?.notes.join('\n')).toMatch(/Custom zone/);

    const occurrences = await eventsBetween(server, '2026-03-01', '2026-04-12');
    const series = occurrences.filter(
      (occurrence) => occurrence.recurrence?.frequency === 'weekly',
    );
    expect(series.map((occurrence) => occurrence.occurrenceDate)).toEqual([
      '2026-03-02',
      '2026-03-11',
      '2026-03-16',
      '2026-03-18',
      '2026-03-23',
      '2026-03-25',
      '2026-03-30',
    ]);
    const master = series[0];
    expect(master).toMatchObject({
      title: 'Weekly sync',
      kind: 'timed',
      startUtc: '2026-03-02T08:00:00.000Z',
      endUtc: '2026-03-02T08:30:00.000Z',
      timezone: 'Europe/Paris',
      description: 'Agenda\nNotes',
      location: 'Room 1',
    });
    const planning = occurrences.find((occurrence) => occurrence.occurrenceDate === '2026-03-09');
    expect(planning).toMatchObject({
      title: 'Weekly sync (planning)',
      startUtc: '2026-03-09T09:00:00.000Z',
      endUtc: '2026-03-09T10:00:00.000Z',
      isSeries: false,
      recurrence: null,
    });
    expect(planning?.eventId).not.toBe(master?.eventId);
    const detached = await getEvent(server, planning?.eventId ?? '');
    const seriesMaster = await getEvent(server, master?.eventId ?? '');
    expect(detached.uid).not.toBe(seriesMaster.uid);
    expect(detached.recurrence).toBeNull();

    const duration = occurrences.find((occurrence) => occurrence.title === 'Duration meeting');
    expect(duration).toMatchObject({
      kind: 'timed',
      startUtc: '2026-04-01T12:00:00.000Z',
      endUtc: '2026-04-01T13:30:00.000Z',
    });
    const allDay = occurrences.find((occurrence) => occurrence.title === 'Offsite');
    expect(allDay).toMatchObject({
      kind: 'all_day',
      startDate: '2026-04-01',
      endDate: '2026-04-03',
    });
    const floating = occurrences.find((occurrence) => occurrence.title === 'Floating lunch');
    expect(floating).toMatchObject({
      kind: 'timed',
      startUtc: '2026-04-02T10:00:00.000Z',
      endUtc: '2026-04-02T11:00:00.000Z',
      timezone: 'Europe/Paris',
    });
    expect(occurrences.some((occurrence) => occurrence.title === 'First Monday')).toBe(false);
    expect(occurrences.some((occurrence) => occurrence.title === 'Custom zone')).toBe(false);
  });

  it('imports a RECURRENCE-ID override with no master as a standalone event with a fresh UID', async () => {
    const server = await start();
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Roka tests//EN',
      'X-WR-CALNAME:Orphans',
      'BEGIN:VEVENT',
      'UID:orphan@example.com',
      'RECURRENCE-ID:20260309T090000Z',
      'DTSTART:20260309T100000Z',
      'DTEND:20260309T110000Z',
      'SUMMARY:Orphaned override',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\r\n');

    const report = await importReport(
      await upload(server, [{ filename: 'orphans.ics', data: ics }]),
    );
    expect(report.files[0]).toMatchObject({ created: 1, skipped: 0, unsupported: 0, error: null });
    expect(report.files[0]?.calendar?.name).toBe('Orphans');

    const occurrences = await eventsBetween(server, '2026-03-08', '2026-03-10');
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({
      title: 'Orphaned override',
      kind: 'timed',
      startUtc: '2026-03-09T10:00:00.000Z',
      endUtc: '2026-03-09T11:00:00.000Z',
      isSeries: false,
      recurrence: null,
    });
    const imported = await getEvent(server, occurrences[0]?.eventId ?? '');
    expect(imported.uid).not.toBe('orphan@example.com');
    expect(imported.uid).toMatch(/@roka\.local$/);
  });

  it('imports overrides beside a master that is not a series as standalone events', async () => {
    const server = await start();
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Roka tests//EN',
      'X-WR-CALNAME:Singles',
      'BEGIN:VEVENT',
      'UID:single@example.com',
      'DTSTART:20260309T090000Z',
      'DTEND:20260309T100000Z',
      'SUMMARY:Single master',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:single@example.com',
      'RECURRENCE-ID:20260309T090000Z',
      'DTSTART:20260309T110000Z',
      'DTEND:20260309T120000Z',
      'SUMMARY:Single override',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\r\n');

    const report = await importReport(
      await upload(server, [{ filename: 'singles.ics', data: ics }]),
    );
    expect(report.files[0]).toMatchObject({ created: 2, skipped: 0, unsupported: 0, error: null });

    const occurrences = await eventsBetween(server, '2026-03-08', '2026-03-10');
    expect(
      occurrences.map((occurrence) => `${occurrence.title}@${occurrence.occurrenceStart}`).sort(),
    ).toEqual([
      'Single master@2026-03-09T09:00:00.000Z',
      'Single override@2026-03-09T11:00:00.000Z',
    ]);
    const override = occurrences.find((occurrence) => occurrence.title === 'Single override');
    const imported = await getEvent(server, override?.eventId ?? '');
    expect(imported.isSeries).toBe(false);
    expect(imported.uid).not.toBe('single@example.com');
    expect(imported.uid).toMatch(/@roka\.local$/);
  });

  it('imports valid files in a batch even when another file is invalid', async () => {
    const server = await start();

    const report = await importReport(
      await upload(server, [
        { filename: 'broken.ics', data: await fixture('broken.ics') },
        { filename: 'work.ics', data: await fixture('work.ics') },
      ]),
    );

    expect(report.files).toHaveLength(2);
    const broken = report.files.find((file) => file.filename === 'broken.ics');
    expect(broken?.error).toEqual(expect.any(String));
    expect(broken?.calendar).toBeNull();
    expect(broken?.created).toBe(0);
    const work = report.files.find((file) => file.filename === 'work.ics');
    expect(work).toMatchObject({ created: 2, error: null });
    expect(work?.calendar?.name).toBe('Work');
    expect(report.createdCalendars.map((calendar) => calendar.name)).toEqual(['Work']);
    expect((await listCalendars(server)).map((calendar) => calendar.name)).toEqual([
      'Personal',
      'Work',
    ]);
  });

  it('reports request errors for missing or unsupported uploads without changing calendars', async () => {
    const server = await start();

    const missing = await upload(server, []);
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toMatchObject({ code: 'invalid_import' });

    const mixed = await upload(server, [
      { filename: 'bundle.zip', data: await fixture('bundle.zip') },
      { filename: 'work.ics', data: await fixture('work.ics') },
    ]);
    expect(mixed.status).toBe(400);
    await expect(mixed.json()).resolves.toMatchObject({ code: 'invalid_import' });

    const text = await upload(server, [{ filename: 'notes.txt', data: 'hello' }]);
    expect(text.status).toBe(400);
    await expect(text.json()).resolves.toMatchObject({ code: 'invalid_import' });

    const missingCalendar = await upload(
      server,
      [{ filename: 'work.ics', data: await fixture('work.ics') }],
      { fields: { calendarId: 'nope' } },
    );
    expect(missingCalendar.status).toBe(404);
    await expect(missingCalendar.json()).resolves.toMatchObject({ code: 'calendar_not_found' });

    const wrongMedia = await fetch(`${server.baseUrl}/api/import`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: server.baseUrl,
      },
      body: JSON.stringify({ files: [] }),
    });
    expect(wrongMedia.status).toBe(415);
    await expect(wrongMedia.json()).resolves.toMatchObject({ code: 'unsupported_media_type' });

    expect((await listCalendars(server)).map((calendar) => calendar.name)).toEqual(['Personal']);
  });

  it('enforces the upload, zip entry, uncompressed zip, and VEVENT limits', async () => {
    const server = await start();

    const tooLarge = await upload(server, [
      { filename: 'large.ics', data: new Uint8Array(20 * 1024 * 1024 + 1) },
    ]);
    expect(tooLarge.status).toBe(413);
    await expect(tooLarge.json()).resolves.toMatchObject({ code: 'upload_too_large' });

    const manyEntries: Record<string, Uint8Array> = {};
    for (let index = 0; index < 201; index += 1) {
      manyEntries[`entry-${index}.ics`] = strToU8('not important');
    }
    const zipEntries = await upload(server, [
      { filename: 'entries.zip', data: zipSync(manyEntries) },
    ]);
    expect(zipEntries.status).toBe(400);
    await expect(zipEntries.json()).resolves.toMatchObject({ code: 'zip_too_many_entries' });

    const bigZip = await upload(server, [
      {
        filename: 'big.zip',
        data: zipSync({ 'big.ics': new Uint8Array(51 * 1024 * 1024) }, { level: 6 }),
      },
    ]);
    expect(bigZip.status).toBe(413);
    await expect(bigZip.json()).resolves.toMatchObject({ code: 'zip_too_large' });

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Roka fixtures//iCalendar import//EN',
    ];
    for (let index = 0; index < 5001; index += 1) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:many-${index}@example.com`,
        `SUMMARY:Event ${index}`,
        'DTSTART:20261224T090000Z',
        'DTEND:20261224T100000Z',
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    const report = await importReport(
      await upload(server, [
        { filename: 'many.ics', data: lines.join('\r\n') },
        { filename: 'work.ics', data: await fixture('work.ics') },
      ]),
    );
    const many = report.files.find((file) => file.filename === 'many.ics');
    expect(many?.error).toMatch(/5,000/);
    expect(many?.calendar).toBeNull();
    const work = report.files.find((file) => file.filename === 'work.ics');
    expect(work?.created).toBe(2);
    expect((await listCalendars(server)).map((calendar) => calendar.name)).toEqual([
      'Personal',
      'Work',
    ]);
  });

  it('passes import uploads through Host and Origin validation', async () => {
    const server = await start();
    const body = await fixture('work.ics');
    const host = new URL(server.baseUrl).host;
    const origin = new URL(server.baseUrl).origin;

    const badOrigin = await upload(server, [{ filename: 'work.ics', data: body }], {
      headers: { origin: 'http://attacker.example' },
    });
    expect(badOrigin.status).toBe(403);
    await expect(badOrigin.json()).resolves.toMatchObject({ code: 'forbidden_origin' });

    const boundary = '----roka-import-test';
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="work.ics"\r\nContent-Type: text/calendar\r\n\r\n`,
      ),
      body,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const badHost = await new Promise<{ status: number; body: string }>((resolvePromise) => {
      const request = httpRequest(
        {
          hostname: '127.0.0.1',
          port: Number(new URL(server.baseUrl).port),
          path: '/api/import',
          method: 'POST',
          headers: {
            host: 'attacker.example',
            origin,
            'content-type': `multipart/form-data; boundary=${boundary}`,
            'content-length': String(payload.length),
          },
        },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk: string) => {
            text += chunk;
          });
          response.on('end', () =>
            resolvePromise({ status: response.statusCode ?? 0, body: text }),
          );
        },
      );
      request.end(payload);
    });
    expect(badHost.status).toBe(403);
    expect(JSON.parse(badHost.body)).toMatchObject({ code: 'forbidden_host' });
    expect(host.length).toBeGreaterThan(0);
    expect((await listCalendars(server)).map((calendar) => calendar.name)).toEqual(['Personal']);
  });

  it('round-trips an exported calendar with series, exclusions, and detached events', async () => {
    const server = await start();
    const source = await createCalendar(server, { name: 'Round Trip', color: 'amber' });
    const series = await createEvent(server, {
      calendarId: source.id,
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
    const excluded = await fetch(
      `${server.baseUrl}/api/events/${series.id}?scope=this&occurrenceStart=2026-03-04T08:00:00.000Z`,
      { method: 'DELETE', headers: { origin: server.baseUrl } },
    );
    expect(excluded.status).toBe(200);
    const detachedResponse = await fetch(
      `${server.baseUrl}/api/events/${series.id}?scope=this&occurrenceStart=2026-03-09T08:00:00.000Z`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: server.baseUrl },
        body: JSON.stringify({ title: 'Standup planning' }),
      },
    );
    expect(detachedResponse.status).toBe(200);
    const { event: detached } = (await detachedResponse.json()) as { event: EventRecord };
    const trip = await createEvent(server, {
      calendarId: source.id,
      title: 'Trip',
      kind: 'all_day',
      startDate: '2026-04-01',
      endDate: '2026-04-04',
      recurrence: { frequency: 'yearly', interval: 1, end: { kind: 'after', count: 2 } },
    });
    const removedTrip = await fetch(
      `${server.baseUrl}/api/events/${trip.id}?scope=this&occurrenceStart=2027-04-01`,
      { method: 'DELETE', headers: { origin: server.baseUrl } },
    );
    expect(removedTrip.status).toBe(200);
    await createEvent(server, {
      calendarId: source.id,
      title: 'Forever',
      kind: 'all_day',
      startDate: '2026-05-01',
      endDate: '2026-05-02',
      recurrence: { frequency: 'monthly', interval: 1, end: { kind: 'never' } },
    });
    await createEvent(server, {
      calendarId: source.id,
      title: 'One off',
      kind: 'timed',
      startUtc: '2026-03-05T15:00:00.000Z',
      endUtc: '2026-03-05T16:00:00.000Z',
    });

    const exported = await fetch(
      `${server.baseUrl}/api/calendars/${encodeURIComponent(source.id)}/export.ics`,
    );
    expect(exported.status).toBe(200);
    const ics = await exported.text();
    const report = await importReport(
      await upload(server, [{ filename: 'export.ics', data: ics }]),
    );
    expect(report.files[0]?.error).toBeNull();
    expect(report.files[0]?.created).toBe(5);
    const importedCalendar = report.files[0]?.calendar;
    expect(importedCalendar?.name).toBe('Round Trip 2');
    const importedId = importedCalendar?.id ?? '';

    const from = '2026-03-01';
    const to = '2027-06-01';
    const sourceOccurrences = (await eventsBetween(server, from, to)).filter(
      (occurrence) => occurrence.calendarId === source.id,
    );
    const importedOccurrences = (await eventsBetween(server, from, to)).filter(
      (occurrence) => occurrence.calendarId === importedId,
    );
    expect(importedOccurrences.map(eventShape)).toEqual(sourceOccurrences.map(eventShape));

    const sourceRecord = await getEvent(server, detached.id);
    const importedDetachedOccurrence = importedOccurrences.find(
      (occurrence) => occurrence.title === 'Standup planning',
    );
    const importedRecord = await getEvent(server, importedDetachedOccurrence?.eventId ?? '');
    expect(importedRecord.uid).toBe(sourceRecord.uid);
    const importedMaster = await getEvent(
      server,
      importedOccurrences.find((occurrence) => occurrence.title === 'Standup')?.eventId ?? '',
    );
    expect(importedMaster.uid).toBe(series.uid);
  });
});

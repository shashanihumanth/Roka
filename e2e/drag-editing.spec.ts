import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import type { TestServer } from './helpers/server';

const FIRST_RUN_TIME = new Date('2026-12-23T09:00:00Z');
const TODAY = '2026-12-23';
const MINUTES_PER_DAY = 24 * 60;

async function openWeek(page: Page, server: TestServer): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/week/${TODAY}`);
  await expect(page.getByRole('region', { name: 'Week time grid' })).toBeVisible();
}

async function openDay(page: Page, server: TestServer): Promise<void> {
  await page.clock.install({ time: FIRST_RUN_TIME });
  await page.goto(`${server.baseUrl}/day/${TODAY}`);
  await expect(page.getByRole('region', { name: 'Day time grid' })).toBeVisible();
}

async function createEvent(server: TestServer, body: Record<string, unknown>): Promise<string> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({ calendarId: 'personal', title: '', ...body }),
  });
  expect(response.status).toBe(201);
  const event = (await response.json()) as { id: string };
  return event.id;
}

async function createSeries(
  server: TestServer,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; uid: string }> {
  const response = await fetch(`${server.baseUrl}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.baseUrl },
    body: JSON.stringify({
      calendarId: 'personal',
      title: 'Team sync',
      kind: 'timed',
      startUtc: '2026-12-23T10:00:00.000Z',
      endUtc: '2026-12-23T11:00:00.000Z',
      recurrence: {
        frequency: 'weekly',
        interval: 1,
        weekdays: [1, 3, 5],
        end: { kind: 'never' },
      },
      ...overrides,
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; uid: string };
}

interface OccurrenceBody {
  eventId: string;
  occurrenceStart: string;
  title: string;
}

async function occurrences(
  server: TestServer,
  from: string,
  to: string,
): Promise<OccurrenceBody[]> {
  const response = await fetch(
    `${server.baseUrl}/api/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as OccurrenceBody[];
}

interface Point {
  x: number;
  y: number;
}

async function columnBox(page: Page, columnIndex: number) {
  const box = await page.locator('.week-column').nth(columnIndex).boundingBox();
  if (box === null) {
    throw new Error('The time column is not rendered.');
  }
  return box;
}

async function slotPoint(page: Page, columnIndex: number, minutes: number): Promise<Point> {
  const box = await columnBox(page, columnIndex);
  return {
    x: box.x + box.width / 2,
    y: box.y + (minutes / MINUTES_PER_DAY) * box.height,
  };
}

async function minutesToPixels(page: Page, columnIndex: number, minutes: number): Promise<number> {
  const box = await columnBox(page, columnIndex);
  return (minutes / MINUTES_PER_DAY) * box.height;
}

async function startDrag(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
}

async function drag(page: Page, from: Point, to: Point): Promise<void> {
  await startDrag(page, from, to);
  await page.mouse.up();
}

test('dragging across empty Day time opens the dialog with the snapped range', async ({
  page,
  server,
}) => {
  await openDay(page, server);
  const from = await slotPoint(page, 0, 10 * 60 + 5);
  const to = await slotPoint(page, 0, 10 * 60 + 40);

  await startDrag(page, from, to);
  const preview = page.locator('.drag-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('10:00 – 10:45');
  await page.mouse.up();

  const dialog = page.getByRole('dialog', { name: 'New event' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('Start time', { exact: true })).toHaveValue('10:00');
  await expect(dialog.getByLabel('End date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('End time', { exact: true })).toHaveValue('10:45');
  await dialog.getByLabel('Title', { exact: true }).fill('Deep dive');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Deep dive 10:00 – 10:45/ })).toBeVisible();
  await expect(preview).toHaveCount(0);
});

test('a plain click on empty time still opens a one-hour event', async ({ page, server }) => {
  await openDay(page, server);
  const point = await slotPoint(page, 0, 12 * 60);
  await page.mouse.click(point.x, point.y);

  const dialog = page.getByRole('dialog', { name: 'New event' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('Start time', { exact: true })).toHaveValue('12:00');
  await expect(dialog.getByLabel('End date', { exact: true })).toHaveValue('2026-12-23');
  await expect(dialog.getByLabel('End time', { exact: true })).toHaveValue('13:00');
});

test('dragging a timed event moves it to another day and snaps to fifteen minutes', async ({
  page,
  server,
}) => {
  const eventId = await createEvent(server, {
    title: 'Standup',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);

  const eventButton = page.getByRole('button', { name: /Standup/ });
  const box = await eventButton.boundingBox();
  if (box === null) {
    throw new Error('The event is not rendered.');
  }
  const column = await columnBox(page, 2);
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const tenMinutes = await minutesToPixels(page, 2, 10);
  const to = { x: from.x, y: from.y + tenMinutes };

  await startDrag(page, from, to);
  const preview = page.locator('.drag-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('10:15 – 11:15');
  await page.mouse.up();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Standup 10:15 – 11:15/ })).toBeVisible();
  const moved = (await (await fetch(`${server.baseUrl}/api/events/${eventId}`)).json()) as {
    startUtc: string;
    endUtc: string;
  };
  expect(moved).toMatchObject({
    startUtc: '2026-12-23T10:15:00.000Z',
    endUtc: '2026-12-23T11:15:00.000Z',
  });

  const movedBox = await page.getByRole('button', { name: /Standup/ }).boundingBox();
  if (movedBox === null) {
    throw new Error('The moved event is not rendered.');
  }
  await drag(
    page,
    { x: movedBox.x + movedBox.width / 2, y: movedBox.y + movedBox.height / 2 },
    {
      x: movedBox.x + movedBox.width / 2 + column.width,
      y: movedBox.y + movedBox.height / 2,
    },
  );
  await expect(
    page
      .locator('.week-column')
      .nth(2)
      .getByRole('button', { name: /Standup 10:15 – 11:15/ }),
  ).toHaveCount(0);
  await expect(
    page
      .locator('.week-column')
      .nth(3)
      .getByRole('button', { name: /Standup 10:15 – 11:15/ }),
  ).toBeVisible();
  const thursday = await occurrences(server, '2026-12-23', '2026-12-25');
  expect(thursday.map((occurrence) => occurrence.occurrenceStart)).toContain(
    '2026-12-24T10:15:00.000Z',
  );
});

test('dragging either edge of a timed event resizes it and snaps', async ({ page, server }) => {
  const eventId = await createEvent(server, {
    title: 'Focus block',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);

  const eventButton = page.getByRole('button', { name: /Focus block/ });
  const endHandle = eventButton.locator('.event-resize-handle--end');
  const endBox = await endHandle.boundingBox();
  if (endBox === null) {
    throw new Error('The resize handle is not rendered.');
  }
  const thirtyMinutes = await minutesToPixels(page, 2, 30);
  const endFrom = { x: endBox.x + endBox.width / 2, y: endBox.y + endBox.height / 2 };
  await startDrag(page, endFrom, { x: endFrom.x, y: endFrom.y + thirtyMinutes });
  const preview = page.locator('.drag-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('10:00 – 11:30');
  await page.mouse.up();

  await expect(page.getByRole('button', { name: /Focus block 10:00 – 11:30/ })).toBeVisible();
  const resized = (await (await fetch(`${server.baseUrl}/api/events/${eventId}`)).json()) as {
    startUtc: string;
    endUtc: string;
  };
  expect(resized).toMatchObject({
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:30:00.000Z',
  });

  const startHandle = page
    .getByRole('button', { name: /Focus block/ })
    .locator('.event-resize-handle--start');
  const startBox = await startHandle.boundingBox();
  if (startBox === null) {
    throw new Error('The start resize handle is not rendered.');
  }
  const startFrom = { x: startBox.x + startBox.width / 2, y: startBox.y + startBox.height / 2 };
  await drag(page, startFrom, { x: startFrom.x, y: startFrom.y - thirtyMinutes });
  await expect(page.getByRole('button', { name: /Focus block 09:30 – 11:30/ })).toBeVisible();
});

test('Escape cancels an in-progress move or create without changing anything', async ({
  page,
  server,
}) => {
  const eventId = await createEvent(server, {
    title: 'Protected',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);

  const eventButton = page.getByRole('button', { name: /Protected/ });
  const box = await eventButton.boundingBox();
  if (box === null) {
    throw new Error('The event is not rendered.');
  }
  const hour = await minutesToPixels(page, 2, 60);
  await startDrag(
    page,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x + box.width / 2, y: box.y + box.height / 2 + hour },
  );
  await expect(page.locator('.drag-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.drag-preview')).toHaveCount(0);
  await page.mouse.up();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Protected 10:00 – 11:00/ })).toBeVisible();
  const unchanged = (await (await fetch(`${server.baseUrl}/api/events/${eventId}`)).json()) as {
    startUtc: string;
    endUtc: string;
  };
  expect(unchanged).toMatchObject({
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });

  const from = await slotPoint(page, 2, 14 * 60);
  const to = await slotPoint(page, 2, 15 * 60);
  await startDrag(page, from, to);
  await expect(page.locator('.drag-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('dropping a series occurrence opens the scope prompt, and Escape or Cancel leaves it unchanged', async ({
  page,
  server,
}) => {
  const series = await createSeries(server);
  await openWeek(page, server);
  const wednesday = page.locator('.week-column').nth(2);
  const friday = page.locator('.week-column').nth(4);
  const twoHours = await minutesToPixels(page, 2, 120);

  const eventButton = wednesday.getByRole('button', { name: /Team sync/ });
  const box = await eventButton.boundingBox();
  if (box === null) {
    throw new Error('The series occurrence is not rendered.');
  }
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await drag(page, from, { x: from.x, y: from.y + twoHours });
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'This event', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await expect(wednesday.getByRole('button', { name: /Team sync 10:00 – 11:00/ })).toBeVisible();

  const again = await wednesday.getByRole('button', { name: /Team sync/ }).boundingBox();
  if (again === null) {
    throw new Error('The unchanged series occurrence is not rendered.');
  }
  await drag(
    page,
    { x: again.x + again.width / 2, y: again.y + again.height / 2 },
    { x: again.x + again.width / 2, y: again.y + again.height / 2 + twoHours },
  );
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(prompt).toBeHidden();
  const unchanged = await occurrences(server, '2026-12-23', '2026-12-26');
  expect(unchanged.map((occurrence) => occurrence.occurrenceStart)).toEqual([
    '2026-12-23T10:00:00.000Z',
    '2026-12-25T10:00:00.000Z',
  ]);

  const third = await wednesday.getByRole('button', { name: /Team sync/ }).boundingBox();
  if (third === null) {
    throw new Error('The unchanged series occurrence is not rendered.');
  }
  await drag(
    page,
    { x: third.x + third.width / 2, y: third.y + third.height / 2 },
    { x: third.x + third.width / 2, y: third.y + third.height / 2 + twoHours },
  );
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'This event', exact: true }).click();
  await expect(prompt).toBeHidden();

  await expect(wednesday.getByRole('button', { name: /Team sync 12:00 – 13:00/ })).toBeVisible();
  await expect(friday.getByRole('button', { name: /Team sync 10:00 – 11:00/ })).toBeVisible();
  const after = await occurrences(server, '2026-12-23', '2026-12-26');
  expect(after.map((occurrence) => occurrence.occurrenceStart)).toEqual([
    '2026-12-23T12:00:00.000Z',
    '2026-12-25T10:00:00.000Z',
  ]);
  const master = (await (await fetch(`${server.baseUrl}/api/events/${series.id}`)).json()) as {
    detachedEventCount: number;
  };
  expect(master.detachedEventCount).toBe(1);
});

test('dropping a series occurrence with This and following splits it at the dragged occurrence', async ({
  page,
  server,
}) => {
  await createSeries(server);
  await openWeek(page, server);
  const friday = page.locator('.week-column').nth(4);
  const twoHours = await minutesToPixels(page, 4, 120);
  const box = await friday.getByRole('button', { name: /Team sync/ }).boundingBox();
  if (box === null) {
    throw new Error('The series occurrence is not rendered.');
  }
  await drag(
    page,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x + box.width / 2, y: box.y + box.height / 2 + twoHours },
  );
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'This and following events' }).click();
  await expect(prompt).toBeHidden();

  const after = await occurrences(server, '2026-12-21', '2027-01-11');
  expect(after.map((occurrence) => occurrence.occurrenceStart)).toEqual([
    '2026-12-23T10:00:00.000Z',
    '2026-12-25T12:00:00.000Z',
    '2026-12-28T12:00:00.000Z',
    '2026-12-30T12:00:00.000Z',
    '2027-01-01T12:00:00.000Z',
    '2027-01-04T12:00:00.000Z',
    '2027-01-06T12:00:00.000Z',
    '2027-01-08T12:00:00.000Z',
  ]);
});

test('dropping a series occurrence with All events shifts the whole series', async ({
  page,
  server,
}) => {
  const series = await createSeries(server);
  await openWeek(page, server);
  const wednesday = page.locator('.week-column').nth(2);
  const oneHour = await minutesToPixels(page, 2, 60);
  const box = await wednesday.getByRole('button', { name: /Team sync/ }).boundingBox();
  if (box === null) {
    throw new Error('The series occurrence is not rendered.');
  }
  await drag(
    page,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x + box.width / 2, y: box.y + box.height / 2 + oneHour },
  );
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'All events', exact: true }).click();
  await expect(prompt).toBeHidden();

  const master = (await (await fetch(`${server.baseUrl}/api/events/${series.id}`)).json()) as {
    startUtc: string;
    endUtc: string;
  };
  expect(master).toMatchObject({
    startUtc: '2026-12-23T11:00:00.000Z',
    endUtc: '2026-12-23T12:00:00.000Z',
  });
  const after = await occurrences(server, '2026-12-21', '2027-01-02');
  expect(after.map((occurrence) => occurrence.occurrenceStart)).toEqual([
    '2026-12-23T11:00:00.000Z',
    '2026-12-25T11:00:00.000Z',
    '2026-12-28T11:00:00.000Z',
    '2026-12-30T11:00:00.000Z',
    '2027-01-01T11:00:00.000Z',
  ]);
});

test('all-day events are not dragged and stay editable through the dialog', async ({
  page,
  server,
}) => {
  const eventId = await createEvent(server, {
    title: 'Winter break',
    kind: 'all_day',
    startDate: '2026-12-23',
    endDate: '2026-12-26',
  });
  await openWeek(page, server);
  const bar = page.getByRole('button', { name: /Winter break.*all day/ });
  await expect(bar).toBeVisible();
  await expect(bar.locator('.event-resize-handle')).toHaveCount(0);
  const box = await bar.boundingBox();
  if (box === null) {
    throw new Error('The all-day bar is not rendered.');
  }
  await startDrag(
    page,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x + box.width / 2, y: box.y + box.height / 2 + 100 },
  );
  await expect(page.locator('.drag-preview')).toHaveCount(0);
  await page.mouse.up();
  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  if (await dialog.isVisible()) {
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  }
  const unchanged = (await (await fetch(`${server.baseUrl}/api/events/${eventId}`)).json()) as {
    startDate: string;
    endDate: string;
  };
  expect(unchanged).toMatchObject({ startDate: '2026-12-23', endDate: '2026-12-26' });
});

test('keyboard users can open the event dialog and move an event with it', async ({
  page,
  server,
}) => {
  const eventId = await createEvent(server, {
    title: 'Keyboard move',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await openWeek(page, server);
  const eventButton = page.getByRole('button', { name: /Keyboard move/ });
  await eventButton.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit event' });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null))
    .toBe(true);

  await dialog.getByLabel('Start date', { exact: true }).fill('2026-12-23');
  await dialog.getByLabel('Start time', { exact: true }).fill('12:00');
  await dialog.getByLabel('End date', { exact: true }).fill('2026-12-23');
  await dialog.getByLabel('End time', { exact: true }).fill('13:00');
  await dialog.getByLabel('Title', { exact: true }).focus();
  let reachedSave = false;
  for (let index = 0; index < 25; index += 1) {
    await page.keyboard.press('Tab');
    const focusedId = await page.evaluate(() => document.activeElement?.id);
    if (focusedId === 'event-save') {
      reachedSave = true;
      break;
    }
  }
  expect(reachedSave).toBe(true);
  await page.keyboard.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Keyboard move 12:00 – 13:00/ })).toBeVisible();
  const moved = (await (await fetch(`${server.baseUrl}/api/events/${eventId}`)).json()) as {
    startUtc: string;
    endUtc: string;
  };
  expect(moved).toMatchObject({
    startUtc: '2026-12-23T12:00:00.000Z',
    endUtc: '2026-12-23T13:00:00.000Z',
  });
});

test('automated accessibility checks find no critical or serious issues during dragging', async ({
  page,
  server,
}) => {
  await createEvent(server, {
    title: 'Design review',
    kind: 'timed',
    startUtc: '2026-12-23T10:00:00.000Z',
    endUtc: '2026-12-23T11:00:00.000Z',
  });
  await createSeries(server, {
    startUtc: '2026-12-23T16:00:00.000Z',
    endUtc: '2026-12-23T17:00:00.000Z',
  });
  await openWeek(page, server);
  await expect(page.getByRole('button', { name: /Design review/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Team sync/ })).toHaveCount(2);

  const viewResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(viewResults.violations)).toEqual([]);

  const from = await slotPoint(page, 2, 12 * 60);
  const to = await slotPoint(page, 2, 13 * 60);
  await startDrag(page, from, to);
  await expect(page.locator('.drag-preview')).toBeVisible();
  const dragResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(dragResults.violations)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  const seriesBox = await page
    .locator('.week-column')
    .nth(2)
    .getByRole('button', { name: /Team sync/ })
    .boundingBox();
  if (seriesBox === null) {
    throw new Error('The series occurrence is not rendered.');
  }
  const oneHour = await minutesToPixels(page, 2, 60);
  await drag(
    page,
    { x: seriesBox.x + seriesBox.width / 2, y: seriesBox.y + seriesBox.height / 2 },
    { x: seriesBox.x + seriesBox.width / 2, y: seriesBox.y + seriesBox.height / 2 + oneHour },
  );
  const prompt = page.getByRole('dialog', { name: 'Apply changes to repeating events' });
  await expect(prompt).toBeVisible();
  const promptResults = await new AxeBuilder({ page }).analyze();
  expect(blockingViolations(promptResults.violations)).toEqual([]);
});

function blockingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): unknown[] {
  return violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}

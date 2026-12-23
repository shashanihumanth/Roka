import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type TestServer } from './helpers/server.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const BACKUP_DIR = 'backups';
const DATABASE_FILE = 'roka.sqlite';
const BACKUP_NAME = /^roka-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.sqlite$/;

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

describe('automatic backups', () => {
  it('takes a backup at startup when none exists and skips it when the newest is fresh', async () => {
    const dataDir = await createDataDir();

    const first = await startServer({
      dataDir,
      env: { ROKA_BACKUP_INTERVAL_MS: String(DAY_MS) },
    });
    servers.push(first);

    const afterFirstStart = await backupNames(dataDir);
    expect(afterFirstStart).toHaveLength(1);
    expect(afterFirstStart[0]).toMatch(BACKUP_NAME);

    await first.stop();
    servers.splice(servers.indexOf(first), 1);

    const second = await startServer({
      dataDir,
      env: { ROKA_BACKUP_INTERVAL_MS: String(DAY_MS) },
    });
    servers.push(second);

    expect(await backupNames(dataDir)).toEqual(afterFirstStart);
  });

  it('takes a startup backup when the newest is older than 24 hours', async () => {
    const dataDir = await createDataDir();
    const backupsDir = join(dataDir, BACKUP_DIR);
    await mkdir(backupsDir, { recursive: true });
    const staleName = backupName(Date.now() - 25 * HOUR_MS);
    await writeFile(join(backupsDir, staleName), 'stale snapshot');

    const server = await startServer({
      dataDir,
      env: { ROKA_BACKUP_INTERVAL_MS: String(DAY_MS) },
    });
    servers.push(server);

    const names = await backupNames(dataDir);
    expect(names).toHaveLength(2);
    expect(names).toContain(staleName);
    expect(names.filter((name) => name !== staleName)).toHaveLength(1);
  });

  it('takes consistent snapshots on the configured interval while running', async () => {
    const dataDir = await createDataDir();

    const server = await startServer({
      dataDir,
      env: { ROKA_BACKUP_INTERVAL_MS: '100' },
    });
    servers.push(server);

    const names = await waitForBackupCount(dataDir, 2);
    await server.stop();
    servers.splice(servers.indexOf(server), 1);

    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(BACKUP_NAME);
      const snapshot = openSnapshot(join(dataDir, BACKUP_DIR, name));
      const migrations = snapshot
        .prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM migrations')
        .get();
      expect(migrations?.count).toBeGreaterThan(0);
      snapshot.close();
    }
  });

  it('keeps only the newest seven snapshots', async () => {
    const dataDir = await createDataDir();
    const backupsDir = join(dataDir, BACKUP_DIR);
    await mkdir(backupsDir, { recursive: true });

    const now = Date.now();
    const staleNames = Array.from({ length: 9 }, (_, index) =>
      backupName(now - (30 + index) * HOUR_MS),
    );
    for (const name of staleNames) {
      await writeFile(join(backupsDir, name), 'stale snapshot');
    }

    const server = await startServer({
      dataDir,
      env: { ROKA_BACKUP_INTERVAL_MS: String(DAY_MS) },
    });
    servers.push(server);

    const names = (await backupNames(dataDir)).sort();
    const expected = [...staleNames.slice(0, 6), names.find((name) => !staleNames.includes(name))]
      .filter((name): name is string => name !== undefined)
      .sort();

    expect(names).toEqual(expected);
    expect(names).toHaveLength(7);
    const oldestPruned = staleNames.slice(6);
    for (const name of oldestPruned) {
      expect(existsSync(join(backupsDir, name))).toBe(false);
    }
  });

  it('restores data and settings after stopping, copying a snapshot, and restarting', async () => {
    const dataDir = await createDataDir();

    const server = await startServer({
      dataDir,
      env: { ROKA_BACKUP_INTERVAL_MS: '100' },
    });
    servers.push(server);
    await waitForBackupCount(dataDir, 1);

    const database = new Database(join(dataDir, DATABASE_FILE));
    database.pragma('busy_timeout = 5000');
    database
      .prepare(
        `INSERT INTO settings (id, display_timezone, week_start, time_format, default_view)
         VALUES (1, 'Asia/Kolkata', 'sunday', '12h', 'agenda')
         ON CONFLICT(id) DO UPDATE SET
           display_timezone = excluded.display_timezone,
           week_start = excluded.week_start,
           time_format = excluded.time_format,
           default_view = excluded.default_view`,
      )
      .run();
    database
      .prepare(
        `INSERT OR REPLACE INTO calendars (id, name, color, visible)
         VALUES ('restore-test', 'Restore test', 'blue', 1)`,
      )
      .run();
    database.close();

    const snapshotWithData = await waitForSnapshot(dataDir, (snapshot) => {
      const calendar = snapshot
        .prepare<[], { id: string }>(`SELECT id FROM calendars WHERE id = 'restore-test'`)
        .get();
      return calendar?.id === 'restore-test';
    });

    await server.stop();
    servers.splice(servers.indexOf(server), 1);

    for (const suffix of ['', '-wal', '-shm']) {
      await rm(join(dataDir, `${DATABASE_FILE}${suffix}`), { force: true });
    }
    await copyFile(join(dataDir, BACKUP_DIR, snapshotWithData), join(dataDir, DATABASE_FILE));

    const restarted = await startServer({
      dataDir,
      env: { ROKA_BACKUP_INTERVAL_MS: String(DAY_MS) },
    });
    servers.push(restarted);

    const health = await fetch(`${restarted.baseUrl}/api/health`);
    expect(health.status).toBe(200);

    const restored = new Database(join(dataDir, DATABASE_FILE), { readonly: true });
    const settings = restored
      .prepare<[], Record<string, unknown>>(
        `SELECT display_timezone, week_start, time_format, default_view
         FROM settings WHERE id = 1`,
      )
      .get();
    expect(settings).toEqual({
      display_timezone: 'Asia/Kolkata',
      week_start: 'sunday',
      time_format: '12h',
      default_view: 'agenda',
    });
    const calendar = restored
      .prepare<[], Record<string, unknown>>(
        `SELECT name, color, visible FROM calendars WHERE id = 'restore-test'`,
      )
      .get();
    expect(calendar).toEqual({ name: 'Restore test', color: 'blue', visible: 1 });
    restored.close();
  });
});

async function createDataDir(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), 'roka-backups-'));
  dataDirs.push(dataDir);
  return dataDir;
}

function backupName(timestamp: number): string {
  const iso = new Date(timestamp).toISOString();
  return `roka-${iso.replace(/[:.]/g, '-')}.sqlite`;
}

async function backupNames(dataDir: string): Promise<string[]> {
  try {
    const names = await readdir(join(dataDir, BACKUP_DIR));
    return names.filter((name) => BACKUP_NAME.test(name)).sort();
  } catch {
    return [];
  }
}

function openSnapshot(path: string): Database.Database {
  return new Database(path, { readonly: true });
}

async function waitForBackupCount(
  dataDir: string,
  count: number,
  timeoutMs = 10_000,
): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const names = await backupNames(dataDir);
    if (names.length >= count) {
      return names;
    }
    if (Date.now() > deadline) {
      throw new Error(`Expected at least ${count} backups, found ${names.length}.`);
    }
    await delay(25);
  }
}

async function waitForSnapshot(
  dataDir: string,
  matches: (snapshot: Database.Database) => boolean,
  timeoutMs = 10_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const names = (await backupNames(dataDir)).reverse();
    for (const name of names) {
      let snapshot: Database.Database | undefined;
      try {
        snapshot = openSnapshot(join(dataDir, BACKUP_DIR, name));
        if (matches(snapshot)) {
          return name;
        }
      } finally {
        snapshot?.close();
      }
    }
    if (Date.now() > deadline) {
      throw new Error('No backup contained the expected settings and calendar.');
    }
    await delay(25);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

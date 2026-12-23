import { randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.js';

const BACKUP_DIRECTORY = 'backups';
const MAX_BACKUPS = 7;
const STARTUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const BACKUP_NAME = /^roka-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)\.sqlite$/;

export interface BackupOptions {
  dataDir: string;
  intervalMs: number;
  now?: () => Date;
}

export interface BackupScheduler {
  stop(): void;
}

interface Backup {
  name: string;
  timestamp: number;
}

/**
 * Writes a consistent snapshot of the whole database into `<dataDir>/backups`
 * at startup when the newest snapshot is missing or stale, then on every
 * interval. Only the newest seven snapshots are kept.
 */
export function startBackupScheduler(db: Db, options: BackupOptions): BackupScheduler {
  const backupsDir = join(options.dataDir, BACKUP_DIRECTORY);
  const now = options.now ?? (() => new Date());

  const runBackup = (): void => {
    try {
      writeBackup(db, backupsDir, now());
      pruneBackups(backupsDir);
    } catch (error) {
      console.error('Roka could not write a backup:', error);
    }
  };

  try {
    const newest = listBackups(backupsDir).at(-1);
    if (newest === undefined || now().getTime() - newest.timestamp > STARTUP_MAX_AGE_MS) {
      runBackup();
    } else {
      pruneBackups(backupsDir);
    }
  } catch (error) {
    console.error('Roka could not prepare its backups:', error);
  }

  const timer = setInterval(runBackup, options.intervalMs);

  return {
    stop() {
      clearInterval(timer);
    },
  };
}

function writeBackup(db: Db, backupsDir: string, now: Date): void {
  mkdirSync(backupsDir, { recursive: true });
  const existing = listBackups(backupsDir);
  const newestTimestamp = existing.at(-1)?.timestamp;
  const timestamp = Math.max(now.getTime(), (newestTimestamp ?? -1) + 1);
  const finalPath = join(backupsDir, formatBackupName(timestamp));
  const tempPath = join(backupsDir, `.roka-backup-${randomUUID()}.tmp`);

  try {
    db.prepare('VACUUM INTO ?').run(tempPath);
    const descriptor = openSync(tempPath, 'r');
    try {
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(tempPath, finalPath);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function pruneBackups(backupsDir: string): void {
  const backups = listBackups(backupsDir);
  const excess = Math.max(0, backups.length - MAX_BACKUPS);
  for (const backup of backups.slice(0, excess)) {
    rmSync(join(backupsDir, backup.name), { force: true });
  }
}

function listBackups(backupsDir: string): Backup[] {
  let entries: string[];
  try {
    entries = readdirSync(backupsDir);
  } catch (error) {
    if (isMissingDirectory(error)) {
      return [];
    }
    throw error;
  }

  return entries
    .map((name): Backup | undefined => {
      const timestamp = parseBackupTimestamp(name);
      return timestamp === undefined ? undefined : { name, timestamp };
    })
    .filter((backup): backup is Backup => backup !== undefined)
    .sort((left, right) => left.timestamp - right.timestamp || left.name.localeCompare(right.name));
}

function formatBackupName(timestamp: number): string {
  const iso = new Date(timestamp).toISOString().replace(/[:.]/g, '-');
  return `roka-${iso}.sqlite`;
}

function parseBackupTimestamp(name: string): number | undefined {
  const match = BACKUP_NAME.exec(name);
  if (match?.[1] === undefined) {
    return undefined;
  }

  const iso = match[1].replace(
    /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/,
    '$1T$2:$3:$4.$5Z',
  );
  const timestamp = Date.parse(iso);
  return Number.isNaN(timestamp) ? undefined : timestamp;
}

function isMissingDirectory(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServerConfig {
  host: string;
  port: number;
  dataDir: string;
  migrationsDir: string;
  backupIntervalMs: number;
  webDir: string;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 3000;
const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../../data', import.meta.url));
const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));
const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
const DEFAULT_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const dataDir = env.ROKA_DATA_DIR?.trim();
  const webDir = env.ROKA_WEB_DIR?.trim();

  return {
    host: env.ROKA_HOST?.trim() || DEFAULT_HOST,
    port: parsePort(env.ROKA_PORT),
    dataDir: dataDir ? resolve(dataDir) : DEFAULT_DATA_DIR,
    migrationsDir: MIGRATIONS_DIR,
    backupIntervalMs: parseBackupInterval(env.ROKA_BACKUP_INTERVAL_MS),
    webDir: webDir ? resolve(webDir) : DEFAULT_WEB_DIR,
  };
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_PORT;
  }

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`ROKA_PORT must be an integer from 0 to 65535, received "${raw}".`);
  }
  return port;
}

function parseBackupInterval(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_BACKUP_INTERVAL_MS;
  }

  const interval = Number(raw);
  if (!Number.isInteger(interval) || interval <= 0) {
    throw new Error(
      `ROKA_BACKUP_INTERVAL_MS must be a positive integer number of milliseconds, received "${raw}".`,
    );
  }
  return interval;
}

import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

interface Migration {
  version: number;
  name: string;
  sql: string;
}

interface VersionRow {
  version: number;
}

interface SchemaVersionRow {
  version: number | null;
}

const DATABASE_FILE = 'roka.sqlite';
const MIGRATION_FILE = /^(\d+)_.+\.sql$/;

const CREATE_MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
)`;

export function openDatabase(dataDir: string, migrationsDir: string): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, DATABASE_FILE));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  applyMigrations(db, migrationsDir);
  return db;
}

export function applyMigrations(db: Db, migrationsDir: string): void {
  db.exec(CREATE_MIGRATIONS_TABLE);
  const appliedVersions = new Set(
    db
      .prepare<[], VersionRow>('SELECT version FROM migrations')
      .all()
      .map((row) => row.version),
  );
  const recordMigration = db.prepare<[number, string, string]>(
    'INSERT INTO migrations (version, name, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of readMigrations(migrationsDir)) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }

    db.transaction(() => {
      db.exec(migration.sql);
      recordMigration.run(migration.version, migration.name, new Date().toISOString());
    })();
  }
}

export function getSchemaVersion(db: Db): number {
  const row = db
    .prepare<[], SchemaVersionRow>('SELECT MAX(version) AS version FROM migrations')
    .get();
  return row?.version ?? 0;
}

function readMigrations(migrationsDir: string): Migration[] {
  const migrations = readdirSync(migrationsDir)
    .map((name): Migration | undefined => {
      const match = MIGRATION_FILE.exec(name);
      if (match?.[1] === undefined) {
        return undefined;
      }
      return {
        version: Number.parseInt(match[1], 10),
        name,
        sql: readFileSync(join(migrationsDir, name), 'utf8'),
      };
    })
    .filter((migration): migration is Migration => migration !== undefined)
    .sort((left, right) => left.version - right.version);

  const seenVersions = new Set<number>();
  for (const migration of migrations) {
    if (seenVersions.has(migration.version)) {
      throw new Error(`Duplicate migration version ${migration.version} (${migration.name}).`);
    }
    seenVersions.add(migration.version);
  }

  return migrations;
}

import { buildApp } from './app.js';
import { startBackupScheduler } from './backup.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';

const config = loadConfig();
const db = openDatabase(config.dataDir, config.migrationsDir);
const backups = startBackupScheduler(db, {
  dataDir: config.dataDir,
  intervalMs: config.backupIntervalMs,
});
const app = buildApp(db, { backups, webDir: config.webDir });

let closing = false;

async function shutdown(): Promise<void> {
  if (closing) {
    return;
  }
  closing = true;
  try {
    await app.close();
  } catch (error) {
    console.error('Failed to close the server cleanly:', error);
    process.exitCode = 1;
  }
}

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

try {
  const address = await app.listen({ host: config.host, port: config.port });
  console.log(`Roka listening on ${address}`);
} catch (error) {
  console.error(error);
  await shutdown();
  process.exitCode = 1;
}

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export interface TestServer {
  baseUrl: string;
  dataDir: string;
  output(): string;
  stop(): Promise<void>;
}

export interface StartServerOptions {
  dataDir?: string;
  host?: string;
  env?: Record<string, string>;
}

const SERVER_ROOT = resolve(import.meta.dirname, '../..');
const LISTENING_PATTERN = /Roka listening on (http:\/\/\S+)/;

/**
 * Starts a real server process on an OS-assigned free loopback port and a
 * fresh data directory. Tests never share a server they did not start.
 */
export async function startServer(options: StartServerOptions = {}): Promise<TestServer> {
  const createdDataDir = options.dataDir === undefined;
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'roka-server-')));

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'test',
    ROKA_DATA_DIR: dataDir,
    ROKA_PORT: '0',
    ...options.env,
  };
  if (options.host === undefined) {
    delete env.ROKA_HOST;
  } else {
    env.ROKA_HOST = options.host;
  }

  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: SERVER_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';

  try {
    const baseUrl = await waitForListening(child, (chunk) => {
      output += chunk;
    });
    await waitForHealth(baseUrl);
    return {
      baseUrl,
      dataDir,
      output() {
        return output;
      },
      async stop() {
        await stopChild(child);
        if (createdDataDir) {
          await rm(dataDir, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    await stopChild(child);
    if (createdDataDir) {
      await rm(dataDir, { recursive: true, force: true });
    }
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${output}`, {
      cause: error,
    });
  }
}

function waitForListening(child: ChildProcess, onOutput: (chunk: string) => void): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    let buffer = '';

    const cleanup = () => {
      clearTimeout(timer);
      child.stdout?.off('data', onOutputData);
      child.stderr?.off('data', onOutputData);
      child.off('exit', onExit);
    };

    const onOutputData = (chunk: Buffer) => {
      const text = chunk.toString();
      onOutput(text);
      buffer += text;
      const match = LISTENING_PATTERN.exec(buffer);
      if (match?.[1] !== undefined) {
        cleanup();
        resolvePromise(match[1]);
      }
    };

    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      cleanup();
      rejectPromise(new Error(`Server exited before listening (code ${code}, signal ${signal}).`));
    };

    const timer = setTimeout(() => {
      cleanup();
      rejectPromise(new Error('Server did not report a listening address within 15 seconds.'));
    }, 15_000);

    child.stdout?.on('data', onOutputData);
    child.stderr?.on('data', onOutputData);
    child.once('exit', onExit);
  });
}

async function waitForHealth(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  let lastError: unknown;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) {
        return;
      }
      lastError = new Error(`Health check returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }

  throw new Error(
    `Server did not answer a health check: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  const exited = new Promise<void>((resolvePromise) => {
    child.once('exit', () => resolvePromise());
  });
  child.kill('SIGTERM');

  const timeout = new Promise<'timeout'>((resolvePromise) => {
    setTimeout(() => resolvePromise('timeout'), 5_000);
  });
  const result = await Promise.race([exited.then(() => 'exited' as const), timeout]);
  if (result === 'timeout') {
    child.kill('SIGKILL');
    await exited;
  }
}

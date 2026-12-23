import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./check-bundle-urls.ts', import.meta.url));

async function checkBundle(files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), 'roka-bundle-urls-'));

  try {
    for (const [name, contents] of Object.entries(files)) {
      const path = join(directory, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, contents);
    }

    const result = spawnSync(process.execPath, [checker, directory], { encoding: 'utf8' });
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

await test('fails when the bundle requests an external URL', async () => {
  const result = await checkBundle({
    'index.html': '<script type="module" src="/assets/app.js"></script>',
    'assets/app.js': "fetch('https://analytics.example.com/collect');",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.output, /https:\/\/analytics\.example\.com\/collect/);
});

await test('fails when the page loads an external stylesheet', async () => {
  const result = await checkBundle({
    'index.html': '<link rel="stylesheet" href="https://fonts.example.com/font.css" />',
  });

  assert.notEqual(result.status, 0);
  assert.match(result.output, /fonts\.example\.com/);
});

await test('fails on a protocol-relative stylesheet URL', async () => {
  const result = await checkBundle({
    'assets/app.css': '@import "//fonts.example.com/font.css";',
  });

  assert.notEqual(result.status, 0);
  assert.match(result.output, /fonts\.example\.com/);
});

await test('allows loopback URLs and bundled non-fetching URLs', async () => {
  const result = await checkBundle({
    'index.html': '<link rel="stylesheet" href="/assets/app.css" />',
    'assets/app.css': "body { background-image: url('/favicon.svg'); }",
    'assets/app.js':
      "fetch('http://127.0.0.1:3000/api/health'); const error = 'https://react.dev/errors/418'; " +
      "const router = 'https://reactrouter.com/en/main/routers/picking-a-router.';",
    'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  });

  assert.equal(result.status, 0, result.output);
});

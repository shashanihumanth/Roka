import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';

const defaultDistDirectory = 'apps/web/dist';

const textExtensions = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.svg',
  '.xml',
  '.webmanifest',
  '.map',
  '.txt',
]);

const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1']);

// These are literal strings that libraries carry in error messages or XML
// namespaces. Browsers never request them in the built app.
const nonFetchingPrefixes = [
  'http://www.w3.org/',
  'https://www.w3.org/',
  'https://react.dev/errors/',
  'https://reactrouter.com/en/main/routers/picking-a-router',
];

const absoluteUrlPattern = /\b(?:https?|wss?):\/\/[^\s"'`<>)\]]+/g;
const protocolRelativePatterns: readonly RegExp[] = [
  /(?:src|href|action|poster|srcset)\s*=\s*(?:"|')?\s*\/\/[^\s"'<>]+/gi,
  /url\(\s*(?:"|')?\s*\/\/[^\s"'()]+/gi,
  /@import\s+(?:url\(\s*)?(?:"|')?\s*\/\/[^\s"'();]+/gi,
  /["'`]\/\/[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}[^"'`\s]*/g,
];

function isLocalOrNonFetching(rawUrl: string): boolean {
  let parsed: URL;

  try {
    parsed = new URL(rawUrl);
  } catch {
    return true;
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (loopbackHosts.has(hostname)) {
    return true;
  }

  return nonFetchingPrefixes.some((prefix) => rawUrl.startsWith(prefix));
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(path)));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }

  return files;
}

async function main(): Promise<void> {
  const directory = resolve(process.argv[2] ?? defaultDistDirectory);
  let files: string[];

  try {
    files = await listFiles(directory);
  } catch (error) {
    console.error(
      `Cannot read the built app in ${relative(process.cwd(), directory)}: ${(error as Error).message}`,
    );
    process.exitCode = 1;
    return;
  }

  const violations: string[] = [];

  for (const file of files) {
    if (!textExtensions.has(extname(file))) {
      continue;
    }

    const contents = await readFile(file, 'utf8');
    const displayName = relative(process.cwd(), file);

    for (const rawUrl of contents.match(absoluteUrlPattern) ?? []) {
      if (!isLocalOrNonFetching(rawUrl)) {
        violations.push(`${displayName}: ${rawUrl}`);
      }
    }

    for (const pattern of protocolRelativePatterns) {
      for (const match of contents.match(pattern) ?? []) {
        violations.push(`${displayName}: ${match.trim()}`);
      }
    }
  }

  if (violations.length > 0) {
    console.error('The built app contains URLs that may leave the loopback interface:');
    for (const violation of [...new Set(violations)]) {
      console.error(`  ${violation}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(`No external runtime URLs found in ${relative(process.cwd(), directory)}.`);
}

await main();

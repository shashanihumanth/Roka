# Roka

A local, single-user web calendar that runs entirely on your own laptop.

## What is here

- `packages/core`: shared TypeScript domain and API types.
- `apps/server`: Fastify API server with a SQLite database migrated at startup; in production it also serves the built web app.
- `apps/web`: React and Vite calendar interface, with the calendar shell, the seeded Personal calendar, and an empty Week view in the chosen look.
- `GET /api/settings` and `PATCH /api/settings`: the single settings row (display timezone, week start, clock format, and default view).
- `GET /api/calendars`: calendars in display order.
- `GET /api/health`: the health response used by the container health check.
- A loopback-only Docker Compose setup that stores data in `./data`.

The first run seeds one visible Personal calendar and settings with a Monday week start, a 24-hour clock, Week as the default view, and no display timezone. The browser stores its own timezone on first load and falls back to the server's timezone.

## Requirements

- Docker Engine with Docker Compose v2 for the container install.
- Node.js 24 LTS or newer and pnpm 12 for development. pnpm is pinned by the `packageManager` field.

## Install and run

```sh
mkdir -p data
docker compose up --build
```

Open <http://localhost:3000> to use the calendar, and <http://localhost:3000/api/health> for the health response. The container publishes only `127.0.0.1:3000`, serves the interface and the API from one process, keeps its SQLite database at `data/roka.sqlite`, and runs as the non-root `node` user. If the container cannot write to `./data`, give the directory to user and group 1000, which is the `node` user in the image:

```sh
sudo chown 1000:1000 data
```

The database is a plain SQLite file and is not encrypted at rest. Rely on your operating system's disk encryption.

## Configuration

| Variable        | Default         | Effect                                                                                                                                     |
| --------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `ROKA_DATA_DIR` | `./data`        | Directory holding `roka.sqlite`; it defaults to the repository's `data` directory. Inside the container it is `/data`.                     |
| `ROKA_HOST`     | `127.0.0.1`     | Address the server binds. The container sets `0.0.0.0` so the published loopback port reaches it; a directly run server stays on loopback. |
| `ROKA_PORT`     | `3000`          | Port the server listens on. `0` lets the operating system choose a free port.                                                              |
| `ROKA_WEB_DIR`  | `apps/web/dist` | Directory holding the built web app. The container sets `/app/web/dist`.                                                                   |

## Development

```sh
pnpm install
pnpm dev
```

`pnpm dev` builds `packages/core`, starts the API on `127.0.0.1:3000`, and starts the Vite dev server on `127.0.0.1:5173` with `/api` proxied to the API. `pnpm build` builds all three modules; `pnpm start` then serves the built web app and the API from the API process on `127.0.0.1:3000`.

Run the checks:

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

The browser tests use Playwright and start the built app on an OS-assigned free loopback port with a fresh temporary data directory. Install Chromium once for them with `pnpm exec playwright install chromium` (add `--with-deps` on Linux when system libraries are missing).

`pnpm start` runs the built server from `apps/server/dist`. Development runs `apps/server/src` with `tsx` watch.

## License

MIT. See [LICENSE](LICENSE).

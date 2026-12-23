# Roka

A local, single-user web calendar that runs entirely on your own laptop.

This repository currently contains the workspace foundation and local API server.

## What is here

- `packages/core`: shared TypeScript domain and API types.
- `apps/server`: Fastify API server with a SQLite database migrated at startup and automatic SQLite backups.
- `GET /api/health`: the health response used by the container health check.
- A loopback-only Docker Compose setup that stores data in `./data`.

## Requirements

- Docker Engine with Docker Compose v2 for the container install.
- Node.js 24 LTS or newer and pnpm 12 for development. pnpm is pinned by the `packageManager` field.

## Install and run

```sh
mkdir -p data
docker compose up --build
```

Open <http://localhost:3000/api/health>. The container publishes only `127.0.0.1:3000`, keeps its SQLite database at `data/roka.sqlite`, and runs as the non-root `node` user. If the container cannot write to `./data`, give the directory to user and group 1000, which is the `node` user in the image:

```sh
sudo chown 1000:1000 data
```

The database is a plain SQLite file and is not encrypted at rest. Rely on your operating system's disk encryption.

## Backups and restore

Roka snapshots its whole SQLite database into `data/backups/`:

- at startup, when no snapshot exists or the newest is older than 24 hours;
- every 24 hours while Roka runs.

Each snapshot is written atomically under a timestamped name such as `roka-2026-01-31T12-00-00-000Z.sqlite`. Only the newest seven are kept. Because a snapshot is the whole database, it includes settings and calendar colours as well as events. Snapshots are plain SQLite files and are not encrypted, just like the live database; rely on your operating system's disk encryption.

To restore a snapshot:

1. Stop Roka. With Docker Compose, run `docker compose down` in the repository directory.
2. Copy the snapshot over the database, for example `cp data/backups/<snapshot-file> data/roka.sqlite`. If `data/roka.sqlite-wal` or `data/roka.sqlite-shm` exists, remove it.
3. Start Roka again with `docker compose up --build`.

When Roka runs in the container, `./data` on the host is `/data` in the container, so the database is `data/roka.sqlite` and the snapshots are in `data/backups/`.

## Configuration

| Variable                  | Default     | Effect                                                                                                                                     |
| ------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `ROKA_DATA_DIR`           | `./data`    | Directory holding `roka.sqlite`; it defaults to the repository's `data` directory. Inside the container it is `/data`.                     |
| `ROKA_HOST`               | `127.0.0.1` | Address the server binds. The container sets `0.0.0.0` so the published loopback port reaches it; a directly run server stays on loopback. |
| `ROKA_PORT`               | `3000`      | Port the server listens on. `0` lets the operating system choose a free port.                                                              |
| `ROKA_BACKUP_INTERVAL_MS` | `86400000`  | How often Roka writes a snapshot while running, in milliseconds. Startup snapshots always follow the 24-hour freshness rule.               |

## Development

```sh
pnpm install
pnpm dev
```

Run the checks:

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

`pnpm start` runs the built server from `apps/server/dist`. Development runs `apps/server/src` with `tsx` watch.

## License

MIT. See [LICENSE](LICENSE).

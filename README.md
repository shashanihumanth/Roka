# Roka

A local, single-user web calendar that runs entirely on your own laptop.

This repository currently contains the workspace foundation and local API server.

## What is here

- `packages/core`: shared TypeScript domain and API types.
- `apps/server`: Fastify API server with a SQLite database migrated at startup.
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

## Configuration

| Variable        | Default     | Effect                                                                                                                                     |
| --------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `ROKA_DATA_DIR` | `./data`    | Directory holding `roka.sqlite`; it defaults to the repository's `data` directory. Inside the container it is `/data`.                     |
| `ROKA_HOST`     | `127.0.0.1` | Address the server binds. The container sets `0.0.0.0` so the published loopback port reaches it; a directly run server stays on loopback. |
| `ROKA_PORT`     | `3000`      | Port the server listens on. `0` lets the operating system choose a free port.                                                              |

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

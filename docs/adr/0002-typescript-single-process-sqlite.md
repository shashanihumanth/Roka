# TypeScript single process with SQLite

Roka is built as a TypeScript application: a React + Vite frontend, a Node.js + Fastify backend, and a SQLite database, with one process serving both the UI and the API. Docker Compose is the primary install path for users, and pnpm is the contributor workflow.

## Considered Options

- **Go or Rust backend with a React frontend:** would produce a smaller self-contained binary, but adds a second language and toolchain for an open-source project that benefits from one contributor pool.
- **Separate database server (for example PostgreSQL):** unnecessary operational weight for a single-user laptop app; SQLite keeps install, backup, and data ownership simple.

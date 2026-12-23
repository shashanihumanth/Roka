# Contributing to Roka

Thanks for helping improve Roka. This guide covers the development setup, the checks a change has to pass, and the rules for pull requests and documentation.

## Set up

Roka uses Node.js 24 LTS or newer and pnpm 12. The repository's `.nvmrc` selects Node 24 for version managers, and `packageManager` in `package.json` pins pnpm 12.30.1. Install pnpm if you do not have it:

```sh
npm install --global pnpm@12.30.1
```

Install dependencies and start the development servers:

```sh
pnpm install
pnpm dev
```

`pnpm dev` builds `packages/core`, starts the API on `http://127.0.0.1:3000`, and starts the Vite dev server on `http://127.0.0.1:5173` with `/api` proxied to the API. For the container install, see the [README](README.md).

The browser tests need Chromium. Install it once:

```sh
pnpm exec playwright install chromium
```

Add `--with-deps` on Linux when system libraries are missing.

## Commands

| Command                         | What it does                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm dev`                      | Build `packages/core` and run the API and Vite dev server together.           |
| `pnpm build`                    | Build `packages/core`, `apps/server`, and `apps/web`.                         |
| `pnpm start`                    | Serve the built web app and API from one server on `127.0.0.1:3000`.          |
| `pnpm lint`                     | Run ESLint.                                                                   |
| `pnpm format:check`             | Check Prettier formatting. Use `pnpm format` to fix it.                       |
| `pnpm typecheck`                | Typecheck the workspace, end-to-end tests, and scripts.                       |
| `pnpm test`                     | Run the API tests and the helper script tests, and build `packages/core`.     |
| `pnpm check:bundle`             | Check the built web app for external runtime URLs. Run it after `pnpm build`. |
| `pnpm test:e2e`                 | Build the app and run the Playwright browser tests.                           |
| `pnpm audit --audit-level high` | Audit dependencies for high and critical vulnerabilities.                     |

Before you open a pull request, run `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:bundle`, and `pnpm test:e2e`. Run `pnpm audit --audit-level high` if you change dependencies. CI runs these checks on Node 24.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for every commit: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, or `ci:`, followed by a short imperative summary. For example, `fix: keep all-day events on their end date`.
- Sign off every commit under the [Developer Certificate of Origin 1.1](https://developercertificate.org/) with `git commit -s`. The sign-off certifies that you wrote the change or have the right to submit it under the MIT licence. There is no CLA. If you forget, amend your latest commit with `git commit --amend -s`; for older commits, rebase and add the sign-off there.
- Start non-trivial work with an issue. Fill in the pull request template, state which checks you ran, and keep the required checks green. A change needs one approving review before it merges.

## Tests

- Add a test through the interface its users call for every new behaviour. API behaviour is tested over HTTP against a real server with a temporary data directory; interface behaviour is tested with Playwright against the built app.
- A bug fix starts with a failing test for the reported reason.
- Import and export changes need round-trip fixtures. UI changes need Playwright coverage.
- Tests run on Node 24 and share no state: each run uses an OS-assigned free loopback port and a fresh temporary data directory, and a test never reuses a server it did not start.

## Accessibility

Roka targets WCAG 2.2 AA and must stay fully keyboard-operable with visible focus. Information is never carried by colour alone. The layout targets desktop and laptop screens 1024px wide and wider, in the latest two stable versions of Chrome, Firefox, Safari, and Edge. Playwright tests include automated accessibility checks; UI changes need Playwright coverage for keyboard operation and accessibility.

## Privacy and external requests

Roka's privacy boundary is part of the product. Do not add telemetry, analytics, external fonts, CDNs, or runtime network requests. Fonts, icons, and styles ship with the app. The app serves on loopback only, and Docker Compose publishes to `127.0.0.1:3000` only. Do not add accounts, LAN access, or phone access without a new ADR in `docs/adr/`.

`pnpm check:bundle` fails when the built web app contains an external URL, and the browser tests fail on any request outside the app's origin. The SQLite database is not encrypted at rest; do not add application-level encryption. Do not commit secrets, personal data, or machine-specific paths.

## Documentation

- Use the terms defined in [`GLOSSARY.md`](GLOSSARY.md). Add a new term there before you use it in code, tests, or issues.
- Record a hard-to-reverse decision in [`docs/adr/`](docs/adr/).
- Update [`README.md`](README.md) when install, configuration, or use changes. Update this file when the contribution process changes.
- [`AGENTS.md`](AGENTS.md) holds the working rules for agents, [`PRODUCT.md`](PRODUCT.md) holds product truth, and [`DESIGN.md`](DESIGN.md) records the chosen look and design tokens. Keep them consistent with a change.
- Prettier checks the formatting of Markdown and other files. CI's `docs` job runs markdownlint-cli2 0.25.0 over the Markdown files; run `npx --yes markdownlint-cli2@0.25.0 "*.md" "docs/**/*.md" ".github/**/*.md" ".impeccable/surfaces/**/*.md"` locally to run the same linter.

## Code of conduct and security

Participation is covered by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Report conduct concerns privately as described there. Report security vulnerabilities through the private route in [SECURITY.md](SECURITY.md), not in a public issue.

## Licence

Roka is released under the MIT licence, which also covers contributions. See [LICENSE](LICENSE).

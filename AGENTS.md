# Roka

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, plus the Factory area, priority, type and kind labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Project rules

- **Stack and tooling:** TypeScript end to end; pnpm workspace with `apps/web`, `apps/server`, and `packages/core`. Target Node 24 LTS or newer. Use the root package scripts: `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm test:e2e`.
- **Commits:** Use Conventional Commits. Every commit must carry DCO 1.1 sign-off (`git commit -s`); there is no CLA.
- **Pull requests:** Fill the PR template, state which checks you ran, keep required checks green, and get one approving review. Start non-trivial changes with an issue.
- **Privacy boundary:** No telemetry, analytics, external fonts, CDNs, or runtime network requests. The app serves on loopback only; Docker Compose publishes to `127.0.0.1:3000` only. Do not add accounts, LAN access, or phone access without a new ADR.
- **Domain language:** Use `GLOSSARY.md` terms in code, tests, issues, and commits. Record new terms there, and record hard-to-reverse decisions in `docs/adr/`.
- **Architecture:** Follow the ADRs. Calendar data lives in local SQLite, and import/export is one-way iCalendar file exchange, not sync. Automatic backups keep the last seven daily snapshots in the data directory.
- **Design:** The chosen look is the category standard ("The usual"); its brief is `.impeccable/surfaces/apps-web-src-screens-calendarscreen-tsx.md` and its sketch is `docs/design/calendar.html`. Notion Calendar is the craft bar. Keep the interface keyboard-operable and WCAG 2.2 AA; v1 is light-theme, English-only, and 1024px and wider. Do not add a new visual direction without the user's choice.
- **Tests:** Every new behavior gets a test through the interface its users call. Bug fixes start with a failing test for the reported reason. Import/export changes need round-trip fixtures; UI changes need Playwright coverage.
- **Docs:** Update the README when install, configuration, or use changes. Update `CONTRIBUTING.md` when the contribution process changes.

## Subagents

Set `reasoning_effort` to `medium` on every subagent you start, including swarms.

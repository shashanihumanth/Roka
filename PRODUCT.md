# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TypeScript end to end: React + Vite frontend, Node.js + Fastify backend, SQLite storage, one process serving both the UI and the API. Docker Compose is the primary install path; pnpm is the contributor workflow.

## Users

Privacy-conscious individuals who keep their personal calendar on their own laptop and want a familiar calendar app without a Google account or cloud service. Each installation serves one local user.

## Product Purpose

Roka is a local, web-based personal calendar. It covers the everyday calendar loop — multiple local calendars, timed and all-day events, recurring events, day/week/month/agenda views, search, drag to move and resize, and quick creation — without sending anything off the laptop. Success means a person can move their calendar off Google, import their existing events, and use Roka daily with their data fully under their own control.

## Positioning

A Google-Calendar-style personal calendar that runs entirely on your own laptop: no account, no cloud, no telemetry, and no external runtime requests. Events live in a local SQLite file, and file-based `.ics` import/export keeps them portable.

## Operating Context

Users clone the repository and run `docker compose up --build`, then open `http://localhost:3000`; data is stored in a local `./data` directory. The server binds to `127.0.0.1` only. The app targets desktop and laptop browsers (latest two stable versions of Chrome, Firefox, Safari, and Edge) at 1024px width and wider. Contributors work through pnpm with hot reload.

## Capabilities and Constraints

Roka v1 provides:

- Multiple local calendars with a name, color, and show/hide toggle.
- Events with title, location, and description; timed, all-day, and multi-day events; one calendar per event; events inherit their calendar's color.
- Day, week, month, and agenda views, date navigation, a today action, and a current-time indicator.
- Quick creation by clicking or dragging in a view, dragging to move, dragging edges to resize, and keyboard shortcuts for the common actions.
- Search across event titles, locations, and descriptions in all calendars, including hidden ones.
- Full basic recurrence: daily, weekly with selected weekdays, monthly, and yearly; repeat intervals; end conditions of never, on a date, or after a number of occurrences. Editing or deleting one occurrence offers this event, this and following events, or all events.
- One-time `.ics` import and export, including `.zip` bundles of `.ics` files.
- Settings for display timezone, week start, 12/24-hour clock, and default view.
- A five-second undo for deleted events.
- Automatic local SQLite snapshots in `data/backups/`, keeping the last seven.

Constraints and explicit non-goals for v1:

- Single user, no accounts or login; the server is bound to localhost and offers no LAN or phone access.
- No telemetry, analytics, external CDN assets, or runtime network requests.
- A plain SQLite file protected by the operating system and disk encryption; no app-level encryption at rest.
- No reminders or notifications, sharing or invitations, multiple users, Google sign-in or Google APIs, CalDAV, external subscriptions, mobile or tablet layouts, tasks, attachments, video-conferencing links, focus time, or out-of-office events.
- No per-event colors and no per-event timezone picker.
- A single light theme in v1; no dark mode.
- No persistent trash: deleting a calendar permanently removes its events after confirmation; the last remaining calendar cannot be deleted.
- Import and export are one-way file exchange, never sync. Timed events are anchored to their event timezone and displayed in the display timezone; all-day events are date-only.
- English UI with dates and times formatted by the browser locale; no right-to-left layouts in v1.

## Brand Commitments

The product is named Roka. The project is open source under the MIT license. The visual direction is the category standard ("The usual"), chosen deliberately from the look page: clean, familiar calendar conventions played straight, with no irony and no smuggled quirks. Notion Calendar is the craft bar.

## Evidence on Hand

No visual assets, logos, user data, or product screenshots exist yet. The repository currently contains only the license, a short README, and contributor documentation.

## Product Principles

- **Local by default.** Everything works on the laptop; nothing leaves it, and no account is needed.
- **Own your data.** A plain local database, portable `.ics` files, and automatic snapshots keep the user in control.
- **Familiar core, no collaboration bloat.** Match the daily personal calendar workflows people already know, and leave out team features.
- **Time and recurrence must be correct.** DST, event timezones, and occurrence edits behave predictably, and detached events are never silently overwritten.
- **Small, well-tested, easy to contribute to.** Every behavior is covered by tests, and the codebase stays approachable for new contributors.

## Accessibility & Inclusion

The interface must be fully keyboard-operable with visible focus and meet WCAG 2.2 AA. The layout targets desktop and laptop widths of 1024px and above. The UI is English-only in v1, with dates and times formatted by the browser locale and no right-to-left layout support.

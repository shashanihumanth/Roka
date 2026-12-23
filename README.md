# Roka

A local, single-user web calendar that runs entirely on your own laptop.

Roka has no accounts, telemetry, analytics, external fonts, CDNs, or runtime network requests, and its server listens on loopback only.

## What is here

- `packages/core`: shared TypeScript domain and API types.
- `apps/server`: Fastify API server with a SQLite database migrated at startup and automatic SQLite backups; in production it also serves the built web app.
- `apps/web`: React and Vite calendar interface, with the calendar shell, the seeded Personal calendar, calendar management in the sidebar, Day, Week, Month, and Agenda views that render timed and all-day events (including series occurrences), pointer drag to create, move, and resize timed events with 15-minute snapping, and an event dialog with repeat controls in the chosen look.
- `GET /api/settings` and `PATCH /api/settings`: the single settings row (display timezone, week start, clock format, and default view).
- `GET /api/calendars`: calendars in display order, with each calendar's stored-event count.
- `POST /api/calendars`, `PATCH /api/calendars/:id`, and `DELETE /api/calendars/:id`: create, rename, recolour, show, hide, and delete calendars. Deleting reports how many stored events were removed, and the last remaining calendar cannot be deleted.
- `GET /api/events?from=YYYY-MM-DD&to=YYYY-MM-DD`: event occurrences overlapping the half-open local date range in the display timezone, expanding series into occurrences for the range.
- `GET /api/events/:id`, `POST /api/events`, `PATCH /api/events/:id`, and `DELETE /api/events/:id`: read, create, edit, and delete standalone timed and all-day events and series. A series detail reports `detachedEventCount`, the number of detached events that still belong to it.
- `GET /api/events/search?q=`: searches event titles, locations, and descriptions across all calendars, including hidden ones. Standalone events and series appear once each with their calendar name; upcoming matches come first, and a series carries its next occurrence.
- `GET /api/calendars/:id/export.ics` and `GET /api/export.zip`: download one calendar as an `.ics` file, or all calendars as a `.zip` with one `.ics` file per calendar. Exports carry the calendar name as `X-WR-CALNAME`, UIDs, recurrence rules and excluded occurrences, detached events as standalone events with their own UIDs, all-day date values, and timed events in their event timezone with the `VTIMEZONE` definitions they need. Colours and settings are not written, and download filenames are derived from calendar names with unsafe characters removed.
- `POST /api/import`: multipart upload of one or more `.ics` files in `files` parts, or one `.zip` of them, with an optional `calendarId` form field. A single `.ics` file joins the named existing calendar, or creates a new calendar named from a trimmed `X-WR-CALNAME` and falling back to the filename. Several `.ics` files or one `.zip` create one new calendar per `.ics` file, with unique names and the next unused palette colour. A target calendar is rejected for anything but a single `.ics` file. Each file runs in its own transaction and the response reports per-file created, skipped, and unsupported counts, file errors, notes, and created calendars. Events keep their UID, title, description, location, start and end (or `DURATION`), supported recurrence rules, `EXDATE`, `RECURRENCE-ID` overrides as detached standalone events plus exclusions, all-day dates, and standard timezones resolved through `VTIMEZONE`; `X-WR-TIMEZONE` sets the zone for floating times. UIDs already in the target calendar or repeated within a file are skipped and existing events are never updated. `VALARM`, `ATTENDEE`, and `ATTACH` are ignored and noted, and events whose recurrence or timed timezone cannot be represented are skipped and reported as unsupported. A `RECURRENCE-ID` override whose master is absent, not a series, or could not be imported becomes a standalone event with a fresh UID. Uploads are limited to 20 MiB, zip archives to 200 entries and 50 MiB unpacked, and each file to 5,000 VEVENTs.
- `PATCH /api/events/:id?scope=this|following&occurrenceStart=...` and `DELETE /api/events/:id?scope=this|following&occurrenceStart=...`: edit or delete one occurrence of a series, or that occurrence and the ones after it. An occurrence is identified by its original start, so `occurrenceStart` is a UTC instant for a timed series and an ISO date for an all-day series. Omitting `scope` (or passing `all`) applies to the whole series; a scoped edit answers with `{ "event": ..., "series": ... }`, where `event` is the detached standalone event or the new series and `series` is the original series after the change (unchanged for `this`, shortened for `following`, or `null` when a split consumes it). Scopes on a standalone event and unknown or excluded occurrences answer with 409. Exclusions and detached-event links live in the `series_exclusions` table.
- `POST /api/undo/:token`: restores a deleted event or occurrence, its exclusions, and its detached-event links where they still apply, within five seconds. Undo tokens are single-use, live in server memory, and do not survive a restart.
- `GET /api/health`: the health response used by the container health check.
- A loopback-only Docker Compose setup that stores data in `./data`.

The first run seeds one visible Personal calendar and settings with a Monday week start, a 24-hour clock, Week as the default view, and no display timezone. The browser stores its own timezone on first load and falls back to the server's timezone; once a display timezone is saved in Settings, later visits keep it.

## Requirements

- Docker Engine with Docker Compose v2 for the container install.
- Node.js 24 LTS or newer and pnpm 12 for development. pnpm is pinned by the `packageManager` field.

## Browser support

Roka targets the latest two stable versions of Chrome, Firefox, Safari, and Edge on a desktop or laptop screen 1024px wide or wider. v1 is English-only, has a single light theme, and has no phone or tablet layout.

## Install and run

```sh
mkdir -p data
docker compose up --build
```

Open <http://localhost:3000> to use the calendar, and <http://localhost:3000/api/health> for the health response. Opening the root path shows today in the default view; a default view of Day, Week, Month, or Agenda opens that view. The selected view and date live in the URL (`/day/2026-12-23`, `/week/2026-12-23`, `/month/2026-12`, `/agenda/2026-12-23`), so reload, bookmarks, and the browser back and forward buttons reopen the same state. **Today**, the previous and next arrows, and the mini month keep the current view, and the Day / Week / Month / Agenda tabs switch views on the selected date. In the Day or Week view, click an empty time slot to open an event dialog prefilled for one hour, or choose **New event**. Drag across empty time to open the dialog with the dragged range snapped to 15 minutes. Drag a timed event to move it to another time or day, or drag its top or bottom edge to resize it; a preview follows the pointer, the drop snaps to 15 minutes, and Escape cancels the drag. A standalone event moves or resizes directly through the event API; dropping an occurrence of a series opens the scope prompt first, and the chosen scope applies. All-day events are edited through the dialog rather than dragged. The event dialog is the keyboard alternative for every move and resize: open an event to change its start and end. Timed events show a date field and a time field in the chosen 12- or 24-hour clock, in the event timezone, with a hint naming that timezone when it differs from the display timezone. Month view shows a six-week grid that follows the week start setting, with up to three event chips per day followed by **+N more**; multi-day all-day events span day cells, timed events that cross midnight appear on each day they touch, and hidden calendars are omitted. Choose a chip to edit its event; choose **+N more**, a day number, or an empty part of a day cell to open that date in Day view. Agenda view lists occurrences from the selected date through the next 30 days, grouped by day; choose an occurrence to edit or delete it. The previous and next arrows move by a month in Month view and by 30 days in Agenda view. Click an event to edit or delete it; deleting shows a five-second Undo toast. Choose **Repeat** to make a series: daily, weekly with chosen weekdays, monthly, or yearly, with an interval of at least 1 and an end of never, on a date, or after a number of occurrences. A series repeats at the same wall-clock time in its event timezone, including across daylight saving changes; all-day series are date-only. Saving or deleting an occurrence of a series opens a scope prompt with **This event**, **This and following events**, **All events**, and **Cancel**. **This event** detaches a standalone event, **This and following events** splits the series into a new one with its own UID, and **All events** changes the series master; detached events are left untouched, and the prompt says how many are not affected. Deleting any scope can be undone for five seconds. Timed events take the display timezone as their event timezone and store UTC instants; all-day events use an inclusive start date and an exclusive end date. In the sidebar, choose **New calendar** to create a calendar with a name and palette colour. The eye button shows or hides a calendar at once, and its menu renames it, changes its colour, exports it, or deletes it after a confirmation that names the stored-event count. Hidden calendars keep their events, which leave the Day, Week, Month, and Agenda views until shown again; the last calendar cannot be deleted. Choose **Import .ics** in the sidebar to open the import dialog: choose one or more `.ics` files or one `.zip`, pick an existing calendar when importing a single `.ics` file (otherwise every file creates a new calendar), watch the upload and import progress, and read the report of created, skipped, and unsupported events, file errors, and notes. Choose **Export** in the sidebar to open the export dialog, where you can download one calendar as an `.ics` file or all calendars as a `.zip`; each download reports success or failure. The event dialog's **Calendar** field moves an event to another calendar. Choose **Search events** in the top bar to open the search overlay: type to find events by title, location, or description in every calendar, including hidden ones. Results show each match's calendar and date, or a series' next occurrence, with upcoming matches first. Use the arrow keys to choose a result, Enter to open it, and Escape to close the overlay. Choose **Settings** in the sidebar or the top bar to change the display timezone, week start, clock format, and default view; **Save** applies the changes at once, and **Cancel** or Escape discards them. An invalid timezone is reported beside its field, and saved settings persist in the local database across reloads and browsers. Global keyboard shortcuts work from every view: `c` opens a new event, `t` goes to today, `/` opens search, and `1`, `2`, `3`, and `4` switch to Day, Week, Month, and Agenda. Shortcuts are ignored while you type in a field or while a dialog is open; Escape closes the open dialog and returns focus to the control that opened it. Every primary flow, including creating, editing, and deleting events, choosing a series scope, managing calendars, settings, search, and import or export, works from the keyboard. A skip link moves focus to the calendar, the current time is labelled for assistive technology, and the five-second Undo toast can be dismissed with Escape or its **Dismiss** button. Deleting shows the toast; **Undo** restores the event within five seconds. The container publishes only `127.0.0.1:3000`, serves the interface and the API from one process, keeps its SQLite database at `data/roka.sqlite`, and runs as the non-root `node` user. If the container cannot write to `./data`, give the directory to user and group 1000, which is the `node` user in the image:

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

| Variable                  | Default         | Effect                                                                                                                                     |
| ------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `ROKA_DATA_DIR`           | `./data`        | Directory holding `roka.sqlite`; it defaults to the repository's `data` directory. Inside the container it is `/data`.                     |
| `ROKA_HOST`               | `127.0.0.1`     | Address the server binds. The container sets `0.0.0.0` so the published loopback port reaches it; a directly run server stays on loopback. |
| `ROKA_PORT`               | `3000`          | Port the server listens on. `0` lets the operating system choose a free port.                                                              |
| `ROKA_WEB_DIR`            | `apps/web/dist` | Directory holding the built web app. The container sets `/app/web/dist`.                                                                   |
| `ROKA_BACKUP_INTERVAL_MS` | `86400000`      | How often Roka writes a snapshot while running, in milliseconds. Startup snapshots always follow the 24-hour freshness rule.               |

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
pnpm check:bundle
pnpm audit --audit-level high
pnpm test:e2e
```

`pnpm check:bundle` scans the built web app in `apps/web/dist` for URLs that could leave the loopback interface. Run it after `pnpm build`.

The browser tests use Playwright and start the built app on an OS-assigned free loopback port with a fresh temporary data directory. Install Chromium once for them with `pnpm exec playwright install chromium` (add `--with-deps` on Linux when system libraries are missing).

`pnpm start` runs the built server from `apps/server/dist`. Development runs `apps/server/src` with `tsx` watch.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, commands, commit rules, tests, and documentation guidance. Everyone taking part in the project is expected to follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Security

Report security vulnerabilities privately through GitHub as described in [SECURITY.md](SECURITY.md). Please do not open a public issue for a security problem.

The server accepts mutating API requests only for a loopback `Host` (`localhost`, `127.0.0.1`, or `[::1]`, on any port) with a matching `Origin`, and requires `application/json` for mutating request bodies except the multipart `/api/import` upload. Responses carry a self-only Content-Security-Policy and safety headers, with no CORS headers. Request bodies and event content are not logged.

## License

MIT. See [LICENSE](LICENSE).

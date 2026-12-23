---
version: 1
slug: "apps-web-src-screens-calendarscreen-tsx"
primary_target: "apps/web/src/screens/CalendarScreen.tsx"
related_targets: []
---

# Calendar screen

Mode: Operate
Primary target: `apps/web/src/screens/CalendarScreen.tsx`
Chosen sketch: `docs/design/calendar.html`
Craft bar: Notion Calendar
Selection: the user picked the canon card ("The usual") from the look page and named Notion Calendar as the product to sit alongside.

## Job and audience

A privacy-minded person on their laptop, mid-week, wants to see what is coming, add or move a plan, and know that nothing leaves the machine. They already know Google Calendar and must not have to learn a new calendar to use Roka.

## Outcome and proof

The first viewport shows this week across calendars, today, the current time, and one obvious way to add an event. Success is proving the whole daily loop at Notion Calendar's craft level: create a timed event, an all-day event, and a weekly series; edit or delete one occurrence, this and following, or all; hide a calendar; search; import and export; all keyboard-operable and all staying local.

## Selected direction

The category standard, played straight. A clean white week grid, a quiet grey sidebar, ink text, one confident blue accent, system sans with tabular numerals, hairline rules, and soft tinted event blocks with a calendar-coloured left edge. Controls are standard web controls: segmented view tabs, rounded buttons, plain inputs, dialogs. No artistic world, no irony, no smuggled quirk. The chosen sketch is the composition; Notion Calendar is the finish bar.

## Scope and boundaries

In: the main calendar shell, Day / Week / Month / Agenda views, event create/edit/delete dialog, recurring-event scope prompt, calendar add/edit/delete, show/hide, search results, import and export dialogs, settings dialog, delete-undo toast, first-run and empty states.

Out: dark mode, phone or tablet layouts, reminders and notifications, sharing, accounts, multiple users, external sync, per-event colours, per-event timezone picker. The app is a single light theme, English-only, 1024px and wider, with no external runtime requests or telemetry.

## States and ranges

First run seeds one visible Personal calendar and shows a quiet empty week. A typical week holds 10-25 events across four calendars; a month up to about 100. Handle overlapping timed events side by side, the all-day row, multi-day all-day events spanning day cells in Month view, and three chips per Month cell followed by "+N more". Long titles truncate gracefully. Dialogs cover new and edit, the three recurrence scopes, delete confirmation, import report, and inline validation. Search has a no-results state; loading and API errors are visible and recoverable.

## Interaction and layout

A 60px white top bar holds the Roka wordmark, search field, primary blue "New event" button, and settings. A 272px grey sidebar holds the mini month with today in a blue disc, the calendar list with colour dots and visibility controls, and import, export, settings, and about links at the foot. The main area is a 56px toolbar (Today, previous/next, date range, Day / Week / Month / Agenda tabs) above the view. The view and date live in the URL so back, forward, and deep links work.

Clicking or dragging an empty slot in Day or Week opens the event dialog prefilled with that time; drag snaps to 15 minutes. Dragging an event moves it; dragging its edge resizes it. The event dialog is a modal with title, calendar, all-day toggle, start and end, repeat controls, location, description, Save, Delete, and Cancel. Saving or deleting an occurrence of a series offers This event / This and following events / All events. Deleting shows a five-second Undo toast. Search is an overlay across all calendars, including hidden ones. The now line updates every minute. The mini month navigates the main view.

## Constraints and open decisions

WCAG 2.2 AA, full keyboard operation, visible focus, and focus restoration are required; drag actions always have a dialog alternative. Times are formatted through the browser locale with the chosen 12/24-hour clock and display timezone. New timed events take the display timezone as their event timezone; editing a timed event edits its wall-clock time in its event timezone, with that zone shown when it differs from the display timezone. All-day events are date-only; their last day is shown inclusive and stored exclusive. System fonts only, no fetched assets, no runtime network requests. The chosen sketch is the 1440x900 first viewport; it does not excuse skipping any state or responsive behavior below it. No open design decisions remain.

## Direction contract

**THESIS:** The calendar disappears into the task: a familiar three-zone calendar shell at Notion Calendar's level of finish, with no borrowed gimmick and no hidden quirk.

**OWN-WORLD:** White week grid, quiet grey sidebar (#F9FAFB), ink text (#111827), one confident blue (#2563EB). System sans, tabular numerals, hairline rules, soft tinted event blocks with a 3px calendar-coloured left edge. Standard web controls: segmented tabs, rounded buttons, plain inputs, dialogs.

**STORY:** The user sees the week, recognises today and now, reads which calendar owns each block, adds or moves an event without hunting, and leaves knowing their data stayed on their laptop.

**FIRST VIEWPORT:** 1440x900: 60px top bar (Roka, search, blue New event, settings); 272px sidebar (December 2026 mini month with today in a blue disc, calendar list with colour dots, import/export/settings at the foot); 56px toolbar (Today, arrows, date range, segmented Day/Week/Month/Agenda); day headers with today in a 36px blue disc; 36px all-day row; 70px hour rows; a thin blue now line with a time-rail dot; overlapping events side by side.

**FORM:** The usual (the category standard / standing exit), chosen on purpose from the look page; seed:1827decd6a5a2826. The chosen sketch is `docs/design/calendar.html`; the craft bar is Notion Calendar.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

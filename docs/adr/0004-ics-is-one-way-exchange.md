# iCalendar files are one-way exchange, not sync

Roka exchanges data with other calendars only through `.ics` files: import reads one or more `.ics` files or a `.zip` of them, and export writes a calendar's `.ics` or a `.zip` of every calendar. Import skips any UID already present in the target calendar and never updates existing events. There is no CalDAV, no Google API or OAuth, and no two-way synchronization in v1.

## Consequences

- Re-importing the same file is idempotent for already-present events and is reported as skipped duplicates.
- File-based round trips preserve UIDs, recurrence, all-day events, and standard timezones, but not colors or settings; those are outside the iCalendar format.
- Alarms, attendees, and attachments are ignored on import and reported as unsupported.

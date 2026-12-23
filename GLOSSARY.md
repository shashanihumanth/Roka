# Roka

Roka is a local, single-user calendar for the web. This glossary fixes the language for calendars, events, recurrence, time, and file exchange.

## Language

### Calendars and events

**Calendar**:
A named, colored collection of events. It is the unit of visibility, export, and deletion, and every event belongs to exactly one calendar.
_Avoid_: Account, list, category, group

**Event**:
A scheduled entry on a calendar. An event is either a standalone event or a series.
_Avoid_: Appointment, item, meeting

**Standalone event**:
An event that occurs once and has no recurrence rule. A detached event is a standalone event.
_Avoid_: Single event (when one occurrence is meant)

**Calendar color**:
The color shared by every event in a calendar. Events do not have their own colors in v1.
_Avoid_: Event color

**Hidden calendar**:
A calendar whose events are left out of the day, week, month, and agenda views. Hiding does not remove its events from search.
_Avoid_: Disabled calendar, archived calendar

### Recurrence

**Series**:
An event defined by a recurrence rule, producing occurrences until it ends or is split or deleted.
_Avoid_: Repeating event, repeat

**Occurrence**:
A single instance of a series. An occurrence belongs to its series unless it is excluded or detached.
_Avoid_: Instance, copy, repeat

**Occurrence identity**:
The original start of an occurrence: a UTC instant for a timed event or an ISO date for an all-day event. A standalone event's occurrence identity is its own start.

**Recurrence rule**:
The pattern that generates a series' occurrences: daily, weekly, monthly, or yearly, with an interval, optional weekdays for weekly series, and an end condition.
_Avoid_: Repeat pattern, RRULE (outside iCalendar exchange)

**End condition**:
How a series ends: never, on a date, or after a number of occurrences.
_Avoid_: End date (when the whole condition is meant)

**Excluded occurrence**:
An occurrence removed from a series without ending or splitting the series. An excluded occurrence never appears.
_Avoid_: Deleted event (when the series remains), skipped event

**Detached event**:
A standalone event created by editing "this event" on an occurrence. The occurrence is excluded from its series, and later changes to the series do not affect the detached event.
_Avoid_: Exception, override, modified instance

**Split**:
Ending a series before an occurrence and starting a new, independent series at that occurrence, as produced by "this and following events".
_Avoid_: Fork, break, detach series

### Time

**Timed event**:
An event that occupies a span of time in an event timezone and is shown in the display timezone.
_Avoid_: Regular event, normal event

**All-day event**:
An event that covers one or more whole calendar dates and is unaffected by timezones or daylight saving time.
_Avoid_: Full-day event

**Event timezone**:
The IANA timezone a timed event or series is anchored to. A series recurs at the same wall-clock time in this timezone, including across daylight saving changes.
_Avoid_: Local timezone, event zone

**Display timezone**:
The IANA timezone in which timed events and dates are shown. It defaults to the browser timezone and is changed in Settings.
_Avoid_: View timezone, current timezone

### Data portability

**Import**:
A one-time reading of `.ics` files into Roka, adding events to a chosen existing calendar or to calendars created from files. Import never updates events already present in the target calendar.
_Avoid_: Sync, restore, upload

**Export**:
A one-time writing of one calendar's events to an `.ics` file, or all calendars to a `.zip` of `.ics` files. Export does not include settings, colors, or backups, and is not synchronization.
_Avoid_: Backup, sync, download

**UID**:
The stable iCalendar identifier an event or series carries. Roka preserves UIDs across import and export and uses them to skip duplicates within a target calendar.
_Avoid_: Event ID, UUID

**Backup**:
An automatic local snapshot of the database, taken on startup when the newest snapshot is over 24 hours old and every 24 hours while Roka runs. The last seven backups are kept, and a backup includes settings and calendar colors.
_Avoid_: Export, dump

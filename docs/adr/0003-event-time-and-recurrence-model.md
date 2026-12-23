# Event time and recurrence model

A calendar stores standalone events and series; occurrences are generated from a series' recurrence rule rather than stored as rows. Editing one occurrence with "this event" excludes the original occurrence from its series and creates a detached standalone event, while deleting one occurrence only excludes it. "This and following events" splits the series: the original ends before the chosen occurrence and a new independent series starts at it. "All events" changes only the series itself and never overwrites detached events.

Timed events and series are anchored to an IANA event timezone and displayed in the display timezone; a series repeats at the same wall-clock time in its event timezone, including across daylight saving changes. All-day events are date-only and unaffected by timezones. A weekly series starts on the first selected weekday on or after its start date, monthly series skip months without that day of month, and yearly series on February 29 occur only in leap years.

## Consequences

- View and search queries must expand series into occurrences rather than reading them from storage.
- Splitting a series adjusts the original rule's end condition and creates a new series, so occurrence identity and exclusions must travel with the correct side of the split.
- Detached events remain in place when their former series is edited or deleted, which is the behavior the UI must explain.

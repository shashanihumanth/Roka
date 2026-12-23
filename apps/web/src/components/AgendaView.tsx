import { DateTime } from 'luxon';
import type { CalendarSummary, EventOccurrence, Settings } from '@roka/core';
import { Button } from './ui/Button';
import { displayEventTitle } from './WeekView';
import { formatClockTime, formatDayLabel } from '../lib/dates';

const AGENDA_DAYS = 30;

interface AgendaViewProps {
  startDate: DateTime;
  today: DateTime;
  timeFormat: Settings['timeFormat'];
  timeZone: string;
  calendars: CalendarSummary[];
  events: EventOccurrence[] | undefined;
  eventsError: boolean;
  onRetryEvents: () => void;
  onOpenEvent: (occurrence: EventOccurrence, opener: HTMLElement) => void;
}

interface AgendaEntry {
  occurrence: EventOccurrence;
  sortTime: number;
  timeLabel: string;
}

interface AgendaGroup {
  dateKey: string;
  day: DateTime;
  entries: AgendaEntry[];
}

function buildGroups(
  events: EventOccurrence[],
  startDate: DateTime,
  timeZone: string,
  timeFormat: Settings['timeFormat'],
): AgendaGroup[] {
  const rangeFrom = startDate.toISODate();
  const rangeTo = startDate.plus({ days: AGENDA_DAYS }).toISODate();
  if (rangeFrom === null || rangeTo === null) {
    return [];
  }

  const grouped = new Map<string, AgendaEntry[]>();
  for (const occurrence of events) {
    let dateKey: string | null;
    let sortTime: number;
    let timeLabel: string;

    if (occurrence.kind === 'all_day') {
      dateKey = occurrence.startDate;
      const day = DateTime.fromISO(occurrence.startDate, { zone: timeZone });
      sortTime = day.isValid ? day.startOf('day').toMillis() : 0;
      timeLabel = 'all day';
    } else {
      const start = DateTime.fromISO(occurrence.startUtc, { zone: 'utc' }).setZone(timeZone);
      const end = DateTime.fromISO(occurrence.endUtc, { zone: 'utc' }).setZone(timeZone);
      if (!start.isValid || !end.isValid) {
        continue;
      }
      dateKey = start.toISODate();
      sortTime = start.toMillis();
      timeLabel = `${formatClockTime(start, timeFormat)} – ${formatClockTime(end, timeFormat)}`;
    }

    if (dateKey === null || dateKey < rangeFrom || dateKey >= rangeTo) {
      continue;
    }
    const entries = grouped.get(dateKey) ?? [];
    entries.push({ occurrence, sortTime, timeLabel });
    grouped.set(dateKey, entries);
  }

  const groups: AgendaGroup[] = [];
  for (const [dateKey, entries] of grouped) {
    const day = DateTime.fromISO(dateKey, { zone: timeZone }).startOf('day');
    if (!day.isValid) {
      continue;
    }
    entries.sort((left, right) => {
      const leftOrder = left.occurrence.kind === 'all_day' ? 0 : 1;
      const rightOrder = right.occurrence.kind === 'all_day' ? 0 : 1;
      return (
        leftOrder - rightOrder ||
        left.sortTime - right.sortTime ||
        left.occurrence.eventId.localeCompare(right.occurrence.eventId)
      );
    });
    groups.push({ dateKey, day, entries });
  }
  groups.sort((left, right) => left.dateKey.localeCompare(right.dateKey));
  return groups;
}

export function AgendaView({
  startDate,
  today,
  timeFormat,
  timeZone,
  calendars,
  events,
  eventsError,
  onRetryEvents,
  onOpenEvent,
}: AgendaViewProps) {
  const calendarById = new Map(calendars.map((calendar) => [calendar.id, calendar]));
  const groups = buildGroups(events ?? [], startDate, timeZone, timeFormat);
  const showEmpty = events !== undefined && !eventsError && groups.length === 0;

  return (
    <section className="agenda-view" aria-label="Agenda view">
      <div className="agenda-scroll" role="region" aria-label="Agenda events" tabIndex={0}>
        <div className="agenda-list">
          {groups.map((group) => (
            <section
              key={group.dateKey}
              className={['agenda-day', group.day.hasSame(today, 'day') ? 'agenda-day--today' : '']
                .filter(Boolean)
                .join(' ')}
              aria-labelledby={`agenda-day-${group.dateKey}`}
            >
              <h3
                id={`agenda-day-${group.dateKey}`}
                className="agenda-day__heading"
                aria-current={group.day.hasSame(today, 'day') ? 'date' : undefined}
              >
                {formatDayLabel(group.day)}
              </h3>
              <ul className="agenda-day__events">
                {group.entries.map((entry) => {
                  const calendar = calendarById.get(entry.occurrence.calendarId);
                  const title = displayEventTitle(entry.occurrence.title);
                  return (
                    <li key={`${entry.occurrence.eventId}-${entry.occurrence.occurrenceStart}`}>
                      <button
                        type="button"
                        className="agenda-event"
                        onClick={(event) => onOpenEvent(entry.occurrence, event.currentTarget)}
                      >
                        <span className="agenda-event__title">{title}</span>
                        <span
                          className="calendar-dot"
                          data-color={calendar?.color ?? 'blue'}
                          aria-hidden="true"
                        />
                        <span className="agenda-event__time">{entry.timeLabel}</span>
                        {calendar === undefined ? null : (
                          <span className="sr-only">{`, ${calendar.name}`}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>

      {eventsError ? (
        <div className="agenda-empty agenda-empty--error" role="alert">
          <div className="week-empty__card">
            <p className="week-empty__title">Events could not be loaded</p>
            <p className="week-empty__body">
              Roka could not reach its local server. Try again to reload the agenda.
            </p>
            <Button variant="secondary" className="week-empty__retry" onClick={onRetryEvents}>
              Try again
            </Button>
          </div>
        </div>
      ) : null}

      {showEmpty ? (
        <div className="agenda-empty" role="status">
          <div className="week-empty__card">
            <p className="week-empty__title">Nothing coming up</p>
            <p className="week-empty__body">
              The next 30 days are clear. Choose New event to add your first plan.
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}

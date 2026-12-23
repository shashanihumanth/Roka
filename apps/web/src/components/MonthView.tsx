import { DateTime } from 'luxon';
import type {
  AllDayEventOccurrence,
  CalendarSummary,
  EventOccurrence,
  Settings,
  TimedEventOccurrence,
} from '@roka/core';
import { Button } from './ui/Button';
import { displayEventTitle } from './WeekView';
import { formatClockTime, formatDayLabel, formatWeekdayShort } from '../lib/dates';

const MAX_CHIPS_PER_DAY = 3;

interface MonthViewProps {
  month: DateTime;
  days: DateTime[];
  today: DateTime;
  timeFormat: Settings['timeFormat'];
  timeZone: string;
  calendars: CalendarSummary[];
  events: EventOccurrence[] | undefined;
  eventsError: boolean;
  onRetryEvents: () => void;
  onOpenEvent: (occurrence: EventOccurrence, opener: HTMLElement) => void;
  onOpenDay: (day: DateTime) => void;
}

interface MonthBar {
  occurrence: AllDayEventOccurrence;
  startCol: number;
  endCol: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

interface MonthChip {
  occurrence: TimedEventOccurrence;
  lane: number;
}

interface WeekLayout {
  bars: MonthBar[];
  timedByDay: MonthChip[][];
  hiddenByDay: number[];
}

function layoutWeek(week: DateTime[], events: EventOccurrence[], timeZone: string): WeekLayout {
  const dayEnds = week.map((day) => day.plus({ days: 1 }).startOf('day'));
  const dayStartMs = week.map((day) => day.startOf('day').toMillis());
  const dayEndMs = dayEnds.map((day) => day.toMillis());
  const hiddenByDay = week.map(() => 0);

  const first = week[0];
  const last = week[week.length - 1];
  const weekStart = first?.toISODate() ?? '';
  const weekEnd = last?.plus({ days: 1 }).toISODate() ?? '';
  const base = DateTime.fromISO(weekStart, { zone: 'utc' }).startOf('day');
  const daysBetween = (date: string) =>
    Math.round(DateTime.fromISO(date, { zone: 'utc' }).startOf('day').diff(base, 'days').days);

  const candidates: MonthBar[] = [];
  for (const event of events) {
    if (event.kind !== 'all_day') {
      continue;
    }
    if (event.endDate <= weekStart || event.startDate >= weekEnd) {
      continue;
    }
    const startCol = Math.max(0, daysBetween(event.startDate));
    const endCol = Math.min(week.length, daysBetween(event.endDate));
    if (endCol <= startCol) {
      continue;
    }
    candidates.push({
      occurrence: event,
      startCol,
      endCol,
      lane: 0,
      continuesBefore: event.startDate < weekStart,
      continuesAfter: event.endDate > weekEnd,
    });
  }
  candidates.sort(
    (left, right) =>
      left.startCol - right.startCol ||
      right.endCol - left.endCol ||
      left.occurrence.eventId.localeCompare(right.occurrence.eventId),
  );

  const laneEnds = Array.from({ length: MAX_CHIPS_PER_DAY }, () => -1);
  const bars: MonthBar[] = [];
  for (const bar of candidates) {
    let lane = -1;
    for (let index = 0; index < MAX_CHIPS_PER_DAY; index += 1) {
      if ((laneEnds[index] ?? -1) <= bar.startCol) {
        lane = index;
        break;
      }
    }
    if (lane === -1) {
      for (let col = bar.startCol; col < bar.endCol; col += 1) {
        hiddenByDay[col] = (hiddenByDay[col] ?? 0) + 1;
      }
      continue;
    }
    laneEnds[lane] = bar.endCol;
    bars.push({ ...bar, lane });
  }

  const occupied = week.map(() => new Set<number>());
  for (const bar of bars) {
    for (let col = bar.startCol; col < bar.endCol; col += 1) {
      occupied[col]?.add(bar.lane);
    }
  }

  const timedByDay: MonthChip[][] = week.map(() => []);
  for (let col = 0; col < week.length; col += 1) {
    const startMs = dayStartMs[col] ?? 0;
    const endMs = dayEndMs[col] ?? 0;
    const dayEvents: { occurrence: TimedEventOccurrence; startMs: number; endMs: number }[] = [];
    for (const event of events) {
      if (event.kind !== 'timed') {
        continue;
      }
      const start = DateTime.fromISO(event.startUtc, { zone: 'utc' }).setZone(timeZone);
      const end = DateTime.fromISO(event.endUtc, { zone: 'utc' }).setZone(timeZone);
      if (!start.isValid || !end.isValid) {
        continue;
      }
      const eventStartMs = start.toMillis();
      const eventEndMs = end.toMillis();
      if (eventEndMs <= startMs || eventStartMs >= endMs) {
        continue;
      }
      dayEvents.push({ occurrence: event, startMs: eventStartMs, endMs: eventEndMs });
    }
    dayEvents.sort(
      (left, right) =>
        Math.max(left.startMs, startMs) - Math.max(right.startMs, startMs) ||
        Math.min(right.endMs, endMs) - Math.min(left.endMs, endMs) ||
        left.occurrence.eventId.localeCompare(right.occurrence.eventId),
    );

    const used = new Set(occupied[col] ?? []);
    for (const entry of dayEvents) {
      const clippedStart = Math.max(entry.startMs, startMs);
      const clippedEnd = Math.min(entry.endMs, endMs);
      if (clippedEnd <= clippedStart) {
        continue;
      }
      let lane = -1;
      for (let index = 0; index < MAX_CHIPS_PER_DAY; index += 1) {
        if (!used.has(index)) {
          lane = index;
          break;
        }
      }
      if (lane === -1) {
        hiddenByDay[col] = (hiddenByDay[col] ?? 0) + 1;
        continue;
      }
      used.add(lane);
      timedByDay[col]?.push({ occurrence: entry.occurrence, lane });
    }
  }

  return { bars, timedByDay, hiddenByDay };
}

function formatTimedRange(
  occurrence: TimedEventOccurrence,
  timeZone: string,
  timeFormat: Settings['timeFormat'],
): string {
  const start = DateTime.fromISO(occurrence.startUtc, { zone: 'utc' }).setZone(timeZone);
  const end = DateTime.fromISO(occurrence.endUtc, { zone: 'utc' }).setZone(timeZone);
  return `${formatClockTime(start, timeFormat)} – ${formatClockTime(end, timeFormat)}`;
}

export function MonthView({
  month,
  days,
  today,
  timeFormat,
  timeZone,
  calendars,
  events,
  eventsError,
  onRetryEvents,
  onOpenEvent,
  onOpenDay,
}: MonthViewProps) {
  const calendarById = new Map(calendars.map((calendar) => [calendar.id, calendar]));
  const visibleEvents = events ?? [];
  const weeks = Array.from({ length: 6 }, (_, index) => days.slice(index * 7, index * 7 + 7));
  const layouts = weeks.map((week) => layoutWeek(week, visibleEvents, timeZone));
  const weekdayLabels = days.slice(0, 7).map(formatWeekdayShort);
  const showEmpty = events !== undefined && !eventsError && events.length === 0;

  const calendarColor = (occurrence: EventOccurrence): string =>
    calendarById.get(occurrence.calendarId)?.color ?? 'blue';

  return (
    <section className="month-view" aria-label="Month view" tabIndex={0}>
      <div className="month-weekdays">
        {weekdayLabels.map((label, index) => (
          <span key={`${label}-${index}`} className="month-weekday">
            {label}
          </span>
        ))}
      </div>
      <div className="month-weeks">
        {weeks.map((week, weekIndex) => {
          const layout = layouts[weekIndex] ?? { bars: [], timedByDay: [], hiddenByDay: [] };
          return (
            <div className="month-week" key={week[0]?.toISODate() ?? weekIndex}>
              {week.map((day, col) => {
                const isoDate = day.toISODate() ?? undefined;
                const isToday = day.hasSame(today, 'day');
                const isOutside = !day.hasSame(month, 'month');
                const chips = layout.timedByDay[col] ?? [];
                const hidden = layout.hiddenByDay[col] ?? 0;
                const dayLabel = formatDayLabel(day);
                return (
                  <div
                    key={isoDate ?? day.toMillis()}
                    className={[
                      'month-cell',
                      isToday ? 'month-cell--today' : '',
                      isOutside ? 'month-cell--outside' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    data-date={isoDate}
                    onClick={() => onOpenDay(day)}
                  >
                    <div className="month-cell__header">
                      <button
                        type="button"
                        className="month-cell__day"
                        aria-label={`Open ${dayLabel} in Day view`}
                        aria-current={isToday ? 'date' : undefined}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenDay(day);
                        }}
                      >
                        {day.day}
                      </button>
                    </div>
                    <div className="month-cell__items">
                      {chips.map((chip) => {
                        const calendar = calendarById.get(chip.occurrence.calendarId);
                        return (
                          <button
                            key={`${chip.occurrence.eventId}-${chip.lane}`}
                            type="button"
                            className="month-chip"
                            data-calendar-color={calendarColor(chip.occurrence)}
                            style={{ gridRow: chip.lane + 1 }}
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenEvent(chip.occurrence, event.currentTarget);
                            }}
                          >
                            <span className="month-chip__title">
                              {displayEventTitle(chip.occurrence.title)}
                            </span>
                            <span className="sr-only">
                              {`, ${formatTimedRange(chip.occurrence, timeZone, timeFormat)}`}
                              {calendar === undefined ? '' : `, ${calendar.name}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {hidden > 0 ? (
                      <button
                        type="button"
                        className="month-cell__more"
                        aria-label={`+${hidden} more ${hidden === 1 ? 'event' : 'events'} on ${dayLabel}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenDay(day);
                        }}
                      >
                        +{hidden} more
                      </button>
                    ) : null}
                  </div>
                );
              })}
              <div className="month-week__bars">
                {layout.bars.map((bar) => {
                  const calendar = calendarById.get(bar.occurrence.calendarId);
                  return (
                    <button
                      key={`${bar.occurrence.eventId}-${bar.startCol}`}
                      type="button"
                      className={[
                        'month-chip',
                        'month-chip--allday',
                        bar.continuesBefore ? 'month-chip--continues-before' : '',
                        bar.continuesAfter ? 'month-chip--continues-after' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      data-calendar-color={calendarColor(bar.occurrence)}
                      style={{
                        gridColumn: `${bar.startCol + 1} / ${bar.endCol + 1}`,
                        gridRow: bar.lane + 1,
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenEvent(bar.occurrence, event.currentTarget);
                      }}
                    >
                      <span className="month-chip__title">
                        {displayEventTitle(bar.occurrence.title)}
                      </span>
                      <span className="sr-only">
                        {', all day'}
                        {calendar === undefined ? '' : `, ${calendar.name}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {eventsError ? (
        <div className="month-empty month-empty--error" role="alert">
          <div className="week-empty__card">
            <p className="week-empty__title">Events could not be loaded</p>
            <p className="week-empty__body">
              Roka could not reach its local server. Try again to reload this month.
            </p>
            <Button variant="secondary" className="week-empty__retry" onClick={onRetryEvents}>
              Try again
            </Button>
          </div>
        </div>
      ) : null}

      {showEmpty ? (
        <div className="month-empty" role="status">
          <div className="week-empty__card">
            <p className="week-empty__title">No events this month</p>
            <p className="week-empty__body">
              This month is clear. Choose New event to add your first plan.
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}

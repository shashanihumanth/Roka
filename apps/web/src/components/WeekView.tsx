import { useEffect, useRef, type CSSProperties, type MouseEvent } from 'react';
import { DateTime } from 'luxon';
import type {
  AllDayEventOccurrence,
  CalendarSummary,
  EventOccurrence,
  Settings,
  TimedEventOccurrence,
} from '@roka/core';
import { Button } from './ui/Button';
import { formatClockTime, formatHourLabel, formatWeekdayShort, hourHeight } from '../lib/dates';
import type { RoutedView } from './Toolbar';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const SCROLL_START_HOUR = 8;
const SCROLL_LABEL_CLEARANCE = 12;
const EVENT_GUTTER = 4;
const ALL_DAY_LANE_HEIGHT = 26;
const ALL_DAY_MIN_HEIGHT = 36;
const MIN_TIMED_HEIGHT = 20;

interface WeekViewProps {
  view: RoutedView;
  days: DateTime[];
  today: DateTime;
  now: DateTime;
  timeFormat: Settings['timeFormat'];
  timeZone: string;
  calendars: CalendarSummary[];
  events: EventOccurrence[] | undefined;
  eventsError: boolean;
  onRetryEvents: () => void;
  onCreateAt: (day: DateTime, minutes: number, opener: HTMLElement) => void;
  onOpenEvent: (occurrence: EventOccurrence, opener: HTMLElement) => void;
}

interface TimedSegment {
  occurrence: TimedEventOccurrence;
  startMinutes: number;
  endMinutes: number;
  column: number;
  columns: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

interface AllDaySegment {
  occurrence: AllDayEventOccurrence;
  startCol: number;
  endCol: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/** What a card shows for an event whose title is empty. */
export function displayEventTitle(title: string): string {
  return title.trim().length === 0 ? '(No title)' : title;
}

function minutesOfDay(date: DateTime): number {
  return date.hour * 60 + date.minute + date.second / 60 + date.millisecond / 60_000;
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

function layoutTimedEvents(
  day: DateTime,
  events: EventOccurrence[],
  timeZone: string,
): TimedSegment[] {
  const dayStart = day.startOf('day');
  const dayEnd = day.plus({ days: 1 }).startOf('day');
  const dayStartMs = dayStart.toMillis();
  const dayEndMs = dayEnd.toMillis();
  const segments: TimedSegment[] = [];

  for (const event of events) {
    if (event.kind !== 'timed') {
      continue;
    }
    const start = DateTime.fromISO(event.startUtc, { zone: 'utc' }).setZone(timeZone);
    const end = DateTime.fromISO(event.endUtc, { zone: 'utc' }).setZone(timeZone);
    if (!start.isValid || !end.isValid) {
      continue;
    }
    const startMs = start.toMillis();
    const endMs = end.toMillis();
    if (endMs <= dayStartMs || startMs >= dayEndMs) {
      continue;
    }
    const clippedStartMs = Math.max(startMs, dayStartMs);
    const clippedEndMs = Math.min(endMs, dayEndMs);
    if (clippedEndMs <= clippedStartMs) {
      continue;
    }
    const startMinutes =
      clippedStartMs <= dayStartMs
        ? 0
        : minutesOfDay(DateTime.fromMillis(clippedStartMs, { zone: timeZone }));
    const endMinutes =
      clippedEndMs >= dayEndMs
        ? 24 * 60
        : minutesOfDay(DateTime.fromMillis(clippedEndMs, { zone: timeZone }));
    if (endMinutes <= startMinutes) {
      continue;
    }
    segments.push({
      occurrence: event,
      startMinutes,
      endMinutes,
      column: 0,
      columns: 1,
      continuesBefore: startMs < dayStartMs,
      continuesAfter: endMs > dayEndMs,
    });
  }

  segments.sort(
    (left, right) =>
      left.startMinutes - right.startMinutes ||
      right.endMinutes - left.endMinutes ||
      left.occurrence.eventId.localeCompare(right.occurrence.eventId),
  );

  const laidOut: TimedSegment[] = [];
  let cluster: TimedSegment[] = [];
  let clusterEnd = -1;

  const finalizeCluster = () => {
    if (cluster.length === 0) {
      return;
    }
    const columns: TimedSegment[][] = [];
    for (const segment of cluster) {
      let placedColumn = -1;
      for (const [index, column] of columns.entries()) {
        const last = column[column.length - 1];
        if (last !== undefined && last.endMinutes <= segment.startMinutes) {
          column.push(segment);
          placedColumn = index;
          break;
        }
      }
      if (placedColumn === -1) {
        placedColumn = columns.length;
        columns.push([segment]);
      }
      segment.column = placedColumn;
    }
    for (const segment of cluster) {
      segment.columns = columns.length;
    }
    laidOut.push(...cluster);
    cluster = [];
    clusterEnd = -1;
  };

  for (const segment of segments) {
    if (cluster.length > 0 && segment.startMinutes >= clusterEnd) {
      finalizeCluster();
    }
    cluster.push(segment);
    clusterEnd = Math.max(clusterEnd, segment.endMinutes);
  }
  finalizeCluster();
  return laidOut;
}

function layoutAllDayEvents(
  days: DateTime[],
  events: EventOccurrence[],
): { bars: AllDaySegment[]; lanes: number } {
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) {
    return { bars: [], lanes: 0 };
  }
  const weekStart = first.toISODate();
  const weekEnd = last.plus({ days: 1 }).toISODate();
  if (weekStart === null || weekEnd === null) {
    return { bars: [], lanes: 0 };
  }
  const base = DateTime.fromISO(weekStart, { zone: 'utc' }).startOf('day');
  const daysBetween = (date: string) =>
    Math.round(DateTime.fromISO(date, { zone: 'utc' }).startOf('day').diff(base, 'days').days);

  const bars: AllDaySegment[] = [];
  for (const event of events) {
    if (event.kind !== 'all_day') {
      continue;
    }
    if (event.endDate <= weekStart || event.startDate >= weekEnd) {
      continue;
    }
    const startCol = Math.max(0, daysBetween(event.startDate));
    const endCol = Math.min(days.length, daysBetween(event.endDate));
    if (endCol <= startCol) {
      continue;
    }
    bars.push({
      occurrence: event,
      startCol,
      endCol,
      lane: 0,
      continuesBefore: event.startDate < weekStart,
      continuesAfter: event.endDate > weekEnd,
    });
  }

  bars.sort(
    (left, right) =>
      left.startCol - right.startCol ||
      right.endCol - left.endCol ||
      left.occurrence.eventId.localeCompare(right.occurrence.eventId),
  );

  const laneEnds: number[] = [];
  for (const bar of bars) {
    let lane = laneEnds.findIndex((end) => end <= bar.startCol);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(bar.endCol);
    } else {
      laneEnds[lane] = bar.endCol;
    }
    bar.lane = lane;
  }
  return { bars, lanes: laneEnds.length };
}

export function WeekView({
  view,
  days,
  today,
  now,
  timeFormat,
  timeZone,
  calendars,
  events,
  eventsError,
  onRetryEvents,
  onCreateAt,
  onOpenEvent,
}: WeekViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const height = hourHeight();
  const calendarById = new Map(calendars.map((calendar) => [calendar.id, calendar]));

  useEffect(() => {
    if (scrollRef.current !== null) {
      scrollRef.current.scrollTop = SCROLL_START_HOUR * height - SCROLL_LABEL_CLEARANCE;
    }
  }, [height]);

  const todayIndex = days.findIndex((day) => day.hasSame(today, 'day'));
  const minutesIntoDay = now.hour * 60 + now.minute;
  const nowTop = (minutesIntoDay / 60) * height;

  const visibleEvents = events ?? [];
  const timedByDay = days.map((day) => layoutTimedEvents(day, visibleEvents, timeZone));
  const allDay = layoutAllDayEvents(days, visibleEvents);
  const allDayHeight =
    allDay.lanes === 0
      ? ALL_DAY_MIN_HEIGHT
      : Math.max(ALL_DAY_MIN_HEIGHT, allDay.lanes * ALL_DAY_LANE_HEIGHT + 10);
  const isDay = view === 'day';
  const viewStyle = {
    '--week-allday-height': `${allDayHeight}px`,
    '--view-columns': days.length,
  } as CSSProperties;
  const showEmpty = events !== undefined && !eventsError && events.length === 0;

  const handleColumnClick = (day: DateTime) => (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.height === 0) {
      return;
    }
    const rawMinutes = ((event.clientY - rect.top) / rect.height) * 24 * 60;
    const minutes = Math.max(0, Math.min(24 * 60 - 15, Math.floor(rawMinutes / 15) * 15));
    event.currentTarget.focus({ preventScroll: true });
    onCreateAt(day, minutes, event.currentTarget);
  };

  const eventColor = (occurrence: EventOccurrence): string =>
    calendarById.get(occurrence.calendarId)?.color ?? 'blue';

  return (
    <section
      className={['week-view', isDay ? 'week-view--day' : ''].filter(Boolean).join(' ')}
      aria-label={isDay ? 'Day view' : 'Week view'}
      style={viewStyle}
    >
      <div
        ref={scrollRef}
        className="week-scroll"
        role="region"
        aria-label={isDay ? 'Day time grid' : 'Week time grid'}
        tabIndex={0}
      >
        <div className="week-content">
          <div className="week-days">
            <div className="week-days__corner" />
            {days.map((day) => {
              const isToday = day.hasSame(today, 'day');
              return (
                <div
                  key={day.toISODate() ?? day.toMillis()}
                  className={['week-day', isToday ? 'week-day--today' : '']
                    .filter(Boolean)
                    .join(' ')}
                >
                  <span className="week-day__name">{formatWeekdayShort(day)}</span>
                  <span className="week-day__number" aria-current={isToday ? 'date' : undefined}>
                    {day.day}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="week-allday">
            <div className="week-allday__label">All day</div>
            {days.map((day) => (
              <div key={day.toISODate() ?? day.toMillis()} className="week-allday__cell" />
            ))}
            {allDay.bars.length > 0 && (
              <div className="week-allday__bars">
                {allDay.bars.map((bar) => {
                  const calendar = calendarById.get(bar.occurrence.calendarId);
                  return (
                    <button
                      key={`${bar.occurrence.eventId}-${bar.startCol}`}
                      type="button"
                      className={[
                        'event-block',
                        'event-block--allday',
                        bar.continuesBefore ? 'event-block--continues-before' : '',
                        bar.continuesAfter ? 'event-block--continues-after' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      data-calendar-color={eventColor(bar.occurrence)}
                      style={{
                        gridColumn: `${bar.startCol + 1} / ${bar.endCol + 1}`,
                        gridRow: bar.lane + 1,
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenEvent(bar.occurrence, event.currentTarget);
                      }}
                    >
                      <span className="event-block__title">
                        {displayEventTitle(bar.occurrence.title)}
                      </span>
                      <span className="sr-only">
                        all day{calendar === undefined ? '' : `, ${calendar.name}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="week-grid">
            <div className="week-times" aria-hidden="true">
              {HOURS.map((hour) => (
                <span
                  key={hour}
                  className={['week-times__label', hour === 0 ? 'week-times__label--first' : '']
                    .filter(Boolean)
                    .join(' ')}
                  style={{ top: hour === 0 ? 2 : hour * height }}
                >
                  {formatHourLabel(hour, timeFormat)}
                </span>
              ))}
            </div>
            <div className="week-columns">
              {days.map((day, dayIndex) => (
                <div
                  key={day.toISODate() ?? day.toMillis()}
                  className={['week-column', day.hasSame(today, 'day') ? 'week-column--today' : '']
                    .filter(Boolean)
                    .join(' ')}
                  tabIndex={-1}
                  onClick={handleColumnClick(day)}
                >
                  {(timedByDay[dayIndex] ?? []).map((segment) => {
                    const duration = segment.endMinutes - segment.startMinutes;
                    const calendar = calendarById.get(segment.occurrence.calendarId);
                    const left =
                      segment.columns > 1
                        ? `calc(${EVENT_GUTTER}px + (100% - ${EVENT_GUTTER * 2}px) * ${segment.column} / ${segment.columns})`
                        : `${EVENT_GUTTER}px`;
                    const width =
                      segment.columns > 1
                        ? `calc((100% - ${EVENT_GUTTER * 2}px) / ${segment.columns} - 2px)`
                        : `calc(100% - ${EVENT_GUTTER * 2}px)`;
                    return (
                      <button
                        key={`${segment.occurrence.eventId}-${segment.startMinutes}`}
                        type="button"
                        className={[
                          'event-block',
                          duration <= 30 ? 'event-block--short' : '',
                          segment.continuesBefore ? 'event-block--continues-before' : '',
                          segment.continuesAfter ? 'event-block--continues-after' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        data-calendar-color={eventColor(segment.occurrence)}
                        style={{
                          top: `${(segment.startMinutes / 60) * height}px`,
                          height: `${Math.max((duration / 60) * height, MIN_TIMED_HEIGHT)}px`,
                          left,
                          width,
                        }}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenEvent(segment.occurrence, event.currentTarget);
                        }}
                      >
                        <span className="event-block__title">
                          {displayEventTitle(segment.occurrence.title)}
                        </span>
                        <span className="event-block__time">
                          {formatTimedRange(segment.occurrence, timeZone, timeFormat)}
                        </span>
                        {calendar === undefined ? null : (
                          <span className="sr-only">{calendar.name}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
              {todayIndex >= 0 && (
                <div className="now-line" style={{ top: nowTop }} aria-hidden="true">
                  <span className="now-line__dot" />
                  <span className="now-line__label">{formatClockTime(now, timeFormat)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {eventsError ? (
        <div className="week-empty week-empty--error" role="alert">
          <div className="week-empty__card">
            <p className="week-empty__title">Events could not be loaded</p>
            <p className="week-empty__body">
              Roka could not reach its local server. Try again to reload this{' '}
              {isDay ? 'day' : 'week'}.
            </p>
            <Button variant="secondary" className="week-empty__retry" onClick={onRetryEvents}>
              Try again
            </Button>
          </div>
        </div>
      ) : null}

      {showEmpty ? (
        <div className="week-empty" role="status">
          <div className="week-empty__card">
            <p className="week-empty__title">
              {isDay ? 'No events on this day' : 'No events this week'}
            </p>
            <p className="week-empty__body">
              {isDay
                ? 'This day is clear. Choose New event to add your first plan.'
                : 'Your week is clear. Choose New event to add your first plan.'}
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}

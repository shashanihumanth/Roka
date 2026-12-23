import { useEffect, useRef } from 'react';
import type { DateTime } from 'luxon';
import type { Settings } from '@roka/core';
import { formatClockTime, formatHourLabel, formatWeekdayShort, hourHeight } from '../lib/dates';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const SCROLL_START_HOUR = 8;
const SCROLL_LABEL_CLEARANCE = 12;

interface WeekViewProps {
  days: DateTime[];
  today: DateTime;
  now: DateTime;
  timeFormat: Settings['timeFormat'];
}

export function WeekView({ days, today, now, timeFormat }: WeekViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const height = hourHeight();

  useEffect(() => {
    if (scrollRef.current !== null) {
      scrollRef.current.scrollTop = SCROLL_START_HOUR * height - SCROLL_LABEL_CLEARANCE;
    }
  }, [height]);

  const todayIndex = days.findIndex((day) => day.hasSame(today, 'day'));
  const minutesIntoDay = now.hour * 60 + now.minute;
  const nowTop = (minutesIntoDay / 60) * height;

  return (
    <section className="week-view" aria-label="Week view">
      <div
        ref={scrollRef}
        className="week-scroll"
        role="region"
        aria-label="Week time grid"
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
              {days.map((day) => (
                <div
                  key={day.toISODate() ?? day.toMillis()}
                  className={['week-column', day.hasSame(today, 'day') ? 'week-column--today' : '']
                    .filter(Boolean)
                    .join(' ')}
                />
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

      <div className="week-empty" role="status">
        <div className="week-empty__card">
          <p className="week-empty__title">No events this week</p>
          <p className="week-empty__body">
            Your week is clear. Choose New event to add your first plan.
          </p>
        </div>
      </div>
    </section>
  );
}

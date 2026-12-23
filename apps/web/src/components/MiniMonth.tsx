import { useEffect, useState } from 'react';
import { DateTime } from 'luxon';
import type { WeekStart } from '@roka/core';
import { formatDayLabel, formatMonthTitle, formatWeekdayNarrow, monthGridFor } from '../lib/dates';
import { ChevronLeftIcon, ChevronRightIcon } from './Icon';
import { IconButton } from './ui/Button';

interface MiniMonthProps {
  selectedDate: DateTime;
  today: DateTime;
  weekStart: WeekStart;
  onSelectDate: (day: DateTime) => void;
}

export function MiniMonth({ selectedDate, today, weekStart, onSelectDate }: MiniMonthProps) {
  const [viewMonth, setViewMonth] = useState(() => selectedDate.startOf('month'));

  useEffect(() => {
    setViewMonth(selectedDate.startOf('month'));
  }, [selectedDate.year, selectedDate.month]);

  const days = monthGridFor(viewMonth, weekStart);
  const weekdayLabels = days.slice(0, 7).map(formatWeekdayNarrow);

  return (
    <section className="mini-month" aria-labelledby="mini-month-heading">
      <div className="mini-month__header">
        <h2 id="mini-month-heading" className="mini-month__title">
          {formatMonthTitle(viewMonth)}
        </h2>
        <div className="mini-month__nav">
          <IconButton
            label="Previous month"
            compact
            onClick={() => setViewMonth((month) => month.minus({ months: 1 }))}
          >
            <ChevronLeftIcon width={15} height={15} />
          </IconButton>
          <IconButton
            label="Next month"
            compact
            onClick={() => setViewMonth((month) => month.plus({ months: 1 }))}
          >
            <ChevronRightIcon width={15} height={15} />
          </IconButton>
        </div>
      </div>
      <div className="mini-month__grid">
        {weekdayLabels.map((label, index) => (
          <span key={`${label}-${index}`} className="mini-month__dow" aria-hidden="true">
            {label}
          </span>
        ))}
        {days.map((day) => {
          const isToday = day.hasSame(today, 'day');
          const isOutside = !day.hasSame(viewMonth, 'month');
          return (
            <button
              key={day.toISODate() ?? day.toMillis()}
              type="button"
              className={[
                'mini-month__day',
                isOutside ? 'mini-month__day--outside' : '',
                isToday ? 'mini-month__day--today' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-label={formatDayLabel(day)}
              aria-current={isToday ? 'date' : undefined}
              onClick={() => onSelectDate(day)}
            >
              {day.day}
            </button>
          );
        })}
      </div>
    </section>
  );
}

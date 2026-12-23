import type { CalendarSummary } from '@roka/core';
import { EyeIcon, EyeOffIcon, PlusIcon } from './Icon';
import { IconButton } from './ui/Button';

interface CalendarListProps {
  calendars: CalendarSummary[];
}

export function CalendarList({ calendars }: CalendarListProps) {
  return (
    <section className="calendar-list" aria-labelledby="calendar-list-heading">
      <div className="calendar-list__header">
        <h2 id="calendar-list-heading" className="eyebrow">
          Calendars
        </h2>
        <IconButton label="New calendar" compact>
          <PlusIcon width={12} height={12} />
        </IconButton>
      </div>
      <ul className="calendar-list__items">
        {calendars.map((calendar) => (
          <li
            key={calendar.id}
            className={['calendar-row', calendar.visible ? '' : 'calendar-row--hidden']
              .filter(Boolean)
              .join(' ')}
          >
            <span className="calendar-dot" data-color={calendar.color} aria-hidden="true" />
            <span className="calendar-row__name">{calendar.name}</span>
            <span className="calendar-row__visibility">
              {calendar.visible ? (
                <EyeIcon width={14} height={14} />
              ) : (
                <EyeOffIcon width={14} height={14} />
              )}
              <span className="sr-only">{calendar.visible ? 'Visible' : 'Hidden'}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

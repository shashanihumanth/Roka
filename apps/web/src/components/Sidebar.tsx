import type { DateTime } from 'luxon';
import type { CalendarSummary, WeekStart } from '@roka/core';
import { formatGmtOffset } from '../lib/dates';
import { CalendarList } from './CalendarList';
import { MiniMonth } from './MiniMonth';

interface SidebarProps {
  calendars: CalendarSummary[];
  selectedDate: DateTime;
  today: DateTime;
  now: DateTime;
  displayTimezone: string;
  weekStart: WeekStart;
  onSelectDate: (day: DateTime) => void;
  onAnnounce: (message: string) => void;
  onOpenSettings: (opener: HTMLElement) => void;
}

export function Sidebar({
  calendars,
  selectedDate,
  today,
  now,
  displayTimezone,
  weekStart,
  onSelectDate,
  onAnnounce,
  onOpenSettings,
}: SidebarProps) {
  return (
    <aside className="sidebar" aria-label="Calendars and navigation">
      <MiniMonth
        selectedDate={selectedDate}
        today={today}
        weekStart={weekStart}
        onSelectDate={onSelectDate}
      />
      <CalendarList calendars={calendars} onAnnounce={onAnnounce} />
      <div className="sidebar__spacer" />
      <footer className="sidebar__footer">
        <div className="sidebar__footer-row sidebar__footer-row--strong">
          <button type="button" className="link-button">
            Import .ics
          </button>
          <button type="button" className="link-button">
            Export
          </button>
        </div>
        <div className="sidebar__footer-row sidebar__timezone">
          <span>{displayTimezone}</span>
          <span>{formatGmtOffset(now)}</span>
        </div>
        <div className="sidebar__footer-row">
          <button
            type="button"
            className="link-button"
            onClick={(event) => onOpenSettings(event.currentTarget)}
          >
            Settings
          </button>
          <button type="button" className="link-button">
            About
          </button>
        </div>
      </footer>
    </aside>
  );
}

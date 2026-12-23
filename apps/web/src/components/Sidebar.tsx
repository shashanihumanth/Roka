import { useRef, useState } from 'react';
import type { DateTime } from 'luxon';
import type { CalendarSummary, WeekStart } from '@roka/core';
import { formatGmtOffset } from '../lib/dates';
import { CalendarList } from './CalendarList';
import { ExportDialog } from './ExportDialog';
import { ImportDialog } from './ImportDialog';
import { MiniMonth } from './MiniMonth';

interface SidebarProps {
  calendars: CalendarSummary[];
  selectedDate: DateTime;
  today: DateTime;
  now: DateTime;
  displayTimezone: string;
  weekStart: WeekStart;
  onSelectDate: (day: DateTime) => void;
  onImported: () => void;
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
  onImported,
  onAnnounce,
  onOpenSettings,
}: SidebarProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const exportOpener = useRef<HTMLButtonElement | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const importOpener = useRef<HTMLButtonElement | null>(null);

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
          <button
            type="button"
            id="sidebar-import"
            className="link-button"
            ref={importOpener}
            aria-haspopup="dialog"
            onClick={() => setImportOpen(true)}
          >
            Import .ics
          </button>
          <button
            type="button"
            id="sidebar-export"
            className="link-button"
            ref={exportOpener}
            aria-haspopup="dialog"
            onClick={() => setExportOpen(true)}
          >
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
      <ExportDialog
        open={exportOpen}
        calendars={calendars}
        opener={exportOpener.current}
        onClose={() => setExportOpen(false)}
        onAnnounce={onAnnounce}
      />
      <ImportDialog
        open={importOpen}
        calendars={calendars}
        opener={importOpener.current}
        onClose={() => setImportOpen(false)}
        onImported={onImported}
        onAnnounce={onAnnounce}
      />
    </aside>
  );
}

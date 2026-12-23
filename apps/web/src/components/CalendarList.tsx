import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { CalendarSummary } from '@roka/core';
import { exportCalendarFile, updateCalendar } from '../lib/api';
import { saveDownload } from '../lib/download';
import { CalendarDialogs, type CalendarDialogState } from './CalendarDialogs';
import { EyeIcon, EyeOffIcon, MoreHorizontalIcon, PlusIcon } from './Icon';
import { IconButton } from './ui/Button';

interface CalendarListProps {
  calendars: CalendarSummary[];
  onAnnounce: (message: string) => void;
}

export function CalendarList({ calendars, onAnnounce }: CalendarListProps) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<CalendarDialogState | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const menuOpener = useRef<HTMLElement | null>(null);

  const refreshCalendars = () => queryClient.invalidateQueries({ queryKey: ['calendars'] });

  const toggleVisibility = async (calendar: CalendarSummary) => {
    if (togglingId !== null) {
      return;
    }
    const visible = !calendar.visible;
    setTogglingId(calendar.id);
    try {
      const updated = await updateCalendar(calendar.id, { visible });
      queryClient.setQueryData<CalendarSummary[]>(['calendars'], (current) =>
        current?.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      onAnnounce(
        updated.visible ? `Calendar ${updated.name} shown.` : `Calendar ${updated.name} hidden.`,
      );
      void refreshCalendars();
    } catch (caught) {
      onAnnounce(caught instanceof Error ? caught.message : 'Roka could not update that calendar.');
      void refreshCalendars();
    } finally {
      setTogglingId(null);
    }
  };

  const handleChanged = (message: string) => {
    setDialog(null);
    void refreshCalendars();
    onAnnounce(message);
  };

  const handleDeleted = (removedEvents: number) => {
    setDialog(null);
    void refreshCalendars();
    void queryClient.invalidateQueries({ queryKey: ['events'] });
    onAnnounce(
      removedEvents === 0
        ? 'Calendar deleted.'
        : `Calendar deleted. Removed ${removedEvents} ${removedEvents === 1 ? 'event' : 'events'}.`,
    );
  };

  const handleExport = async (calendar: CalendarSummary) => {
    try {
      const file = await exportCalendarFile(calendar.id);
      saveDownload(file);
      onAnnounce(`Exported ${calendar.name} as ${file.filename}.`);
    } catch (caught) {
      onAnnounce(caught instanceof Error ? caught.message : 'Roka could not export that calendar.');
    }
  };

  const openDelete = (calendar: CalendarSummary) => {
    setDialog(
      calendars.length <= 1
        ? { kind: 'last-calendar', opener: menuOpener.current }
        : { kind: 'delete', calendar, opener: menuOpener.current },
    );
  };

  return (
    <>
      <section className="calendar-list" aria-labelledby="calendar-list-heading">
        <div className="calendar-list__header">
          <h2 id="calendar-list-heading" className="eyebrow">
            Calendars
          </h2>
          <IconButton
            label="New calendar"
            compact
            onClick={(event) => setDialog({ kind: 'create', opener: event.currentTarget })}
          >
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
              <div className="calendar-row__actions">
                <span className="calendar-row__visibility">
                  <IconButton
                    label={
                      calendar.visible
                        ? `Hide calendar ${calendar.name}`
                        : `Show calendar ${calendar.name}`
                    }
                    compact
                    disabled={togglingId === calendar.id}
                    onClick={() => void toggleVisibility(calendar)}
                  >
                    {calendar.visible ? (
                      <EyeIcon width={14} height={14} />
                    ) : (
                      <EyeOffIcon width={14} height={14} />
                    )}
                  </IconButton>
                  <span className="sr-only">{calendar.visible ? 'Visible' : 'Hidden'}</span>
                </span>
                <DropdownMenu.Root modal={false}>
                  <DropdownMenu.Trigger asChild>
                    <IconButton
                      label={`More options for ${calendar.name}`}
                      compact
                      className="calendar-row__menu-trigger"
                      onFocus={(event) => {
                        menuOpener.current = event.currentTarget;
                      }}
                      onClick={(event) => {
                        menuOpener.current = event.currentTarget;
                      }}
                    >
                      <MoreHorizontalIcon width={14} height={14} />
                    </IconButton>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="calendar-menu"
                      align="end"
                      sideOffset={4}
                      aria-label={`${calendar.name} calendar actions`}
                    >
                      <DropdownMenu.Item
                        className="calendar-menu__item"
                        onSelect={() =>
                          setDialog({
                            kind: 'rename',
                            calendar,
                            opener: menuOpener.current,
                          })
                        }
                      >
                        Rename
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className="calendar-menu__item"
                        onSelect={() =>
                          setDialog({
                            kind: 'recolor',
                            calendar,
                            opener: menuOpener.current,
                          })
                        }
                      >
                        Change colour
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className="calendar-menu__item"
                        onSelect={() => void handleExport(calendar)}
                      >
                        Export
                      </DropdownMenu.Item>
                      <DropdownMenu.Separator className="calendar-menu__separator" />
                      <DropdownMenu.Item
                        className="calendar-menu__item"
                        onSelect={() => openDelete(calendar)}
                      >
                        Delete calendar
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <CalendarDialogs
        state={dialog}
        calendars={calendars}
        onClose={() => setDialog(null)}
        onChanged={handleChanged}
        onDeleted={handleDeleted}
      />
    </>
  );
}

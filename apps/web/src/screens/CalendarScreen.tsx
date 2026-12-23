import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import type {
  CalendarSummary,
  EventOccurrence,
  EventRecord,
  EventSearchResult,
  OccurrenceScope,
  Settings,
  TimedEventOccurrence,
} from '@roka/core';
import { TopBar } from '../components/TopBar';
import { Sidebar } from '../components/Sidebar';
import { Toolbar, type RoutedView } from '../components/Toolbar';
import { WeekView } from '../components/WeekView';
import { EventDialog, type EventDialogInitial } from '../components/EventDialog';
import { OccurrenceScopeDialog } from '../components/OccurrenceScopeDialog';
import { SearchOverlay } from '../components/SearchOverlay';
import { UndoToast } from '../components/UndoToast';
import { Button } from '../components/ui/Button';
import {
  fetchCalendars,
  fetchEvent,
  fetchEvents,
  loadSettings,
  undoDelete,
  updateEvent,
  type DeleteEventResult,
} from '../lib/api';
import {
  formatDayRange,
  formatWeekRange,
  parseDateParam,
  todayIn,
  weekDaysFor,
} from '../lib/dates';
import './CalendarScreen.css';

export function CalendarScreen() {
  const [now, setNow] = useState(() => DateTime.now());

  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      const current = DateTime.now();
      const untilNextMinute = 60_000 - (current.second * 1000 + current.millisecond);
      timer = window.setTimeout(() => {
        setNow(DateTime.now());
        schedule();
      }, untilNextMinute);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);

  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: loadSettings });
  const calendarsQuery = useQuery({ queryKey: ['calendars'], queryFn: fetchCalendars });

  if (settingsQuery.isPending || calendarsQuery.isPending) {
    return <LoadingScreen />;
  }

  if (settingsQuery.isError || calendarsQuery.isError) {
    const error = settingsQuery.error ?? calendarsQuery.error;
    return (
      <ErrorScreen
        message={error instanceof Error ? error.message : 'Roka could not reach its local server.'}
        onRetry={() => {
          void settingsQuery.refetch();
          void calendarsQuery.refetch();
        }}
      />
    );
  }

  return <CalendarShell settings={settingsQuery.data} calendars={calendarsQuery.data} now={now} />;
}

interface CalendarShellProps {
  settings: Settings;
  calendars: CalendarSummary[];
  now: DateTime;
}

interface DialogState {
  initial: EventDialogInitial;
  opener: HTMLElement | null;
}

interface DragScopeState {
  occurrence: TimedEventOccurrence;
  master: EventRecord;
  startUtc: string;
  endUtc: string;
  opener: HTMLElement;
  action: 'move' | 'resize';
}

function CalendarShell({ settings, calendars, now }: CalendarShellProps) {
  const { date } = useParams<{ date: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const timeZone = settings.displayTimezone ?? 'UTC';
  const zonedNow = now.setZone(timeZone);
  const today = todayIn(timeZone, now);
  const requestedDate = parseDateParam(date, timeZone);
  const selectedDate = requestedDate ?? today;
  const onRoot = location.pathname === '/';
  const view: RoutedView = onRoot
    ? settings.defaultView === 'day'
      ? 'day'
      : 'week'
    : location.pathname.startsWith('/day')
      ? 'day'
      : 'week';
  const days = view === 'day' ? [selectedDate] : weekDaysFor(selectedDate, settings.weekStart);
  const rangeLabel = view === 'day' ? formatDayRange(selectedDate) : formatWeekRange(days);
  const lastDay = days[days.length - 1];
  const rangeFrom = days[0]?.toISODate() ?? '';
  const rangeTo = lastDay?.plus({ days: 1 }).toISODate() ?? '';

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [search, setSearch] = useState<{ opener: HTMLElement } | null>(null);
  const [undoToast, setUndoToast] = useState<{ token: string } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [dragScope, setDragScope] = useState<DragScopeState | null>(null);
  const [dragScopePending, setDragScopePending] = useState(false);
  const [dragScopeError, setDragScopeError] = useState<string | null>(null);

  const eventsQuery = useQuery({
    queryKey: ['events', rangeFrom, rangeTo, timeZone],
    queryFn: () => fetchEvents(rangeFrom, rangeTo),
    enabled: rangeFrom !== '' && rangeTo !== '',
  });

  useEffect(() => {
    if (requestedDate === undefined) {
      const target = today.toISODate();
      if (target !== null) {
        void navigate(`/${view}/${target}`, { replace: true });
      }
    }
  }, [requestedDate, today, navigate, view]);

  const goToDate = (day: DateTime) => {
    const isoDate = day.toISODate();
    if (isoDate !== null) {
      void navigate(`/${view}/${isoDate}`);
    }
  };

  const goToView = (nextView: RoutedView) => {
    const isoDate = selectedDate.toISODate();
    if (isoDate !== null && nextView !== view) {
      void navigate(`/${nextView}/${isoDate}`);
    }
  };

  const visibleCalendarIds = new Set(
    calendars.filter((calendar) => calendar.visible).map((calendar) => calendar.id),
  );
  const visibleEvents = eventsQuery.data?.filter((occurrence) =>
    visibleCalendarIds.has(occurrence.calendarId),
  );

  const invalidateEvents = () => {
    void queryClient.invalidateQueries({ queryKey: ['events'] });
    void queryClient.invalidateQueries({ queryKey: ['calendars'] });
  };

  const openNewEvent = (opener: HTMLElement) => {
    const calendar = calendars.find((entry) => entry.visible) ?? calendars[0];
    if (calendar === undefined) {
      return;
    }
    let start = selectedDate.set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
    if (selectedDate.hasSame(today, 'day')) {
      const hasPassedMinutes =
        zonedNow.minute > 0 || zonedNow.second > 0 || zonedNow.millisecond > 0;
      const nextHour = zonedNow.hour + (hasPassedMinutes ? 1 : 0);
      start =
        nextHour >= 24
          ? selectedDate.plus({ days: 1 }).set({ hour: 9, minute: 0, second: 0, millisecond: 0 })
          : selectedDate.set({ hour: nextHour, minute: 0, second: 0, millisecond: 0 });
    }
    const startUtc = start.toUTC().toISO();
    const endUtc = start.plus({ hours: 1 }).toUTC().toISO();
    if (startUtc === null || endUtc === null) {
      return;
    }
    setDialog({
      initial: {
        mode: 'create',
        calendarId: calendar.id,
        startUtc,
        endUtc,
        timezone: timeZone,
      },
      opener,
    });
  };

  const openCreateAt = (day: DateTime, minutes: number, opener: HTMLElement) => {
    const calendar = calendars.find((entry) => entry.visible) ?? calendars[0];
    if (calendar === undefined) {
      return;
    }
    const start = day.startOf('day').plus({ minutes });
    const startUtc = start.toUTC().toISO();
    const endUtc = start.plus({ hours: 1 }).toUTC().toISO();
    if (startUtc === null || endUtc === null) {
      return;
    }
    setDialog({
      initial: {
        mode: 'create',
        calendarId: calendar.id,
        startUtc,
        endUtc,
        timezone: timeZone,
      },
      opener,
    });
  };

  const openCreateRange = (
    day: DateTime,
    startMinutes: number,
    endMinutes: number,
    opener: HTMLElement,
  ) => {
    const calendar = calendars.find((entry) => entry.visible) ?? calendars[0];
    if (calendar === undefined) {
      return;
    }
    const startUtc = day.startOf('day').plus({ minutes: startMinutes }).toUTC().toISO();
    const endUtc = day.startOf('day').plus({ minutes: endMinutes }).toUTC().toISO();
    if (startUtc === null || endUtc === null) {
      return;
    }
    setDialog({
      initial: {
        mode: 'create',
        calendarId: calendar.id,
        startUtc,
        endUtc,
        timezone: timeZone,
      },
      opener,
    });
  };

  const changeOccurrence = (
    occurrence: TimedEventOccurrence,
    startUtc: string,
    endUtc: string,
    opener: HTMLElement,
    action: 'move' | 'resize',
  ) => {
    if (occurrence.isSeries) {
      void fetchEvent(occurrence.eventId)
        .then((master) => {
          setDragScopeError(null);
          setDragScopePending(false);
          setDragScope({ occurrence, master, startUtc, endUtc, opener, action });
        })
        .catch((error: unknown) => {
          setAnnouncement(
            error instanceof Error ? error.message : 'Roka could not move this event.',
          );
        });
      return;
    }
    void updateEvent(occurrence.eventId, { kind: 'timed', startUtc, endUtc })
      .then(() => {
        invalidateEvents();
        setAnnouncement(action === 'move' ? 'Event moved.' : 'Event resized.');
      })
      .catch((error: unknown) => {
        setAnnouncement(error instanceof Error ? error.message : 'Roka could not move this event.');
        invalidateEvents();
      });
  };

  const applyDragScope = async (scope: OccurrenceScope) => {
    if (dragScope === null || dragScopePending) {
      return;
    }
    setDragScopeError(null);
    setDragScopePending(true);
    try {
      const { occurrence, master, startUtc, endUtc, action } = dragScope;
      if (scope === 'this') {
        await updateEvent(
          occurrence.eventId,
          { kind: 'timed', startUtc, endUtc },
          'this',
          occurrence.occurrenceDate,
        );
      } else if (scope === 'following') {
        await updateEvent(
          occurrence.eventId,
          { kind: 'timed', startUtc, endUtc },
          'following',
          occurrence.occurrenceDate,
        );
      } else {
        if (master.kind !== 'timed') {
          throw new Error('Only timed events can be moved on the grid.');
        }
        const startDelta =
          DateTime.fromISO(startUtc, { zone: 'utc' }).toMillis() -
          DateTime.fromISO(occurrence.startUtc, { zone: 'utc' }).toMillis();
        const endDelta =
          DateTime.fromISO(endUtc, { zone: 'utc' }).toMillis() -
          DateTime.fromISO(occurrence.endUtc, { zone: 'utc' }).toMillis();
        const masterStart = DateTime.fromISO(master.startUtc, { zone: 'utc' })
          .plus({ milliseconds: startDelta })
          .toUTC()
          .toISO();
        const masterEnd = DateTime.fromISO(master.endUtc, { zone: 'utc' })
          .plus({ milliseconds: endDelta })
          .toUTC()
          .toISO();
        if (masterStart === null || masterEnd === null) {
          throw new Error('Roka could not work out the new series times.');
        }
        await updateEvent(
          occurrence.eventId,
          { kind: 'timed', startUtc: masterStart, endUtc: masterEnd },
          'all',
          occurrence.occurrenceDate,
        );
      }
      setDragScope(null);
      setDragScopePending(false);
      invalidateEvents();
      setAnnouncement(action === 'move' ? 'Event moved.' : 'Event resized.');
    } catch (error) {
      setDragScopePending(false);
      setDragScopeError(error instanceof Error ? error.message : 'Roka could not save the event.');
    }
  };

  const cancelDragScope = () => {
    if (dragScope === null || dragScopePending) {
      return;
    }
    const action = dragScope.action;
    setDragScope(null);
    setDragScopeError(null);
    setAnnouncement(action === 'move' ? 'Move cancelled.' : 'Resize cancelled.');
  };

  const openEvent = (occurrence: EventOccurrence, opener: HTMLElement | null) => {
    void fetchEvent(occurrence.eventId)
      .then((event) => {
        setDialog({ initial: { mode: 'edit', event, occurrence }, opener });
      })
      .catch((error: unknown) => {
        setAnnouncement(error instanceof Error ? error.message : 'Roka could not open the event.');
      });
  };

  const openSearchResult = (result: EventSearchResult) => {
    const opener = search?.opener ?? null;
    setSearch(null);
    if (result.occurrence !== null) {
      openEvent(result.occurrence, opener);
      return;
    }
    void fetchEvent(result.eventId)
      .then((event) => {
        setDialog({ initial: { mode: 'edit', event, occurrence: null }, opener });
      })
      .catch((error: unknown) => {
        setAnnouncement(error instanceof Error ? error.message : 'Roka could not open the event.');
      });
  };

  const handleSaved = (event: EventRecord, mode: 'create' | 'edit') => {
    void event;
    setDialog(null);
    invalidateEvents();
    setAnnouncement(mode === 'create' ? 'Event created.' : 'Event saved.');
  };

  const handleDeleted = (event: EventRecord, result: DeleteEventResult) => {
    void event;
    setDialog(null);
    invalidateEvents();
    setUndoToast({ token: result.undoToken });
    setAnnouncement('Event deleted. Undo is available for five seconds.');
  };

  const handleUndo = async () => {
    const token = undoToast?.token;
    if (token === undefined) {
      return;
    }
    try {
      await undoDelete(token);
      invalidateEvents();
      setAnnouncement('Event restored.');
    } catch (error) {
      setAnnouncement(error instanceof Error ? error.message : 'The event could not be restored.');
    } finally {
      setUndoToast(null);
    }
  };

  const dismissToast = useCallback(() => setUndoToast(null), []);

  return (
    <div className="calendar-shell">
      <a className="skip-link" href="#calendar-main">
        Skip to calendar
      </a>
      <TopBar onNewEvent={openNewEvent} onSearch={(opener) => setSearch({ opener })} />
      <div className="layout">
        <Sidebar
          calendars={calendars}
          selectedDate={selectedDate}
          today={today}
          now={zonedNow}
          displayTimezone={timeZone}
          weekStart={settings.weekStart}
          onSelectDate={goToDate}
          onAnnounce={setAnnouncement}
        />
        <main className="main" id="calendar-main">
          <Toolbar
            rangeLabel={rangeLabel}
            view={view}
            onToday={() => goToDate(today)}
            onPrevious={() => goToDate(selectedDate.minus({ days: view === 'day' ? 1 : 7 }))}
            onNext={() => goToDate(selectedDate.plus({ days: view === 'day' ? 1 : 7 }))}
            onSelectView={goToView}
          />
          <WeekView
            view={view}
            days={days}
            today={today}
            now={zonedNow}
            timeFormat={settings.timeFormat}
            timeZone={timeZone}
            calendars={calendars}
            events={visibleEvents}
            eventsError={eventsQuery.isError}
            onRetryEvents={() => {
              void eventsQuery.refetch();
            }}
            onCreateAt={openCreateAt}
            onCreateRange={openCreateRange}
            onChangeOccurrence={changeOccurrence}
            onOpenEvent={openEvent}
          />
        </main>
      </div>
      <EventDialog
        initial={dialog?.initial ?? null}
        opener={dialog?.opener ?? null}
        calendars={calendars}
        displayTimezone={timeZone}
        onClose={() => setDialog(null)}
        onSaved={handleSaved}
        onDeleted={handleDeleted}
      />
      <OccurrenceScopeDialog
        open={dragScope !== null}
        opener={dragScope?.opener ?? null}
        detachedCount={dragScope?.master.detachedEventCount ?? 0}
        pending={dragScopePending}
        error={dragScopeError}
        onSelect={(scope) => {
          void applyDragScope(scope);
        }}
        onCancel={cancelDragScope}
      />
      <SearchOverlay
        open={search !== null}
        opener={search?.opener ?? null}
        calendars={calendars}
        timeZone={timeZone}
        timeFormat={settings.timeFormat}
        onClose={() => setSearch(null)}
        onSelect={openSearchResult}
      />
      {undoToast === null ? null : (
        <UndoToast token={undoToast.token} onUndo={handleUndo} onDismiss={dismissToast} />
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

function LoadingScreen() {
  return (
    <main className="screen-state">
      <div className="screen-state__panel" role="status">
        <p className="screen-state__brand">Roka</p>
        <p className="screen-state__message">Loading your calendar…</p>
      </div>
    </main>
  );
}

interface ErrorScreenProps {
  message: string;
  onRetry: () => void;
}

function ErrorScreen({ message, onRetry }: ErrorScreenProps) {
  return (
    <main className="screen-state">
      <div className="screen-state__panel" role="alert">
        <p className="screen-state__brand">Roka</p>
        <h1 className="screen-state__title">Your calendar could not be opened</h1>
        <p className="screen-state__message">{message}</p>
        <Button variant="primary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    </main>
  );
}

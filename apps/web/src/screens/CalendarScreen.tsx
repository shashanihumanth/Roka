import { useCallback, useEffect, useRef, useState } from 'react';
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
import { MonthView } from '../components/MonthView';
import { AgendaView } from '../components/AgendaView';
import { EventDialog, type EventDialogInitial } from '../components/EventDialog';
import { OccurrenceScopeDialog } from '../components/OccurrenceScopeDialog';
import { SearchOverlay } from '../components/SearchOverlay';
import { SettingsDialog } from '../components/SettingsDialog';
import { UndoToast } from '../components/UndoToast';
import { Button } from '../components/ui/Button';
import { calendarShortcutFor } from '../lib/shortcuts';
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
  formatDateRange,
  formatDayRange,
  formatMonthTitle,
  formatWeekRange,
  monthViewDays,
  parseDateParam,
  parseMonthParam,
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
  const { date, month } = useParams<{ date: string; month: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const timeZone = settings.displayTimezone ?? 'UTC';
  const zonedNow = now.setZone(timeZone);
  const today = todayIn(timeZone, now);
  const onRoot = location.pathname === '/';
  const path = location.pathname;
  const pathView: RoutedView | undefined =
    path === '/day' || path.startsWith('/day/')
      ? 'day'
      : path === '/week' || path.startsWith('/week/')
        ? 'week'
        : path === '/month' || path.startsWith('/month/')
          ? 'month'
          : path === '/agenda' || path.startsWith('/agenda/')
            ? 'agenda'
            : undefined;
  const view: RoutedView = onRoot ? settings.defaultView : (pathView ?? settings.defaultView);
  const requestedDate = view === 'month' ? undefined : parseDateParam(date, timeZone);
  const requestedMonth = view === 'month' ? parseMonthParam(month, timeZone) : undefined;
  const monthAnchor = view === 'month' ? (requestedMonth ?? today.startOf('month')) : today;
  const selectedDate =
    view === 'month'
      ? today.hasSame(monthAnchor, 'month')
        ? today
        : monthAnchor
      : (requestedDate ?? today);
  const viewRef = useRef(view);
  viewRef.current = view;
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const todayRef = useRef(today);
  todayRef.current = today;

  const monthDays = view === 'month' ? monthViewDays(monthAnchor, settings.weekStart) : [];
  const days =
    view === 'day'
      ? [selectedDate]
      : view === 'week'
        ? weekDaysFor(selectedDate, settings.weekStart)
        : monthDays;

  let rangeFrom = '';
  let rangeTo = '';
  if (view === 'month') {
    const gridFirst = monthDays[0];
    const gridLast = monthDays[monthDays.length - 1];
    if (gridFirst !== undefined && gridLast !== undefined) {
      rangeFrom = gridFirst.toISODate() ?? '';
      rangeTo = gridLast.plus({ days: 1 }).toISODate() ?? '';
    }
  } else if (view === 'agenda') {
    rangeFrom = selectedDate.toISODate() ?? '';
    rangeTo = selectedDate.plus({ days: 30 }).toISODate() ?? '';
  } else {
    const firstDay = days[0];
    const lastDay = days[days.length - 1];
    if (firstDay !== undefined && lastDay !== undefined) {
      rangeFrom = firstDay.toISODate() ?? '';
      rangeTo = lastDay.plus({ days: 1 }).toISODate() ?? '';
    }
  }

  const rangeLabel =
    view === 'day'
      ? formatDayRange(selectedDate)
      : view === 'week'
        ? formatWeekRange(days)
        : view === 'month'
          ? formatMonthTitle(monthAnchor)
          : formatDateRange(selectedDate, selectedDate.plus({ days: 29 }));

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [search, setSearch] = useState<{ opener: HTMLElement } | null>(null);
  const [settingsDialog, setSettingsDialog] = useState<{ opener: HTMLElement } | null>(null);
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
    if (onRoot) {
      const target = view === 'month' ? today.toFormat('yyyy-MM') : today.toISODate();
      if (target !== null) {
        void navigate(`/${view}/${target}`, { replace: true });
      }
      return;
    }
    if (view === 'month') {
      if (requestedMonth !== undefined) {
        return;
      }
      void navigate(`/month/${today.toFormat('yyyy-MM')}`, { replace: true });
      return;
    }
    if (requestedDate !== undefined) {
      return;
    }
    const target = today.toISODate();
    if (target !== null) {
      void navigate(`/${view}/${target}`, { replace: true });
    }
  }, [onRoot, view, today, navigate, requestedMonth, requestedDate]);

  const goToDate = (day: DateTime) => {
    if (viewRef.current === 'month') {
      selectedDateRef.current = todayRef.current.hasSame(day, 'month')
        ? todayRef.current
        : day.startOf('month');
      void navigate(`/month/${day.toFormat('yyyy-MM')}`);
      return;
    }
    const isoDate = day.toISODate();
    if (isoDate !== null) {
      selectedDateRef.current = day.startOf('day');
      void navigate(`/${viewRef.current}/${isoDate}`);
    }
  };

  const goToView = (nextView: RoutedView) => {
    if (nextView === viewRef.current) {
      return;
    }
    const date = selectedDateRef.current;
    const target = nextView === 'month' ? date.toFormat('yyyy-MM') : date.toISODate();
    if (target !== null) {
      viewRef.current = nextView;
      void navigate(`/${nextView}/${target}`);
    }
  };

  const openDayView = (day: DateTime) => {
    const isoDate = day.toISODate();
    if (isoDate !== null) {
      viewRef.current = 'day';
      selectedDateRef.current = day.startOf('day');
      void navigate(`/day/${isoDate}`);
    }
  };

  const stepDate = (direction: 1 | -1): DateTime => {
    if (view === 'day') {
      return selectedDate.plus({ days: direction });
    }
    if (view === 'week') {
      return selectedDate.plus({ days: 7 * direction });
    }
    if (view === 'month') {
      return monthAnchor.plus({ months: direction });
    }
    return selectedDate.plus({ days: 30 * direction });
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
    const selected = selectedDateRef.current;
    let start = selected.set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
    if (selected.hasSame(todayRef.current, 'day')) {
      const hasPassedMinutes =
        zonedNow.minute > 0 || zonedNow.second > 0 || zonedNow.millisecond > 0;
      const nextHour = zonedNow.hour + (hasPassedMinutes ? 1 : 0);
      start =
        nextHour >= 24
          ? selected.plus({ days: 1 }).set({ hour: 9, minute: 0, second: 0, millisecond: 0 })
          : selected.set({ hour: nextHour, minute: 0, second: 0, millisecond: 0 });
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
          occurrence.occurrenceStart,
        );
      } else if (scope === 'following') {
        await updateEvent(
          occurrence.eventId,
          { kind: 'timed', startUtc, endUtc },
          'following',
          occurrence.occurrenceStart,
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
          occurrence.occurrenceStart,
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

  const shortcutContext = useRef({ today, goToDate, goToView, openNewEvent });
  shortcutContext.current = { today, goToDate, goToView, openNewEvent };

  useEffect(() => {
    const activeElement = (): HTMLElement | null => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== document.body && focused.isConnected) {
        return focused;
      }
      return null;
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const shortcut = calendarShortcutFor(event);
      if (shortcut === null) {
        return;
      }
      event.preventDefault();
      const context = shortcutContext.current;
      if (shortcut === 'new-event') {
        const opener = activeElement() ?? document.querySelector<HTMLElement>('.new-event-button');
        if (opener !== null) {
          context.openNewEvent(opener);
        }
        return;
      }
      if (shortcut === 'search') {
        const opener = activeElement() ?? document.querySelector<HTMLElement>('.search-trigger');
        if (opener !== null) {
          setSearch({ opener });
        }
        return;
      }
      if (shortcut === 'today') {
        context.goToDate(context.today);
        return;
      }
      context.goToView(shortcut);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSettingsSaved = (updated: Settings) => {
    const nextTimeZone = updated.displayTimezone ?? timeZone;
    const nextToday = todayIn(nextTimeZone, now);
    queryClient.setQueryData(['settings'], updated);
    setSettingsDialog(null);
    setAnnouncement('Settings saved.');
    if (selectedDate.hasSame(today, 'day') && !nextToday.hasSame(today, 'day')) {
      const target = view === 'month' ? nextToday.toFormat('yyyy-MM') : nextToday.toISODate();
      if (target !== null) {
        selectedDateRef.current = nextToday;
        void navigate(`/${view}/${target}`, { replace: true });
      }
    }
  };

  return (
    <div className="calendar-shell">
      <a className="skip-link" href="#calendar-main">
        Skip to calendar
      </a>
      <TopBar
        onNewEvent={openNewEvent}
        onSearch={(opener) => setSearch({ opener })}
        onOpenSettings={(opener) => setSettingsDialog({ opener })}
      />
      <div className="layout">
        <Sidebar
          calendars={calendars}
          selectedDate={selectedDate}
          today={today}
          now={zonedNow}
          displayTimezone={timeZone}
          weekStart={settings.weekStart}
          onSelectDate={goToDate}
          onImported={invalidateEvents}
          onAnnounce={setAnnouncement}
          onOpenSettings={(opener) => setSettingsDialog({ opener })}
        />
        <main className="main" id="calendar-main">
          <Toolbar
            rangeLabel={rangeLabel}
            view={view}
            onToday={() => goToDate(today)}
            onPrevious={() => goToDate(stepDate(-1))}
            onNext={() => goToDate(stepDate(1))}
            onSelectView={goToView}
          />
          {view === 'month' ? (
            <MonthView
              month={monthAnchor}
              days={monthDays}
              today={today}
              timeFormat={settings.timeFormat}
              timeZone={timeZone}
              calendars={calendars}
              events={visibleEvents}
              eventsError={eventsQuery.isError}
              onRetryEvents={() => {
                void eventsQuery.refetch();
              }}
              onOpenEvent={openEvent}
              onOpenDay={openDayView}
            />
          ) : view === 'agenda' ? (
            <AgendaView
              startDate={selectedDate}
              today={today}
              timeFormat={settings.timeFormat}
              timeZone={timeZone}
              calendars={calendars}
              events={visibleEvents}
              eventsError={eventsQuery.isError}
              onRetryEvents={() => {
                void eventsQuery.refetch();
              }}
              onOpenEvent={openEvent}
            />
          ) : (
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
          )}
        </main>
      </div>
      <EventDialog
        initial={dialog?.initial ?? null}
        opener={dialog?.opener ?? null}
        calendars={calendars}
        displayTimezone={timeZone}
        timeFormat={settings.timeFormat}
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
      <SettingsDialog
        open={settingsDialog !== null}
        opener={settingsDialog?.opener ?? null}
        settings={settings}
        displayTimezone={timeZone}
        onClose={() => setSettingsDialog(null)}
        onSaved={handleSettingsSaved}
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

import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import type { CalendarSummary, EventOccurrence, EventRecord, Settings } from '@roka/core';
import { TopBar } from '../components/TopBar';
import { Sidebar } from '../components/Sidebar';
import { Toolbar } from '../components/Toolbar';
import { WeekView } from '../components/WeekView';
import { EventDialog, type EventDialogInitial } from '../components/EventDialog';
import { UndoToast } from '../components/UndoToast';
import { Button } from '../components/ui/Button';
import {
  fetchCalendars,
  fetchEvents,
  loadSettings,
  undoDelete,
  type DeleteEventResult,
} from '../lib/api';
import { formatWeekRange, parseDateParam, todayIn, weekDaysFor } from '../lib/dates';
import './CalendarScreen.css';

export function CalendarScreen() {
  const [now, setNow] = useState(() => DateTime.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(DateTime.now()), 60_000);
    return () => window.clearInterval(timer);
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

function eventFromOccurrence(occurrence: EventOccurrence): EventRecord {
  const common = {
    id: occurrence.eventId,
    uid: occurrence.eventId,
    calendarId: occurrence.calendarId,
    title: occurrence.title,
    description: occurrence.description,
    location: occurrence.location,
    isSeries: occurrence.isSeries,
  };
  if (occurrence.kind === 'timed') {
    return {
      ...common,
      kind: 'timed',
      startUtc: occurrence.startUtc,
      endUtc: occurrence.endUtc,
      timezone: occurrence.timezone,
    };
  }
  return {
    ...common,
    kind: 'all_day',
    startDate: occurrence.startDate,
    endDate: occurrence.endDate,
  };
}

function CalendarShell({ settings, calendars, now }: CalendarShellProps) {
  const { date } = useParams<{ date: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const timeZone = settings.displayTimezone ?? 'UTC';
  const zonedNow = now.setZone(timeZone);
  const today = todayIn(timeZone, now);
  const requestedDate = parseDateParam(date, timeZone);
  const selectedDate = requestedDate ?? today;
  const days = weekDaysFor(selectedDate, settings.weekStart);
  const rangeLabel = formatWeekRange(days);
  const rangeFrom = days[0]?.toISODate() ?? '';
  const rangeTo = days[6]?.plus({ days: 1 }).toISODate() ?? '';

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [undoToast, setUndoToast] = useState<{ token: string } | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const eventsQuery = useQuery({
    queryKey: ['events', rangeFrom, rangeTo, timeZone],
    queryFn: () => fetchEvents(rangeFrom, rangeTo),
    enabled: rangeFrom !== '' && rangeTo !== '',
  });

  useEffect(() => {
    if (requestedDate === undefined) {
      const target = today.toISODate();
      if (target !== null) {
        void navigate(`/week/${target}`, { replace: true });
      }
    }
  }, [requestedDate, today, navigate]);

  const goToDate = (day: DateTime) => {
    const isoDate = day.toISODate();
    if (isoDate !== null) {
      void navigate(`/week/${isoDate}`);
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

  const openEvent = (occurrence: EventOccurrence, opener: HTMLElement) => {
    setDialog({
      initial: { mode: 'edit', event: eventFromOccurrence(occurrence) },
      opener,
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
      <TopBar onNewEvent={openNewEvent} />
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
            onToday={() => goToDate(today)}
            onPrevious={() => goToDate(selectedDate.minus({ days: 7 }))}
            onNext={() => goToDate(selectedDate.plus({ days: 7 }))}
          />
          <WeekView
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

import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import type { CalendarSummary, Settings } from '@roka/core';
import { TopBar } from '../components/TopBar';
import { Sidebar } from '../components/Sidebar';
import { Toolbar } from '../components/Toolbar';
import { WeekView } from '../components/WeekView';
import { Button } from '../components/ui/Button';
import { fetchCalendars, loadSettings } from '../lib/api';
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

function CalendarShell({ settings, calendars, now }: CalendarShellProps) {
  const { date } = useParams<{ date: string }>();
  const navigate = useNavigate();
  const timeZone = settings.displayTimezone ?? 'UTC';
  const zonedNow = now.setZone(timeZone);
  const today = todayIn(timeZone, now);
  const requestedDate = parseDateParam(date, timeZone);
  const selectedDate = requestedDate ?? today;
  const days = weekDaysFor(selectedDate, settings.weekStart);
  const rangeLabel = formatWeekRange(days);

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

  return (
    <div className="calendar-shell">
      <a className="skip-link" href="#calendar-main">
        Skip to calendar
      </a>
      <TopBar />
      <div className="layout">
        <Sidebar
          calendars={calendars}
          selectedDate={selectedDate}
          today={today}
          now={zonedNow}
          displayTimezone={timeZone}
          weekStart={settings.weekStart}
          onSelectDate={goToDate}
        />
        <main className="main" id="calendar-main">
          <Toolbar
            rangeLabel={rangeLabel}
            onToday={() => goToDate(today)}
            onPrevious={() => goToDate(selectedDate.minus({ days: 7 }))}
            onNext={() => goToDate(selectedDate.plus({ days: 7 }))}
          />
          <WeekView days={days} today={today} now={zonedNow} timeFormat={settings.timeFormat} />
        </main>
      </div>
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

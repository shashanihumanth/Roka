import { useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  CALENDAR_VIEWS,
  TIME_FORMATS,
  WEEK_STARTS,
  type CalendarView,
  type Settings,
  type TimeFormat,
  type WeekStart,
} from '@roka/core';
import { ApiError, updateSettings } from '../lib/api';
import { Button } from './ui/Button';

const WEEK_START_LABELS: Record<WeekStart, string> = {
  monday: 'Monday',
  sunday: 'Sunday',
};

const TIME_FORMAT_LABELS: Record<TimeFormat, string> = {
  '12h': '12-hour (1:00 PM)',
  '24h': '24-hour (13:00)',
};

const VIEW_LABELS: Record<CalendarView, string> = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
  agenda: 'Agenda',
};

const TIMEZONE_ERROR = 'Enter a valid IANA time zone, such as Europe/London.';
const SAVE_ERROR = 'Roka could not save your settings. Try again.';

function timeZoneSuggestions(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [];
  }
}

interface SettingsDialogProps {
  open: boolean;
  opener: HTMLElement | null;
  settings: Settings;
  displayTimezone: string;
  onClose: () => void;
  onSaved: (settings: Settings) => void;
}

export function SettingsDialog({
  open,
  opener,
  settings,
  displayTimezone,
  onClose,
  onSaved,
}: SettingsDialogProps) {
  const openerRef = useRef<HTMLElement | null>(null);
  if (open) {
    openerRef.current = opener;
  }

  const restoreFocus = (event: Event) => {
    event.preventDefault();
    const target = openerRef.current;
    if (target !== null && target.isConnected) {
      target.focus();
      return;
    }
    document.querySelector<HTMLElement>('[aria-label="Settings"]')?.focus();
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content settings-dialog" onCloseAutoFocus={restoreFocus}>
          {open ? (
            <SettingsForm
              settings={settings}
              displayTimezone={displayTimezone}
              onCancel={onClose}
              onSaved={onSaved}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface SettingsFormProps {
  settings: Settings;
  displayTimezone: string;
  onCancel: () => void;
  onSaved: (settings: Settings) => void;
}

function SettingsForm({ settings, displayTimezone, onCancel, onSaved }: SettingsFormProps) {
  const [zones] = useState(timeZoneSuggestions);
  const [timezone, setTimezone] = useState(displayTimezone);
  const [weekStart, setWeekStart] = useState<WeekStart>(settings.weekStart);
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(settings.timeFormat);
  const [defaultView, setDefaultView] = useState<CalendarView>(settings.defaultView);
  const [timezoneError, setTimezoneError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    setTimezoneError(null);
    setFormError(null);
    setPending(true);
    try {
      const updated = await updateSettings({
        displayTimezone: timezone.trim(),
        weekStart,
        timeFormat,
        defaultView,
      });
      onSaved(updated);
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        caught.status === 400 &&
        caught.message.includes('displayTimezone')
      ) {
        setTimezoneError(TIMEZONE_ERROR);
      } else if (caught instanceof ApiError) {
        setFormError(caught.message);
      } else {
        setFormError(SAVE_ERROR);
      }
      setPending(false);
    }
  };

  return (
    <>
      <Dialog.Title className="dialog-content__title">Settings</Dialog.Title>
      <Dialog.Description className="sr-only">
        Choose your display timezone, week start, clock format, and default view.
      </Dialog.Description>
      <form className="form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="form__field">
          <label className="form__label" htmlFor="settings-timezone">
            Display timezone
          </label>
          <input
            id="settings-timezone"
            className="form__input"
            type="text"
            list="settings-timezone-options"
            value={timezone}
            placeholder="e.g. Europe/London"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={timezoneError !== null}
            aria-describedby={
              timezoneError === null
                ? 'settings-timezone-hint'
                : 'settings-timezone-hint settings-timezone-error'
            }
            onChange={(event) => setTimezone(event.target.value)}
          />
          <datalist id="settings-timezone-options">
            {zones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <p id="settings-timezone-hint" className="form__hint">
            An IANA time zone such as Europe/London. Timed events and the current-time line use this
            zone.
          </p>
          {timezoneError === null ? null : (
            <p id="settings-timezone-error" className="form__error" role="alert">
              {timezoneError}
            </p>
          )}
        </div>
        <div className="settings-dialog__pair">
          <div className="form__field">
            <label className="form__label" htmlFor="settings-week-start">
              Week start
            </label>
            <select
              id="settings-week-start"
              className="form__input form__select"
              value={weekStart}
              onChange={(event) => setWeekStart(event.target.value as WeekStart)}
            >
              {WEEK_STARTS.map((value) => (
                <option key={value} value={value}>
                  {WEEK_START_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="form__field">
            <label className="form__label" htmlFor="settings-clock-format">
              Clock format
            </label>
            <select
              id="settings-clock-format"
              className="form__input form__select"
              value={timeFormat}
              onChange={(event) => setTimeFormat(event.target.value as TimeFormat)}
            >
              {TIME_FORMATS.map((value) => (
                <option key={value} value={value}>
                  {TIME_FORMAT_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form__field">
          <label className="form__label" htmlFor="settings-default-view">
            Default view
          </label>
          <select
            id="settings-default-view"
            className="form__input form__select"
            value={defaultView}
            onChange={(event) => setDefaultView(event.target.value as CalendarView)}
          >
            {CALENDAR_VIEWS.map((value) => (
              <option key={value} value={value}>
                {VIEW_LABELS[value]}
              </option>
            ))}
          </select>
          <p className="form__hint">The view Roka opens on when you visit the app.</p>
        </div>
        {formError === null ? null : (
          <p className="form__alert" role="alert">
            {formError}
          </p>
        )}
        <div className="form__footer form__footer--end">
          <div className="form__actions">
            <Button variant="secondary" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={pending} aria-busy={pending}>
              Save
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

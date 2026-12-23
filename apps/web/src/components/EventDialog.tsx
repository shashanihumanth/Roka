import { useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { DateTime } from 'luxon';
import { isValidIsoDate, type CalendarSummary, type EventRecord } from '@roka/core';
import {
  createEvent,
  deleteEvent,
  updateEvent,
  type DeleteEventResult,
  type EventWriteInput,
} from '../lib/api';
import { Button } from './ui/Button';

const DATETIME_FORMAT = "yyyy-MM-dd'T'HH:mm";

export type EventDialogInitial =
  | {
      mode: 'create';
      calendarId: string;
      startUtc: string;
      endUtc: string;
      timezone: string;
    }
  | { mode: 'edit'; event: EventRecord };

interface EventDialogProps {
  initial: EventDialogInitial | null;
  opener: HTMLElement | null;
  calendars: CalendarSummary[];
  displayTimezone: string;
  onClose: () => void;
  onSaved: (event: EventRecord, mode: 'create' | 'edit') => void;
  onDeleted: (event: EventRecord, result: DeleteEventResult) => void;
}

interface FormValues {
  title: string;
  calendarId: string;
  allDay: boolean;
  start: string;
  end: string;
  location: string;
  description: string;
  timezone: string;
}

interface FieldErrors {
  calendarId?: string;
  start?: string;
  end?: string;
}

function initialValues(
  initial: NonNullable<EventDialogInitial>,
  displayTimezone: string,
): FormValues {
  if (initial.mode === 'create') {
    const zone = initial.timezone;
    const start = DateTime.fromISO(initial.startUtc, { zone: 'utc' }).setZone(zone);
    const end = DateTime.fromISO(initial.endUtc, { zone: 'utc' }).setZone(zone);
    return {
      title: '',
      calendarId: initial.calendarId,
      allDay: false,
      start: start.toFormat(DATETIME_FORMAT),
      end: end.toFormat(DATETIME_FORMAT),
      location: '',
      description: '',
      timezone: zone,
    };
  }

  const event = initial.event;
  if (event.kind === 'timed') {
    const start = DateTime.fromISO(event.startUtc, { zone: 'utc' }).setZone(event.timezone);
    const end = DateTime.fromISO(event.endUtc, { zone: 'utc' }).setZone(event.timezone);
    return {
      title: event.title,
      calendarId: event.calendarId,
      allDay: false,
      start: start.toFormat(DATETIME_FORMAT),
      end: end.toFormat(DATETIME_FORMAT),
      location: event.location,
      description: event.description,
      timezone: event.timezone,
    };
  }

  const inclusiveEnd =
    DateTime.fromISO(event.endDate, { zone: 'utc' }).minus({ days: 1 }).toISODate() ??
    event.startDate;
  return {
    title: event.title,
    calendarId: event.calendarId,
    allDay: true,
    start: event.startDate,
    end: inclusiveEnd,
    location: event.location,
    description: event.description,
    timezone: displayTimezone,
  };
}

function buildInput(
  values: FormValues,
  calendars: CalendarSummary[],
): { input: EventWriteInput } | { errors: FieldErrors } {
  const errors: FieldErrors = {};
  if (!calendars.some((calendar) => calendar.id === values.calendarId)) {
    errors.calendarId = 'Choose a calendar.';
  }

  if (values.allDay) {
    if (!isValidIsoDate(values.start)) {
      errors.start = 'Enter a valid start date.';
    }
    if (!isValidIsoDate(values.end)) {
      errors.end = 'Enter a valid end date.';
    }
    if (errors.start === undefined && errors.end === undefined && values.end < values.start) {
      errors.end = 'End date must be on or after the start date.';
    }
    if (Object.keys(errors).length > 0) {
      return { errors };
    }
    const endExclusive = DateTime.fromISO(values.end, { zone: 'utc' })
      .plus({ days: 1 })
      .toISODate();
    if (endExclusive === null) {
      return { errors: { end: 'Enter a valid end date.' } };
    }
    return {
      input: {
        calendarId: values.calendarId,
        title: values.title,
        description: values.description,
        location: values.location,
        kind: 'all_day',
        startDate: values.start,
        endDate: endExclusive,
      },
    };
  }

  const start = DateTime.fromFormat(values.start, DATETIME_FORMAT, { zone: values.timezone });
  const end = DateTime.fromFormat(values.end, DATETIME_FORMAT, { zone: values.timezone });
  if (!start.isValid) {
    errors.start = 'Enter a valid start time.';
  }
  if (!end.isValid) {
    errors.end = 'Enter a valid end time.';
  }
  if (start.isValid && end.isValid && end.toMillis() <= start.toMillis()) {
    errors.end = 'End must be after start.';
  }
  if (Object.keys(errors).length > 0) {
    return { errors };
  }
  const startUtc = start.toUTC().toISO();
  const endUtc = end.toUTC().toISO();
  if (startUtc === null || endUtc === null) {
    return { errors: { start: 'Enter a valid start time.', end: 'Enter a valid end time.' } };
  }
  return {
    input: {
      calendarId: values.calendarId,
      title: values.title,
      description: values.description,
      location: values.location,
      kind: 'timed',
      startUtc,
      endUtc,
    },
  };
}

export function EventDialog({
  initial,
  opener,
  calendars,
  displayTimezone,
  onClose,
  onSaved,
  onDeleted,
}: EventDialogProps) {
  const openerRef = useRef<HTMLElement | null>(opener);
  if (opener !== null) {
    openerRef.current = opener;
  }

  const restoreFocus = (event: Event) => {
    event.preventDefault();
    const target = openerRef.current;
    if (target !== null && target.isConnected) {
      target.focus();
      return;
    }
    document.querySelector<HTMLElement>('[aria-label="Week time grid"]')?.focus();
  };

  return (
    <Dialog.Root
      open={initial !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content" onCloseAutoFocus={restoreFocus}>
          {initial === null ? null : (
            <EventDialogForm
              key={
                initial.mode === 'edit'
                  ? initial.event.id
                  : `${initial.startUtc}-${initial.calendarId}`
              }
              initial={initial}
              calendars={calendars}
              displayTimezone={displayTimezone}
              onCancel={onClose}
              onSaved={onSaved}
              onDeleted={onDeleted}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface EventDialogFormProps {
  initial: NonNullable<EventDialogInitial>;
  calendars: CalendarSummary[];
  displayTimezone: string;
  onCancel: () => void;
  onSaved: (event: EventRecord, mode: 'create' | 'edit') => void;
  onDeleted: (event: EventRecord, result: DeleteEventResult) => void;
}

function EventDialogForm({
  initial,
  calendars,
  displayTimezone,
  onCancel,
  onSaved,
  onDeleted,
}: EventDialogFormProps) {
  const [values, setValues] = useState<FormValues>(() => initialValues(initial, displayTimezone));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const isEdit = initial.mode === 'edit';

  const update = (patch: Partial<FormValues>) => {
    setValues((current) => ({ ...current, ...patch }));
  };

  const toggleAllDay = () => {
    update(
      values.allDay
        ? {
            allDay: false,
            start: `${values.start.slice(0, 10)}T09:00`,
            end: `${values.end.slice(0, 10) || values.start.slice(0, 10)}T10:00`,
          }
        : {
            allDay: true,
            start: values.start.slice(0, 10),
            end: values.end.slice(0, 10) || values.start.slice(0, 10),
          },
    );
  };

  const focusFirstError = (errors: FieldErrors) => {
    const target =
      errors.start !== undefined
        ? 'event-start'
        : errors.end !== undefined
          ? 'event-end'
          : errors.calendarId !== undefined
            ? 'event-calendar'
            : null;
    if (target !== null) {
      window.requestAnimationFrame(() => document.getElementById(target)?.focus());
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    setFormError(null);
    const built = buildInput(values, calendars);
    if ('errors' in built) {
      setFieldErrors(built.errors);
      focusFirstError(built.errors);
      return;
    }
    setFieldErrors({});
    setPending(true);
    try {
      const saved = isEdit
        ? await updateEvent(initial.event.id, built.input)
        : await createEvent(built.input);
      onSaved(saved, initial.mode);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Roka could not save the event.');
      setPending(false);
    }
  };

  const handleDelete = async () => {
    if (!isEdit || pending) {
      return;
    }
    setFormError(null);
    setPending(true);
    try {
      const result = await deleteEvent(initial.event.id);
      onDeleted(initial.event, result);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Roka could not delete the event.');
      setPending(false);
    }
  };

  return (
    <>
      <Dialog.Title className="dialog-content__title">
        {isEdit ? 'Edit event' : 'New event'}
      </Dialog.Title>
      <Dialog.Description className="sr-only">
        {isEdit
          ? 'Change this event or delete it from your calendar.'
          : 'Add a timed or all-day event to your calendar.'}
      </Dialog.Description>

      <form className="event-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="event-form__field">
          <label className="event-form__label" htmlFor="event-title">
            Title
          </label>
          <input
            id="event-title"
            className="event-form__input"
            type="text"
            value={values.title}
            placeholder="Add title"
            autoComplete="off"
            onChange={(event) => update({ title: event.target.value })}
          />
        </div>

        <div className="event-form__switch-row">
          <span className="event-form__label" id="event-all-day-label">
            All day
          </span>
          <button
            id="event-all-day"
            type="button"
            role="switch"
            aria-checked={values.allDay}
            aria-labelledby="event-all-day-label"
            className="switch"
            onClick={toggleAllDay}
          >
            <span className="switch__thumb" aria-hidden="true" />
          </button>
        </div>

        <div className="event-form__dates">
          <div className="event-form__field">
            <label className="event-form__label" htmlFor="event-start">
              Start
            </label>
            <input
              id="event-start"
              className="event-form__input"
              type={values.allDay ? 'date' : 'datetime-local'}
              value={values.start}
              aria-invalid={fieldErrors.start !== undefined}
              aria-describedby={fieldErrors.start === undefined ? undefined : 'event-start-error'}
              onChange={(event) => update({ start: event.target.value })}
            />
            {fieldErrors.start === undefined ? null : (
              <p id="event-start-error" className="event-form__error" role="alert">
                {fieldErrors.start}
              </p>
            )}
          </div>
          <div className="event-form__field">
            <label className="event-form__label" htmlFor="event-end">
              End
            </label>
            <input
              id="event-end"
              className="event-form__input"
              type={values.allDay ? 'date' : 'datetime-local'}
              value={values.end}
              aria-invalid={fieldErrors.end !== undefined}
              aria-describedby={fieldErrors.end === undefined ? undefined : 'event-end-error'}
              onChange={(event) => update({ end: event.target.value })}
            />
            {fieldErrors.end === undefined ? null : (
              <p id="event-end-error" className="event-form__error" role="alert">
                {fieldErrors.end}
              </p>
            )}
          </div>
        </div>

        {!values.allDay && values.timezone !== displayTimezone ? (
          <p className="event-form__hint">Times are in {values.timezone}, the event time zone.</p>
        ) : null}

        <div className="event-form__field">
          <label className="event-form__label" htmlFor="event-calendar">
            Calendar
          </label>
          <select
            id="event-calendar"
            className="event-form__input event-form__select"
            value={values.calendarId}
            aria-invalid={fieldErrors.calendarId !== undefined}
            aria-describedby={
              fieldErrors.calendarId === undefined ? undefined : 'event-calendar-error'
            }
            onChange={(event) => update({ calendarId: event.target.value })}
          >
            {calendars.map((calendar) => (
              <option key={calendar.id} value={calendar.id}>
                {calendar.name}
              </option>
            ))}
          </select>
          {fieldErrors.calendarId === undefined ? null : (
            <p id="event-calendar-error" className="event-form__error" role="alert">
              {fieldErrors.calendarId}
            </p>
          )}
        </div>

        <div className="event-form__field">
          <label className="event-form__label" htmlFor="event-location">
            Location
          </label>
          <input
            id="event-location"
            className="event-form__input"
            type="text"
            value={values.location}
            placeholder="Add location"
            autoComplete="off"
            onChange={(event) => update({ location: event.target.value })}
          />
        </div>

        <div className="event-form__field">
          <label className="event-form__label" htmlFor="event-description">
            Description
          </label>
          <textarea
            id="event-description"
            className="event-form__input event-form__textarea"
            value={values.description}
            placeholder="Add description"
            rows={3}
            onChange={(event) => update({ description: event.target.value })}
          />
        </div>

        {formError === null ? null : (
          <p className="event-form__alert" role="alert">
            {formError}
          </p>
        )}

        <div className="event-form__footer">
          <Button
            variant="secondary"
            className="event-form__delete"
            disabled={!isEdit || pending}
            onClick={(event) => {
              event.preventDefault();
              void handleDelete();
            }}
          >
            Delete
          </Button>
          <div className="event-form__actions">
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

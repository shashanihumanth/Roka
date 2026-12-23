import { useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { DateTime } from 'luxon';
import {
  isValidIsoDate,
  type CalendarSummary,
  type EventRecord,
  type RecurrenceRule,
} from '@roka/core';
import {
  createEvent,
  deleteEvent,
  updateEvent,
  type DeleteEventResult,
  type EventWriteInput,
} from '../lib/api';
import { Button } from './ui/Button';

const DATETIME_FORMAT = "yyyy-MM-dd'T'HH:mm";

type RepeatChoice = 'never' | RecurrenceRule['frequency'];
type EndChoice = RecurrenceRule['end']['kind'];

const WEEKDAYS = [
  { value: 1, short: 'Mon', long: 'Monday' },
  { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' },
  { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 7, short: 'Sun', long: 'Sunday' },
] as const;

const FREQUENCY_UNITS: Record<RecurrenceRule['frequency'], string> = {
  daily: 'days',
  weekly: 'weeks',
  monthly: 'months',
  yearly: 'years',
};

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
  repeat: RepeatChoice;
  repeatInterval: string;
  weekdays: number[];
  endChoice: EndChoice;
  endDate: string;
  endCount: string;
}

interface FieldErrors {
  calendarId?: string;
  start?: string;
  end?: string;
  repeatInterval?: string;
  weekdays?: string;
  endDate?: string;
  endCount?: string;
}

function recurrenceFormValues(
  rule: RecurrenceRule | null,
): Pick<
  FormValues,
  'repeat' | 'repeatInterval' | 'weekdays' | 'endChoice' | 'endDate' | 'endCount'
> {
  if (rule === null) {
    return {
      repeat: 'never',
      repeatInterval: '1',
      weekdays: [],
      endChoice: 'never',
      endDate: '',
      endCount: '1',
    };
  }
  return {
    repeat: rule.frequency,
    repeatInterval: String(rule.interval),
    weekdays: rule.weekdays ?? [],
    endChoice: rule.end.kind,
    endDate: rule.end.kind === 'until' ? rule.end.date : '',
    endCount: rule.end.kind === 'after' ? String(rule.end.count) : '1',
  };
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
      ...recurrenceFormValues(null),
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
      ...recurrenceFormValues(event.recurrence),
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
    ...recurrenceFormValues(event.recurrence),
  };
}

function buildRecurrence(
  values: FormValues,
): { recurrence: RecurrenceRule | null } | { errors: FieldErrors } {
  if (values.repeat === 'never') {
    return { recurrence: null };
  }

  const errors: FieldErrors = {};
  const intervalText = values.repeatInterval.trim();
  const interval = Number(intervalText);
  if (!/^\d+$/.test(intervalText) || !Number.isInteger(interval) || interval < 1) {
    errors.repeatInterval = 'Enter a whole number of at least 1.';
  }

  let weekdays: number[] | null = null;
  if (values.repeat === 'weekly') {
    if (values.weekdays.length === 0) {
      errors.weekdays = 'Choose at least one weekday.';
    } else {
      weekdays = [...values.weekdays].sort((left, right) => left - right);
    }
  }

  let end: RecurrenceRule['end'];
  if (values.endChoice === 'until') {
    if (!isValidIsoDate(values.endDate)) {
      errors.endDate = 'Enter a valid end date.';
    } else if (values.endDate < values.start.slice(0, 10)) {
      errors.endDate = 'End date must be on or after the series start date.';
    }
    end = { kind: 'until', date: values.endDate };
  } else if (values.endChoice === 'after') {
    const countText = values.endCount.trim();
    const count = Number(countText);
    if (!/^\d+$/.test(countText) || !Number.isInteger(count) || count < 1) {
      errors.endCount = 'Enter a whole number of at least 1.';
    }
    end = { kind: 'after', count };
  } else {
    end = { kind: 'never' };
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }
  return {
    recurrence: { frequency: values.repeat, interval, weekdays, end },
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
    const recurrence = buildRecurrence(values);
    if ('errors' in recurrence) {
      return { errors: recurrence.errors };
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
        recurrence: recurrence.recurrence,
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
  const recurrence = buildRecurrence(values);
  if ('errors' in recurrence) {
    return { errors: recurrence.errors };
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
      recurrence: recurrence.recurrence,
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

  const changeRepeat = (repeat: RepeatChoice) => {
    setValues((current) => {
      if (repeat !== 'weekly' || current.weekdays.length > 0) {
        return { ...current, repeat };
      }
      const startDate = DateTime.fromISO(current.start.slice(0, 10), { zone: 'utc' });
      return {
        ...current,
        repeat,
        weekdays: startDate.isValid ? [startDate.weekday] : current.weekdays,
      };
    });
  };

  const changeEndChoice = (endChoice: EndChoice) => {
    setValues((current) => {
      if (endChoice === 'until' && current.endDate === '') {
        return { ...current, endChoice, endDate: current.start.slice(0, 10) };
      }
      return { ...current, endChoice };
    });
  };

  const toggleWeekday = (weekday: number) => {
    setValues((current) => ({
      ...current,
      weekdays: current.weekdays.includes(weekday)
        ? current.weekdays.filter((value) => value !== weekday)
        : [...current.weekdays, weekday].sort((left, right) => left - right),
    }));
  };

  const focusFirstError = (errors: FieldErrors) => {
    const target =
      errors.start !== undefined
        ? 'event-start'
        : errors.end !== undefined
          ? 'event-end'
          : errors.repeatInterval !== undefined
            ? 'event-repeat-interval'
            : errors.weekdays !== undefined
              ? 'event-weekday-1'
              : errors.endDate !== undefined
                ? 'event-repeat-end-date'
                : errors.endCount !== undefined
                  ? 'event-repeat-count'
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
          <label className="event-form__label" htmlFor="event-repeat">
            Repeat
          </label>
          <select
            id="event-repeat"
            className="event-form__input event-form__select"
            value={values.repeat}
            onChange={(event) => changeRepeat(event.target.value as RepeatChoice)}
          >
            <option value="never">Never</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </div>

        {values.repeat === 'never' ? null : (
          <div className="event-form__repeat">
            <div className="event-form__repeat-row">
              <div className="event-form__field">
                <label className="event-form__label" htmlFor="event-repeat-interval">
                  Every
                </label>
                <div className="event-form__input-row">
                  <input
                    id="event-repeat-interval"
                    className="event-form__input event-form__input--number"
                    type="number"
                    min={1}
                    step={1}
                    value={values.repeatInterval}
                    aria-invalid={fieldErrors.repeatInterval !== undefined}
                    aria-describedby={
                      fieldErrors.repeatInterval === undefined
                        ? undefined
                        : 'event-repeat-interval-error'
                    }
                    onChange={(event) => update({ repeatInterval: event.target.value })}
                  />
                  <span className="event-form__unit">{FREQUENCY_UNITS[values.repeat]}</span>
                </div>
                {fieldErrors.repeatInterval === undefined ? null : (
                  <p id="event-repeat-interval-error" className="event-form__error" role="alert">
                    {fieldErrors.repeatInterval}
                  </p>
                )}
              </div>

              <div className="event-form__field">
                <label className="event-form__label" htmlFor="event-repeat-end">
                  Ends
                </label>
                <select
                  id="event-repeat-end"
                  className="event-form__input event-form__select"
                  value={values.endChoice}
                  onChange={(event) => changeEndChoice(event.target.value as EndChoice)}
                >
                  <option value="never">Never</option>
                  <option value="until">On a date</option>
                  <option value="after">After</option>
                </select>
              </div>
            </div>

            {values.repeat === 'weekly' ? (
              <div
                className="event-form__field"
                role="group"
                aria-labelledby="event-repeat-weekdays-label"
                aria-describedby={
                  fieldErrors.weekdays === undefined ? undefined : 'event-weekday-error'
                }
              >
                <span className="event-form__label" id="event-repeat-weekdays-label">
                  Repeat on
                </span>
                <div className="event-form__weekdays">
                  {WEEKDAYS.map((weekday) => (
                    <label key={weekday.value} className="event-form__weekday">
                      <input
                        id={`event-weekday-${weekday.value}`}
                        type="checkbox"
                        checked={values.weekdays.includes(weekday.value)}
                        aria-label={weekday.long}
                        onChange={() => toggleWeekday(weekday.value)}
                      />
                      <span aria-hidden="true">{weekday.short}</span>
                    </label>
                  ))}
                </div>
                {fieldErrors.weekdays === undefined ? null : (
                  <p id="event-weekday-error" className="event-form__error" role="alert">
                    {fieldErrors.weekdays}
                  </p>
                )}
              </div>
            ) : null}

            {values.endChoice === 'until' ? (
              <div className="event-form__field event-form__repeat-detail">
                <label className="event-form__label" htmlFor="event-repeat-end-date">
                  End date
                </label>
                <input
                  id="event-repeat-end-date"
                  className="event-form__input"
                  type="date"
                  value={values.endDate}
                  aria-invalid={fieldErrors.endDate !== undefined}
                  aria-describedby={
                    fieldErrors.endDate === undefined ? undefined : 'event-repeat-end-date-error'
                  }
                  onChange={(event) => update({ endDate: event.target.value })}
                />
                {fieldErrors.endDate === undefined ? null : (
                  <p id="event-repeat-end-date-error" className="event-form__error" role="alert">
                    {fieldErrors.endDate}
                  </p>
                )}
              </div>
            ) : null}

            {values.endChoice === 'after' ? (
              <div className="event-form__field event-form__repeat-detail">
                <label className="event-form__label" htmlFor="event-repeat-count">
                  After
                </label>
                <div className="event-form__input-row">
                  <input
                    id="event-repeat-count"
                    className="event-form__input event-form__input--number"
                    type="number"
                    min={1}
                    step={1}
                    value={values.endCount}
                    aria-invalid={fieldErrors.endCount !== undefined}
                    aria-describedby={
                      fieldErrors.endCount === undefined ? undefined : 'event-repeat-count-error'
                    }
                    onChange={(event) => update({ endCount: event.target.value })}
                  />
                  <span className="event-form__unit">occurrences</span>
                </div>
                {fieldErrors.endCount === undefined ? null : (
                  <p id="event-repeat-count-error" className="event-form__error" role="alert">
                    {fieldErrors.endCount}
                  </p>
                )}
              </div>
            ) : null}
          </div>
        )}

        {isEdit && values.repeat !== 'never' ? (
          <p className="event-form__hint">
            Changes to a repeating event apply to all of its occurrences.
          </p>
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

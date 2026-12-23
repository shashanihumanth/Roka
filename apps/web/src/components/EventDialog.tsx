import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { DateTime } from 'luxon';
import {
  isValidIsoDate,
  type CalendarSummary,
  type EventOccurrence,
  type EventRecord,
  type OccurrenceScope,
  type RecurrenceRule,
} from '@roka/core';
import {
  createEvent,
  deleteEvent,
  updateEvent,
  type DeleteEventResult,
  type EventPatchInput,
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
  | { mode: 'edit'; event: EventRecord; occurrence?: EventOccurrence | null };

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
  const occurrence = initial.occurrence;
  if (event.kind === 'timed') {
    const timing = occurrence?.kind === 'timed' ? occurrence : event;
    const start = DateTime.fromISO(timing.startUtc, { zone: 'utc' }).setZone(event.timezone);
    const end = DateTime.fromISO(timing.endUtc, { zone: 'utc' }).setZone(event.timezone);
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

  const timing = occurrence?.kind === 'all_day' ? occurrence : event;
  const inclusiveEnd =
    DateTime.fromISO(timing.endDate, { zone: 'utc' }).minus({ days: 1 }).toISODate() ??
    timing.startDate;
  return {
    title: event.title,
    calendarId: event.calendarId,
    allDay: true,
    start: timing.startDate,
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

function recurrenceValuesChanged(values: FormValues, baseline: FormValues): boolean {
  return (
    values.repeat !== baseline.repeat ||
    values.repeatInterval !== baseline.repeatInterval ||
    values.weekdays.join(',') !== baseline.weekdays.join(',') ||
    values.endChoice !== baseline.endChoice ||
    (values.endChoice === 'until' && values.endDate !== baseline.endDate) ||
    (values.endChoice === 'after' && values.endCount !== baseline.endCount)
  );
}

function dayDifference(fromDate: string, toDate: string): number {
  const from = DateTime.fromISO(fromDate, { zone: 'utc' });
  const to = DateTime.fromISO(toDate, { zone: 'utc' });
  return Math.round(to.diff(from, 'days').days);
}

type TimingPatch =
  | { kind: 'timed'; startUtc: string; endUtc: string }
  | { kind: 'all_day'; startDate: string; endDate: string };

/** Shifts the series master by the same change made to the chosen occurrence. */
function allEventsTimingPatch(
  master: EventRecord,
  values: FormValues,
  baseline: FormValues,
): TimingPatch | null {
  const zone = master.kind === 'timed' ? master.timezone : values.timezone;
  if (values.allDay === baseline.allDay) {
    if (!values.allDay) {
      if (master.kind !== 'timed') {
        return null;
      }
      const beforeStart = DateTime.fromFormat(baseline.start, DATETIME_FORMAT, { zone });
      const beforeEnd = DateTime.fromFormat(baseline.end, DATETIME_FORMAT, { zone });
      const currentStart = DateTime.fromFormat(values.start, DATETIME_FORMAT, { zone });
      const currentEnd = DateTime.fromFormat(values.end, DATETIME_FORMAT, { zone });
      if (
        !beforeStart.isValid ||
        !beforeEnd.isValid ||
        !currentStart.isValid ||
        !currentEnd.isValid
      ) {
        return null;
      }
      const startDelta = currentStart.toMillis() - beforeStart.toMillis();
      const endDelta = currentEnd.toMillis() - beforeEnd.toMillis();
      const newStart = DateTime.fromMillis(
        DateTime.fromISO(master.startUtc, { zone: 'utc' }).toMillis() + startDelta,
        { zone: 'utc' },
      ).toISO();
      const newEnd = DateTime.fromMillis(
        DateTime.fromISO(master.endUtc, { zone: 'utc' }).toMillis() + endDelta,
        { zone: 'utc' },
      ).toISO();
      if (newStart === null || newEnd === null) {
        return null;
      }
      return { kind: 'timed', startUtc: newStart, endUtc: newEnd };
    }
    if (master.kind !== 'all_day') {
      return null;
    }
    const newStart = DateTime.fromISO(master.startDate, { zone: 'utc' })
      .plus({ days: dayDifference(baseline.start, values.start) })
      .toISODate();
    const newEnd = DateTime.fromISO(master.endDate, { zone: 'utc' })
      .plus({ days: dayDifference(baseline.end, values.end) })
      .toISODate();
    if (newStart === null || newEnd === null) {
      return null;
    }
    return { kind: 'all_day', startDate: newStart, endDate: newEnd };
  }

  if (values.allDay) {
    const baselineStart = DateTime.fromFormat(baseline.start, DATETIME_FORMAT, { zone });
    const baselineDate = baselineStart.isValid ? baselineStart.toISODate() : null;
    const masterDate =
      master.kind === 'timed'
        ? DateTime.fromISO(master.startUtc, { zone: 'utc' }).setZone(zone).toISODate()
        : master.startDate;
    if (baselineDate === null || masterDate === null) {
      return null;
    }
    const newStart = DateTime.fromISO(masterDate, { zone: 'utc' })
      .plus({ days: dayDifference(baselineDate, values.start) })
      .toISODate();
    const endExclusive = DateTime.fromISO(values.end, { zone: 'utc' })
      .plus({ days: 1 })
      .toISODate();
    if (newStart === null || endExclusive === null) {
      return null;
    }
    const spanDays = dayDifference(values.start, endExclusive);
    const newEnd = DateTime.fromISO(newStart, { zone: 'utc' }).plus({ days: spanDays }).toISODate();
    if (newEnd === null) {
      return null;
    }
    return { kind: 'all_day', startDate: newStart, endDate: newEnd };
  }

  const masterDate =
    master.kind === 'all_day'
      ? master.startDate
      : DateTime.fromISO(master.startUtc, { zone: 'utc' }).setZone(zone).toISODate();
  if (masterDate === null) {
    return null;
  }
  const newDate = DateTime.fromISO(masterDate, { zone: 'utc' })
    .plus({ days: dayDifference(baseline.start, values.start.slice(0, 10)) })
    .toISODate();
  const currentStart = DateTime.fromFormat(values.start, DATETIME_FORMAT, { zone });
  const currentEnd = DateTime.fromFormat(values.end, DATETIME_FORMAT, { zone });
  if (newDate === null || !currentStart.isValid || !currentEnd.isValid) {
    return null;
  }
  const newStart = DateTime.fromISO(`${newDate}T${values.start.slice(11)}`, { zone });
  if (!newStart.isValid) {
    return null;
  }
  const newEnd = newStart.plus({ milliseconds: currentEnd.toMillis() - currentStart.toMillis() });
  const startUtc = newStart.toUTC().toISO();
  const endUtc = newEnd.toUTC().toISO();
  if (startUtc === null || endUtc === null) {
    return null;
  }
  return { kind: 'timed', startUtc, endUtc };
}

function allEventsPatch(
  master: EventRecord,
  values: FormValues,
  baseline: FormValues,
  built: EventWriteInput,
): EventPatchInput {
  const patch: EventPatchInput = {
    calendarId: built.calendarId,
    title: built.title,
    description: built.description,
    location: built.location,
  };
  if (recurrenceValuesChanged(values, baseline)) {
    patch.recurrence = built.recurrence;
  }
  const timingChanged =
    values.allDay !== baseline.allDay ||
    values.start !== baseline.start ||
    values.end !== baseline.end;
  if (!timingChanged) {
    return patch;
  }
  const timing = allEventsTimingPatch(master, values, baseline);
  return timing === null ? patch : { ...patch, ...timing };
}

function followingPatch(
  values: FormValues,
  baseline: FormValues,
  built: EventWriteInput,
): EventPatchInput {
  const timing: TimingPatch =
    built.kind === 'timed'
      ? { kind: 'timed', startUtc: built.startUtc, endUtc: built.endUtc }
      : { kind: 'all_day', startDate: built.startDate, endDate: built.endDate };
  const patch = {
    calendarId: built.calendarId,
    title: built.title,
    description: built.description,
    location: built.location,
    ...timing,
  } as EventPatchInput;
  if (recurrenceValuesChanged(values, baseline)) {
    patch.recurrence = built.recurrence;
  }
  return patch;
}

function detachedCountNote(count: number): string | null {
  if (count <= 0) {
    return null;
  }
  return count === 1
    ? '1 detached event is not affected.'
    : `${count} detached events are not affected.`;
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
  const [scopePrompt, setScopePrompt] = useState<'save' | 'delete' | null>(null);
  const baselineRef = useRef<FormValues | null>(null);
  if (baselineRef.current === null) {
    baselineRef.current = { ...values };
  }
  const baseline = baselineRef.current;
  const isEdit = initial.mode === 'edit';
  const isSeriesEdit = isEdit && initial.mode === 'edit' && initial.event.isSeries;
  const occurrenceDate = baseline.start.slice(0, 10);

  useEffect(() => {
    if (scopePrompt !== null) {
      window.requestAnimationFrame(() => document.getElementById('scope-this')?.focus());
    }
  }, [scopePrompt]);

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
    if (isSeriesEdit) {
      setScopePrompt('save');
      return;
    }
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
    if (isSeriesEdit) {
      setScopePrompt('delete');
      return;
    }
    setPending(true);
    try {
      const result = await deleteEvent(initial.event.id);
      onDeleted(initial.event, result);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Roka could not delete the event.');
      setPending(false);
    }
  };

  const saveForScope = async (scope: OccurrenceScope) => {
    if (pending || !isEdit) {
      return;
    }
    setFormError(null);
    const built = buildInput(values, calendars);
    if ('errors' in built) {
      setScopePrompt(null);
      setFieldErrors(built.errors);
      focusFirstError(built.errors);
      return;
    }
    setPending(true);
    try {
      const saved =
        scope === 'this'
          ? await updateEvent(
              initial.event.id,
              { ...built.input, recurrence: null },
              'this',
              occurrenceDate,
            )
          : scope === 'following'
            ? await updateEvent(
                initial.event.id,
                followingPatch(values, baseline, built.input),
                'following',
                occurrenceDate,
              )
            : await updateEvent(
                initial.event.id,
                allEventsPatch(initial.event, values, baseline, built.input),
                'all',
                occurrenceDate,
              );
      onSaved(saved, 'edit');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Roka could not save the event.');
      setPending(false);
    }
  };

  const deleteForScope = async (scope: OccurrenceScope) => {
    if (pending || !isEdit) {
      return;
    }
    setFormError(null);
    setPending(true);
    try {
      const result = await deleteEvent(initial.event.id, scope, occurrenceDate);
      onDeleted(initial.event, result);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Roka could not delete the event.');
      setPending(false);
    }
  };

  const cancelScopePrompt = () => {
    const returnId = scopePrompt === 'save' ? 'event-save' : 'event-delete';
    setScopePrompt(null);
    window.requestAnimationFrame(() => document.getElementById(returnId)?.focus());
  };

  if (scopePrompt !== null) {
    const count = initial.mode === 'edit' ? initial.event.detachedEventCount : 0;
    const note = detachedCountNote(count);
    return (
      <>
        <Dialog.Title className="dialog-content__title">
          {scopePrompt === 'save' ? 'Apply changes to repeating events' : 'Delete repeating event'}
        </Dialog.Title>
        <Dialog.Description className="sr-only">
          {scopePrompt === 'save'
            ? 'Choose which occurrences of this series should change.'
            : 'Choose which occurrences of this series should be deleted.'}
        </Dialog.Description>
        <div className="scope-prompt">
          <p className="scope-prompt__question">
            {scopePrompt === 'save'
              ? 'Which events should change?'
              : 'Which events should be deleted?'}
          </p>
          <div className="scope-prompt__options">
            <Button
              id="scope-this"
              variant="secondary"
              className="scope-prompt__option"
              disabled={pending}
              onClick={() => {
                if (scopePrompt === 'save') {
                  void saveForScope('this');
                } else {
                  void deleteForScope('this');
                }
              }}
            >
              This event
            </Button>
            <Button
              variant="secondary"
              className="scope-prompt__option"
              disabled={pending}
              onClick={() => {
                if (scopePrompt === 'save') {
                  void saveForScope('following');
                } else {
                  void deleteForScope('following');
                }
              }}
            >
              This and following events
            </Button>
            <Button
              variant="secondary"
              className="scope-prompt__option"
              disabled={pending}
              onClick={() => {
                if (scopePrompt === 'save') {
                  void saveForScope('all');
                } else {
                  void deleteForScope('all');
                }
              }}
            >
              All events
            </Button>
          </div>
          {note === null ? null : <p className="scope-prompt__note">{note}</p>}
          {formError === null ? null : (
            <p className="form__alert" role="alert">
              {formError}
            </p>
          )}
          <div className="form__footer form__footer--end">
            <Button variant="secondary" disabled={pending} onClick={cancelScopePrompt}>
              Cancel
            </Button>
          </div>
        </div>
      </>
    );
  }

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

      <form className="form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="form__field">
          <label className="form__label" htmlFor="event-title">
            Title
          </label>
          <input
            id="event-title"
            className="form__input"
            type="text"
            value={values.title}
            placeholder="Add title"
            autoComplete="off"
            onChange={(event) => update({ title: event.target.value })}
          />
        </div>

        <div className="form__switch-row">
          <span className="form__label" id="event-all-day-label">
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

        <div className="form__dates">
          <div className="form__field">
            <label className="form__label" htmlFor="event-start">
              Start
            </label>
            <input
              id="event-start"
              className="form__input"
              type={values.allDay ? 'date' : 'datetime-local'}
              value={values.start}
              aria-invalid={fieldErrors.start !== undefined}
              aria-describedby={fieldErrors.start === undefined ? undefined : 'event-start-error'}
              onChange={(event) => update({ start: event.target.value })}
            />
            {fieldErrors.start === undefined ? null : (
              <p id="event-start-error" className="form__error" role="alert">
                {fieldErrors.start}
              </p>
            )}
          </div>
          <div className="form__field">
            <label className="form__label" htmlFor="event-end">
              End
            </label>
            <input
              id="event-end"
              className="form__input"
              type={values.allDay ? 'date' : 'datetime-local'}
              value={values.end}
              aria-invalid={fieldErrors.end !== undefined}
              aria-describedby={fieldErrors.end === undefined ? undefined : 'event-end-error'}
              onChange={(event) => update({ end: event.target.value })}
            />
            {fieldErrors.end === undefined ? null : (
              <p id="event-end-error" className="form__error" role="alert">
                {fieldErrors.end}
              </p>
            )}
          </div>
        </div>

        {!values.allDay && values.timezone !== displayTimezone ? (
          <p className="form__hint">Times are in {values.timezone}, the event time zone.</p>
        ) : null}

        <div className="form__field">
          <label className="form__label" htmlFor="event-repeat">
            Repeat
          </label>
          <select
            id="event-repeat"
            className="form__input form__select"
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
          <div className="form__repeat">
            <div className="form__repeat-row">
              <div className="form__field">
                <label className="form__label" htmlFor="event-repeat-interval">
                  Every
                </label>
                <div className="form__input-row">
                  <input
                    id="event-repeat-interval"
                    className="form__input form__input--number"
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
                  <span className="form__unit">{FREQUENCY_UNITS[values.repeat]}</span>
                </div>
                {fieldErrors.repeatInterval === undefined ? null : (
                  <p id="event-repeat-interval-error" className="form__error" role="alert">
                    {fieldErrors.repeatInterval}
                  </p>
                )}
              </div>

              <div className="form__field">
                <label className="form__label" htmlFor="event-repeat-end">
                  Ends
                </label>
                <select
                  id="event-repeat-end"
                  className="form__input form__select"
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
                className="form__field"
                role="group"
                aria-labelledby="event-repeat-weekdays-label"
                aria-describedby={
                  fieldErrors.weekdays === undefined ? undefined : 'event-weekday-error'
                }
              >
                <span className="form__label" id="event-repeat-weekdays-label">
                  Repeat on
                </span>
                <div className="form__weekdays">
                  {WEEKDAYS.map((weekday) => (
                    <label key={weekday.value} className="form__weekday">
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
                  <p id="event-weekday-error" className="form__error" role="alert">
                    {fieldErrors.weekdays}
                  </p>
                )}
              </div>
            ) : null}

            {values.endChoice === 'until' ? (
              <div className="form__field form__repeat-detail">
                <label className="form__label" htmlFor="event-repeat-end-date">
                  End date
                </label>
                <input
                  id="event-repeat-end-date"
                  className="form__input"
                  type="date"
                  value={values.endDate}
                  aria-invalid={fieldErrors.endDate !== undefined}
                  aria-describedby={
                    fieldErrors.endDate === undefined ? undefined : 'event-repeat-end-date-error'
                  }
                  onChange={(event) => update({ endDate: event.target.value })}
                />
                {fieldErrors.endDate === undefined ? null : (
                  <p id="event-repeat-end-date-error" className="form__error" role="alert">
                    {fieldErrors.endDate}
                  </p>
                )}
              </div>
            ) : null}

            {values.endChoice === 'after' ? (
              <div className="form__field form__repeat-detail">
                <label className="form__label" htmlFor="event-repeat-count">
                  After
                </label>
                <div className="form__input-row">
                  <input
                    id="event-repeat-count"
                    className="form__input form__input--number"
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
                  <span className="form__unit">occurrences</span>
                </div>
                {fieldErrors.endCount === undefined ? null : (
                  <p id="event-repeat-count-error" className="form__error" role="alert">
                    {fieldErrors.endCount}
                  </p>
                )}
              </div>
            ) : null}
          </div>
        )}

        {isEdit && values.repeat !== 'never' ? (
          <p className="form__hint">
            Changes to a repeating event apply to all of its occurrences.
          </p>
        ) : null}

        <div className="form__field">
          <label className="form__label" htmlFor="event-calendar">
            Calendar
          </label>
          <select
            id="event-calendar"
            className="form__input form__select"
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
            <p id="event-calendar-error" className="form__error" role="alert">
              {fieldErrors.calendarId}
            </p>
          )}
        </div>

        <div className="form__field">
          <label className="form__label" htmlFor="event-location">
            Location
          </label>
          <input
            id="event-location"
            className="form__input"
            type="text"
            value={values.location}
            placeholder="Add location"
            autoComplete="off"
            onChange={(event) => update({ location: event.target.value })}
          />
        </div>

        <div className="form__field">
          <label className="form__label" htmlFor="event-description">
            Description
          </label>
          <textarea
            id="event-description"
            className="form__input form__textarea"
            value={values.description}
            placeholder="Add description"
            rows={3}
            onChange={(event) => update({ description: event.target.value })}
          />
        </div>

        {formError === null ? null : (
          <p className="form__alert" role="alert">
            {formError}
          </p>
        )}

        <div className="form__footer">
          <Button
            id="event-delete"
            variant="secondary"
            className="form__delete"
            disabled={!isEdit || pending}
            onClick={(event) => {
              event.preventDefault();
              void handleDelete();
            }}
          >
            Delete
          </Button>
          <div className="form__actions">
            <Button variant="secondary" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
            <Button
              id="event-save"
              variant="primary"
              type="submit"
              disabled={pending}
              aria-busy={pending}
            >
              Save
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

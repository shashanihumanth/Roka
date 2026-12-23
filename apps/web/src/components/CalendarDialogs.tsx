import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CALENDAR_COLOR_TOKENS, type CalendarColorToken, type CalendarSummary } from '@roka/core';
import { createCalendar, deleteCalendar, updateCalendar } from '../lib/api';
import { Button } from './ui/Button';

const COLOR_LABELS: Record<CalendarColorToken, string> = {
  blue: 'Blue',
  green: 'Green',
  amber: 'Amber',
  violet: 'Violet',
};

const NAME_ERROR = 'Enter a name from 1 to 80 characters.';

export type CalendarDialogState =
  | { kind: 'create'; opener: HTMLElement | null }
  | { kind: 'rename'; calendar: CalendarSummary; opener: HTMLElement | null }
  | { kind: 'recolor'; calendar: CalendarSummary; opener: HTMLElement | null }
  | { kind: 'delete'; calendar: CalendarSummary; opener: HTMLElement | null }
  | { kind: 'last-calendar'; opener: HTMLElement | null };

interface CalendarDialogsProps {
  state: CalendarDialogState | null;
  calendars: CalendarSummary[];
  onClose: () => void;
  onChanged: (message: string) => void;
  onDeleted: (removedEvents: number) => void;
}

export function CalendarDialogs({
  state,
  calendars,
  onClose,
  onChanged,
  onDeleted,
}: CalendarDialogsProps) {
  const openerRef = useRef<HTMLElement | null>(null);
  if (state !== null) {
    openerRef.current = state.opener;
  }
  const deletedRef = useRef(false);
  useEffect(() => {
    if (state !== null) {
      deletedRef.current = false;
    }
  }, [state]);

  const restoreFocus = (event: Event) => {
    event.preventDefault();
    window.requestAnimationFrame(() => {
      const target = openerRef.current;
      if (!deletedRef.current && target !== null && target.isConnected) {
        target.focus();
        return;
      }
      document.querySelector<HTMLElement>('[aria-label="New calendar"]')?.focus();
    });
  };

  const handleDeleted = (removedEvents: number) => {
    deletedRef.current = true;
    onDeleted(removedEvents);
  };

  return (
    <Dialog.Root
      open={state !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content calendar-dialog" onCloseAutoFocus={restoreFocus}>
          {state === null ? null : state.kind === 'create' ? (
            <CreateCalendarForm
              key="create"
              calendars={calendars}
              onCancel={onClose}
              onChanged={onChanged}
            />
          ) : state.kind === 'rename' ? (
            <RenameCalendarForm
              key={`rename-${state.calendar.id}`}
              calendar={state.calendar}
              onCancel={onClose}
              onChanged={onChanged}
            />
          ) : state.kind === 'recolor' ? (
            <RecolourCalendarForm
              key={`recolor-${state.calendar.id}`}
              calendar={state.calendar}
              onCancel={onClose}
              onChanged={onChanged}
            />
          ) : state.kind === 'delete' ? (
            <DeleteCalendarForm
              key={`delete-${state.calendar.id}`}
              calendar={state.calendar}
              onCancel={onClose}
              onDeleted={handleDeleted}
            />
          ) : (
            <LastCalendarDialogContent key="last-calendar" onClose={onClose} />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function nextCalendarColor(calendars: CalendarSummary[]): CalendarColorToken {
  const used = new Set(calendars.map((calendar) => calendar.color));
  return CALENDAR_COLOR_TOKENS.find((token) => !used.has(token)) ?? 'blue';
}

interface PaletteProps {
  name: string;
  value: CalendarColorToken;
  onChange: (color: CalendarColorToken) => void;
}

function CalendarPalette({ name, value, onChange }: PaletteProps) {
  return (
    <fieldset className="palette">
      <legend className="form__label">Colour</legend>
      <div className="palette__options">
        {CALENDAR_COLOR_TOKENS.map((token) => (
          <label key={token} className="palette__option">
            <input
              className="palette__input"
              type="radio"
              name={name}
              value={token}
              checked={value === token}
              onChange={() => onChange(token)}
            />
            <span className="palette__indicator" aria-hidden="true" />
            <span className="calendar-dot" data-color={token} aria-hidden="true" />
            <span className="palette__label">{COLOR_LABELS[token]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface ChangeFormProps {
  onCancel: () => void;
  onChanged: (message: string) => void;
}

function CreateCalendarForm({
  calendars,
  onCancel,
  onChanged,
}: ChangeFormProps & { calendars: CalendarSummary[] }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<CalendarColorToken>(() => nextCalendarColor(calendars));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) {
      setError(NAME_ERROR);
      return;
    }
    setError(null);
    setPending(true);
    try {
      await createCalendar({ name: trimmed, color, visible: true });
      onChanged('Calendar created.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Roka could not create the calendar.');
      setPending(false);
    }
  };

  return (
    <>
      <Dialog.Title className="dialog-content__title">New calendar</Dialog.Title>
      <Dialog.Description className="sr-only">
        Create a calendar with a name and a colour.
      </Dialog.Description>
      <form className="form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="form__field">
          <label className="form__label" htmlFor="calendar-name">
            Name
          </label>
          <input
            id="calendar-name"
            className="form__input"
            type="text"
            value={name}
            placeholder="Add calendar name"
            autoComplete="off"
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : 'calendar-error'}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <CalendarPalette name="calendar-colour" value={color} onChange={setColor} />
        {error === null ? null : (
          <p id="calendar-error" className="form__error" role="alert">
            {error}
          </p>
        )}
        <div className="form__footer form__footer--end">
          <div className="form__actions">
            <Button variant="secondary" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={pending} aria-busy={pending}>
              Create calendar
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

function RenameCalendarForm({
  calendar,
  onCancel,
  onChanged,
}: ChangeFormProps & { calendar: CalendarSummary }) {
  const [name, setName] = useState(calendar.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) {
      setError(NAME_ERROR);
      return;
    }
    setError(null);
    setPending(true);
    try {
      await updateCalendar(calendar.id, { name: trimmed });
      onChanged('Calendar renamed.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Roka could not rename the calendar.');
      setPending(false);
    }
  };

  return (
    <>
      <Dialog.Title className="dialog-content__title">Rename calendar</Dialog.Title>
      <Dialog.Description className="sr-only">
        Enter a new name for {calendar.name}.
      </Dialog.Description>
      <form className="form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="form__field">
          <label className="form__label" htmlFor="calendar-name">
            Name
          </label>
          <input
            id="calendar-name"
            className="form__input"
            type="text"
            value={name}
            autoComplete="off"
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : 'calendar-error'}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        {error === null ? null : (
          <p id="calendar-error" className="form__error" role="alert">
            {error}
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

function RecolourCalendarForm({
  calendar,
  onCancel,
  onChanged,
}: ChangeFormProps & { calendar: CalendarSummary }) {
  const [color, setColor] = useState<CalendarColorToken>(calendar.color);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      await updateCalendar(calendar.id, { color });
      onChanged('Calendar colour changed.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Roka could not change the colour.');
      setPending(false);
    }
  };

  return (
    <>
      <Dialog.Title className="dialog-content__title">Change calendar colour</Dialog.Title>
      <Dialog.Description className="sr-only">
        Choose a colour for {calendar.name}.
      </Dialog.Description>
      <form className="form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <CalendarPalette name="calendar-colour" value={color} onChange={setColor} />
        {error === null ? null : (
          <p className="form__alert" role="alert">
            {error}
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

function DeleteCalendarForm({
  calendar,
  onCancel,
  onDeleted,
}: {
  calendar: CalendarSummary;
  onCancel: () => void;
  onDeleted: (removedEvents: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const result = await deleteCalendar(calendar.id);
      onDeleted(result.removedEvents);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Roka could not delete the calendar.');
      setPending(false);
    }
  };

  const eventLabel = calendar.eventCount === 1 ? 'stored event' : 'stored events';

  return (
    <>
      <Dialog.Title className="dialog-content__title">Delete calendar</Dialog.Title>
      <Dialog.Description className="calendar-dialog__body">
        Delete “{calendar.name}”? This permanently deletes {calendar.eventCount} {eventLabel} from
        it. This cannot be undone.
      </Dialog.Description>
      <form className="form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        {error === null ? null : (
          <p className="form__alert" role="alert">
            {error}
          </p>
        )}
        <div className="form__footer form__footer--end">
          <div className="form__actions">
            <Button variant="secondary" disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={pending} aria-busy={pending}>
              Delete calendar
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

function LastCalendarDialogContent({ onClose }: { onClose: () => void }) {
  return (
    <>
      <Dialog.Title className="dialog-content__title">Can't delete your only calendar</Dialog.Title>
      <Dialog.Description className="calendar-dialog__body">
        Roka needs at least one calendar so new events have somewhere to go. Create another calendar
        first.
      </Dialog.Description>
      <div className="form__footer form__footer--end">
        <div className="form__actions">
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </>
  );
}

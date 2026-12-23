import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { CalendarSummary } from '@roka/core';
import { exportAllCalendarsFile, exportCalendarFile, type ExportDownload } from '../lib/api';
import { saveDownload } from '../lib/download';
import { Button } from './ui/Button';

interface ExportDialogProps {
  open: boolean;
  calendars: CalendarSummary[];
  opener: HTMLElement | null;
  onClose: () => void;
  onAnnounce: (message: string) => void;
}

export function ExportDialog({ open, calendars, opener, onClose, onAnnounce }: ExportDialogProps) {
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
    document.getElementById('sidebar-export')?.focus();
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
        <Dialog.Content
          className="dialog-content calendar-dialog export-dialog"
          onCloseAutoFocus={restoreFocus}
        >
          <ExportBody calendars={calendars} onClose={onClose} onAnnounce={onAnnounce} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ExportBodyProps {
  calendars: CalendarSummary[];
  onClose: () => void;
  onAnnounce: (message: string) => void;
}

function ExportBody({ calendars, onClose, onAnnounce }: ExportBodyProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const runExport = async (
    key: string,
    request: () => Promise<ExportDownload>,
    success: (filename: string) => string,
    fallbackError: string,
  ) => {
    if (pending !== null) {
      return;
    }
    setError(null);
    setPending(key);
    try {
      const file = await request();
      saveDownload(file);
      onAnnounce(success(file.filename));
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : fallbackError);
      setPending(null);
    }
  };

  return (
    <>
      <Dialog.Title className="dialog-content__title">Export calendars</Dialog.Title>
      <Dialog.Description className="calendar-dialog__body">
        Download one calendar as an .ics file, or all calendars as a .zip with one .ics file for
        each calendar. Colours and settings are not included.
      </Dialog.Description>
      <ul className="export-dialog__list">
        {calendars.map((calendar) => (
          <li key={calendar.id} className="export-dialog__row">
            <span className="calendar-dot" data-color={calendar.color} aria-hidden="true" />
            <span className="export-dialog__name">{calendar.name}</span>
            <Button
              variant="secondary"
              aria-label={`Export ${calendar.name}`}
              disabled={pending !== null}
              onClick={() =>
                void runExport(
                  calendar.id,
                  () => exportCalendarFile(calendar.id),
                  (filename) => `Exported ${calendar.name} as ${filename}.`,
                  'Roka could not export that calendar.',
                )
              }
            >
              Export
            </Button>
          </li>
        ))}
      </ul>
      {error === null ? null : (
        <p className="form__alert export-dialog__error" role="alert">
          {error}
        </p>
      )}
      <div className="form__footer form__footer--end export-dialog__footer">
        <div className="form__actions">
          <Button variant="secondary" disabled={pending !== null} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={pending !== null}
            aria-busy={pending === 'all'}
            onClick={() =>
              void runExport(
                'all',
                exportAllCalendarsFile,
                (filename) => `Exported all calendars as ${filename}.`,
                'Roka could not export your calendars.',
              )
            }
          >
            Export all (.zip)
          </Button>
        </div>
      </div>
    </>
  );
}

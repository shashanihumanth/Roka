import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { CalendarSummary, ImportFileReport, ImportReport } from '@roka/core';
import { importFiles, type ImportProgress } from '../lib/api';
import { Button } from './ui/Button';

interface ImportDialogProps {
  open: boolean;
  calendars: CalendarSummary[];
  opener: HTMLElement | null;
  onClose: () => void;
  onImported: () => void;
  onAnnounce: (message: string) => void;
}

export function ImportDialog({
  open,
  calendars,
  opener,
  onClose,
  onImported,
  onAnnounce,
}: ImportDialogProps) {
  const openerRef = useRef<HTMLElement | null>(null);
  const [pending, setPending] = useState(false);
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
    document.getElementById('sidebar-import')?.focus();
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !pending) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content calendar-dialog import-dialog"
          aria-busy={pending}
          onCloseAutoFocus={restoreFocus}
        >
          <ImportBody
            calendars={calendars}
            pending={pending}
            onPendingChange={setPending}
            onClose={onClose}
            onImported={onImported}
            onAnnounce={onAnnounce}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ImportBodyProps {
  calendars: CalendarSummary[];
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onClose: () => void;
  onImported: () => void;
  onAnnounce: (message: string) => void;
}

type ImportPhase = 'choose' | 'report';

function isIcsFile(file: File): boolean {
  return file.name.toLowerCase().endsWith('.ics');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function summaryText(report: ImportReport): string {
  const parts = [
    `${plural(report.created, 'event', 'events')} created`,
    `${report.skipped} skipped`,
    `${report.unsupported} unsupported`,
  ];
  if (report.createdCalendars.length > 0) {
    parts.push(`${plural(report.createdCalendars.length, 'calendar', 'calendars')} added`);
  }
  const failed = report.files.filter((file) => file.error !== null).length;
  if (failed > 0) {
    parts.push(`${plural(failed, 'file', 'files')} failed`);
  }
  return `${parts.join(', ')}.`;
}

function announcementFor(report: ImportReport): string {
  const failed = report.files.filter((file) => file.error !== null).length;
  const parts = [
    `${report.created} created`,
    `${report.skipped} skipped`,
    `${report.unsupported} unsupported`,
  ];
  if (failed > 0) {
    parts.push(`${plural(failed, 'file', 'files')} failed`);
  }
  return `Import finished: ${parts.join(', ')}.`;
}

function ImportBody({
  calendars,
  pending,
  onPendingChange,
  onClose,
  onImported,
  onAnnounce,
}: ImportBodyProps) {
  const [phase, setPhase] = useState<ImportPhase>('choose');
  const [files, setFiles] = useState<File[]>([]);
  const [targetId, setTargetId] = useState('');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const reportHeading = useRef<HTMLHeadingElement | null>(null);

  const canTarget = files.length === 1 && files[0] !== undefined && isIcsFile(files[0]);

  useEffect(() => {
    if (phase === 'report') {
      reportHeading.current?.focus();
    }
  }, [phase]);

  const chooseFiles = (nextFiles: File[]) => {
    setFiles(nextFiles);
    setError(null);
    if (!(nextFiles.length === 1 && nextFiles[0] !== undefined && isIcsFile(nextFiles[0]))) {
      setTargetId('');
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || files.length === 0) {
      return;
    }
    setError(null);
    setProgress({ phase: 'uploading', percent: 0 });
    onPendingChange(true);
    try {
      const result = await importFiles(
        files,
        canTarget && targetId !== '' ? targetId : null,
        setProgress,
      );
      setReport(result);
      setPhase('report');
      setProgress(null);
      onImported();
      onAnnounce(announcementFor(result));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Roka could not import those files.');
      setProgress(null);
    } finally {
      onPendingChange(false);
    }
  };

  if (phase === 'report' && report !== null) {
    const createdCalendarIds = new Set(report.createdCalendars.map((calendar) => calendar.id));
    return (
      <>
        <Dialog.Title className="dialog-content__title">Import calendars</Dialog.Title>
        <Dialog.Description className="calendar-dialog__body">
          Here is what Roka did with each file. Events with a UID already in a calendar were
          skipped, and existing events were not changed.
        </Dialog.Description>
        <div className="import-report">
          <h3 className="import-report__title" ref={reportHeading} tabIndex={-1}>
            Import report
          </h3>
          <p className="import-report__summary">{summaryText(report)}</p>
          <ul className="import-report__files" aria-label="Imported files">
            {report.files.map((file, index) => (
              <ReportFileRow
                key={`${file.filename}-${index}`}
                file={file}
                createdCalendarIds={createdCalendarIds}
              />
            ))}
          </ul>
          <div className="form__footer form__footer--end import-dialog__footer">
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Dialog.Title className="dialog-content__title">Import calendars</Dialog.Title>
      <Dialog.Description className="calendar-dialog__body">
        Choose one or more .ics files, or one .zip of .ics files. A single .ics file can go into an
        existing calendar or a new one; several files or a .zip create a new calendar for each file.
      </Dialog.Description>
      <form className="form import-dialog__form" onSubmit={(event) => void submit(event)}>
        <div className="form__field">
          <label className="form__label" htmlFor="import-files">
            Files
          </label>
          <input
            id="import-files"
            className="import-dialog__file-input"
            type="file"
            accept=".ics,.zip,text/calendar,application/zip"
            multiple
            disabled={pending}
            onChange={(event) => chooseFiles(Array.from(event.target.files ?? []))}
          />
          <p className="form__hint">
            At most 20 MiB per upload. A .zip may contain up to 200 entries and 50 MiB unpacked.
          </p>
        </div>
        {files.length > 0 ? (
          <ul className="import-dialog__selected" aria-label="Import selection">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${file.size}-${index}`}
                className="import-dialog__selected-row"
              >
                <span className="import-dialog__selected-name">{file.name}</span>
                <span className="import-dialog__selected-size">{formatBytes(file.size)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {canTarget ? (
          <div className="form__field">
            <label className="form__label" htmlFor="import-target">
              Import into
            </label>
            <select
              id="import-target"
              className="form__select"
              value={targetId}
              disabled={pending}
              onChange={(event) => setTargetId(event.target.value)}
            >
              <option value="">New calendar</option>
              {calendars.map((calendar) => (
                <option key={calendar.id} value={calendar.id}>
                  {calendar.name}
                </option>
              ))}
            </select>
          </div>
        ) : files.length > 0 ? (
          <p className="form__hint import-dialog__hint">
            Each file will be imported into a new calendar.
          </p>
        ) : null}
        {pending && progress !== null ? (
          <div className="import-dialog__progress" role="status" aria-live="polite">
            <p className="import-dialog__progress-label">
              {progress.phase === 'uploading'
                ? `Uploading ${Math.round(progress.percent * 100)}%…`
                : 'Importing files…'}
            </p>
            <progress
              className="import-dialog__progress-bar"
              aria-label="Import progress"
              max={1}
              value={progress.phase === 'uploading' ? progress.percent : undefined}
            />
          </div>
        ) : null}
        {error === null ? null : (
          <p className="form__alert import-dialog__error" role="alert">
            {error}
          </p>
        )}
        <div className="form__footer form__footer--end import-dialog__footer">
          <div className="form__actions">
            <Button variant="secondary" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={pending || files.length === 0}
              aria-busy={pending}
            >
              {pending ? 'Importing…' : 'Import'}
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

interface ReportFileRowProps {
  file: ImportFileReport;
  createdCalendarIds: Set<string>;
}

function ReportFileRow({ file, createdCalendarIds }: ReportFileRowProps) {
  return (
    <li className="import-report__file">
      <div className="import-report__header">
        <span className="import-report__filename">{file.filename}</span>
        {file.calendar === null ? null : (
          <span className="import-report__calendar">
            <span className="calendar-dot" data-color={file.calendar.color} aria-hidden="true" />
            {createdCalendarIds.has(file.calendar.id)
              ? `Created calendar ${file.calendar.name}`
              : `Imported into ${file.calendar.name}`}
          </span>
        )}
      </div>
      {file.error === null ? (
        <p className="import-report__counts">
          {file.created} created, {file.skipped} skipped, {file.unsupported} unsupported
        </p>
      ) : (
        <p className="import-report__error" role="alert">
          {file.error}
        </p>
      )}
      {file.notes.length === 0 ? null : (
        <ul className="import-report__notes">
          {file.notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

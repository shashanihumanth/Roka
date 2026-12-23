import { useEffect } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { OccurrenceScope } from '@roka/core';
import { Button } from './ui/Button';

/** Describes the detached events a series change leaves untouched. */
export function detachedCountNote(count: number): string | null {
  if (count <= 0) {
    return null;
  }
  return count === 1
    ? '1 detached event is not affected.'
    : `${count} detached events are not affected.`;
}

interface OccurrenceScopePromptProps {
  title: string;
  description: string;
  question: string;
  detachedCount: number;
  pending: boolean;
  error: string | null;
  onSelect: (scope: OccurrenceScope) => void;
  onCancel: () => void;
}

/** Asks which occurrences of a series a change applies to. */
export function OccurrenceScopePrompt({
  title,
  description,
  question,
  detachedCount,
  pending,
  error,
  onSelect,
  onCancel,
}: OccurrenceScopePromptProps) {
  useEffect(() => {
    window.requestAnimationFrame(() => document.getElementById('scope-this')?.focus());
  }, []);

  const note = detachedCountNote(detachedCount);
  return (
    <>
      <Dialog.Title className="dialog-content__title">{title}</Dialog.Title>
      <Dialog.Description className="sr-only">{description}</Dialog.Description>
      <div className="scope-prompt">
        <p className="scope-prompt__question">{question}</p>
        <div className="scope-prompt__options">
          <Button
            id="scope-this"
            variant="secondary"
            className="scope-prompt__option"
            disabled={pending}
            onClick={() => onSelect('this')}
          >
            This event
          </Button>
          <Button
            variant="secondary"
            className="scope-prompt__option"
            disabled={pending}
            onClick={() => onSelect('following')}
          >
            This and following events
          </Button>
          <Button
            variant="secondary"
            className="scope-prompt__option"
            disabled={pending}
            onClick={() => onSelect('all')}
          >
            All events
          </Button>
        </div>
        {note === null ? null : <p className="scope-prompt__note">{note}</p>}
        {error === null ? null : (
          <p className="form__alert" role="alert">
            {error}
          </p>
        )}
        <div className="form__footer form__footer--end">
          <Button variant="secondary" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </>
  );
}

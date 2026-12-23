import { useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { OccurrenceScope } from '@roka/core';
import { OccurrenceScopePrompt } from './OccurrenceScopePrompt';

interface OccurrenceScopeDialogProps {
  open: boolean;
  opener: HTMLElement | null;
  detachedCount: number;
  pending: boolean;
  error: string | null;
  onSelect: (scope: OccurrenceScope) => void;
  onCancel: () => void;
}

/** The scope prompt as a modal, used after a drag changes a series occurrence. */
export function OccurrenceScopeDialog({
  open,
  opener,
  detachedCount,
  pending,
  error,
  onSelect,
  onCancel,
}: OccurrenceScopeDialogProps) {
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
    document
      .querySelector<HTMLElement>('[aria-label="Week time grid"], [aria-label="Day time grid"]')
      ?.focus();
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onCancel();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content" onCloseAutoFocus={restoreFocus}>
          {open ? (
            <OccurrenceScopePrompt
              title="Apply changes to repeating events"
              description="Choose which occurrences of this series should change."
              question="Which events should change?"
              detachedCount={detachedCount}
              pending={pending}
              error={error}
              onSelect={onSelect}
              onCancel={onCancel}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

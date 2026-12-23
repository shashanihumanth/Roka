import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './ui/Button';
import { CALENDAR_VIEW_SELECTOR } from '../lib/focus';
import { isEditableTarget } from '../lib/shortcuts';

interface UndoToastProps {
  token: string;
  onUndo: () => Promise<void>;
  onDismiss: () => void;
}

const UNDO_WINDOW_MS = 5_000;

export function UndoToast({ token, onUndo, onDismiss }: UndoToastProps) {
  const [pending, setPending] = useState(false);
  const [paused, setPaused] = useState(false);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !active.closest('.undo-toast')
    ) {
      previousFocusRef.current = active;
    }
  }, []);

  useEffect(() => {
    if (paused) {
      return undefined;
    }
    const timer = window.setTimeout(() => dismissRef.current(), UNDO_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [token, paused]);

  const restoreFocus = useCallback(() => {
    const previous = previousFocusRef.current;
    const target =
      previous !== null && previous.isConnected && !previous.closest('.undo-toast')
        ? previous
        : document.querySelector<HTMLElement>(CALENDAR_VIEW_SELECTOR);
    target?.focus();
  }, []);

  const dismissExplicitly = useCallback(() => {
    restoreFocus();
    dismissRef.current();
  }, [restoreFocus]);

  const runUndo = async () => {
    if (pending) {
      return;
    }
    setPending(true);
    await onUndo();
    restoreFocus();
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') !== null) {
        return;
      }
      event.preventDefault();
      dismissExplicitly();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dismissExplicitly]);

  return (
    <div
      className="undo-toast"
      role="status"
      aria-live="polite"
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setPaused(false);
        }
      }}
    >
      <span className="undo-toast__text">Event deleted</span>
      <Button
        variant="ghost"
        className="undo-toast__action"
        disabled={pending}
        onClick={() => void runUndo()}
      >
        Undo
      </Button>
      <Button variant="ghost" className="undo-toast__dismiss" onClick={dismissExplicitly}>
        Dismiss
      </Button>
    </div>
  );
}

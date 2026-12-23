import { useEffect, useRef, useState } from 'react';
import { Button } from './ui/Button';

interface UndoToastProps {
  token: string;
  onUndo: () => Promise<void>;
  onDismiss: () => void;
}

const UNDO_WINDOW_MS = 5_000;

export function UndoToast({ token, onUndo, onDismiss }: UndoToastProps) {
  const [pending, setPending] = useState(false);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    const timer = window.setTimeout(() => dismissRef.current(), UNDO_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [token]);

  return (
    <div className="undo-toast" role="status" aria-live="polite">
      <span className="undo-toast__text">Event deleted</span>
      <Button
        variant="ghost"
        className="undo-toast__action"
        disabled={pending}
        onClick={() => {
          if (pending) {
            return;
          }
          setPending(true);
          void onUndo();
        }}
      >
        Undo
      </Button>
    </div>
  );
}

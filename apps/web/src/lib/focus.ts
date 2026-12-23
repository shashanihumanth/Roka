export const CALENDAR_VIEW_SELECTOR =
  '[aria-label="Week time grid"], [aria-label="Day time grid"], [aria-label="Month view"], [aria-label="Agenda events"]';

/**
 * Restores focus after a dialog closes. An opener that disappears shortly after
 * the close (a deleted event, or an occurrence detached by a save) falls back
 * to the calendar view so focus is never left on the document body.
 */
export function restoreDialogFocus(
  event: Event,
  opener: HTMLElement | null,
  fallbackSelector: string,
  skipOpener = false,
): void {
  event.preventDefault();
  const anotherDialogIsOpen = () => document.querySelector('[role="dialog"]') !== null;
  window.requestAnimationFrame(() => {
    if (anotherDialogIsOpen()) {
      return;
    }
    const focusFallback = () => {
      if (!anotherDialogIsOpen()) {
        document.querySelector<HTMLElement>(fallbackSelector)?.focus();
      }
    };
    if (skipOpener || opener === null || !opener.isConnected) {
      focusFallback();
      return;
    }
    opener.focus();
    let remainingChecks = 12;
    const watchOpener = () => {
      if (anotherDialogIsOpen()) {
        return;
      }
      if (opener.isConnected) {
        if (remainingChecks <= 0) {
          return;
        }
        remainingChecks -= 1;
        window.setTimeout(watchOpener, 25);
        return;
      }
      const active = document.activeElement;
      if (active === null || active === document.body || active === opener) {
        focusFallback();
      }
    };
    window.setTimeout(watchOpener, 25);
  });
}

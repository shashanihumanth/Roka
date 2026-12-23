const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const EDITABLE_ROLES = new Set(['textbox', 'combobox', 'searchbox']);

export type CalendarShortcut =
  'new-event' | 'today' | 'search' | 'day' | 'week' | 'month' | 'agenda';

/** True when the event target is a field that accepts typed text. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable || EDITABLE_TAGS.has(target.tagName)) {
    return true;
  }
  const role = target.getAttribute('role');
  return role !== null && EDITABLE_ROLES.has(role);
}

/** True when a modal dialog or popup menu is open and owns the keyboard. */
export function hasOpenPopup(): boolean {
  return document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') !== null;
}

/**
 * Maps a keyboard event to the calendar shortcut it should run, or null when it
 * is a modifier combination, a typing target, an open dialog, or another key.
 */
export function calendarShortcutFor(event: KeyboardEvent): CalendarShortcut | null {
  if (event.defaultPrevented || event.isComposing) {
    return null;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
    return null;
  }
  if (isEditableTarget(event.target) || hasOpenPopup()) {
    return null;
  }
  switch (event.key.toLowerCase()) {
    case 'c':
      return 'new-event';
    case 't':
      return 'today';
    case '/':
      return 'search';
    case '1':
      return 'day';
    case '2':
      return 'week';
    case '3':
      return 'month';
    case '4':
      return 'agenda';
    default:
      return null;
  }
}

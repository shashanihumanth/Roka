import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import type { CalendarSummary, EventSearchResult, Settings } from '@roka/core';
import { searchEvents } from '../lib/api';
import { formatSearchOccurrence } from '../lib/dates';
import { Button } from './ui/Button';
import { SearchIcon } from './Icon';

interface SearchOverlayProps {
  open: boolean;
  opener: HTMLElement | null;
  calendars: CalendarSummary[];
  timeZone: string;
  timeFormat: Settings['timeFormat'];
  onClose: () => void;
  onSelect: (result: EventSearchResult) => void;
}

function displayTitle(title: string): string {
  return title.trim().length === 0 ? '(No title)' : title;
}

function occurrenceLabel(
  result: EventSearchResult,
  timeZone: string,
  timeFormat: Settings['timeFormat'],
): string {
  if (result.occurrence === null) {
    return 'No upcoming occurrences';
  }
  const date = formatSearchOccurrence(result.occurrence, timeZone, timeFormat);
  return result.isSeries ? `Next ${date}` : date;
}

export function SearchOverlay({
  open,
  opener,
  calendars,
  timeZone,
  timeFormat,
  onClose,
  onSelect,
}: SearchOverlayProps) {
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
    document.querySelector<HTMLElement>('[aria-label="Search events"]')?.focus();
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
        <Dialog.Content className="search-dialog" onCloseAutoFocus={restoreFocus}>
          <Dialog.Title className="sr-only">Search events</Dialog.Title>
          <Dialog.Description className="sr-only">
            Search event titles, locations, and descriptions across all calendars, including hidden
            ones. Use the arrow keys to choose a result, Enter to open it, and Escape to close.
          </Dialog.Description>
          <SearchDialogBody
            calendars={calendars}
            timeZone={timeZone}
            timeFormat={timeFormat}
            onSelect={onSelect}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface SearchDialogBodyProps {
  calendars: CalendarSummary[];
  timeZone: string;
  timeFormat: Settings['timeFormat'];
  onSelect: (result: EventSearchResult) => void;
}

function SearchDialogBody({ calendars, timeZone, timeFormat, onSelect }: SearchDialogBodyProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const trimmed = query.trim();
  const hasQuery = trimmed.length > 0;

  const searchQuery = useQuery({
    queryKey: ['events', 'search', trimmed],
    queryFn: () => searchEvents(trimmed),
    enabled: hasQuery,
    retry: false,
  });

  const results = hasQuery && searchQuery.data !== undefined ? searchQuery.data : [];
  const showResults = hasQuery && searchQuery.isSuccess && results.length > 0;
  const activeResult = showResults ? results[activeIndex] : undefined;
  const activeId = activeResult === undefined ? undefined : `search-result-${activeIndex}`;

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed]);

  useEffect(() => {
    if (results.length === 0) {
      setActiveIndex(0);
      return;
    }
    setActiveIndex((current) => Math.min(current, results.length - 1));
  }, [results.length]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, trimmed]);

  const selectResult = (result: EventSearchResult) => {
    onSelect(result);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!showResults) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, results.length - 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      const selected = results[activeIndex];
      if (selected !== undefined) {
        event.preventDefault();
        selectResult(selected);
      }
    }
  };

  return (
    <>
      <div className="search-dialog__field">
        <SearchIcon width={16} height={16} />
        <input
          className="search-dialog__input"
          type="search"
          role="combobox"
          aria-label="Search events"
          aria-expanded={showResults}
          aria-controls={showResults ? 'search-results' : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          placeholder="Search events"
          value={query}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>

      <div className="search-dialog__body">
        {!hasQuery ? (
          <div className="search-dialog__empty" role="status">
            <p className="search-dialog__empty-title">Search all calendars</p>
            <p className="search-dialog__empty-body">
              Find events by title, location, or description, including hidden calendars.
            </p>
          </div>
        ) : null}

        {hasQuery && searchQuery.isPending ? (
          <p className="search-dialog__status" role="status">
            Searching…
          </p>
        ) : null}

        {hasQuery && searchQuery.isError ? (
          <div className="search-dialog__error" role="alert">
            <p className="search-dialog__empty-title">Search could not be loaded</p>
            <p className="search-dialog__empty-body">
              Roka could not reach its local server. Try again.
            </p>
            <Button variant="secondary" onClick={() => void searchQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : null}

        {hasQuery && searchQuery.isSuccess && results.length === 0 ? (
          <div className="search-dialog__empty" role="status">
            <p className="search-dialog__empty-title">No events match “{trimmed}”</p>
            <p className="search-dialog__empty-body">
              Try a different word, or search by location or description.
            </p>
          </div>
        ) : null}

        {showResults ? (
          <>
            <p className="sr-only" role="status">
              {results.length === 1 ? '1 result' : `${results.length} results`}
            </p>
            <ul
              ref={listRef}
              id="search-results"
              className="search-dialog__results"
              role="listbox"
              aria-label="Search results"
            >
              {results.map((result, index) => {
                const calendar = calendars.find((entry) => entry.id === result.calendarId);
                return (
                  <li
                    key={result.eventId}
                    id={`search-result-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className="search-result"
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectResult(result)}
                  >
                    <span
                      className="calendar-dot"
                      data-color={calendar?.color ?? 'blue'}
                      aria-hidden="true"
                    />
                    <span className="search-result__body">
                      <span className="search-result__title">{displayTitle(result.title)}</span>
                      <span className="search-result__meta">
                        <span className="search-result__calendar">{result.calendarName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{occurrenceLabel(result, timeZone, timeFormat)}</span>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </div>
    </>
  );
}

import { Button, IconButton } from './ui/Button';
import { PlusIcon, SearchIcon, SettingsIcon } from './Icon';

interface TopBarProps {
  onNewEvent: (opener: HTMLElement) => void;
  onSearch: (opener: HTMLElement) => void;
  onOpenSettings: (opener: HTMLElement) => void;
}

export function TopBar({ onNewEvent, onSearch, onOpenSettings }: TopBarProps) {
  return (
    <header className="topbar">
      <h1 className="brand">Roka</h1>
      <button
        type="button"
        className="search-trigger"
        aria-label="Search events"
        onClick={(event) => onSearch(event.currentTarget)}
      >
        <SearchIcon width={14} height={14} />
        <span>Search events</span>
      </button>
      <div className="topbar__spacer" />
      <Button
        variant="primary"
        className="new-event-button"
        onClick={(event) => onNewEvent(event.currentTarget)}
      >
        <PlusIcon width={14} height={14} />
        <span>New event</span>
      </Button>
      <IconButton
        label="Settings"
        className="topbar__settings"
        onClick={(event) => onOpenSettings(event.currentTarget)}
      >
        <SettingsIcon width={17} height={17} />
      </IconButton>
    </header>
  );
}

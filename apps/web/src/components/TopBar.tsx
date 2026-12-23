import { Button, IconButton } from './ui/Button';
import { PlusIcon, SearchIcon, SettingsIcon } from './Icon';

export function TopBar() {
  return (
    <header className="topbar">
      <h1 className="brand">Roka</h1>
      <button type="button" className="search-trigger" aria-label="Search events">
        <SearchIcon width={14} height={14} />
        <span>Search events</span>
      </button>
      <div className="topbar__spacer" />
      <Button variant="primary" className="new-event-button">
        <PlusIcon width={14} height={14} />
        <span>New event</span>
      </Button>
      <IconButton label="Settings" className="topbar__settings">
        <SettingsIcon width={17} height={17} />
      </IconButton>
    </header>
  );
}

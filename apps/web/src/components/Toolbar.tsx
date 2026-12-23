import { Button, IconButton } from './ui/Button';
import { ChevronLeftIcon, ChevronRightIcon } from './Icon';

const VIEWS = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'agenda', label: 'Agenda' },
] as const;

interface ToolbarProps {
  rangeLabel: string;
  onToday: () => void;
  onPrevious: () => void;
  onNext: () => void;
}

export function Toolbar({ rangeLabel, onToday, onPrevious, onNext }: ToolbarProps) {
  return (
    <div className="toolbar">
      <Button variant="secondary" className="today-button" onClick={onToday}>
        Today
      </Button>
      <div className="toolbar__nav">
        <IconButton label="Previous week" onClick={onPrevious}>
          <ChevronLeftIcon width={18} height={18} />
        </IconButton>
        <IconButton label="Next week" onClick={onNext}>
          <ChevronRightIcon width={18} height={18} />
        </IconButton>
      </div>
      <h2 className="toolbar__range">{rangeLabel}</h2>
      <div className="segmented" role="group" aria-label="Calendar view">
        {VIEWS.map((view) => (
          <button
            key={view.id}
            type="button"
            className="segmented__tab"
            aria-pressed={view.id === 'week'}
            disabled={view.id !== 'week'}
          >
            {view.label}
          </button>
        ))}
      </div>
    </div>
  );
}

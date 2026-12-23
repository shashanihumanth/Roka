import { Button, IconButton } from './ui/Button';
import { ChevronLeftIcon, ChevronRightIcon } from './Icon';

const VIEWS = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'agenda', label: 'Agenda' },
] as const;

export type RoutedView = 'day' | 'week';

interface ToolbarProps {
  rangeLabel: string;
  view: RoutedView;
  onToday: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSelectView: (view: RoutedView) => void;
}

export function Toolbar({
  rangeLabel,
  view,
  onToday,
  onPrevious,
  onNext,
  onSelectView,
}: ToolbarProps) {
  const isDay = view === 'day';
  return (
    <div className="toolbar">
      <Button variant="secondary" className="today-button" onClick={onToday}>
        Today
      </Button>
      <div className="toolbar__nav">
        <IconButton label={isDay ? 'Previous day' : 'Previous week'} onClick={onPrevious}>
          <ChevronLeftIcon width={18} height={18} />
        </IconButton>
        <IconButton label={isDay ? 'Next day' : 'Next week'} onClick={onNext}>
          <ChevronRightIcon width={18} height={18} />
        </IconButton>
      </div>
      <h2 className="toolbar__range">{rangeLabel}</h2>
      <div className="segmented" role="group" aria-label="Calendar view">
        {VIEWS.map((entry) => {
          const available = entry.id === 'day' || entry.id === 'week';
          return (
            <button
              key={entry.id}
              type="button"
              className="segmented__tab"
              aria-pressed={entry.id === view}
              disabled={!available}
              onClick={available ? () => onSelectView(entry.id) : undefined}
            >
              {entry.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

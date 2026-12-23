import { Button, IconButton } from './ui/Button';
import { ChevronLeftIcon, ChevronRightIcon } from './Icon';

const VIEWS = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'agenda', label: 'Agenda' },
] as const;

export type RoutedView = 'day' | 'week' | 'month' | 'agenda';

const PREVIOUS_LABELS: Record<RoutedView, string> = {
  day: 'Previous day',
  week: 'Previous week',
  month: 'Previous month',
  agenda: 'Previous 30 days',
};

const NEXT_LABELS: Record<RoutedView, string> = {
  day: 'Next day',
  week: 'Next week',
  month: 'Next month',
  agenda: 'Next 30 days',
};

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
  return (
    <div className="toolbar">
      <Button variant="secondary" className="today-button" onClick={onToday}>
        Today
      </Button>
      <div className="toolbar__nav">
        <IconButton label={PREVIOUS_LABELS[view]} onClick={onPrevious}>
          <ChevronLeftIcon width={18} height={18} />
        </IconButton>
        <IconButton label={NEXT_LABELS[view]} onClick={onNext}>
          <ChevronRightIcon width={18} height={18} />
        </IconButton>
      </div>
      <h2 className="toolbar__range">{rangeLabel}</h2>
      <div className="segmented" role="group" aria-label="Calendar view">
        {VIEWS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="segmented__tab"
            aria-pressed={entry.id === view}
            onClick={() => onSelectView(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>
    </div>
  );
}

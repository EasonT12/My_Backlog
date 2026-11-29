import { daysSince, describeSchedule, type Series } from '../backlog';

function lastReadLabel(series: Series, now: Date): string {
  const days = daysSince(series.lastReadAt, now);
  if (days === 0) return 'Read today';
  if (days === 1) return 'Read yesterday';
  return `Read ${days} days ago`;
}

interface ReadingCardProps {
  series: Series;
  now: Date;
  updated: boolean;
  onOpen: (id: string) => void;
  onFinish: (id: string) => void;
  onDrop: (id: string) => void;
}

export function ReadingCard({ series, now, updated, onOpen, onFinish, onDrop }: ReadingCardProps) {
  return (
    <li className={updated ? 'card card--updated' : 'card'}>
      <div className="card__main">
        {/* Opening the link is what counts as "reading", so it updates lastReadAt. */}
        <a href={series.url} target="_blank" rel="noreferrer" onClick={() => onOpen(series.id)}>
          {series.title}
        </a>
        {updated && <span className="badge">New chapter</span>}
        <p className="card__meta">
          {lastReadLabel(series, now)} · {describeSchedule(series.schedule)}
        </p>
      </div>
      <div className="card__actions">
        <a
          className="button"
          href={series.url}
          target="_blank"
          rel="noreferrer"
          onClick={() => onOpen(series.id)}
        >
          Read
        </a>
        <button type="button" className="button--quiet" onClick={() => onFinish(series.id)}>
          Finished
        </button>
        <button type="button" className="button--quiet" onClick={() => onDrop(series.id)}>
          Drop
        </button>
      </div>
    </li>
  );
}

interface FinishedCardProps {
  series: Series;
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
}

export function FinishedCard({ series, onResume, onRemove }: FinishedCardProps) {
  const finishedOn = series.finishedAt ? new Date(series.finishedAt).toLocaleDateString() : 'unknown date';
  return (
    <li className="card">
      <div className="card__main">
        <a href={series.url} target="_blank" rel="noreferrer">
          {series.title}
        </a>
        <p className="card__meta">Finished {finishedOn}</p>
      </div>
      <div className="card__actions">
        <button type="button" className="button--quiet" onClick={() => onResume(series.id)}>
          Read again
        </button>
        <button type="button" className="button--quiet" onClick={() => onRemove(series.id)}>
          Remove
        </button>
      </div>
    </li>
  );
}

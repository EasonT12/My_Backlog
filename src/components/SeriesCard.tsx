import { useState } from 'react';
import { daysSince, describeSchedule, type NewSeriesInput, type Series } from '../backlog';
import { ActionsMenu } from './ActionsMenu';
import { SeriesForm } from './SeriesForm';

function lastReadLabel(series: Series, now: Date): string {
  const days = daysSince(series.lastReadAt, now);
  if (days === 0) return 'Read today';
  if (days === 1) return 'Read yesterday';
  return `Read ${days} days ago`;
}

/** The title links to the reading site when there is one, and is plain text otherwise. */
function SeriesTitle({ series, onOpen }: { series: Series; onOpen?: () => void }) {
  if (!series.url) return <span className="card__title">{series.title}</span>;
  return (
    <a className="card__title" href={series.url} target="_blank" rel="noreferrer" onClick={onOpen}>
      {series.title}
    </a>
  );
}

interface ReadingCardProps {
  series: Series;
  /** False for tabs like Books, which hide everything about release schedules. */
  hasSchedule: boolean;
  now: Date;
  updated: boolean;
  onOpen: (id: string) => void;
  onEdit: (id: string, input: NewSeriesInput) => void;
  onFinish: (id: string) => void;
  onDrop: (id: string) => void;
}

export function ReadingCard({
  series,
  hasSchedule,
  now,
  updated,
  onOpen,
  onEdit,
  onFinish,
  onDrop,
}: ReadingCardProps) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <li className="card card--editing">
        <SeriesForm
          ariaLabel={`Edit ${series.title}`}
          submitLabel="Save"
          initial={{ title: series.title, url: series.url, schedule: series.schedule }}
          hasSchedule={hasSchedule}
          onSubmit={(input) => {
            onEdit(series.id, input);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className={updated ? 'card card--updated' : 'card'}>
      <div className="card__main">
        {/* Opening the link is what counts as "reading", so it updates lastReadAt. */}
        <SeriesTitle series={series} onOpen={() => onOpen(series.id)} />
        {updated && <span className="badge">New chapter</span>}
        <p className="card__meta">
          {lastReadLabel(series, now)}
          {hasSchedule && ` · ${describeSchedule(series.schedule)}`}
        </p>
      </div>
      <div className="card__actions">
        {series.url ? (
          <a
            className="button"
            href={series.url}
            target="_blank"
            rel="noreferrer"
            onClick={() => onOpen(series.id)}
          >
            Read
          </a>
        ) : (
          // aria-disabled instead of disabled: browsers skip hover on disabled
          // buttons, which would hide the tooltip explaining what to do.
          <button type="button" className="button--disabled" aria-disabled="true" title="Add a link to this series">
            Read
          </button>
        )}
        <button type="button" className="button--quiet" onClick={() => onFinish(series.id)}>
          Finished
        </button>
        <ActionsMenu
          label={`More actions for ${series.title}`}
          actions={[
            { label: 'Edit', onSelect: () => setEditing(true) },
            { label: 'Drop', onSelect: () => onDrop(series.id), danger: true },
          ]}
        />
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
        <SeriesTitle series={series} />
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

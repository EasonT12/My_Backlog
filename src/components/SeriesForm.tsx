import { useState, type FormEvent } from 'react';
import { WEEKDAY_NAMES, type NewSeriesInput, type Schedule } from '../backlog';

type ScheduleKind = Schedule['kind'];

interface Props {
  /** Pre-fills the fields when editing an existing series. */
  initial?: NewSeriesInput;
  /** False for tabs like Books, whose series have no release schedule. */
  hasSchedule?: boolean;
  submitLabel: string;
  ariaLabel: string;
  onSubmit: (input: NewSeriesInput) => void;
  onCancel?: () => void;
}

const EMPTY: NewSeriesInput = { title: '', url: '', schedule: { kind: 'irregular' } };

export function SeriesForm({
  initial = EMPTY,
  hasSchedule = true,
  submitLabel,
  ariaLabel,
  onSubmit,
  onCancel,
}: Props) {
  const [title, setTitle] = useState(initial.title);
  const [url, setUrl] = useState(initial.url);
  const [kind, setKind] = useState<ScheduleKind>(initial.schedule.kind);
  const [weekday, setWeekday] = useState(() =>
    initial.schedule.kind === 'weekly' ? initial.schedule.weekday : new Date().getDay(),
  );
  const [dayOfMonth, setDayOfMonth] = useState(
    initial.schedule.kind === 'monthly' ? initial.schedule.dayOfMonth : 1,
  );

  function buildSchedule(): Schedule {
    if (!hasSchedule) return { kind: 'irregular' };
    switch (kind) {
      case 'weekly':
        return { kind, weekday };
      case 'monthly':
        return { kind, dayOfMonth };
      case 'irregular':
        return { kind };
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit({ title, url, schedule: buildSchedule() });
    // Only the add form stays on screen after submitting, ready for the next entry.
    if (!onCancel) {
      setTitle('');
      setUrl('');
    }
  }

  return (
    <form className="series-form" onSubmit={handleSubmit} aria-label={ariaLabel}>
      <label>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="One Piece" required />
      </label>
      <label>
        Link (optional)
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />
      </label>
      {hasSchedule && (
        <label>
          Updates (optional)
          <select value={kind} onChange={(e) => setKind(e.target.value as ScheduleKind)}>
            <option value="irregular">Not sure</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
      )}
      {hasSchedule && kind === 'weekly' && (
        <label>
          On
          <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
            {WEEKDAY_NAMES.map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {hasSchedule && kind === 'monthly' && (
        <label>
          Day of month
          <input
            type="number"
            min={1}
            max={31}
            value={dayOfMonth}
            onChange={(e) => setDayOfMonth(Number(e.target.value))}
            required
          />
        </label>
      )}
      <div className="series-form__buttons">
        <button type="submit">{submitLabel}</button>
        {onCancel && (
          <button type="button" className="button--quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

import { useState, type FormEvent } from 'react';
import { WEEKDAY_NAMES, type NewSeriesInput, type Schedule } from '../backlog';

type ScheduleKind = Schedule['kind'];

interface Props {
  onAdd: (input: NewSeriesInput) => void;
}

export function AddSeriesForm({ onAdd }: Props) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<ScheduleKind>('weekly');
  const [weekday, setWeekday] = useState(() => new Date().getDay());
  const [dayOfMonth, setDayOfMonth] = useState(1);

  function buildSchedule(): Schedule {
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
    onAdd({ title, url, schedule: buildSchedule() });
    setTitle('');
    setUrl('');
  }

  return (
    <form className="add-form" onSubmit={handleSubmit} aria-label="Add a series">
      <label>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="One Piece" required />
      </label>
      <label>
        Link where you read it
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://..."
          required
        />
      </label>
      <label>
        Updates
        <select value={kind} onChange={(e) => setKind(e.target.value as ScheduleKind)}>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="irregular">No fixed schedule</option>
        </select>
      </label>
      {kind === 'weekly' && (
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
      {kind === 'monthly' && (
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
      <button type="submit">Add to backlog</button>
    </form>
  );
}

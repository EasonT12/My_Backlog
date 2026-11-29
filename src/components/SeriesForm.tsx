import { useState, type FormEvent } from 'react';
import {
  describeSchedule,
  toLocalDateString,
  WEEKDAY_NAMES,
  type NewSeriesInput,
  type Schedule,
} from '../backlog';
import { CustomScheduleDialog, type IntervalSchedule } from './CustomScheduleDialog';

/**
 * The choices in the Updates menu. "Every 2 weeks" and "Custom" are both
 * stored as interval schedules; they differ only in how the user picks them.
 */
type ScheduleChoice = 'irregular' | 'weekly' | 'biweekly' | 'monthly' | 'custom';

function isBiweekly(schedule: Schedule): boolean {
  return schedule.kind === 'interval' && schedule.every === 2 && schedule.unit === 'week';
}

function initialChoice(schedule: Schedule): ScheduleChoice {
  if (schedule.kind === 'interval') return isBiweekly(schedule) ? 'biweekly' : 'custom';
  return schedule.kind;
}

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
  const [choice, setChoice] = useState<ScheduleChoice>(() => initialChoice(initial.schedule));
  const [weekday, setWeekday] = useState(() =>
    initial.schedule.kind === 'weekly' ? initial.schedule.weekday : new Date().getDay(),
  );
  const [dayOfMonth, setDayOfMonth] = useState(
    initial.schedule.kind === 'monthly' ? initial.schedule.dayOfMonth : 1,
  );
  // Date fields default to today, read once when the form opens.
  const [today] = useState(() => toLocalDateString(new Date()));
  const [biweeklyStart, setBiweeklyStart] = useState(
    initial.schedule.kind === 'interval' && isBiweekly(initial.schedule)
      ? initial.schedule.startDate
      : today,
  );
  const [custom, setCustom] = useState<IntervalSchedule | null>(() =>
    initial.schedule.kind === 'interval' && !isBiweekly(initial.schedule) ? initial.schedule : null,
  );
  // The custom dialog is open while this holds the menu choice to return to on Cancel.
  const [customReturnChoice, setCustomReturnChoice] = useState<ScheduleChoice | null>(null);

  function chooseSchedule(next: ScheduleChoice) {
    // Picking "Custom…" opens the dialog; Cancel puts the menu back where it was.
    if (next === 'custom') setCustomReturnChoice(choice);
    setChoice(next);
  }

  function buildSchedule(): Schedule {
    if (!hasSchedule) return { kind: 'irregular' };
    switch (choice) {
      case 'weekly':
        return { kind: 'weekly', weekday };
      case 'biweekly':
        return { kind: 'interval', every: 2, unit: 'week', startDate: biweeklyStart };
      case 'monthly':
        return { kind: 'monthly', dayOfMonth };
      case 'custom':
        return custom ?? { kind: 'irregular' };
      case 'irregular':
        return { kind: 'irregular' };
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
          <select value={choice} onChange={(e) => chooseSchedule(e.target.value as ScheduleChoice)}>
            <option value="irregular">Not sure</option>
            <option value="weekly">Weekly</option>
            <option value="biweekly">Every 2 weeks</option>
            <option value="monthly">Monthly</option>
            <option value="custom">Custom…</option>
          </select>
        </label>
      )}
      {hasSchedule && choice === 'weekly' && (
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
      {hasSchedule && choice === 'biweekly' && (
        <label>
          Next update on
          <input
            type="date"
            value={biweeklyStart}
            onChange={(e) => setBiweeklyStart(e.target.value)}
            required
          />
        </label>
      )}
      {hasSchedule && choice === 'custom' && custom && (
        <p className="series-form__custom">
          {describeSchedule(custom)}{' '}
          <button
            type="button"
            className="link-button"
            onClick={() => setCustomReturnChoice('custom')}
          >
            Change
          </button>
        </p>
      )}
      {hasSchedule && choice === 'monthly' && (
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
      {customReturnChoice !== null && (
        <CustomScheduleDialog
          initial={
            custom ?? { kind: 'interval', every: 1, unit: 'week', startDate: today }
          }
          onSave={(schedule) => {
            setCustom(schedule);
            setChoice('custom');
            setCustomReturnChoice(null);
          }}
          onCancel={() => {
            setChoice(customReturnChoice);
            setCustomReturnChoice(null);
          }}
        />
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

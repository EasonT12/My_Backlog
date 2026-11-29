import { useState, type FormEvent } from 'react';
import { describeSchedule, type IntervalUnit, type Schedule } from '../backlog';
import { Modal } from './Modal';

export type IntervalSchedule = Extract<Schedule, { kind: 'interval' }>;

interface Props {
  initial: IntervalSchedule;
  onSave: (schedule: IntervalSchedule) => void;
  onCancel: () => void;
}

/** "Repeat every N days/weeks, starting on a date", like a calendar app's custom recurrence. */
export function CustomScheduleDialog({ initial, onSave, onCancel }: Props) {
  const [every, setEvery] = useState(initial.every);
  const [unit, setUnit] = useState<IntervalUnit>(initial.unit);
  const [startDate, setStartDate] = useState(initial.startDate);

  const valid = Number.isInteger(every) && every >= 1 && every <= 365 && startDate !== '';
  const preview: IntervalSchedule = { kind: 'interval', every, unit, startDate };

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // React forwards events through portals, so stop this one reaching the series form.
    event.stopPropagation();
    if (valid) onSave(preview);
  }

  return (
    <Modal title="Custom update schedule" onClose={onCancel}>
      <form className="modal__form" onSubmit={handleSubmit}>
        <div className="modal__row">
          <label htmlFor="custom-every">Repeat every</label>
          <input
            id="custom-every"
            type="number"
            min={1}
            max={365}
            value={Number.isNaN(every) ? '' : every}
            onChange={(e) => setEvery(e.target.valueAsNumber)}
            required
          />
          <select
            aria-label="Unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value as IntervalUnit)}
          >
            <option value="day">{every === 1 ? 'day' : 'days'}</option>
            <option value="week">{every === 1 ? 'week' : 'weeks'}</option>
          </select>
        </div>
        <label className="modal__field">
          Next update on
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            required
          />
        </label>
        <p className="modal__preview" aria-live="polite">
          {valid ? describeSchedule(preview) : 'Pick a number from 1 to 365 and a date.'}
        </p>
        <div className="modal__buttons">
          <button type="button" className="button--quiet" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" disabled={!valid}>
            Done
          </button>
        </div>
      </form>
    </Modal>
  );
}

import { useState, type FormEvent } from 'react';
import type { CategoryInput } from '../api';
import type { Category } from '../backlog';

interface Props {
  categories: Category[];
  activeId: string;
  /** New-chapter counts per category id, shown as a badge on each tab. */
  updatedCounts: Map<string, number>;
  onSelect: (id: string) => void;
  onAdd: (input: CategoryInput) => Promise<void>;
}

export function CategoryTabs({ categories, activeId, updatedCounts, onSelect, onAdd }: Props) {
  const [adding, setAdding] = useState(false);

  return (
    <nav className="tabs">
      <div role="tablist" aria-label="Backlogs" className="tabs__list">
        {categories.map((category) => {
          const updated = updatedCounts.get(category.id) ?? 0;
          return (
            <button
              key={category.id}
              type="button"
              role="tab"
              id={`tab-${category.id}`}
              aria-selected={category.id === activeId}
              aria-controls="backlog-panel"
              className="tab"
              onClick={() => onSelect(category.id)}
            >
              {category.name}
              {updated > 0 && (
                <>
                  {' '}
                  <span className="tab__count" aria-label={`${updated} new`}>
                    {updated}
                  </span>
                </>
              )}
            </button>
          );
        })}
        {!adding && (
          <button type="button" className="tab tab--add" onClick={() => setAdding(true)}>
            + New tab
          </button>
        )}
      </div>
      {adding && (
        <NewTabForm
          onSubmit={async (input) => {
            await onAdd(input);
            setAdding(false);
          }}
          onCancel={() => setAdding(false)}
        />
      )}
    </nav>
  );
}

function NewTabForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (input: CategoryInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [hasSchedule, setHasSchedule] = useState(true);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await onSubmit({ name, hasSchedule });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the tab.');
    }
  }

  return (
    <form className="series-form" aria-label="New tab" onSubmit={handleSubmit}>
      <label>
        Tab name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Webtoons"
          maxLength={40}
          required
        />
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={hasSchedule}
          onChange={(e) => setHasSchedule(e.target.checked)}
        />
        Has an update schedule
      </label>
      <div className="series-form__buttons">
        <button type="submit">Add tab</button>
        <button type="button" className="button--quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

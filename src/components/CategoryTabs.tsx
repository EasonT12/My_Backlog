import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { CategoryInput } from '../api';
import type { Category } from '../backlog';
import { Modal } from './Modal';

interface Props {
  categories: Category[];
  activeId: string;
  /** New-chapter counts per category id, shown as a badge on each tab. */
  updatedCounts: Map<string, number>;
  onSelect: (id: string) => void;
  onAdd: (input: CategoryInput) => Promise<void>;
  /** Receives every tab id in the new order. */
  onReorder: (ids: string[]) => void;
}

/** Returns `ids` with `id` moved to `toIndex`, leaving the input untouched. */
function moveId(ids: string[], id: string, toIndex: number): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(Math.max(0, Math.min(toIndex, rest.length)), 0, id);
  return rest;
}

export function CategoryTabs({
  categories,
  activeId,
  updatedCounts,
  onSelect,
  onAdd,
  onReorder,
}: Props) {
  const [adding, setAdding] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const ids = categories.map((c) => c.id);

  function finishDrag() {
    setDraggedId(null);
    setDropTargetId(null);
  }

  // Keyboard alternative to dragging: Alt+Left/Right moves the focused tab.
  function moveWithKeyboard(event: KeyboardEvent, id: string) {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const index = ids.indexOf(id);
    const target = event.key === 'ArrowLeft' ? index - 1 : index + 1;
    if (target >= 0 && target < ids.length) onReorder(moveId(ids, id, target));
  }

  return (
    <nav className="tabs">
      <div role="tablist" aria-label="Backlogs" className="tabs__list">
        {categories.map((category, index) => {
          const updated = updatedCounts.get(category.id) ?? 0;
          const classes = ['tab'];
          if (category.id === draggedId) classes.push('tab--dragging');
          if (category.id === dropTargetId && category.id !== draggedId)
            classes.push('tab--drop-target');
          return (
            <button
              key={category.id}
              type="button"
              role="tab"
              id={`tab-${category.id}`}
              aria-selected={category.id === activeId}
              aria-controls="backlog-panel"
              className={classes.join(' ')}
              title="Drag to reorder, or press Alt+Left/Right"
              draggable
              onClick={() => onSelect(category.id)}
              onKeyDown={(event) => moveWithKeyboard(event, category.id)}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                // Firefox only starts a drag when some data is set.
                event.dataTransfer.setData('text/plain', category.name);
                setDraggedId(category.id);
              }}
              onDragOver={(event) => {
                if (!draggedId) return;
                // Allowing the drop is what makes this tab a valid target.
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropTargetId(category.id);
              }}
              onDragLeave={() =>
                setDropTargetId((current) => (current === category.id ? null : current))
              }
              onDrop={(event) => {
                event.preventDefault();
                if (draggedId && draggedId !== category.id)
                  onReorder(moveId(ids, draggedId, index));
                finishDrag();
              }}
              onDragEnd={finishDrag}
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
        <button type="button" className="tab tab--add" onClick={() => setAdding(true)}>
          + New tab
        </button>
      </div>
      {adding && (
        <NewTabDialog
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

function NewTabDialog({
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
    <Modal title="New tab" onClose={onCancel}>
      <form className="modal__form" aria-label="New tab" onSubmit={handleSubmit}>
        <label className="modal__field">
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
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal__buttons">
          <button type="button" className="button--quiet" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit">Create tab</button>
        </div>
      </form>
    </Modal>
  );
}

import { useEffect, useState } from 'react';
import { ApiError, type BacklogApi, type CategoryInput } from './api';
import {
  daysSince,
  editSeries,
  finishedList,
  hasNewChapter,
  isStale,
  markFinished,
  markRead,
  readingList,
  removeSeries,
  resumeReading,
  snoozeStale,
  type Category,
  type NewSeriesInput,
  type Series,
} from './backlog';
import { CategoryTabs } from './components/CategoryTabs';
import { FinishedCard, ReadingCard } from './components/SeriesCard';
import { SeriesForm } from './components/SeriesForm';

interface Props {
  api: BacklogApi;
  clock: () => Date;
  /** Called when the server says the session expired, so the app can show sign-in again. */
  onSessionEnded: () => void;
}

type Loaded = { categories: Category[]; series: Series[] };

export function Backlog({ api, clock, onSessionEnded }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.loadBacklog().then(
      (loaded) => {
        if (!cancelled) setData(loaded);
      },
      (caught) => {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : 'Could not load your backlog.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api]);

  if (!data) {
    return error ? (
      <p className="banner banner--error" role="alert">
        {error}
      </p>
    ) : (
      <p className="empty">Loading your backlog…</p>
    );
  }

  const { categories, series } = data;
  const active = categories.find((c) => c.id === activeId) ?? categories[0];

  function reportFailure(caught: unknown) {
    if (caught instanceof ApiError && caught.status === 401) {
      onSessionEnded();
      return;
    }
    setError(caught instanceof Error ? caught.message : 'Could not save your change.');
    // The screen may now show a change the server never stored, so resync.
    api.loadBacklog().then(setData, () => undefined);
  }

  /**
   * Applies a pure list change on screen right away, then saves each series
   * it touched. The domain functions return new objects only for the series
   * they change, so comparing references finds exactly what to send.
   */
  function apply(change: (all: Series[]) => Series[]) {
    const next = change(series);
    setError('');
    setData({ categories, series: next });

    const nextIds = new Set(next.map((s) => s.id));
    const saves: Promise<unknown>[] = [
      ...next.filter((s) => !series.includes(s)).map((s) => api.updateSeries(s)),
      ...series.filter((s) => !nextIds.has(s.id)).map((s) => api.deleteSeries(s.id)),
    ];
    Promise.all(saves).catch(reportFailure);
  }

  async function addSeries(categoryId: string, input: NewSeriesInput) {
    try {
      const created = await api.addSeries(categoryId, input);
      setData((current) => current && { ...current, series: [...current.series, created] });
    } catch (caught) {
      reportFailure(caught);
    }
  }

  async function addCategory(input: CategoryInput) {
    // Errors propagate so the new-tab form can show them next to the name field.
    const created = await api.addCategory(input);
    setData((current) => current && { ...current, categories: [...current.categories, created] });
    setActiveId(created.id);
  }

  function reorderCategories(ids: string[]) {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const reordered = ids.map((id, position) => ({ ...byId.get(id)!, position }));
    setData((current) => current && { ...current, categories: reordered });
    api.reorderCategories(ids).catch(reportFailure);
  }

  async function deleteCategory(id: string) {
    try {
      await api.deleteCategory(id);
      setData(
        (current) =>
          current && { ...current, categories: current.categories.filter((c) => c.id !== id) },
      );
      setActiveId(null);
    } catch (caught) {
      reportFailure(caught);
    }
  }

  // Recomputed on every render, which is often enough for day-level schedules.
  const now = clock();
  const updatedCounts = new Map<string, number>();
  for (const s of series) {
    if (hasNewChapter(s, now))
      updatedCounts.set(s.categoryId, (updatedCounts.get(s.categoryId) ?? 0) + 1);
  }

  return (
    <>
      <CategoryTabs
        categories={categories}
        activeId={active?.id ?? ''}
        updatedCounts={updatedCounts}
        onSelect={setActiveId}
        onAdd={addCategory}
        onReorder={reorderCategories}
      />

      {error && (
        <p className="banner banner--error" role="alert">
          {error}
        </p>
      )}

      {active ? (
        <CategoryPanel
          // Remounting per tab resets the add form when switching tabs.
          key={active.id}
          category={active}
          series={series.filter((s) => s.categoryId === active.id)}
          now={now}
          clock={clock}
          apply={apply}
          onAdd={(input) => addSeries(active.id, input)}
          onDeleteCategory={() => deleteCategory(active.id)}
        />
      ) : (
        <p className="empty">Add a tab to start a backlog.</p>
      )}
    </>
  );
}

interface PanelProps {
  category: Category;
  series: Series[];
  now: Date;
  clock: () => Date;
  apply: (change: (all: Series[]) => Series[]) => void;
  onAdd: (input: NewSeriesInput) => void;
  onDeleteCategory: () => void;
}

function CategoryPanel({
  category,
  series,
  now,
  clock,
  apply,
  onAdd,
  onDeleteCategory,
}: PanelProps) {
  const reading = readingList(series);
  const finished = finishedList(series);
  const updatedIds = new Set(reading.filter((s) => hasNewChapter(s, now)).map((s) => s.id));
  const stale = reading.filter((s) => isStale(s, now));

  return (
    <div id="backlog-panel" role="tabpanel" aria-labelledby={`tab-${category.id}`}>
      {updatedIds.size > 0 && (
        <p className="banner" role="status">
          {updatedIds.size === 1
            ? '1 series has a new chapter since you last read it.'
            : `${updatedIds.size} series have new chapters since you last read them.`}
        </p>
      )}

      {stale.length > 0 && (
        <section className="check-in" aria-labelledby="check-in-heading">
          <h2 id="check-in-heading">Still reading these?</h2>
          <ul>
            {stale.map((s) => (
              <li key={s.id}>
                <span>
                  <strong>{s.title}</strong>: not opened in {daysSince(s.lastReadAt, now)} days
                </span>
                <span className="card__actions">
                  <button
                    type="button"
                    onClick={() => apply((all) => snoozeStale(all, s.id, clock()))}
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    className="button--quiet"
                    onClick={() => apply((all) => removeSeries(all, s.id))}
                  >
                    Drop
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SeriesForm
        ariaLabel={`Add to ${category.name}`}
        submitLabel="Add to backlog"
        hasSchedule={category.hasSchedule}
        onSubmit={onAdd}
      />

      <section aria-labelledby="reading-heading">
        <h2 id="reading-heading">Reading ({reading.length})</h2>
        {reading.length === 0 ? (
          <p className="empty">Nothing here yet. Add what you're following above.</p>
        ) : (
          <ul className="list">
            {reading.map((s) => (
              <ReadingCard
                key={s.id}
                series={s}
                hasSchedule={category.hasSchedule}
                now={now}
                updated={updatedIds.has(s.id)}
                onOpen={(id) => apply((all) => markRead(all, id, clock()))}
                onEdit={(id, input) => apply((all) => editSeries(all, id, input))}
                onFinish={(id) => apply((all) => markFinished(all, id, clock()))}
                onDrop={(id) => apply((all) => removeSeries(all, id))}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="finished-heading">
        <h2 id="finished-heading">Finished ({finished.length})</h2>
        {finished.length === 0 ? (
          <p className="empty">Series you mark as finished show up here.</p>
        ) : (
          <ul className="list">
            {finished.map((s) => (
              <FinishedCard
                key={s.id}
                series={s}
                onResume={(id) => apply((all) => resumeReading(all, id, clock()))}
                onRemove={(id) => apply((all) => removeSeries(all, id))}
              />
            ))}
          </ul>
        )}
      </section>

      {series.length === 0 && (
        <p className="tab-delete">
          <button type="button" className="button--quiet" onClick={onDeleteCategory}>
            Delete the {category.name} tab
          </button>
        </p>
      )}
    </div>
  );
}

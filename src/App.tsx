import { useEffect, useState } from 'react';
import {
  createSeries,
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
  type NewSeriesInput,
  type Series,
} from './backlog';
import { SeriesForm } from './components/SeriesForm';
import { FinishedCard, ReadingCard } from './components/SeriesCard';
import { createLocalStore, type BacklogStore } from './storage';

interface Props {
  store?: BacklogStore;
  clock?: () => Date;
  newId?: () => string;
}

// Module-level defaults keep the same instances across renders, so the save
// effect below only runs when the series actually change.
const defaultStore = createLocalStore();
const systemClock = () => new Date();
const randomId = () => crypto.randomUUID();

export default function App({ store = defaultStore, clock = systemClock, newId = randomId }: Props) {
  const [series, setSeries] = useState<Series[]>(() => store.load());

  useEffect(() => {
    store.save(series);
  }, [store, series]);

  // Recomputed on every render, which is often enough for day-level schedules.
  const now = clock();
  const reading = readingList(series);
  const finished = finishedList(series);
  const updatedIds = new Set(reading.filter((s) => hasNewChapter(s, now)).map((s) => s.id));
  const stale = reading.filter((s) => isStale(s, now));

  return (
    <main className="app">
      <header>
        <h1>My Backlog</h1>
      </header>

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
                  <button type="button" onClick={() => setSeries((all) => snoozeStale(all, s.id, clock()))}>
                    Keep
                  </button>
                  <button
                    type="button"
                    className="button--quiet"
                    onClick={() => setSeries((all) => removeSeries(all, s.id))}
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
        ariaLabel="Add a series"
        submitLabel="Add to backlog"
        onSubmit={(input: NewSeriesInput) => setSeries((all) => [...all, createSeries(input, newId(), clock())])}
      />

      <section aria-labelledby="reading-heading">
        <h2 id="reading-heading">Reading ({reading.length})</h2>
        {reading.length === 0 ? (
          <p className="empty">Nothing here yet. Add the series you're following above.</p>
        ) : (
          <ul className="list">
            {reading.map((s) => (
              <ReadingCard
                key={s.id}
                series={s}
                now={now}
                updated={updatedIds.has(s.id)}
                onOpen={(id) => setSeries((all) => markRead(all, id, clock()))}
                onEdit={(id, input) => setSeries((all) => editSeries(all, id, input))}
                onFinish={(id) => setSeries((all) => markFinished(all, id, clock()))}
                onDrop={(id) => setSeries((all) => removeSeries(all, id))}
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
                onResume={(id) => setSeries((all) => resumeReading(all, id, clock()))}
                onRemove={(id) => setSeries((all) => removeSeries(all, id))}
              />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

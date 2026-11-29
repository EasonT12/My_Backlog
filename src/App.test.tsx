import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';
import type { Series } from './backlog';
import type { BacklogStore } from './storage';

function memoryStore(initial: Series[] = []): BacklogStore & { saved: Series[] } {
  const store = {
    saved: initial,
    load: () => initial,
    save: (series: Series[]) => {
      store.saved = series;
    },
  };
  return store;
}

function stored(id: string, title: string, overrides: Partial<Series> = {}): Series {
  return {
    id,
    title,
    url: `https://example.com/${id}`,
    schedule: { kind: 'irregular' },
    addedAt: new Date(2026, 9, 1).toISOString(),
    lastReadAt: new Date(2026, 10, 20).toISOString(),
    status: 'reading',
    finishedAt: null,
    staleSnoozedAt: null,
    ...overrides,
  };
}

// Sunday 2026-11-29, 10:00 local time.
const clock = () => new Date(2026, 10, 29, 10);
let idCounter = 0;
const newId = () => `new-${++idCounter}`;

function readingTitles(): string[] {
  const list = screen.getByRole('region', { name: /^Reading/ });
  // Titles are links when the series has a URL and plain text otherwise.
  return Array.from(list.querySelectorAll('.card__title')).map((title) => title.textContent ?? '');
}

describe('App', () => {
  it('adds a series to the top of the reading list and saves it', async () => {
    const store = memoryStore([stored('a', 'Older Series')]);
    render(<App store={store} clock={clock} newId={newId} />);

    await userEvent.type(screen.getByLabelText('Title'), 'Kagurabachi');
    await userEvent.type(screen.getByLabelText('Link (optional)'), 'https://example.com/kagura');
    await userEvent.selectOptions(screen.getByLabelText('Updates (optional)'), 'monthly');
    await userEvent.clear(screen.getByLabelText('Day of month'));
    await userEvent.type(screen.getByLabelText('Day of month'), '15');
    await userEvent.click(screen.getByRole('button', { name: 'Add to backlog' }));

    expect(readingTitles()).toEqual(['Kagurabachi', 'Older Series']);
    expect(screen.getByText(/Monthly on the 15th/)).toBeInTheDocument();
    expect(store.saved.find((s) => s.title === 'Kagurabachi')?.schedule).toEqual({
      kind: 'monthly',
      dayOfMonth: 15,
    });
  });

  it('highlights series with a release since the last read and announces them', () => {
    const store = memoryStore([
      // Released Tuesday the 24th, last read the 20th.
      stored('u', 'Updated Series', { schedule: { kind: 'weekly', weekday: 2 } }),
      stored('c', 'Caught Up Series', { lastReadAt: new Date(2026, 10, 28).toISOString() }),
    ]);
    render(<App store={store} clock={clock} newId={newId} />);

    expect(screen.getByRole('status')).toHaveTextContent('1 series has a new chapter');
    const updatedCard = screen.getByRole('link', { name: 'Updated Series' }).closest('li');
    expect(updatedCard).toHaveClass('card--updated');
    expect(within(updatedCard!).getByText('New chapter')).toBeInTheDocument();
  });

  it('moves a series to the top and clears its highlight when opened', async () => {
    const store = memoryStore([
      stored('u', 'Updated Series', { schedule: { kind: 'weekly', weekday: 2 } }),
      stored('c', 'Caught Up Series', { lastReadAt: new Date(2026, 10, 28).toISOString() }),
    ]);
    render(<App store={store} clock={clock} newId={newId} />);
    expect(readingTitles()).toEqual(['Caught Up Series', 'Updated Series']);

    await userEvent.click(screen.getByRole('link', { name: 'Updated Series' }));

    expect(readingTitles()).toEqual(['Updated Series', 'Caught Up Series']);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(store.saved.find((s) => s.id === 'u')?.lastReadAt).toBe(clock().toISOString());
  });

  it('opens the reading link from the Read button and marks the series as read', async () => {
    const store = memoryStore([
      stored('u', 'Updated Series', { schedule: { kind: 'weekly', weekday: 2 } }),
      stored('c', 'Caught Up Series', { lastReadAt: new Date(2026, 10, 28).toISOString() }),
    ]);
    render(<App store={store} clock={clock} newId={newId} />);
    const card = screen.getByRole('link', { name: 'Updated Series' }).closest('li')!;
    const readLink = within(card).getByRole('link', { name: 'Read' });
    expect(readLink).toHaveAttribute('href', 'https://example.com/u');
    expect(readLink).toHaveAttribute('target', '_blank');

    await userEvent.click(readLink);

    expect(readingTitles()).toEqual(['Updated Series', 'Caught Up Series']);
    expect(store.saved.find((s) => s.id === 'u')?.lastReadAt).toBe(clock().toISOString());
  });

  it('moves a finished series to the finished list', async () => {
    render(<App store={memoryStore([stored('a', 'Chainsaw Man')])} clock={clock} newId={newId} />);

    await userEvent.click(screen.getByRole('button', { name: 'Finished' }));

    expect(readingTitles()).toEqual([]);
    const finished = screen.getByRole('region', { name: /^Finished/ });
    expect(within(finished).getByRole('link', { name: 'Chainsaw Man' })).toBeInTheDocument();
  });

  it('asks about series not opened in a month, with keep and drop', async () => {
    const store = memoryStore([
      stored('k', 'Keep Me', { lastReadAt: new Date(2026, 9, 1).toISOString() }),
      stored('d', 'Drop Me', { lastReadAt: new Date(2026, 9, 1).toISOString() }),
    ]);
    render(<App store={store} clock={clock} newId={newId} />);
    const checkIn = screen.getByRole('region', { name: 'Still reading these?' });
    expect(checkIn).toHaveTextContent('Keep Me: not opened in 59 days');

    const keepRow = within(checkIn).getByText('Keep Me').closest('li')!;
    await userEvent.click(within(keepRow).getByRole('button', { name: 'Keep' }));
    const dropRow = within(checkIn).getByText('Drop Me').closest('li')!;
    await userEvent.click(within(dropRow).getByRole('button', { name: 'Drop' }));

    expect(screen.queryByRole('region', { name: 'Still reading these?' })).not.toBeInTheDocument();
    expect(readingTitles()).toEqual(['Keep Me']);
  });

  it('adds a series with only a title and greys out its Read button', async () => {
    render(<App store={memoryStore()} clock={clock} newId={newId} />);

    await userEvent.type(screen.getByLabelText('Title'), 'Vinland Saga');
    await userEvent.click(screen.getByRole('button', { name: 'Add to backlog' }));

    expect(readingTitles()).toEqual(['Vinland Saga']);
    expect(screen.queryByRole('link', { name: 'Vinland Saga' })).not.toBeInTheDocument();
    expect(screen.getByText(/Update schedule unknown/)).toBeInTheDocument();
    const read = screen.getByRole('button', { name: 'Read' });
    expect(read).toHaveAttribute('aria-disabled', 'true');
    expect(read).toHaveAttribute('title', 'Add a link to this series');
  });

  it('edits a series from the three-dots menu', async () => {
    const store = memoryStore([stored('a', 'Typo Title', { url: '' })]);
    render(<App store={store} clock={clock} newId={newId} />);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Typo Title' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit Typo Title' });
    await userEvent.clear(within(form).getByLabelText('Title'));
    await userEvent.type(within(form).getByLabelText('Title'), 'Fixed Title');
    await userEvent.type(within(form).getByLabelText('Link (optional)'), 'https://example.com/fixed');
    await userEvent.selectOptions(within(form).getByLabelText('Updates (optional)'), 'weekly');
    await userEvent.selectOptions(within(form).getByLabelText('On'), 'Friday');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('form', { name: /^Edit/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fixed Title' })).toHaveAttribute('href', 'https://example.com/fixed');
    expect(screen.getByText(/Every Friday/)).toBeInTheDocument();
    expect(store.saved[0]).toMatchObject({ title: 'Fixed Title', lastReadAt: stored('a', '').lastReadAt });
  });

  it('cancels an edit without saving', async () => {
    const store = memoryStore([stored('a', 'Original')]);
    render(<App store={store} clock={clock} newId={newId} />);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Original' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    await userEvent.type(screen.getByDisplayValue('Original'), ' changed');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(readingTitles()).toEqual(['Original']);
  });

  it('drops a series from the three-dots menu', async () => {
    render(<App store={memoryStore([stored('a', 'Keep'), stored('b', 'Gone')])} clock={clock} newId={newId} />);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Gone' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Drop' }));

    expect(readingTitles()).toEqual(['Keep']);
  });

  it('closes the menu when clicking elsewhere', async () => {
    render(<App store={memoryStore([stored('a', 'Series')])} clock={clock} newId={newId} />);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Series' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('heading', { name: 'My Backlog' }));

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

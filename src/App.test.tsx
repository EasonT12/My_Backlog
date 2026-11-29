import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';
import { ApiError, type BacklogApi, type Credentials, type User } from './api';
import { createSeries, type Category, type Series } from './backlog';

// Sunday 2026-11-29, 10:00 local time.
const clock = () => new Date(2026, 10, 29, 10);

const MANGA: Category = { id: 'manga', name: 'Manga', hasSchedule: true, position: 0 };
const BOOKS: Category = { id: 'books', name: 'Books', hasSchedule: false, position: 1 };
const EASON: User = { id: 'user-1', username: 'eason' };

function stored(id: string, title: string, overrides: Partial<Series> = {}): Series {
  return {
    id,
    categoryId: MANGA.id,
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

/** An in-memory stand-in for the server, holding one account's backlog. */
function fakeApi(options: { user?: User | null; series?: Series[]; categories?: Category[] } = {}) {
  const server = {
    user: options.user === undefined ? EASON : options.user,
    categories: options.categories ?? [MANGA, BOOKS],
    series: options.series ?? [],
    lastCredentials: null as Credentials | null,
  };
  let nextId = 0;

  function signInAs(credentials: Credentials): User {
    if (credentials.password !== 'correct horse')
      throw new ApiError(401, 'Wrong username or password.');
    server.lastCredentials = credentials;
    server.user = { id: 'user-1', username: credentials.username };
    return server.user;
  }

  const api: BacklogApi = {
    currentUser: async () => server.user,
    signIn: async (credentials) => signInAs(credentials),
    signUp: async (credentials) => signInAs(credentials),
    signOut: async () => {
      server.user = null;
    },
    loadBacklog: async () => ({ categories: [...server.categories], series: [...server.series] }),
    addCategory: async (input) => {
      const category = { id: `cat-${++nextId}`, ...input, position: server.categories.length };
      server.categories = [...server.categories, category];
      return category;
    },
    reorderCategories: async (ids) => {
      server.categories = ids.map((id) => server.categories.find((c) => c.id === id)!);
    },
    deleteCategory: async (id) => {
      server.categories = server.categories.filter((c) => c.id !== id);
    },
    addSeries: async (categoryId, input) => {
      const series = createSeries(input, `new-${++nextId}`, categoryId, clock());
      server.series = [...server.series, series];
      return series;
    },
    updateSeries: async (series) => {
      server.series = server.series.map((s) => (s.id === series.id ? series : s));
      return series;
    },
    deleteSeries: async (id) => {
      server.series = server.series.filter((s) => s.id !== id);
    },
  };
  return { api, server };
}

async function renderBacklog(series: Series[] = [], categories?: Category[]) {
  const fake = fakeApi({ series, categories });
  render(<App api={fake.api} clock={clock} />);
  await screen.findByRole('tablist', { name: 'Backlogs' });
  return fake.server;
}

function readingTitles(): string[] {
  const list = screen.getByRole('region', { name: /^Reading/ });
  // Titles are links when the series has a URL and plain text otherwise.
  return Array.from(list.querySelectorAll('.card__title')).map((title) => title.textContent ?? '');
}

describe('signing in', () => {
  it('goes straight to the backlog when a remembered session exists', async () => {
    await renderBacklog([stored('a', 'Remembered Series')]);

    expect(screen.getByText(/Signed in as/)).toHaveTextContent('Signed in as eason');
    expect(readingTitles()).toEqual(['Remembered Series']);
  });

  it('signs in with "keep me signed in" checked by default', async () => {
    const { api, server } = fakeApi({ user: null });
    render(<App api={api} clock={clock} />);

    await userEvent.type(await screen.findByLabelText('Username'), 'eason');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('tablist', { name: 'Backlogs' })).toBeInTheDocument();
    expect(server.lastCredentials).toEqual({
      username: 'eason',
      password: 'correct horse',
      remember: true,
    });
  });

  it('shows the server error for a wrong password', async () => {
    const { api } = fakeApi({ user: null });
    render(<App api={api} clock={clock} />);

    await userEvent.type(await screen.findByLabelText('Username'), 'eason');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong username or password.');
  });

  it('creates an account without remembering the device when unchecked', async () => {
    const { api, server } = fakeApi({ user: null });
    render(<App api={api} clock={clock} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Create an account' }));
    await userEvent.type(screen.getByLabelText('Username'), 'new_reader');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByLabelText('Keep me signed in on this device'));
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText(/Signed in as/)).toHaveTextContent('new_reader');
    expect(server.lastCredentials?.remember).toBe(false);
  });

  it('signs out back to the sign-in form', async () => {
    const server = await renderBacklog();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('form', { name: 'Sign in' })).toBeInTheDocument();
    expect(server.user).toBeNull();
  });
});

describe('tabs', () => {
  it('shows only the selected tab, with new-chapter counts on each tab', async () => {
    await renderBacklog([
      // Released Tuesday the 24th, last read the 20th.
      stored('m', 'Manga Series', { schedule: { kind: 'weekly', weekday: 2 } }),
      stored('b', 'Book Series', { categoryId: BOOKS.id }),
    ]);

    expect(screen.getByRole('tab', { name: 'Manga 1 new' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(readingTitles()).toEqual(['Manga Series']);

    await userEvent.click(screen.getByRole('tab', { name: 'Books' }));

    expect(readingTitles()).toEqual(['Book Series']);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('hides update schedules in a tab without them, such as Books', async () => {
    const server = await renderBacklog([stored('b', 'Piranesi', { categoryId: BOOKS.id })]);
    await userEvent.click(screen.getByRole('tab', { name: 'Books' }));

    expect(screen.queryByLabelText('Updates (optional)')).not.toBeInTheDocument();
    expect(screen.queryByText(/Update schedule unknown/)).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Title'), 'Dune');
    await userEvent.click(screen.getByRole('button', { name: 'Add to backlog' }));

    await waitFor(() =>
      expect(server.series.find((s) => s.title === 'Dune')?.categoryId).toBe(BOOKS.id),
    );
  });

  it('adds a custom tab and switches to it', async () => {
    const server = await renderBacklog();

    await userEvent.click(screen.getByRole('button', { name: '+ New tab' }));
    const dialog = screen.getByRole('dialog', { name: 'New tab' });
    expect(within(dialog).getByLabelText('Tab name')).toHaveFocus();
    await userEvent.type(within(dialog).getByLabelText('Tab name'), 'Podcasts');
    await userEvent.click(within(dialog).getByLabelText('Has an update schedule'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create tab' }));

    expect(await screen.findByRole('tab', { name: 'Podcasts' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(server.categories.at(-1)).toMatchObject({ name: 'Podcasts', hasSchedule: false });
    expect(screen.queryByLabelText('Updates (optional)')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the new-tab dialog with Escape without adding a tab', async () => {
    const server = await renderBacklog();

    await userEvent.click(screen.getByRole('button', { name: '+ New tab' }));
    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(server.categories).toHaveLength(2);
  });

  it('reorders tabs by dragging one onto another and saves the order', async () => {
    const podcasts: Category = { id: 'podcasts', name: 'Podcasts', hasSchedule: true, position: 2 };
    const server = await renderBacklog([], [MANGA, BOOKS, podcasts]);
    const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

    // jsdom has no DataTransfer, so pass a minimal stand-in.
    const dataTransfer = { setData: () => {}, effectAllowed: '', dropEffect: '' };
    fireEvent.dragStart(screen.getByRole('tab', { name: 'Podcasts' }), { dataTransfer });
    fireEvent.dragOver(screen.getByRole('tab', { name: 'Manga' }), { dataTransfer });
    fireEvent.drop(screen.getByRole('tab', { name: 'Manga' }), { dataTransfer });

    expect(tabNames()).toEqual(['Podcasts', 'Manga', 'Books']);
    await waitFor(() => expect(server.categories.map((c) => c.id)).toEqual(['podcasts', 'manga', 'books']));
  });

  it('moves the focused tab with Alt+Arrow keys', async () => {
    const server = await renderBacklog();

    screen.getByRole('tab', { name: 'Manga' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Books', 'Manga']);
    await waitFor(() => expect(server.categories.map((c) => c.id)).toEqual(['books', 'manga']));
  });

  it('offers to delete a tab only when it is empty', async () => {
    const server = await renderBacklog([stored('a', 'Keeps Manga')]);
    expect(screen.queryByRole('button', { name: /^Delete the/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Books' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete the Books tab' }));

    await waitFor(() =>
      expect(screen.queryByRole('tab', { name: 'Books' })).not.toBeInTheDocument(),
    );
    expect(server.categories.map((c) => c.name)).toEqual(['Manga']);
  });
});

describe('backlog', () => {
  it('adds a series to the top of the reading list and saves it', async () => {
    const server = await renderBacklog([stored('a', 'Older Series')]);

    await userEvent.type(screen.getByLabelText('Title'), 'Kagurabachi');
    await userEvent.type(screen.getByLabelText('Link (optional)'), 'https://example.com/kagura');
    await userEvent.selectOptions(screen.getByLabelText('Updates (optional)'), 'monthly');
    await userEvent.clear(screen.getByLabelText('Day of month'));
    await userEvent.type(screen.getByLabelText('Day of month'), '15');
    await userEvent.click(screen.getByRole('button', { name: 'Add to backlog' }));

    await waitFor(() => expect(readingTitles()).toEqual(['Kagurabachi', 'Older Series']));
    expect(screen.getByText(/Monthly on the 15th/)).toBeInTheDocument();
    expect(server.series.find((s) => s.title === 'Kagurabachi')).toMatchObject({
      categoryId: MANGA.id,
      schedule: { kind: 'monthly', dayOfMonth: 15 },
    });
  });

  it('highlights series with a release since the last read and announces them', async () => {
    await renderBacklog([
      stored('u', 'Updated Series', { schedule: { kind: 'weekly', weekday: 2 } }),
      stored('c', 'Caught Up Series', { lastReadAt: new Date(2026, 10, 28).toISOString() }),
    ]);

    expect(screen.getByRole('status')).toHaveTextContent('1 series has a new chapter');
    const updatedCard = screen.getByRole('link', { name: 'Updated Series' }).closest('li');
    expect(updatedCard).toHaveClass('card--updated');
    expect(within(updatedCard!).getByText('New chapter')).toBeInTheDocument();
  });

  it('moves a series to the top, clears its highlight, and saves when opened from Read', async () => {
    const server = await renderBacklog([
      stored('u', 'Updated Series', { schedule: { kind: 'weekly', weekday: 2 } }),
      stored('c', 'Caught Up Series', { lastReadAt: new Date(2026, 10, 28).toISOString() }),
    ]);
    expect(readingTitles()).toEqual(['Caught Up Series', 'Updated Series']);
    const card = screen.getByRole('link', { name: 'Updated Series' }).closest('li')!;
    const readLink = within(card).getByRole('link', { name: 'Read' });
    expect(readLink).toHaveAttribute('href', 'https://example.com/u');
    expect(readLink).toHaveAttribute('target', '_blank');

    await userEvent.click(readLink);

    expect(readingTitles()).toEqual(['Updated Series', 'Caught Up Series']);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(server.series.find((s) => s.id === 'u')?.lastReadAt).toBe(clock().toISOString()),
    );
  });

  it('moves a finished series to the finished list', async () => {
    const server = await renderBacklog([stored('a', 'Chainsaw Man')]);

    await userEvent.click(screen.getByRole('button', { name: 'Finished' }));

    expect(readingTitles()).toEqual([]);
    const finished = screen.getByRole('region', { name: /^Finished/ });
    expect(within(finished).getByRole('link', { name: 'Chainsaw Man' })).toBeInTheDocument();
    await waitFor(() => expect(server.series[0].status).toBe('finished'));
  });

  it('asks about series not opened in a month, with keep and drop', async () => {
    const server = await renderBacklog([
      stored('k', 'Keep Me', { lastReadAt: new Date(2026, 9, 1).toISOString() }),
      stored('d', 'Drop Me', { lastReadAt: new Date(2026, 9, 1).toISOString() }),
    ]);
    const checkIn = screen.getByRole('region', { name: 'Still reading these?' });
    expect(checkIn).toHaveTextContent('Keep Me: not opened in 59 days');

    const keepRow = within(checkIn).getByText('Keep Me').closest('li')!;
    await userEvent.click(within(keepRow).getByRole('button', { name: 'Keep' }));
    const dropRow = within(checkIn).getByText('Drop Me').closest('li')!;
    await userEvent.click(within(dropRow).getByRole('button', { name: 'Drop' }));

    expect(screen.queryByRole('region', { name: 'Still reading these?' })).not.toBeInTheDocument();
    expect(readingTitles()).toEqual(['Keep Me']);
    await waitFor(() => expect(server.series.map((s) => s.title)).toEqual(['Keep Me']));
  });

  it('adds a series that updates every 2 weeks from a chosen date', async () => {
    const server = await renderBacklog();

    await userEvent.type(screen.getByLabelText('Title'), 'Sakamoto Days');
    await userEvent.selectOptions(screen.getByLabelText('Updates (optional)'), 'biweekly');
    fireEvent.change(screen.getByLabelText('Next update on'), { target: { value: '2026-11-24' } });
    await userEvent.click(screen.getByRole('button', { name: 'Add to backlog' }));

    expect(await screen.findByText(/Every 2 weeks on Tuesday/)).toBeInTheDocument();
    expect(server.series[0].schedule).toEqual({
      kind: 'interval',
      every: 2,
      unit: 'week',
      startDate: '2026-11-24',
    });
  });

  it('sets a custom schedule from the custom dialog', async () => {
    const server = await renderBacklog();

    await userEvent.type(screen.getByLabelText('Title'), 'Daily Webcomic');
    await userEvent.selectOptions(screen.getByLabelText('Updates (optional)'), 'custom');
    const dialog = screen.getByRole('dialog', { name: 'Custom update schedule' });
    await userEvent.clear(within(dialog).getByLabelText('Repeat every'));
    await userEvent.type(within(dialog).getByLabelText('Repeat every'), '3');
    await userEvent.selectOptions(within(dialog).getByLabelText('Unit'), 'day');
    fireEvent.change(within(dialog).getByLabelText('Next update on'), {
      target: { value: '2026-11-28' },
    });
    expect(within(dialog).getByText('Every 3 days')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText(/Every 3 days/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add to backlog' }));

    await waitFor(() =>
      expect(server.series[0]?.schedule).toEqual({
        kind: 'interval',
        every: 3,
        unit: 'day',
        startDate: '2026-11-28',
      }),
    );
  });

  it('puts the menu back when the custom dialog is cancelled', async () => {
    await renderBacklog();

    await userEvent.selectOptions(screen.getByLabelText('Updates (optional)'), 'weekly');
    await userEvent.selectOptions(screen.getByLabelText('Updates (optional)'), 'custom');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Updates (optional)')).toHaveValue('weekly');
  });

  it('adds a series with only a title and greys out its Read button', async () => {
    await renderBacklog();

    await userEvent.type(screen.getByLabelText('Title'), 'Vinland Saga');
    await userEvent.click(screen.getByRole('button', { name: 'Add to backlog' }));

    await waitFor(() => expect(readingTitles()).toEqual(['Vinland Saga']));
    expect(screen.queryByRole('link', { name: 'Vinland Saga' })).not.toBeInTheDocument();
    expect(screen.getByText(/Update schedule unknown/)).toBeInTheDocument();
    const read = screen.getByRole('button', { name: 'Read' });
    expect(read).toHaveAttribute('aria-disabled', 'true');
    expect(read).toHaveAttribute('title', 'Add a link to this series');
  });

  it('edits a series from the three-dots menu', async () => {
    const server = await renderBacklog([stored('a', 'Typo Title', { url: '' })]);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Typo Title' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit Typo Title' });
    await userEvent.clear(within(form).getByLabelText('Title'));
    await userEvent.type(within(form).getByLabelText('Title'), 'Fixed Title');
    await userEvent.type(
      within(form).getByLabelText('Link (optional)'),
      'https://example.com/fixed',
    );
    await userEvent.selectOptions(within(form).getByLabelText('Updates (optional)'), 'weekly');
    await userEvent.selectOptions(within(form).getByLabelText('On'), 'Friday');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    expect(screen.queryByRole('form', { name: /^Edit/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fixed Title' })).toHaveAttribute(
      'href',
      'https://example.com/fixed',
    );
    expect(screen.getByText(/Every Friday/)).toBeInTheDocument();
    await waitFor(() =>
      expect(server.series[0]).toMatchObject({
        title: 'Fixed Title',
        lastReadAt: stored('a', '').lastReadAt,
      }),
    );
  });

  it('cancels an edit without saving', async () => {
    await renderBacklog([stored('a', 'Original')]);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Original' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    await userEvent.type(screen.getByDisplayValue('Original'), ' changed');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(readingTitles()).toEqual(['Original']);
  });

  it('drops a series from the three-dots menu', async () => {
    const server = await renderBacklog([stored('a', 'Keep'), stored('b', 'Gone')]);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Gone' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Drop' }));

    expect(readingTitles()).toEqual(['Keep']);
    await waitFor(() => expect(server.series.map((s) => s.id)).toEqual(['a']));
  });

  it('closes the menu when clicking elsewhere', async () => {
    await renderBacklog([stored('a', 'Series')]);

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Series' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('heading', { name: 'My Backlog' }));

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('shows the error and restores the saved backlog when a change fails', async () => {
    const { api, server } = fakeApi({ series: [stored('a', 'Stays Put')] });
    api.updateSeries = async () => {
      throw new ApiError(500, 'Something went wrong on the server.');
    };
    render(<App api={api} clock={clock} />);
    await screen.findByRole('tablist', { name: 'Backlogs' });

    await userEvent.click(screen.getByRole('button', { name: 'Finished' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong on the server.',
    );
    await waitFor(() => expect(readingTitles()).toEqual(['Stays Put']));
    expect(server.series[0].status).toBe('reading');
  });
});

// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Category, Series } from '../src/backlog.js';
import { createApp, DEFAULT_CATEGORIES, SESSION_COOKIE } from './app.js';
import { readSchema, type Db } from './db.js';

// PGlite is Postgres compiled to WebAssembly, so these tests run real SQL
// without a database server.
const pglite = new PGlite();

const db: Db = {
  async query<Row>(sql: string, params?: unknown[]) {
    const result = await pglite.query<Row>(sql, params);
    return { rows: result.rows };
  },
  transaction(work) {
    return pglite.transaction((tx) =>
      work({
        async query<Row>(sql: string, params?: unknown[]) {
          return { rows: (await tx.query<Row>(sql, params)).rows };
        },
      }),
    );
  },
};

let currentTime = new Date('2026-11-29T10:00:00Z');
const app = createApp({ db, secureCookies: true, now: () => currentTime });

beforeAll(async () => {
  await pglite.exec(await readSchema());
});

afterAll(() => pglite.close());

beforeEach(async () => {
  currentTime = new Date('2026-11-29T10:00:00Z');
  await pglite.exec('TRUNCATE users CASCADE');
});

/** A tiny cookie-keeping client, standing in for one browser. */
function browser() {
  let cookie = '';

  async function request(method: string, path: string, body?: unknown) {
    // Browsers send Origin with every fetch that changes data; the CSRF check needs it.
    const headers: Record<string, string> = { origin: 'http://localhost' };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await app.request(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie?.startsWith(`${SESSION_COOKIE}=`)) {
      const value = setCookie.split(';')[0];
      cookie = value === `${SESSION_COOKIE}=` ? '' : value;
    }
    const text = await response.text();
    return { status: response.status, setCookie, json: text ? JSON.parse(text) : null };
  }

  return {
    request,
    get: (path: string) => request('GET', path),
    post: (path: string, body?: unknown) => request('POST', path, body ?? {}),
    put: (path: string, body: unknown) => request('PUT', path, body),
    delete: (path: string) => request('DELETE', path),
  };
}

async function signedIn(username = 'eason', remember = false) {
  const client = browser();
  const response = await client.post('/api/auth/signup', {
    username,
    password: 'correct horse',
    remember,
  });
  expect(response.status).toBe(201);
  return client;
}

async function backlog(
  client: ReturnType<typeof browser>,
): Promise<{ categories: Category[]; series: Series[] }> {
  const response = await client.get('/api/backlog');
  expect(response.status).toBe(200);
  return response.json;
}

async function tab(client: ReturnType<typeof browser>, name: string): Promise<Category> {
  const found = (await backlog(client)).categories.find((c) => c.name === name);
  if (!found) throw new Error(`No ${name} tab`);
  return found;
}

describe('accounts', () => {
  it('signs up with the default tabs and keeps the user signed in', async () => {
    const client = await signedIn();

    expect((await client.get('/api/auth/me')).json.user.username).toBe('eason');
    expect((await backlog(client)).categories.map((c) => [c.name, c.hasSchedule])).toEqual(
      DEFAULT_CATEGORIES.map((c) => [c.name, c.hasSchedule]),
    );
  });

  it('rejects a username that differs from an existing one only by case', async () => {
    await signedIn('Eason');
    const response = await browser().post('/api/auth/signup', {
      username: 'eason',
      password: 'another pass',
    });
    expect(response).toMatchObject({ status: 409, json: { error: 'That username is taken.' } });
  });

  it('rejects short passwords and odd usernames', async () => {
    expect(
      (await browser().post('/api/auth/signup', { username: 'eason', password: 'short' })).status,
    ).toBe(400);
    expect(
      (await browser().post('/api/auth/signup', { username: 'e a', password: 'long enough' }))
        .status,
    ).toBe(400);
  });

  it('signs in with the right password only, giving the same error for unknown users', async () => {
    await signedIn('eason');

    const wrong = await browser().post('/api/auth/login', {
      username: 'eason',
      password: 'nope nope',
    });
    const unknown = await browser().post('/api/auth/login', {
      username: 'nobody',
      password: 'nope nope',
    });
    expect(wrong).toMatchObject({ status: 401, json: { error: 'Wrong username or password.' } });
    expect(unknown.json).toEqual(wrong.json);

    const client = browser();
    expect(
      (await client.post('/api/auth/login', { username: 'EASON', password: 'correct horse' }))
        .status,
    ).toBe(200);
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });

  it('sets a secure, http-only cookie that persists only when remembered', async () => {
    const remembered = await browser().post('/api/auth/signup', {
      username: 'remembered',
      password: 'correct horse',
      remember: true,
    });
    const forgotten = await browser().post('/api/auth/signup', {
      username: 'forgotten',
      password: 'correct horse',
    });

    for (const response of [remembered, forgotten]) {
      expect(response.setCookie).toMatch(/HttpOnly/);
      expect(response.setCookie).toMatch(/Secure/);
      expect(response.setCookie).toMatch(/SameSite=Lax/);
    }
    expect(remembered.setCookie).toMatch(/Max-Age=2592000/);
    expect(forgotten.setCookie).not.toMatch(/Max-Age/);
  });

  it('ends browser sessions after a day but slides remembered sessions forward', async () => {
    const shortLived = await signedIn('short', false);
    const remembered = await signedIn('long', true);

    // Visit every 20 days: within the 30-day window each time, so it keeps renewing.
    for (let visit = 1; visit <= 3; visit++) {
      currentTime = new Date(currentTime.getTime() + 20 * 24 * 60 * 60 * 1000);
      expect((await remembered.get('/api/auth/me')).status).toBe(200);
    }
    expect((await shortLived.get('/api/auth/me')).status).toBe(401);

    currentTime = new Date(currentTime.getTime() + 31 * 24 * 60 * 60 * 1000);
    expect((await remembered.get('/api/auth/me')).status).toBe(401);
  });

  it('signs out by deleting the session', async () => {
    const client = await signedIn();
    expect((await client.post('/api/auth/logout')).status).toBe(204);
    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('refuses requests without a session or with a non-JSON body', async () => {
    expect((await browser().get('/api/backlog')).status).toBe(401);

    const client = await signedIn();
    const form = await client.request('POST', '/api/categories');
    expect(form.status).toBe(415);
  });

  it('refuses changes sent from another site', async () => {
    const client = await signedIn();
    const manga = await tab(client, 'Manga');
    const response = await app.request(`/api/categories/${manga.id}`, {
      method: 'DELETE',
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    });
    expect(response.status).toBe(403);
  });
});

describe('series', () => {
  it('adds, updates, and deletes a series in a tab', async () => {
    const client = await signedIn();
    const manga = await tab(client, 'Manga');

    const created = await client.post('/api/series', {
      categoryId: manga.id,
      title: '  Kagurabachi ',
      url: 'https://example.com/kagura',
      schedule: { kind: 'weekly', weekday: 1 },
    });
    expect(created.status).toBe(201);
    expect(created.json.series).toMatchObject({
      categoryId: manga.id,
      title: 'Kagurabachi',
      status: 'reading',
      lastReadAt: '2026-11-29T10:00:00.000Z',
    });

    const id = created.json.series.id;
    const updated = await client.put(`/api/series/${id}`, {
      ...created.json.series,
      status: 'finished',
      finishedAt: '2026-11-30T09:00:00.000Z',
    });
    expect(updated.json.series).toMatchObject({
      status: 'finished',
      finishedAt: '2026-11-30T09:00:00.000Z',
    });
    expect((await backlog(client)).series).toEqual([updated.json.series]);

    expect((await client.delete(`/api/series/${id}`)).status).toBe(204);
    expect((await backlog(client)).series).toEqual([]);
  });

  it('never stores an update schedule for a tab without one, such as Books', async () => {
    const client = await signedIn();
    const books = await tab(client, 'Books');

    const created = await client.post('/api/series', {
      categoryId: books.id,
      title: 'Piranesi',
      schedule: { kind: 'weekly', weekday: 2 },
    });
    expect(created.json.series.schedule).toEqual({ kind: 'irregular' });

    const updated = await client.put(`/api/series/${created.json.series.id}`, {
      ...created.json.series,
      schedule: { kind: 'monthly', dayOfMonth: 3 },
    });
    expect(updated.json.series.schedule).toEqual({ kind: 'irregular' });
  });

  it('rejects links that are not web addresses', async () => {
    const client = await signedIn();
    const manga = await tab(client, 'Manga');
    const response = await client.post('/api/series', {
      categoryId: manga.id,
      title: 'Bad link',
      url: 'javascript:alert(1)',
    });
    expect(response.status).toBe(400);
  });

  it('keeps each user out of every other backlog', async () => {
    const owner = await signedIn('owner');
    const manga = await tab(owner, 'Manga');
    const created = await owner.post('/api/series', { categoryId: manga.id, title: 'Private' });
    const id = created.json.series.id;

    const other = await signedIn('other');
    expect((await backlog(other)).series).toEqual([]);
    expect(
      (await other.put(`/api/series/${id}`, { ...created.json.series, title: 'Hacked' })).status,
    ).toBe(404);
    expect((await other.delete(`/api/series/${id}`)).status).toBe(404);
    expect(
      (await other.post('/api/series', { categoryId: manga.id, title: 'Sneaky' })).status,
    ).toBe(400);
    expect((await other.delete(`/api/categories/${manga.id}`)).status).toBe(404);

    expect((await backlog(owner)).series.map((s) => s.title)).toEqual(['Private']);
  });
});

describe('categories', () => {
  it('adds a custom tab after the defaults and rejects duplicate names', async () => {
    const client = await signedIn();

    const created = await client.post('/api/categories', { name: 'Webtoons', hasSchedule: true });
    expect(created.status).toBe(201);
    expect(created.json.category).toMatchObject({
      name: 'Webtoons',
      position: DEFAULT_CATEGORIES.length,
    });

    expect(
      (await client.post('/api/categories', { name: 'webtoons', hasSchedule: false })).status,
    ).toBe(409);
  });

  it('saves a new tab order and requires every tab exactly once', async () => {
    const client = await signedIn();
    const ids = (await backlog(client)).categories.map((c) => c.id);
    const reordered = [ids[2], ids[0], ids[1], ...ids.slice(3)];

    expect((await client.put('/api/categories/order', { ids: reordered })).status).toBe(204);
    expect((await backlog(client)).categories.map((c) => c.id)).toEqual(reordered);

    expect((await client.put('/api/categories/order', { ids: ids.slice(1) })).status).toBe(400);
    expect((await client.put('/api/categories/order', { ids: [...ids, ids[0]] })).status).toBe(400);

    const other = await signedIn('other');
    expect((await other.put('/api/categories/order', { ids })).status).toBe(400);
  });

  it('stores every-2-weeks and custom interval schedules and rejects bad dates', async () => {
    const client = await signedIn();
    const manga = await tab(client, 'Manga');
    const biweekly = { kind: 'interval', every: 2, unit: 'week', startDate: '2026-11-10' };

    const created = await client.post('/api/series', { categoryId: manga.id, title: 'Biweekly', schedule: biweekly });
    expect(created.json.series.schedule).toEqual(biweekly);

    for (const schedule of [
      { ...biweekly, startDate: '2026-02-30' },
      { ...biweekly, every: 0 },
      { ...biweekly, unit: 'month' },
    ]) {
      expect((await client.post('/api/series', { categoryId: manga.id, title: 'Bad', schedule })).status).toBe(400);
    }
  });

  it('deletes only empty tabs', async () => {
    const client = await signedIn();
    const manga = await tab(client, 'Manga');
    const movies = await tab(client, 'Movies');
    await client.post('/api/series', { categoryId: manga.id, title: 'Still here' });

    expect((await client.delete(`/api/categories/${manga.id}`)).status).toBe(409);
    expect((await client.delete(`/api/categories/${movies.id}`)).status).toBe(204);
    expect((await backlog(client)).categories.map((c) => c.name)).not.toContain('Movies');
  });
});

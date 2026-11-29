import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { createSeries, type Category, type Series } from '../src/backlog.js';
import type { Db, Queryable } from './db.js';
import { DECOY_HASH, hashPassword, hashToken, newSessionToken, verifyPassword } from './passwords.js';
import {
  checkNewAccount,
  isUuid,
  parseCategoryInput,
  parseCredentials,
  parseIdList,
  parseSeriesInput,
  parseSeriesUpdate,
  stringField,
  ValidationError,
} from './validate.js';

export const SESSION_COOKIE = 'session';

const DAY_MS = 24 * 60 * 60 * 1000;
/** "Keep me signed in" sessions last this long after the most recent visit. */
const REMEMBERED_SESSION_MS = 30 * DAY_MS;
/** Other sessions also end when the browser closes, because their cookie has no expiry. */
const BROWSER_SESSION_MS = DAY_MS;
/** Renew remembered sessions at most once a day, to avoid a database write per request. */
const RENEW_AFTER_MS = DAY_MS;

const MAX_CATEGORIES = 50;

/** Tabs every new account starts with. Books are the only default without releases. */
export const DEFAULT_CATEGORIES: ReadonlyArray<{ name: string; hasSchedule: boolean }> = [
  { name: 'Manga', hasSchedule: true },
  { name: 'Light novels', hasSchedule: true },
  { name: 'Books', hasSchedule: false },
  { name: 'Movies', hasSchedule: true },
  { name: 'TV shows', hasSchedule: true },
];

export interface AppOptions {
  db: Db;
  /** Off only for local development over plain http. */
  secureCookies: boolean;
  now?: () => Date;
}

interface PublicUser {
  id: string;
  username: string;
}

type Env = { Variables: { user: PublicUser } };

interface CategoryRow {
  id: string;
  name: string;
  has_schedule: boolean;
  position: number;
}

interface SeriesRow {
  id: string;
  category_id: string;
  title: string;
  url: string;
  schedule: Series['schedule'];
  added_at: Date;
  last_read_at: Date;
  status: Series['status'];
  finished_at: Date | null;
  stale_snoozed_at: Date | null;
}

const SERIES_COLUMNS =
  'id, category_id, title, url, schedule, added_at, last_read_at, status, finished_at, stale_snoozed_at';

function toCategory(row: CategoryRow): Category {
  return { id: row.id, name: row.name, hasSchedule: row.has_schedule, position: row.position };
}

function toIso(value: Date | string): string {
  return new Date(value).toISOString();
}

function toSeries(row: SeriesRow): Series {
  return {
    id: row.id,
    categoryId: row.category_id,
    title: row.title,
    url: row.url,
    schedule: row.schedule,
    addedAt: toIso(row.added_at),
    lastReadAt: toIso(row.last_read_at),
    status: row.status,
    finishedAt: row.finished_at && toIso(row.finished_at),
    staleSnoozedAt: row.stale_snoozed_at && toIso(row.stale_snoozed_at),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}

/**
 * Reads a JSON body. Requiring the JSON content type also blocks cross-site
 * form posts: a browser cannot send it to another site without a CORS
 * preflight, which this API never approves.
 */
async function readJson(c: Context): Promise<unknown> {
  if (!c.req.header('content-type')?.startsWith('application/json')) {
    throw new HTTPException(415, { message: 'Send the request body as JSON.' });
  }
  try {
    return await c.req.json();
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

function notFound(): never {
  throw new HTTPException(404, { message: 'Not found.' });
}

function idParam(c: Context): string {
  const id = c.req.param('id') ?? '';
  return isUuid(id) ? id : notFound();
}

async function findCategory(db: Queryable, userId: string, id: string): Promise<Category | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.query<CategoryRow>(
    'SELECT id, name, has_schedule, position FROM categories WHERE id = $1 AND user_id = $2',
    [id, userId],
  );
  return rows[0] ? toCategory(rows[0]) : null;
}

export function createApp({ db, secureCookies, now = () => new Date() }: AppOptions) {
  const app = new Hono<Env>().basePath('/api');

  app.use(csrf());

  app.onError((error, c) => {
    if (error instanceof ValidationError) return c.json({ error: error.message }, 400);
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: 'Something went wrong on the server.' }, 500);
  });

  async function startSession(c: Context, userId: string, remember: boolean): Promise<void> {
    const token = newSessionToken();
    const lifetime = remember ? REMEMBERED_SESSION_MS : BROWSER_SESSION_MS;
    await db.query(
      'INSERT INTO sessions (token_hash, user_id, persistent, expires_at) VALUES ($1, $2, $3, $4)',
      [hashToken(token), userId, remember, new Date(now().getTime() + lifetime)],
    );
    setSessionCookie(c, token, remember);
  }

  function setSessionCookie(c: Context, token: string, remember: boolean): void {
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: 'Lax',
      path: '/api',
      // Without maxAge the browser drops the cookie when it closes.
      ...(remember && { maxAge: REMEMBERED_SESSION_MS / 1000 }),
    });
  }

  app.post('/auth/signup', async (c) => {
    const credentials = parseCredentials(await readJson(c));
    checkNewAccount(credentials);
    const passwordHash = await hashPassword(credentials.password);

    let user: PublicUser;
    try {
      user = await db.transaction(async (tx) => {
        const { rows } = await tx.query<PublicUser>(
          'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username',
          [credentials.username, passwordHash],
        );
        const created = rows[0];
        for (const [position, category] of DEFAULT_CATEGORIES.entries()) {
          await tx.query(
            'INSERT INTO categories (user_id, name, has_schedule, position) VALUES ($1, $2, $3, $4)',
            [created.id, category.name, category.hasSchedule, position],
          );
        }
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new HTTPException(409, { message: 'That username is taken.' });
      throw error;
    }

    await startSession(c, user.id, credentials.remember);
    return c.json({ user }, 201);
  });

  app.post('/auth/login', async (c) => {
    const { username, password, remember } = parseCredentials(await readJson(c));
    const { rows } = await db.query<PublicUser & { password_hash: string }>(
      'SELECT id, username, password_hash FROM users WHERE lower(username) = lower($1)',
      [username],
    );
    const found = rows[0];
    // Hash even for unknown usernames, so response time does not reveal which names exist.
    const valid = await verifyPassword(password, found?.password_hash ?? DECOY_HASH);
    if (!found || !valid) throw new HTTPException(401, { message: 'Wrong username or password.' });

    await startSession(c, found.id, remember);
    return c.json({ user: { id: found.id, username: found.username } });
  });

  app.post('/auth/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    deleteCookie(c, SESSION_COOKIE, { path: '/api', secure: secureCookies });
    return c.body(null, 204);
  });

  // Everything registered below this middleware requires a signed-in user.
  app.use(async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (!token) throw new HTTPException(401, { message: 'Sign in first.' });

    const tokenHash = hashToken(token);
    const { rows } = await db.query<PublicUser & { persistent: boolean; expires_at: Date }>(
      `SELECT u.id, u.username, s.persistent, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [tokenHash, now()],
    );
    const session = rows[0];
    if (!session) {
      deleteCookie(c, SESSION_COOKIE, { path: '/api', secure: secureCookies });
      throw new HTTPException(401, { message: 'Your session has ended. Sign in again.' });
    }

    // Slide remembered sessions forward, so regular visitors stay signed in.
    const renewedExpiry = now().getTime() + REMEMBERED_SESSION_MS;
    if (
      session.persistent &&
      renewedExpiry - new Date(session.expires_at).getTime() > RENEW_AFTER_MS
    ) {
      await db.query('UPDATE sessions SET expires_at = $1 WHERE token_hash = $2', [
        new Date(renewedExpiry),
        tokenHash,
      ]);
      setSessionCookie(c, token, true);
    }

    c.set('user', { id: session.id, username: session.username });
    await next();
  });

  app.get('/auth/me', (c) => c.json({ user: c.get('user') }));

  /** Everything the UI needs after signing in, in one request. */
  app.get('/backlog', async (c) => {
    const userId = c.get('user').id;
    const [categories, series] = await Promise.all([
      db.query<CategoryRow>(
        'SELECT id, name, has_schedule, position FROM categories WHERE user_id = $1 ORDER BY position, created_at',
        [userId],
      ),
      db.query<SeriesRow>(`SELECT ${SERIES_COLUMNS} FROM series WHERE user_id = $1`, [userId]),
    ]);
    return c.json({
      categories: categories.rows.map(toCategory),
      series: series.rows.map(toSeries),
    });
  });

  app.post('/categories', async (c) => {
    const userId = c.get('user').id;
    const input = parseCategoryInput(await readJson(c));
    const { rows: counts } = await db.query<{ count: number; next_position: number }>(
      'SELECT count(*)::int AS count, coalesce(max(position) + 1, 0)::int AS next_position FROM categories WHERE user_id = $1',
      [userId],
    );
    if (counts[0].count >= MAX_CATEGORIES) {
      throw new ValidationError(`You can have at most ${MAX_CATEGORIES} tabs.`);
    }
    try {
      const { rows } = await db.query<CategoryRow>(
        `INSERT INTO categories (user_id, name, has_schedule, position) VALUES ($1, $2, $3, $4)
         RETURNING id, name, has_schedule, position`,
        [userId, input.name, input.hasSchedule, counts[0].next_position],
      );
      return c.json({ category: toCategory(rows[0]) }, 201);
    } catch (error) {
      if (isUniqueViolation(error))
        throw new HTTPException(409, { message: 'You already have a tab with that name.' });
      throw error;
    }
  });

  /** Saves a new tab order. The body must list every one of the user's tabs exactly once. */
  app.put('/categories/order', async (c) => {
    const userId = c.get('user').id;
    const ids = parseIdList(await readJson(c), 'ids');
    const { rows } = await db.query<{ id: string }>('SELECT id FROM categories WHERE user_id = $1', [
      userId,
    ]);
    const owned = new Set(rows.map((row) => row.id));
    if (ids.length !== owned.size || !ids.every((id) => owned.has(id))) {
      throw new ValidationError('ids must list each of your tabs exactly once.');
    }
    await db.transaction(async (tx) => {
      for (const [position, id] of ids.entries()) {
        await tx.query('UPDATE categories SET position = $1 WHERE id = $2 AND user_id = $3', [
          position,
          id,
          userId,
        ]);
      }
    });
    return c.body(null, 204);
  });

  app.delete('/categories/:id', async (c) => {
    const userId = c.get('user').id;
    const id = idParam(c);
    const { rows: used } = await db.query(
      'SELECT 1 FROM series WHERE category_id = $1 AND user_id = $2 LIMIT 1',
      [id, userId],
    );
    if (used.length > 0) {
      throw new HTTPException(409, {
        message: 'Remove the series in this tab before deleting it.',
      });
    }
    const { rows } = await db.query(
      'DELETE FROM categories WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    if (rows.length === 0) notFound();
    return c.body(null, 204);
  });

  app.post('/series', async (c) => {
    const userId = c.get('user').id;
    const body = await readJson(c);
    const category = await findCategory(db, userId, stringField(body, 'categoryId'));
    if (!category) throw new ValidationError('That tab does not exist.');
    const input = parseSeriesInput(body);
    if (!category.hasSchedule) input.schedule = { kind: 'irregular' };

    const series = createSeries(input, randomUUID(), category.id, now());
    const { rows } = await db.query<SeriesRow>(
      `INSERT INTO series (${SERIES_COLUMNS}, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING ${SERIES_COLUMNS}`,
      [
        series.id,
        series.categoryId,
        series.title,
        series.url,
        JSON.stringify(series.schedule),
        series.addedAt,
        series.lastReadAt,
        series.status,
        series.finishedAt,
        series.staleSnoozedAt,
        userId,
      ],
    );
    return c.json({ series: toSeries(rows[0]) }, 201);
  });

  app.put('/series/:id', async (c) => {
    const userId = c.get('user').id;
    const id = idParam(c);
    const update = parseSeriesUpdate(await readJson(c));
    // Joining the category enforces "no schedule" tabs without a second query.
    const { rows } = await db.query<SeriesRow>(
      `UPDATE series s
          SET title = $3, url = $4,
              schedule = CASE WHEN c.has_schedule THEN $5::jsonb ELSE '{"kind":"irregular"}'::jsonb END,
              last_read_at = $6, status = $7, finished_at = $8, stale_snoozed_at = $9
         FROM categories c
        WHERE s.id = $1 AND s.user_id = $2 AND c.id = s.category_id
        RETURNING ${SERIES_COLUMNS.split(', ')
          .map((column) => `s.${column}`)
          .join(', ')}`,
      [
        id,
        userId,
        update.title,
        update.url,
        JSON.stringify(update.schedule),
        update.lastReadAt,
        update.status,
        update.finishedAt,
        update.staleSnoozedAt,
      ],
    );
    if (rows.length === 0) notFound();
    return c.json({ series: toSeries(rows[0]) });
  });

  app.delete('/series/:id', async (c) => {
    const { rows } = await db.query(
      'DELETE FROM series WHERE id = $1 AND user_id = $2 RETURNING id',
      [idParam(c), c.get('user').id],
    );
    if (rows.length === 0) notFound();
    return c.body(null, 204);
  });

  return app;
}

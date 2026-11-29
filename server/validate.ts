import type { NewSeriesInput, Schedule, Series, SeriesStatus } from '../src/backlog.js';

/** Thrown for a request body the API refuses; the message is shown to the user. */
export class ValidationError extends Error {}

type Json = Record<string, unknown>;

export const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,32}$/;
export const MIN_PASSWORD_LENGTH = 8;
// scrypt's cost grows with input length, so cap it to keep hashing cheap.
const MAX_PASSWORD_LENGTH = 200;
const MAX_TITLE_LENGTH = 200;
const MAX_URL_LENGTH = 2000;
const MAX_CATEGORY_NAME_LENGTH = 40;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function asObject(body: unknown): Json {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ValidationError('Expected a JSON object.');
  }
  return body as Json;
}

function string(body: Json, field: string): string {
  const value = body[field];
  if (typeof value !== 'string') throw new ValidationError(`${field} must be a string.`);
  return value;
}

export interface Credentials {
  username: string;
  password: string;
  remember: boolean;
}

export function parseCredentials(body: unknown): Credentials {
  const json = asObject(body);
  const username = string(json, 'username').trim();
  const password = string(json, 'password');
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new ValidationError(`Passwords can be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  return { username, password, remember: json.remember === true };
}

/** Extra rules that only apply when choosing a new username and password. */
export function checkNewAccount({ username, password }: Credentials): void {
  if (!USERNAME_PATTERN.test(username)) {
    throw new ValidationError(
      'Usernames are 3 to 32 letters, numbers, dots, dashes, or underscores.',
    );
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(`Passwords need at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
}

function integerIn(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

const MAX_INTERVAL_EVERY = 365;

/** True for a real "YYYY-MM-DD" date; rejects shapes like "2026-02-30". */
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseSchedule(value: unknown): Schedule {
  const json = asObject(value);
  switch (json.kind) {
    case 'weekly':
      if (integerIn(json.weekday, 0, 6)) return { kind: 'weekly', weekday: json.weekday };
      break;
    case 'monthly':
      if (integerIn(json.dayOfMonth, 1, 31))
        return { kind: 'monthly', dayOfMonth: json.dayOfMonth };
      break;
    case 'interval':
      if (
        integerIn(json.every, 1, MAX_INTERVAL_EVERY) &&
        (json.unit === 'day' || json.unit === 'week') &&
        isCalendarDate(json.startDate)
      ) {
        return { kind: 'interval', every: json.every, unit: json.unit, startDate: json.startDate };
      }
      break;
    case 'irregular':
      return { kind: 'irregular' };
  }
  throw new ValidationError('schedule is not a valid update schedule.');
}

/**
 * Only http(s) links are allowed. The UI puts this value in an href, where a
 * `javascript:` URL would run script on the backlog page.
 */
function parseUrl(value: string): string {
  const url = value.trim();
  if (url === '') return '';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ValidationError('The link must be a full web address, like https://example.com.');
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    url.length > MAX_URL_LENGTH
  ) {
    throw new ValidationError('The link must be a full web address, like https://example.com.');
  }
  return url;
}

function parseTitle(value: string): string {
  const title = value.trim();
  if (title === '' || title.length > MAX_TITLE_LENGTH) {
    throw new ValidationError(`Titles are 1 to ${MAX_TITLE_LENGTH} characters.`);
  }
  return title;
}

export function parseSeriesInput(body: unknown): NewSeriesInput {
  const json = asObject(body);
  return {
    title: parseTitle(string(json, 'title')),
    url: parseUrl(typeof json.url === 'string' ? json.url : ''),
    schedule: json.schedule === undefined ? { kind: 'irregular' } : parseSchedule(json.schedule),
  };
}

function timestamp(json: Json, field: string): string {
  const value = string(json, field);
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new ValidationError(`${field} must be an ISO date.`);
  return new Date(time).toISOString();
}

function optionalTimestamp(json: Json, field: string): string | null {
  return json[field] === null || json[field] === undefined ? null : timestamp(json, field);
}

/** The fields a client may change on an existing series. */
export type SeriesUpdate = Omit<Series, 'id' | 'categoryId' | 'addedAt'>;

export function parseSeriesUpdate(body: unknown): SeriesUpdate {
  const json = asObject(body);
  const status = json.status;
  if (status !== 'reading' && status !== 'finished') {
    throw new ValidationError('status must be "reading" or "finished".');
  }
  return {
    ...parseSeriesInput(json),
    lastReadAt: timestamp(json, 'lastReadAt'),
    status: status satisfies SeriesStatus,
    finishedAt: optionalTimestamp(json, 'finishedAt'),
    staleSnoozedAt: optionalTimestamp(json, 'staleSnoozedAt'),
  };
}

export interface CategoryInput {
  name: string;
  hasSchedule: boolean;
}

export function parseCategoryInput(body: unknown): CategoryInput {
  const json = asObject(body);
  const name = string(json, 'name').trim();
  if (name === '' || name.length > MAX_CATEGORY_NAME_LENGTH) {
    throw new ValidationError(`Tab names are 1 to ${MAX_CATEGORY_NAME_LENGTH} characters.`);
  }
  if (typeof json.hasSchedule !== 'boolean')
    throw new ValidationError('hasSchedule must be true or false.');
  return { name, hasSchedule: json.hasSchedule };
}

export function stringField(body: unknown, field: string): string {
  return string(asObject(body), field);
}

/** A list of distinct UUIDs, such as a new tab order. */
export function parseIdList(body: unknown, field: string): string[] {
  const value = asObject(body)[field];
  if (
    !Array.isArray(value) ||
    !value.every((id): id is string => typeof id === 'string' && isUuid(id)) ||
    new Set(value).size !== value.length
  ) {
    throw new ValidationError(`${field} must be a list of distinct ids.`);
  }
  return value;
}

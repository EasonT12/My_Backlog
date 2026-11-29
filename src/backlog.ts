/**
 * Pure domain logic for the manga backlog: release schedules, "new chapter"
 * detection, stale-series reminders, and list operations.
 *
 * Every function takes `now` explicitly instead of reading the clock, so the
 * behavior is deterministic and easy to test.
 */

export type Schedule =
  | { kind: 'weekly'; weekday: number } // 0 = Sunday ... 6 = Saturday
  | { kind: 'monthly'; dayOfMonth: number } // 1-31, clamped to short months
  /**
   * Every `every` days or weeks, counting from `startDate` (a local
   * "YYYY-MM-DD" calendar date, the first release). "Every 2 weeks" is
   * `{ every: 2, unit: 'week' }`.
   */
  | { kind: 'interval'; every: number; unit: IntervalUnit; startDate: string }
  | { kind: 'irregular' };

export type IntervalUnit = 'day' | 'week';

export type SeriesStatus = 'reading' | 'finished';

/** A backlog tab, such as Manga or Books. */
export interface Category {
  id: string;
  name: string;
  /** False for media without releases, such as books: their series never get a schedule. */
  hasSchedule: boolean;
  position: number;
}

export interface Series {
  id: string;
  categoryId: string;
  title: string;
  /** Empty string when the user has not given a link. */
  url: string;
  schedule: Schedule;
  addedAt: string; // ISO timestamps throughout, so the data survives JSON
  lastReadAt: string;
  status: SeriesStatus;
  finishedAt: string | null;
  /** When the user last answered "still reading" to a stale reminder. */
  staleSnoozedAt: string | null;
}

export const STALE_AFTER_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function daysInMonth(year: number, month: number): number {
  // Day 0 of the next month is the last day of this month.
  return new Date(year, month + 1, 0).getDate();
}

/** Parses "YYYY-MM-DD" as midnight local time, matching how releases count from midnight. */
export function parseLocalDate(isoDate: string): Date {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Formats a date as "YYYY-MM-DD" in local time, the format date inputs use. */
export function toLocalDateString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Whole calendar days from `from` to `to`. Counting in UTC avoids the 23- or
 * 25-hour days around daylight saving changes.
 */
function calendarDaysBetween(from: Date, to: Date): number {
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(to) - utc(from)) / MS_PER_DAY);
}

export function intervalDays(schedule: { every: number; unit: IntervalUnit }): number {
  return schedule.unit === 'week' ? schedule.every * 7 : schedule.every;
}

function monthlyReleaseIn(year: number, month: number, dayOfMonth: number): Date {
  return new Date(year, month, Math.min(dayOfMonth, daysInMonth(year, month)));
}

/**
 * Returns the most recent scheduled release on or before `now`, as the start
 * of that local day, or null when the series has no fixed schedule.
 *
 * A release counts from midnight because sites rarely publish an exact time;
 * reading at any point on release day therefore counts as having read it.
 */
export function latestRelease(schedule: Schedule, now: Date): Date | null {
  const today = startOfLocalDay(now);
  switch (schedule.kind) {
    case 'weekly': {
      const daysSince = (today.getDay() - schedule.weekday + 7) % 7;
      return new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysSince);
    }
    case 'monthly': {
      const thisMonth = monthlyReleaseIn(today.getFullYear(), today.getMonth(), schedule.dayOfMonth);
      if (thisMonth <= today) return thisMonth;
      return monthlyReleaseIn(today.getFullYear(), today.getMonth() - 1, schedule.dayOfMonth);
    }
    case 'interval': {
      const start = parseLocalDate(schedule.startDate);
      const elapsed = calendarDaysBetween(start, today);
      // Nothing has been released before the first release date.
      if (elapsed < 0) return null;
      const step = intervalDays(schedule);
      return new Date(start.getFullYear(), start.getMonth(), start.getDate() + elapsed - (elapsed % step));
    }
    case 'irregular':
      return null;
  }
}

/** True when a scheduled release has happened since the user last read. */
export function hasNewChapter(series: Series, now: Date): boolean {
  if (series.status !== 'reading') return false;
  const release = latestRelease(series.schedule, now);
  return release !== null && release > new Date(series.lastReadAt);
}

/**
 * True when the user has not opened a series for STALE_AFTER_DAYS, counting
 * from the later of the last read and the last "still reading" answer.
 */
export function isStale(series: Series, now: Date): boolean {
  if (series.status !== 'reading') return false;
  const lastTouched = Math.max(
    Date.parse(series.lastReadAt),
    series.staleSnoozedAt ? Date.parse(series.staleSnoozedAt) : 0,
  );
  return now.getTime() - lastTouched >= STALE_AFTER_DAYS * MS_PER_DAY;
}

export function daysSince(iso: string, now: Date): number {
  return Math.floor((now.getTime() - Date.parse(iso)) / MS_PER_DAY);
}

/** Reading list as a stack: most recently read first. */
export function readingList(all: Series[]): Series[] {
  return all
    .filter((s) => s.status === 'reading')
    .sort((a, b) => Date.parse(b.lastReadAt) - Date.parse(a.lastReadAt));
}

/** Finished list: most recently finished first. */
export function finishedList(all: Series[]): Series[] {
  return all
    .filter((s) => s.status === 'finished')
    .sort((a, b) => Date.parse(b.finishedAt ?? '') - Date.parse(a.finishedAt ?? ''));
}

export interface NewSeriesInput {
  title: string;
  url: string;
  schedule: Schedule;
}

export function createSeries(
  input: NewSeriesInput,
  id: string,
  categoryId: string,
  now: Date,
): Series {
  const timestamp = now.toISOString();
  return {
    id,
    categoryId,
    title: input.title.trim(),
    url: input.url.trim(),
    schedule: input.schedule,
    addedAt: timestamp,
    // Adding a series means the user is caught up right now.
    lastReadAt: timestamp,
    status: 'reading',
    finishedAt: null,
    staleSnoozedAt: null,
  };
}

function updateById(all: Series[], id: string, change: (s: Series) => Series): Series[] {
  return all.map((s) => (s.id === id ? change(s) : s));
}

/** Replaces the user-editable fields, keeping reading history intact. */
export function editSeries(all: Series[], id: string, input: NewSeriesInput): Series[] {
  return updateById(all, id, (s) => ({
    ...s,
    title: input.title.trim(),
    url: input.url.trim(),
    schedule: input.schedule,
  }));
}

export function markRead(all: Series[], id: string, now: Date): Series[] {
  return updateById(all, id, (s) => ({ ...s, lastReadAt: now.toISOString() }));
}

export function markFinished(all: Series[], id: string, now: Date): Series[] {
  return updateById(all, id, (s) => ({ ...s, status: 'finished', finishedAt: now.toISOString() }));
}

/** Moves a finished series back to the reading list, e.g. after a sequel starts. */
export function resumeReading(all: Series[], id: string, now: Date): Series[] {
  return updateById(all, id, (s) => ({
    ...s,
    status: 'reading',
    finishedAt: null,
    lastReadAt: now.toISOString(),
  }));
}

export function snoozeStale(all: Series[], id: string, now: Date): Series[] {
  return updateById(all, id, (s) => ({ ...s, staleSnoozedAt: now.toISOString() }));
}

export function removeSeries(all: Series[], id: string): Series[] {
  return all.filter((s) => s.id !== id);
}

function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

export function describeSchedule(schedule: Schedule): string {
  switch (schedule.kind) {
    case 'weekly':
      return `Every ${WEEKDAY_NAMES[schedule.weekday]}`;
    case 'monthly':
      return `Monthly on the ${ordinal(schedule.dayOfMonth)}`;
    case 'interval':
      return describeInterval(schedule);
    case 'irregular':
      return 'Update schedule unknown';
  }
}

function describeInterval({ every, unit, startDate }: { every: number; unit: IntervalUnit; startDate: string }): string {
  if (unit === 'day') return every === 1 ? 'Every day' : `Every ${every} days`;
  const weekday = WEEKDAY_NAMES[parseLocalDate(startDate).getDay()];
  return every === 1 ? `Every ${weekday}` : `Every ${every} weeks on ${weekday}`;
}

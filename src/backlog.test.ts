import { describe, expect, it } from 'vitest';
import {
  createSeries,
  editSeries,
  describeSchedule,
  finishedList,
  hasNewChapter,
  isStale,
  latestRelease,
  markFinished,
  markRead,
  readingList,
  removeSeries,
  resumeReading,
  snoozeStale,
  type Schedule,
  type Series,
} from './backlog';

// Month indexes are 0-based: 10 = November. 2026-11-24 is a Tuesday.
const TUESDAY = 2;
const THURSDAY = 4;

function series(overrides: Partial<Series> = {}): Series {
  return {
    ...createSeries(
      { title: 'Blue Lock', url: 'https://example.com/blue-lock', schedule: { kind: 'irregular' } },
      'id-1',
      'manga',
      new Date(2026, 10, 1, 12),
    ),
    ...overrides,
  };
}

describe('latestRelease', () => {
  it('returns today for a weekly series that releases today', () => {
    const weekly: Schedule = { kind: 'weekly', weekday: TUESDAY };
    expect(latestRelease(weekly, new Date(2026, 10, 24, 18))).toEqual(new Date(2026, 10, 24));
  });

  it('returns the previous matching weekday otherwise', () => {
    const weekly: Schedule = { kind: 'weekly', weekday: THURSDAY };
    // Tuesday the 24th -> Thursday the 19th.
    expect(latestRelease(weekly, new Date(2026, 10, 24, 18))).toEqual(new Date(2026, 10, 19));
  });

  it('uses last month when this month has not reached the release day', () => {
    const monthly: Schedule = { kind: 'monthly', dayOfMonth: 25 };
    expect(latestRelease(monthly, new Date(2026, 10, 24))).toEqual(new Date(2026, 9, 25));
    expect(latestRelease(monthly, new Date(2026, 10, 25, 9))).toEqual(new Date(2026, 10, 25));
  });

  it('clamps day 31 to the last day of short months', () => {
    const monthly: Schedule = { kind: 'monthly', dayOfMonth: 31 };
    expect(latestRelease(monthly, new Date(2026, 1, 28, 9))).toEqual(new Date(2026, 1, 28));
    expect(latestRelease(monthly, new Date(2026, 2, 5))).toEqual(new Date(2026, 1, 28));
  });

  it('returns null without a fixed schedule', () => {
    expect(latestRelease({ kind: 'irregular' }, new Date())).toBeNull();
  });

  it('crosses a year boundary', () => {
    const monthly: Schedule = { kind: 'monthly', dayOfMonth: 15 };
    expect(latestRelease(monthly, new Date(2027, 0, 3))).toEqual(new Date(2026, 11, 15));
  });
});

describe('latestRelease for interval schedules', () => {
  // Every 2 weeks from Tuesday 2026-11-10: releases on the 10th and 24th, then Dec 8.
  const biweekly: Schedule = { kind: 'interval', every: 2, unit: 'week', startDate: '2026-11-10' };

  it('returns the most recent release in the cycle', () => {
    expect(latestRelease(biweekly, new Date(2026, 10, 29, 9))).toEqual(new Date(2026, 10, 24));
    expect(latestRelease(biweekly, new Date(2026, 10, 23, 23))).toEqual(new Date(2026, 10, 10));
    expect(latestRelease(biweekly, new Date(2026, 11, 8, 0, 5))).toEqual(new Date(2026, 11, 8));
  });

  it('returns null before the first release date', () => {
    expect(latestRelease(biweekly, new Date(2026, 10, 9, 23))).toBeNull();
  });

  it('counts calendar days across daylight saving changes', () => {
    // US clocks change on 2026-11-01; every 3 days from Oct 30 lands on Nov 2 and Nov 5.
    const everyThreeDays: Schedule = { kind: 'interval', every: 3, unit: 'day', startDate: '2026-10-30' };
    expect(latestRelease(everyThreeDays, new Date(2026, 10, 4, 12))).toEqual(new Date(2026, 10, 2));
    expect(latestRelease(everyThreeDays, new Date(2026, 10, 5, 0, 30))).toEqual(new Date(2026, 10, 5));
  });
});

describe('hasNewChapter', () => {
  const weekly: Schedule = { kind: 'weekly', weekday: TUESDAY };

  it('is true when a release happened after the last read', () => {
    const s = series({ schedule: weekly, lastReadAt: new Date(2026, 10, 20).toISOString() });
    expect(hasNewChapter(s, new Date(2026, 10, 24, 8))).toBe(true);
  });

  it('is false when the user read on release day', () => {
    const s = series({ schedule: weekly, lastReadAt: new Date(2026, 10, 24, 7).toISOString() });
    expect(hasNewChapter(s, new Date(2026, 10, 26))).toBe(false);
  });

  it('is false for irregular and finished series', () => {
    const old = new Date(2026, 0, 1).toISOString();
    expect(hasNewChapter(series({ lastReadAt: old }), new Date(2026, 10, 24))).toBe(false);
    expect(
      hasNewChapter(series({ schedule: weekly, lastReadAt: old, status: 'finished' }), new Date(2026, 10, 24)),
    ).toBe(false);
  });
});

describe('isStale', () => {
  const lastRead = new Date(2026, 9, 1, 12);

  it('flags a series untouched for 30 days', () => {
    const s = series({ lastReadAt: lastRead.toISOString() });
    expect(isStale(s, new Date(2026, 9, 30, 12))).toBe(false);
    expect(isStale(s, new Date(2026, 9, 31, 12))).toBe(true);
  });

  it('restarts the 30 days after a "still reading" answer', () => {
    const s = series({
      lastReadAt: lastRead.toISOString(),
      staleSnoozedAt: new Date(2026, 10, 5).toISOString(),
    });
    expect(isStale(s, new Date(2026, 10, 20))).toBe(false);
    expect(isStale(s, new Date(2026, 11, 6))).toBe(true);
  });

  it('never flags finished series', () => {
    const s = series({ lastReadAt: lastRead.toISOString(), status: 'finished' });
    expect(isStale(s, new Date(2027, 0, 1))).toBe(false);
  });
});

describe('list operations', () => {
  const a = series({ id: 'a', lastReadAt: new Date(2026, 10, 1).toISOString() });
  const b = series({ id: 'b', lastReadAt: new Date(2026, 10, 10).toISOString() });
  const c = series({ id: 'c', lastReadAt: new Date(2026, 10, 5).toISOString() });

  it('orders the reading list with the most recently read first', () => {
    expect(readingList([a, b, c]).map((s) => s.id)).toEqual(['b', 'c', 'a']);
  });

  it('moves a series to the top when it is read', () => {
    const next = markRead([a, b, c], 'a', new Date(2026, 10, 20));
    expect(readingList(next).map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('moves finished series to the finished list and back', () => {
    let all = markFinished([a, b, c], 'b', new Date(2026, 10, 20));
    all = markFinished(all, 'a', new Date(2026, 10, 21));
    expect(readingList(all).map((s) => s.id)).toEqual(['c']);
    expect(finishedList(all).map((s) => s.id)).toEqual(['a', 'b']);

    all = resumeReading(all, 'b', new Date(2026, 10, 22));
    expect(readingList(all).map((s) => s.id)).toEqual(['b', 'c']);
    expect(all.find((s) => s.id === 'b')?.finishedAt).toBeNull();
  });

  it('records a snooze and removes series', () => {
    const now = new Date(2026, 10, 20);
    expect(snoozeStale([a], 'a', now)[0].staleSnoozedAt).toBe(now.toISOString());
    expect(removeSeries([a, b, c], 'b').map((s) => s.id)).toEqual(['a', 'c']);
  });

  it('edits title, link, and schedule without touching reading history', () => {
    const [edited] = editSeries([a], 'a', {
      title: ' New Title ',
      url: '',
      schedule: { kind: 'weekly', weekday: TUESDAY },
    });
    expect(edited).toMatchObject({
      title: 'New Title',
      url: '',
      schedule: { kind: 'weekly', weekday: TUESDAY },
      lastReadAt: a.lastReadAt,
      addedAt: a.addedAt,
    });
  });

  it('trims input and starts new series as just read', () => {
    const now = new Date(2026, 10, 20);
    const created = createSeries(
      { title: '  Dandadan ', url: ' https://example.com/d ', schedule: { kind: 'irregular' } },
      'x',
      'manga',
      now,
    );
    expect(created).toMatchObject({
      categoryId: 'manga',
      title: 'Dandadan',
      url: 'https://example.com/d',
      status: 'reading',
    });
    expect(created.lastReadAt).toBe(now.toISOString());
  });
});

describe('describeSchedule', () => {
  it('describes each schedule kind', () => {
    expect(describeSchedule({ kind: 'weekly', weekday: TUESDAY })).toBe('Every Tuesday');
    expect(describeSchedule({ kind: 'monthly', dayOfMonth: 1 })).toBe('Monthly on the 1st');
    expect(describeSchedule({ kind: 'monthly', dayOfMonth: 12 })).toBe('Monthly on the 12th');
    expect(describeSchedule({ kind: 'monthly', dayOfMonth: 23 })).toBe('Monthly on the 23rd');
    expect(describeSchedule({ kind: 'irregular' })).toBe('Update schedule unknown');
    expect(describeSchedule({ kind: 'interval', every: 2, unit: 'week', startDate: '2026-11-10' })).toBe(
      'Every 2 weeks on Tuesday',
    );
    expect(describeSchedule({ kind: 'interval', every: 1, unit: 'day', startDate: '2026-11-10' })).toBe(
      'Every day',
    );
    expect(describeSchedule({ kind: 'interval', every: 10, unit: 'day', startDate: '2026-11-10' })).toBe(
      'Every 10 days',
    );
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { databaseUrlFromEnv } from './db.js';

const NEON = 'postgresql://owner:secret@ep-cool-name-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require';

describe('databaseUrlFromEnv', () => {
  it('accepts a postgres URL, ignoring surrounding whitespace', () => {
    expect(databaseUrlFromEnv({ DATABASE_URL: ` ${NEON}\n` })).toBe(NEON);
  });

  it.each([
    ['missing', undefined, /not set/],
    ['quoted', `'${NEON}'`, /must be only the connection string/],
    ['a psql command', `psql '${NEON}'`, /must be only the connection string/],
    ['a KEY= line', `DATABASE_URL=${NEON}`, /must be only the connection string/],
  ])('rejects a value that is %s without echoing the password', (_case, value, message) => {
    const read = () => databaseUrlFromEnv({ DATABASE_URL: value });
    expect(read).toThrow(message);
    expect(read).not.toThrow(/secret/);
  });
});

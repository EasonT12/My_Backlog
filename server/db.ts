import { readFile } from 'node:fs/promises';
import pg from 'pg';

/** The part of a Postgres client the API needs. */
export interface Queryable {
  query<Row>(sql: string, params?: unknown[]): Promise<{ rows: Row[] }>;
}

export interface Db extends Queryable {
  /** Runs `work` in one transaction, rolling back if it throws. */
  transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;
}

export function createPgDb(connectionString: string): Db {
  // Serverless hosts start many short-lived instances, so each keeps a small
  // pool. Point DATABASE_URL at the provider's pooled endpoint in production.
  const pool = new pg.Pool({ connectionString, max: 3 });

  return {
    async query<Row>(sql: string, params?: unknown[]) {
      const result = await pool.query(sql, params);
      return { rows: result.rows as Row[] };
    },
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work({
          async query<Row>(sql: string, params?: unknown[]) {
            const r = await client.query(sql, params);
            return { rows: r.rows as Row[] };
          },
        });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export function readSchema(): Promise<string> {
  return readFile(new URL('./schema.sql', import.meta.url), 'utf8');
}

export async function migrate(db: Queryable): Promise<void> {
  // A parameterless query may hold several statements.
  await db.query(await readSchema());
}

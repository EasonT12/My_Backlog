import { createPgDb, migrate } from './db';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL to the Postgres connection string.');
  process.exit(1);
}

await migrate(createPgDb(url));
console.log('Schema is up to date.');
process.exit(0);

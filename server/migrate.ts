import { createPgDb, databaseUrlFromEnv, migrate } from './db.js';

let url: string;
try {
  url = databaseUrlFromEnv();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

await migrate(createPgDb(url));
console.log('Schema is up to date.');
process.exit(0);

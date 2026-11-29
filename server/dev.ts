import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createPgDb, databaseUrlFromEnv, migrate } from './db.js';

/*
 * Local API server. `npm run dev` starts it next to Vite, which forwards
 * /api requests here so the browser sees one origin, as in production.
 */
let url: string;
try {
  url = databaseUrlFromEnv();
} catch (error) {
  console.error(`${(error as Error).message} See .env.example.`);
  process.exit(1);
}

const db = createPgDb(url);
await migrate(db);

const port = Number(process.env.API_PORT ?? 8787);
// Plain http on localhost, so the session cookie cannot be marked Secure.
serve({ fetch: createApp({ db, secureCookies: false }).fetch, port }, () => {
  console.log(`API listening on http://localhost:${port}/api`);
});

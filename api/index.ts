import { createApp } from '../server/app.js';
import { createPgDb, databaseUrlFromEnv } from '../server/db.js';

/*
 * Vercel function entry. vercel.json sends every /api/* request here, and the
 * Hono app routes it. The Vercel build runs `npm run db:migrate` first, so the
 * schema is current before this code serves requests.
 */
export default createApp({ db: createPgDb(databaseUrlFromEnv()), secureCookies: true });

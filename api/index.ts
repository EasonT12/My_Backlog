import { createApp } from '../server/app';
import { createPgDb } from '../server/db';

/*
 * Vercel function entry. vercel.json sends every /api/* request here, and the
 * Hono app routes it. The Vercel build runs `npm run db:migrate` first, so the
 * schema is current before this code serves requests.
 */
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set.');

export default createApp({ db: createPgDb(url), secureCookies: true });

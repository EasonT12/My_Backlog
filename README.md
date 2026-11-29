# My Backlog

A small website for keeping track of the manga, books, shows, and other series you are following right now.

- Sign up with a username and password. Each account sees only its own backlog. "Keep me signed in on this device" (on by default) signs you in automatically for 30 days after your last visit; without it, the session ends when the browser closes.
- Tabs under the title hold separate backlogs: Manga, Light novels, Books, Movies, and TV shows to start, plus any tab you add with "+ New tab". Drag tabs to reorder them, or focus a tab and press Alt+Left/Right. Books, and any custom tab added without "Has an update schedule", hide the update schedule fields. An empty tab can be deleted.
- Add a series with a title. The link where you read it and its update schedule are optional. Schedules are weekly on a weekday, every 2 weeks, monthly on a day, or custom (every N days or weeks from a date you pick).
- The reading list works like a stack: the series you read most recently sits on top. The Read button (or the title) opens your reading link and moves the series to the top. Without a link, the Read button is greyed out.
- The ⋮ menu on each card has Edit (change title, link, or schedule) and Drop.
- Series with a known schedule and a release since you last read them get a highlight, a banner counts them, and each tab shows how many it has.
- Series you have not opened in 30 days show up under "Still reading these?" with Keep and Drop buttons.
- "Finished" moves a series to the finished list; "Read again" brings it back.

## Architecture

- `src/`: the React frontend. It talks to the server only through the `BacklogApi` interface in `src/api.ts`.
- `src/backlog.ts`: schedule, "new chapter", and reminder logic. Pure functions that take `now` as an argument, shared by the frontend and the server.
- `server/app.ts`: the JSON API under `/api`, built with Hono. Every query filters by the signed-in user's id.
- `server/schema.sql`: the Postgres schema. `npm run db:migrate` applies it, and every Vercel build runs it; it is safe to run repeatedly.
- `api/index.ts` and `vercel.json`: the entry point for hosting the API as a Vercel function.

Passwords are hashed with scrypt. Sessions are random tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; the database stores only a SHA-256 hash of each token. Changes must be JSON requests from the site's own origin, which blocks cross-site request forgery.

## Development

You need Node 22 and a Postgres database.

```sh
npm install
cp .env.example .env   # then set DATABASE_URL
npm run db:migrate     # create the tables
npm run dev            # API on :8787 and the site on http://localhost:5173
npm test               # unit, UI, and API tests; API tests use an in-process Postgres (PGlite)
npm run lint           # oxlint
npm run build          # type-check and production build into dist/
```

## Deployment

GitHub Actions runs the tests, lint, and build on every push and pull request (`.github/workflows/ci.yml`).

To host on Vercel with a Neon Postgres database:

1. Create a Neon project and copy its pooled connection string.
2. Import the GitHub repository in Vercel and set the `DATABASE_URL` environment variable to that string.
3. Deploy. Each Vercel build runs `npm run db:migrate` before building, so the tables are created or updated automatically. Vercel serves `/api/*` from `api/index.ts` and redeploys on every push to `main`.

# My Backlog

A small website for keeping track of the manga you are reading right now.

- Add a series with a title. The link where you read it and its update schedule (weekly on a weekday or monthly on a day) are optional.
- The reading list works like a stack: the series you read most recently sits on top. The Read button (or the title) opens your reading link and moves the series to the top. Without a link, the Read button is greyed out.
- The ⋮ menu on each card has Edit (change title, link, or schedule) and Drop.
- Series with a known schedule and a release since you last read them get a highlight, and a banner counts them when you open the site.
- Series you have not opened in 30 days show up under "Still reading these?" with Keep and Drop buttons.
- "Finished" moves a series to the finished list; "Read again" brings it back.

Data is saved in the browser's `localStorage`, so it stays on one browser and device for now.

## Deployment

Every push to `main` runs the tests and deploys to GitHub Pages at https://easont12.github.io/My_Backlog/ (see `.github/workflows/deploy.yml`).

## Development

```sh
npm install
npm run dev      # local dev server
npm test         # unit and UI tests (Vitest + Testing Library)
npm run lint     # oxlint
npm run build    # type-check and production build into dist/
```

## Layout

- `src/backlog.ts`: schedule, "new chapter", and reminder logic. Pure functions that take `now` as an argument.
- `src/storage.ts`: the `BacklogStore` interface and its `localStorage` implementation.
- `src/App.tsx`, `src/components/`: the UI.

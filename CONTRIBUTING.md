# Contributing

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev` and open http://127.0.0.1:8000. The page refreshes when you save.

Edit code in `src/` and the page shell and assets in `public/`. Everything in `dist*/` is generated: never edit it by hand.

Before committing run `npm run format`, then `npm run validate`. That runs lint, the formatting check, the simulation and motion tests, a build, and the browser tests. Install the test browser once with `npx playwright install chromium`, or point `CHROME_PATH` at one you already have.

Changes to how the game plays need a test in `tests/`, and a look at two reports:

- `npm run balance` plays bots against rivals and prints rally lengths, win rates, winners and dives.
- `npm run motion` follows every joint through two minutes of rallies and lists anything that jerks more than a body can.

And if it changes how anybody moves, look at it. `node tools/film.mjs` prints a film strip; the [development guide](docs/development.md) shows how.

Use focused commits describing the behavior changed, under the configured Git identity and nobody else's: no co-author trailers and no lines about how the change was made. Preserve licenses and notices for third-party dependencies.

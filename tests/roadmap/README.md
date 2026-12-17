# Roadmap acceptance specs

One file per roadmap phase (`phase-N-*.test.ts`, plus `apps/web/test/phase-N*.test.tsx` for UI).
They describe *what a user can do* once the phase is done:

- `it(...)` – implemented and must keep passing (regression protection)
- `it.todo(...)` – planned, not built yet

`npm run progress` runs everything and prints passing / failing / todo per phase, the route-quality
score against the reference chart, and the regression suite status. Turn a `todo` into a real test
when you start the feature (test first), and it shows up as progress.

# DFT – session handoff (2026-12-23)

Context for the next working session. Details per phase are in `docs/ARCHITECTURE.md` §14–§56.

## What DFT is

DFT ("Darts Finish Trainer") is an offline web app (a PWA) for practising darts finishes. It grew into a
general darts training tool:
- checkout and set-up drills
- an engine that explains why one route beats another, tuned to your skill
- X01 against people or the computer
- training games, a scoring trainer and a doubles report
- today's training plan, goals, streaks and personal bests
- profiles, stats and insights

It is live at https://mgebsattel.github.io/DFT/ (GitHub Pages, deployed on every push to `main`). The README
describes it for users.

## Stack and layout

- TypeScript strict, npm workspaces, Node 26.
- Web app: Vite 8 + React 19 + vite-plugin-pwa.
- Tests: Vitest 5 (projects "logic" (node) and "web" (jsdom)), Testing Library.
- Storage: Dexie (IndexedDB) in the browser; an in-memory implementation for tests.

| Package | Contents |
|---|---|
| `packages/core` | Board, segments, route search, heuristic evaluators, explainer, set-up advisor (`setup.ts`), probability engine (`probability/`: geometry, throw models incl. elliptical scatter, checkout DP, leg engine `leg.ts`) |
| `packages/modes` | Game modes as plugins (event-sourced: config + events, replayed): checkout drill, set-up drill, X01 (+ computer opponent `x01/bot.ts`, `x01/stats.ts`), Around the Clock, Bob's 27, Cricket, 121, finish duel, scoring; calibration; insights (`insights/insights.ts`); doubles report and ratios (`analysis/doubles.ts`); training plan (`training/plan.ts`); goals, streaks, bests (`progress/progress.ts`) |
| `packages/storage` | Repository interfaces, memory + Dexie implementations, profiles (`profiles.ts`, `scopeToProfile`), export/import (`transfer.ts`) |
| `apps/web` | React UI: `src/app` (App, router, repos, profiles, settings), `src/features/*` (one folder per screen), `src/components` (DartPad, Dartboard, DartInput, RouteExplainer, …), `src/workers` (slow analyses, called through `src/app/analysis.ts`) |
| `apps/cli` | Small command-line tool (`npm run dft`) |
| `tests/roadmap` | One spec file per phase (`it` = done, `it.todo` = planned) |
| `apps/web/test` | UI specs per phase |
| `scripts/progress.ts` | Progress report per phase plus route quality against the reference chart |

## Commands

```bash
npm test
```
```bash
npm run typecheck
```
```bash
npm run build
```
```bash
npm run progress
```
```bash
npm run dev
```

The dev server runs at http://localhost:5173 (`.claude/launch.json` entry for the browser pane).
`web-build` in `.claude/launch.json` serves the production build at http://localhost:4173/dft/ (a subfolder, like
GitHub Pages). Publishing on HTTPS and installing on a phone are described in the README ("Install on your phone").
The build uses relative paths (`base: './'`). PNG icons come from `scripts/make-icons.ts`.

## State at the end of this session

- **Checks:** 595 tests pass, 1 todo; typecheck and build pass. `npm run progress`: phases 0–4 and 6–41 done, phase 5 is
  15/16 (live sync, on hold by the user's choice); regression 65/65.
- **Route quality:** the Standard engine agrees with the reference chart on 93.8% of finishes (152/162; that's the baseline).
- **Tests under load:** a few slow specs (leg engine, skill explanations) take 5–10 s when the machine is busy and then hit
  Vitest's 5 s limit; alone they pass. `npx vitest run --testTimeout=30000` rules that out.

| Phase | Content |
|---|---|
| 0 | Core engine: segments, route enumeration, rules |
| 1 | Checkout trainer: random or fixed finishes, ranges, quiz and board modes, "why" explanations |
| 2 | Personalisation: favourite doubles, strategy weights, stats, weakest finishes; board and quiz results kept apart (§17) |
| 3 | Transitions: set-up advice and set-up drill |
| 4 | Probabilistic engine: skill levels (σ), P(checkout) ranking, calibration from your darts |
| 5 | X01 (legs/sets, in/out rules, hints), training games, games dashboard, export/import, Play page |
| 6 | Leg engine (expected visits 2–1001), multi-visit hints, computer opponent, dartboard tap input, elliptical scatter + aim bias, auto-calibration, settings in exports |
| 7 | Profiles (own data per player; X01 between profiles counts for each), insights page (running in a Web Worker) |
| 8 | Where your darts land: board input everywhere with the aim per dart, throw analysis, heat map (§23) |
| 9 | 121 checkout ladder (mode id `'121'`, §24) |
| 10 | Automatic backup: reminder, share-sheet backup, persistent storage (§25) |
| 11 | Today's training (home page, kept for the day) and the doubles report `#/doubles` (§26) |
| 12 | Scoring trainer, where to aim for your scatter (§27) |
| 13 | Goals, streaks, personal bests (`Settings.goals`, `#/goals`, §28) |
| 14 | Around the Clock variants: jump by ring, jump by value, bulls to finish (§29) |
| 15 | Routes from your measured doubles (§30) |
| 16 | Finish map `#/finishes`: every finish against your scatter, tap to practise (§31) |
| 17 | Trend charts `#/trends`: weekly small multiples with goals, week details, table (§32) |
| 18 | Session cache: darts and X01 aim ratings once per session, refits only on change, Insights warmed in the background (§33) |
| 19 | Press and drag on the board (touch): lifted marker, area lit in its shape and named, let go to place (§34) |
| 20 | Simulated checkouts: you aim, your scatter throws, each aim graded against the best (re-routing after a miss), scored by aims not checkouts, optional zoom while aiming; not in real stats (§35) |
| 21 | Compare two periods (`#/compare`): scoring, doubles, checkouts and scatter, with change and whether it is more than chance; doubles and checkouts against your scatter's prediction (§36) |
| 22 | Your board (`#/board`): per target, average miss and a 50% spread ellipse with its real shape, in words too; period and mode filters (§37) |
| 23 | Visits and darts (`#/visits`): visit-score bands, points per dart, 1st/2nd/3rd dart against prediction with a fade verdict (§38) |
| 24 | Session curve (`#/curve`): hit rate against prediction by darts into a sitting, warm-up and tiredness, suggested session length (§39) |
| 25 | CSV export (History): darts and sessions as spreadsheets (§40) |
| 26 | Where to aim map (`#/aim`): board heat map of points or checkout chance with your scatter, best spot (§41) |
| 27 | Heatmap of your darts (Your board → Heatmap): density, hot spot, beds you land in (§42) |
| 28 | Your legs (`#/legs`, X01): first 9 against later scoring darts, darts at the double per leg won and over time (§43) |
| 29 | Camera input: Camera next to Pad/Board, `#/camera`, scorer protocol (`docs/SCORER-PROTOCOL.md`), simulated scorer, `npm run scorer-sim` (§44) |
| 30 | Leg timeline (X01 end of game): score left per visit against darts, leg by leg, who led, visit-by-visit table (§45) |
| 31 | Safe saving (settings patches, failed-save note, error boundary, damaged sessions) and a 4× faster leg engine (§46) |
| 32 | Strategy preview with your real scatter; preview and finish map in a worker; sessions read once; pages on demand (§47) |
| 33 | Tablet landscape: input beside the scores in games, other pages in columns (§48) |
| 34 | Screen stays on while you play; the camera scorer reconnects by itself; React declared in `apps/web` (§49) |
| 35 | Finish duel against the computer (`finish-duel`, §50) |
| 36 | Every game counts (`yourVisits`), weak = below your scatter, X01 scoring line, own aim in every board mode (§51) |
| 37 | Practice from every analysis page, Insights suggestion and finished session, through one start (§52) |
| 38 | One plan panel (route, Why?, If I miss?, aim) in X01, 121, the duel and both trainers (§53) |
| 39 | Rematch with one tap, set-up pages that remember, resume from Home and Play (§54) |
| 40 | Cricket: suggested aim, computer opponent, linked profiles, bests; saved out rule on the 121 and duel pages; Insights' warm-up from the Session curve (§55) |
| 41 | Achievements: counters for combinations, high finishes, 9–18 darters and double/double, on Stats and `#/achievements` (§56) |

### Notes on recent work

- **Practice (phase 37):** offer practice with `PracticeButton` / `PracticeCard` and the makers in `training/practice.ts`; start it only through `startPractice`. A new mode adds its case to `nextPractice`. On `.aim-page` put new content inside a card: loose elements break the wide layout's columns.
- **Your visits and aims (phase 36):** analyses read visits from `yourVisits` (`analysis/your-visits.ts`), not from their own replays; a new mode adds its case there. Screens that suggest an aim use `useOwnAim` with `PlanPanel` (phase 38), and get the plan from `planFor`: its first aim is stored with each dart, so don't change what it returns lightly.
- **Achievements (phase 41)** read visits from `analysis/achievements.ts`, not from `yourVisits`: a new mode with visits at the board adds its case in both.
- **Cricket's aim (phase 40):** the weights in `cricket-aim.ts` were tuned by simulated games. After a change, compare it with the old version over 2,000 games at 7, 17 and 28 mm, and look at positions near the end: a win rate alone hid that it scored on 18 instead of going for the winning bull.
- **A game with several players (phase 40)** uses `useLineUp` on its set-up page and stores results per seat in its summary.
- **Set-ups and rematches (phase 39):** a new mode's set-up page goes in `LastSetup` (store the choices, not the config), its end screen uses `Again`, and it is added to `GAMES` in `app/practice.ts` and, if its config holds a strategy, a seed or a starter, to `rematchConfig`.
- **Computer darts (phase 35):** events with `bot: true`. Any new analysis must skip them. Code shared by X01 and the duel is in `features/games/computer.ts`.
- **Phase 34:** a play screen that doesn't use `PlayArea` needs `<KeepAwake />`. The user still has to confirm on the iPad that the screen stays on (installed app: iPadOS 18.4 or newer).
- **Wide layout (phase 33):** play screens go through `PlayArea`; pages in two halves use `.split`. All wide rules sit in one media query at the end of `styles.css`; everything outside it is the phone layout.
- **Sessions (phase 32):** the app's `repos.sessions.list()` comes from memory after the first read. Don't change the rows; writes that bypass the app's repositories need `refresh()`. New slow analyses go into `workers/tasks.ts`.
- **Settings (phase 31):** change them with `settings.update({ field })` or the patch function from `useSettings()`, never `save({ ...settings, … })`. `save` is for imports. A new mode must be added to `MODES` in `packages/modes/src/readable.ts`.

- **Camera scorer (phase 29, 2026-12-22):** the user plans to build their own scorer (option B: 2–3 USB cameras plus a Raspberry Pi or mini PC with Python/OpenCV) and has no cameras yet. The app side is done and tested against simulators: the scorer sends dart positions in board mm, and the app turns them into ordinary `dart` events with `at`. Still open: the scorer program itself (calibration, dart detection, takeout), and reaching it over `wss://` from the https site, which needs a certificate on the Pi. Advice given: buy one camera with lockable focus and exposure first, an LED ring for light, then two more of the same model.

- **Board vs quiz finishes (2026-12-22):** `finishStats(sessions, { style })` takes `'board'` or `'quiz'`. Simulated rounds were already left out. Stats → Your finishes has an "At the board / Quiz" toggle (board by default), so quiz answers never colour finishes you never threw. "Train weakest finishes" starts the drill in the style you are viewing. The training plan and weakest-first drills at the board use board rounds only, and a quiz uses quiz answers. `PLAN_VERSION` is now 3. Habits come from quiz answers and sit below the grid.

- **Speed (phase 18):** per-session results go through `cachedForSession` (in memory, keyed by id + `updatedAt` + seat). New per-session work that is slow belongs there; bump `SESSION_CACHE_VERSION` when its meaning changes. Group with push, never `[...list, x]` in a loop. To measure, generate a history with stored aims and `updatedAt` (without them the numbers are misleading).

- **Your doubles (phase 15):** measure with the plain model only (`modelOf`, `doublesReport`); advise with
  `adviceModelOf` / `profileFromSettings`. Measured against itself, every double would read 1. `strategyFrom(config)`
  in `checkout-drill.ts` builds the options for every mode.
- **Training plan:** bump `PLAN_VERSION` in `apps/web/src/app/plan.ts` when its items change.
- **Top of the page on iPhone:** installed on the home screen (`display-mode: standalone`), the top bar gets 1.5rem
  extra below the status bar, because iOS dims a band there. `main` has 1rem top padding; nav links are flex-centred.
  This can't be checked in the browser pane; the user checks it on the phone.
- **Checkout trainer additions:**
  - partial credit for close quiz routes (`routeCredit`);
  - the bull as set-up dart counts harder (82 → T14 D20);
  - running remaining under the quiz answer;
  - "If I miss?" decision tree in feedback, at the board and in Explore (`decisionTree` in core);
  - finishes in 6 or 9 darts (`visits` in the drill config; left out of per-finish stats);
  - auto-reload on app updates plus a version stamp on the Strategy page.
- **Form controls:** one style for text boxes, dropdowns, toggles (`.check` checkboxes drawn as switches) and sliders
  (green fill via `--fill`). Number fields use `components/Stepper.tsx` (buttons named "<label>: one less/more").
  Fields holding a stepper are `div.field`, not `label`, so tapping the caption doesn't press −.
- **Phones:** icons for iPhone/Android; on narrow screens the top bar has two rows.
- **Card spacing (2026-12-22):** inside `.card` and `.explainer`, the first child's top margin and the last child's bottom margin are 0, so the padding alone sets the edge; `.card + .card` keeps a 1rem gap (as on Stats). Before this, Your legs, Visits, Curve, Aim, Strategy and Camera had cards touching and ~35 px above card headings.

## Conventions and how phases were run

- **Workflow per phase:**
  1. Define the phase in the `PHASES` map in `scripts/progress.ts` and in the ARCHITECTURE roadmap table.
  2. Write the specs first (`tests/roadmap/phase-N-*.test.ts` and `apps/web/test/phase-N-ui.test.tsx`).
  3. Implement.
  4. Run the full suite, typecheck and build.
  5. Check in the browser pane (mobile size, console errors).
  6. Add a "Phase N status" section to ARCHITECTURE.
- **Data model:** a session is mode config + an event log. State is always rebuilt by replaying. Undo is an event (`effectiveEvents`).
- **Strategy in configs:** a session copies the strategy it was played with into its config (`strategyConfig(settings)`: favourite doubles, weights, `throwSigma`, `throwSpec`).
- **Profiles:**
  - Features only see `useRepos()`, which is already scoped to the active profile.
  - Sessions without `profileId` belong to the first profile (`'default'`).
  - `seat` on a listed session is view-only (which player is "you").
- **Heavy engine work:** keep it off the main thread or warm it in slices. The leg engine takes about 0.1 s (pro) to 0.5 s (beginner) cold on a Mac; X01 warms it in slices (`useWarmLegEngine`), and insights use a Worker.
- **Git** (since 2026-12-17): branch `main`, commits as `mgebsattel` with GitHub's noreply address (set in this repo's git config). Commit or push only when the user asks. Every push to `main` runs typecheck, tests and build in GitHub Actions and publishes `apps/web/dist` to GitHub Pages.

## Open items and ideas

### Suggested next (offered to the user, not yet agreed)

All five suggestions from this list are built. A second list was offered on 2026-12-22 (below); the where to aim map, the heatmap of your darts, the first-9 comparison, darts at the double and the leg timeline from it are built.

1. ~~Compare two periods~~: built as phase 21.
2. ~~Your board~~: built as phase 22.
3. ~~Visit and dart breakdown~~: built as phase 23.
4. ~~Session curve~~: built as phase 24.
5. ~~CSV export~~: built as phase 25.

Already built from the same list (2026-12-17): routes from your doubles (15), finish map (16), trend charts (17), session cache (18), compare two periods (21), your board (22), visit and dart breakdown (23), session curve (24), CSV export (25). Simulated checkouts (20) came from the user's own request. Press and drag on the board (19) came from the user's feedback on zoom-to-tap.

### Second list (offered 2026-12-22, not yet agreed)

- **Graphs:** ~~where to aim map~~ (built as phase 26); ~~heatmap of where your darts land~~ (built as phase 27); ~~an X01 leg timeline (remaining score per visit, you against your opponent)~~ (built as phase 30); a practice calendar (days shaded by darts).
- **Analysis:** ~~first-9 average against your full-leg average~~ and ~~darts at the double per leg~~ (built as phase 28, Your legs); drift of your grouping within a session.
- **Games:** ~~finish duel against the computer~~ (built as phase 35); Halve-It; Catch 40 (61–100 in 6 darts). Shanghai and Killer were judged less useful for finishing.

### Next phases (order proposed to the user on 2026-12-23; each needs their go)

1. ~~Every analysis leads to practice~~ (built as phase 37).
2. ~~The same plan panel in every finishing mode~~ (built as phase 38).
3. ~~Rematch, remembered set-ups, resume~~ (built as phase 39).
4. ~~Cricket: aim, computer opponent, linked profiles, bests~~ (built as phase 40, with the out rule on the 121 and duel pages and the warm-up advice in Insights).

The proposed list is done; what comes next is the user's choice.

### Other ideas (not agreed yet)

- **From the review (2026-12-22):** adding a mode touches about 10 files (the other three points are built as phase 34).
- Default X01 player names from the active profile (shared games read "You v Sam" in the other profile's History).
- Each player's own strategy in shared games (hints follow the profile that started the game).
- Elliptical scatter for the computer opponent (it uses round scatter only).
- More games from the user's list: Catch 40, Halve-It, Shanghai, Killer.
- **Insights on first open:** the first Insights run after each app start still rates every X01 game (about 20 ms each plus a leg-engine build of about 1 s), in the background worker. Removing it needs a cache stored on the device (Dexie, keyed by the throw-model id, which changes when the scatter is refitted).
- **Board marker:** 52 px above the fingertip (44 px plus one marker diameter, phase 19). The user may still tune it after trying it on the phone.
- **On hold:** live sync between devices (needs a backend). Export / Import and the backup reminder cover it for now.

### Known limitations

- **npm override (2026-12-22):** `package.json` forces `workbox-build` (inside `vite-plugin-pwa`) onto `glob@^15.0.9`. Its own range `glob@^11` brings a `minimatch@10` with security advisories, and Dependabot couldn't update it. `workbox-build` only calls `globSync`, which glob 15 still has (the build precaches the same 11 files). Remove the override once `workbox-build` depends on glob 14 or newer itself.

- The leg engine assumes the same throw model for every dart.
- The Standard engine's route quality is 93.8% against the reference chart. The disagreements are listed by `npm run progress`.

### Not yet seen in the browser

- Compare two periods with real data (the dev profile was empty; only the empty state and the unit tests are checked).

- A full X01 game between two profiles (automated tests cover it).
- Insights, trends and the finish map with a lot of real data (multi-week lines in the trend charts in particular).
- The "~visits" hint with the skill engine on.
- Press and drag with a real finger on an iPhone. It was checked with simulated touch events only.

## The user

- Builds this to train their own darts finishing.
- Usually gives short go-ahead messages ("Start phase N").
- Expects specs first, progress tracking and a browser check.
- Wants honest reporting of what wasn't verified.

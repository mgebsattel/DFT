# DFT – session handoff (2026-12-16)

Context for the next working session. Details per phase are in `docs/ARCHITECTURE.md` §14–§22.

## What DFT is

DFT ("Darts Finish Trainer") is an offline web app (a PWA) for practising darts finishes. It grew into a
general darts training tool:
- checkout and set-up drills
- an engine that explains why one route beats another, tuned to your skill
- X01 against people or the computer
- training games
- profiles, stats and insights

## Stack and layout

- TypeScript strict, npm workspaces, Node 26.
- Web app: Vite 8 + React 19 + vite-plugin-pwa.
- Tests: Vitest 5 (projects "logic" (node) and "web" (jsdom)), Testing Library.
- Storage: Dexie (IndexedDB) in the browser; an in-memory implementation for tests.

| Package | Contents |
|---|---|
| `packages/core` | Board, segments, route search, heuristic evaluators, explainer, set-up advisor (`setup.ts`), probability engine (`probability/`: geometry, throw models incl. elliptical scatter, checkout DP, leg engine `leg.ts`) |
| `packages/modes` | Game modes as plugins (event-sourced: config + events, replayed): checkout drill, set-up drill, X01 (+ computer opponent `x01/bot.ts`, `x01/stats.ts`), Around the Clock, Bob's 27, Cricket; calibration; insights (`insights/insights.ts`) |
| `packages/storage` | Repository interfaces, memory + Dexie implementations, profiles (`profiles.ts`, `scopeToProfile`), export/import (`transfer.ts`) |
| `apps/web` | React UI: `src/app` (App, router, repos, profiles, settings), `src/features/*` (one folder per screen), `src/components` (DartPad, Dartboard, DartInput, RouteExplainer, …), `src/workers/insights.worker.ts` |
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
GitHub Pages). Publishing on HTTPS and installing on a phone are described in the README ("On your phone").
The build uses relative paths (`base: './'`). PNG icons come from `scripts/make-icons.ts`.

## State at the end of this session

- **Tests under load:** a few slow specs (leg engine, skill explanations) take 5–10 s when the machine is busy and then hit Vitest's 5 s limit; alone they pass. `npx vitest run --testTimeout=30000` rules that out.
- **Decision tree (2026-12-17):** Explore page, per route: likely landings per dart, what they leave, what next (`decisionTree` in core). ARCHITECTURE, end of §19.
- **Phase 10 built (2026-12-17):** automatic backup (reminder on home and Play, one-tap Save to Files via the share sheet, every profile's settings in the file, persistent storage). See ARCHITECTURE §25.
- **Phase 11 built (2026-12-17):** today's training on the home page (four items from your weak spots, kept for the day) and the doubles report at `#/doubles` (every mode, where misses go, safest → favourites). See ARCHITECTURE §26.
- **Phase 12 built (2026-12-17):** scoring trainer (visits at a treble, one-tap aim switch, average / 100+ / 180s, where to aim for your scatter: T19 beats T20 from about 17 mm). See ARCHITECTURE §27. Today's training now has a scoring item (five items; bump `PLAN_VERSION` in `apps/web/src/app/plan.ts` when items change).
- **Phase 13 built (2026-12-17):** goals, streaks and personal bests ("Your week" on home, `#/goals`, Personal bests on Stats, "New best" on summaries; goals live in `Settings.goals`). See ARCHITECTURE §28.
- **Phase 14 built (2026-12-17):** Around the Clock variants: jump by ring, jump by value, bulls to finish (outer 1, bull 2). See ARCHITECTURE §29.
- **Top of the page on iPhone (2026-12-17):** installed on the home screen (`display-mode: standalone`), the top bar gets 1.5rem extra below the status bar, because iOS dims a band there. `main` has 1rem top padding; nav links are flex-centred (equal space above and below the text).
- **Phase 9 built (2026-12-17):** 121 checkout ladder (`oneTwentyOne`, mode id `'121'`), see ARCHITECTURE §24. Open ideas from the user's list: finish duel against the computer, doubles under pressure (Catch 40), Halve-It, Shanghai, scoring practice, Killer; automatic backup / sync (iPhone home-screen apps lose data when deleted).
- **Trainer additions (2026-12-17):** partial credit for close quiz routes (`routeCredit`), bull as set-up dart counts harder (82 → T14 D20), running remaining under the quiz answer, "If I miss?" decision tree in feedback and at the board, auto-reload on app updates plus a version stamp on the Strategy page. See ARCHITECTURE "Later additions to the checkout trainer".
- **Form controls (2026-12-17):** one style for text boxes, dropdowns (cream chevron), toggles (`.check` checkboxes drawn as switches) and sliders (green fill via `--fill`); number fields use `components/Stepper.tsx` (− box +, clamps, hold to repeat; buttons named "<label>: one less/more"). Fields holding a stepper are `div.field`, not `label`, so tapping the caption doesn't press −.
- **Added later:** checkout trainer finishes in 6 or 9 darts (2–3 visits, board mode; `visits` in the drill config, `finishableWithin` in core; these sessions are left out of per-finish stats), typed round counts (both trainers), X01 `firstThrow` (who starts, or random).

- **Phones:** icons for iPhone/Android added; on narrow screens the top bar has two rows (profile selector no longer overflows). The app isn't published anywhere yet.

- **Tests:** 152 pass, 1 todo. Typecheck and build pass.
- **Progress:** phases 0–4, 6 and 7 are done. Phase 5 is 13/14: the open item is live sync between devices,
  which is on hold by the user's choice (export/import instead).
- **Route quality:** the Standard engine agrees with the reference chart on 93.8% of finishes (152/162; that's the baseline).

| Phase | Content |
|---|---|
| 0 | Core engine: segments, route enumeration, rules |
| 1 | Checkout trainer: random or fixed finishes, ranges, quiz and board modes, "why" explanations |
| 2 | Personalisation: favourite doubles, strategy weights, stats, weakest finishes |
| 3 | Transitions: set-up advice and set-up drill |
| 4 | Probabilistic engine: skill levels (σ), P(checkout) ranking, calibration from your darts |
| 5 | X01 (legs/sets, in/out rules, hints), training games, games dashboard, export/import, Play page |
| 6 | Leg engine (expected visits 2–1001), multi-visit hints, computer opponent, dartboard tap input, elliptical scatter + aim bias, auto-calibration, settings in exports |
| 7 | Profiles (own data per player; X01 between profiles counts for each), insights page (running in a Web Worker) |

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
- **Heavy engine work:** keep it off the main thread or warm it in slices. The leg engine takes 0.4 s (pro) to 1.5 s (beginner) cold; X01 warms it in slices (`useWarmLegEngine`), and insights use a Worker.
- **Git** (since 2026-12-17): branch `main`, commits as `mgebsattel` with GitHub's noreply address (set in this repo's git config). Commit or push only when the user asks. Every push to `main` runs typecheck, tests and build in GitHub Actions and publishes `apps/web/dist` to GitHub Pages.

## Open items and ideas

- **On hold:** live sync between devices (needs a backend).
- **Known limitations:**
  - In games between profiles, hints follow the strategy of the profile that started the game.
  - The first X01 player defaults to "You", so shared games read "You v Sam" in the other profile's History.
  - The computer opponent uses round scatter only.
  - The leg engine assumes the same throw model for every dart.
  - Calibration refits on every page change (cheap once cached; could run only when sessions change).
  - The Standard engine's route quality is 93.8% against the reference chart. The disagreements are listed by `npm run progress`.
- **Not yet seen in the browser:**
  - A full X01 game between two profiles (automated tests cover it).
  - The insights page with lots of data.
  - The "~visits" hint with the skill engine on.
- **Phase 8 built (2026-12-17):** board input in every game with the aim stored per dart, Bob's 27 dart by dart, X01 visit totals (`dartsIn(v)` counts darts), throw analysis and heat map after games and in Insights. See ARCHITECTURE §23. Zoom-to-tap added the same day (`boardZoom`, auto = on for touch). Own aims in X01 ("Aimed at" row, `ownAim` on dart events) and their cost in visits (`x01Choices`, after the game and in Insights) added too.
- **Possible next phases** (not agreed with the user yet):
  - Default player names from the active profile.
  - Per-seat strategy in shared games.
  - Elliptical scatter for the computer opponent.
  - A scoring drill (insights currently point scoring weaknesses to Around the Clock).
  - Charts for the weekly trend.
  - Live sync.

## The user

- Builds this to train their own darts finishing.
- Usually gives short go-ahead messages ("Start phase N").
- Expects specs first, progress tracking and a browser check.
- Wants honest reporting of what wasn't verified.

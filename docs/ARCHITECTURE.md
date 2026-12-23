# DFT – Darts Finish Trainer: Design & Architecture Proposal

> Status: written as the proposal on 2026-12-16, kept as the design reference. Phases 0–35 are built (phase 5 except live sync); what each one delivered is in its status section (§14, §16–§50).

## 1. Goals

| Now (v1) | Next | Later |
|---|---|---|
| Checkout trainer: random finishes in a configurable range, or a finish you choose | Transitions ("setup shots"): what to score so you leave a good finish | Full X01 games (501/301, legs/sets, multiple players) |
| Recommended route **plus the reasoning** for why it beats the alternatives | Practice weighted toward your weak finishes | Training games: Around the Clock, Bob's 27, Cricket, Shanghai, … |
| Re-planning dart by dart ("I missed, what now?") | Personal skill profile (your hit rates) feeding the engine | Stats dashboard, sync/multi-device |

Guiding principle: **the darts logic is a pure, UI-free library.** Every feature, from the checkout trainer to X01 and training games, is a thin layer on top of it.

---

## 2. Tech stack (recommendation)

| Concern | Choice | Why |
|---|---|---|
| Language | **TypeScript** (strict) | One language for the engine and the UI, and types for the domain model |
| UI | **React + Vite**, shipped as a **PWA** | Runs on a phone or tablet next to the board, installable, works offline |
| State | Zustand (UI state only) | Game state lives in the engine's reducers, not in the UI store |
| Persistence | IndexedDB via Dexie, behind a repository interface | Local-first, so no backend is needed. A sync backend can be added later without touching the features |
| Validation/config | Zod | Mode configs are schemas, so settings UIs can be generated from them |
| Tests | Vitest (+ property-based tests with fast-check for the solver) | The engine is pure, so it is cheap to test thoroughly |
| Repo | npm workspaces: `packages/core`, `apps/cli` (phase 0), later `apps/web` | Enforces "core never imports UI" structurally; no extra package manager needed |

---

## 3. Layered architecture

```
┌──────────────────────────────────────────────────────────────┐
│ apps/web  (React PWA)                                        │
│   features/checkout-trainer · x01 · training-games · stats   │
│   components/ Dartboard(SVG) · DartInputPad · RouteExplainer │
└───────────────▲──────────────────────────────▲───────────────┘
                │ uses                         │ uses
┌───────────────┴──────────────┐   ┌───────────┴──────────────┐
│ packages/modes               │   │ packages/storage         │
│  GameMode plugins (reducers) │   │  Repository interfaces   │
│  checkout-drill, x01, atc,   │   │  IndexedDB impl (Dexie)  │
│  bobs27, cricket, …          │   │  event log, profiles     │
└───────────────▲──────────────┘   └───────────▲──────────────┘
                │                              │
┌───────────────┴──────────────────────────────┴───────────────┐
│ packages/core  (pure TS, zero dependencies on UI/IO)         │
│   board/     segments, neighbours, geometry                  │
│   rules/     X01 rules (in/out modes), bust logic            │
│   solver/    route enumeration, re-planning                  │
│   strategy/  throw model, evaluators, explainer, setup       │
│   stats/     derived metrics from event logs                 │
└──────────────────────────────────────────────────────────────┘
```

Dependency rule: arrows point **down only**. `core` knows nothing about React, IndexedDB or modes.

### Folder structure

```
dft/
├─ packages/
│  ├─ core/src/
│  │  ├─ board/        segment.ts, board-layout.ts (clockwise order, neighbours)
│  │  ├─ rules/        x01-rules.ts (InRule, OutRule, isBust, isValidFinish)
│  │  ├─ solver/       enumerate.ts, replan.ts, bogeys.ts (derived, never hardcoded)
│  │  ├─ strategy/     throw-model.ts, evaluators/, ranker.ts, explainer.ts, setup.ts
│  │  └─ stats/
│  ├─ modes/src/       game-mode.ts (interface), checkout-drill/, x01/, around-the-clock/, …
│  └─ storage/src/     repositories.ts, dexie/
└─ apps/web/src/
   ├─ features/        checkout-trainer/, x01/, training/, stats/, settings/
   ├─ components/      Dartboard.tsx, DartInputPad.tsx, RouteExplainer.tsx, MissTree.tsx
   └─ app/             routing, mode registry, PWA shell
```

To start smaller, use one package with these folders and an ESLint boundary rule. Split it into packages once X01 arrives.

---

## 4. Domain model (core)

```ts
type Ring = 'S' | 'D' | 'T' | 'SB' | 'DB' | 'MISS';   // SB = 25, DB = 50 (counts as a double)
interface Segment { ring: Ring; number: number | null; } // number 1–20, null for bulls/miss
interface Dart    { segment: Segment; score: number; isDouble: boolean; }
interface Visit   { darts: Dart[]; startScore: number; bust: boolean; }   // ≤ 3 darts

type Target = Segment;                 // what you AIM at (vs. Dart = what you HIT)
interface Route { targets: Target[]; } // e.g. [T20, T20, DB] for 170

interface X01Rules {
  startScore: number;                         // 501, 301, …
  inRule:  'straight' | 'double' | 'master';
  outRule: 'double'   | 'master' | 'straight';
}
```

The distinction between **Target (aim)** and **Dart (hit)** is central. The reasoning engine is about what happens when they differ.

---

## 5. The solver: enumerate and re-plan

```ts
enumerateRoutes(remaining: number, dartsLeft: 1|2|3, rules: X01Rules): Route[]
replan(remaining: number, dartsLeft: number, rules): RankedRoute[]   // same thing, called after every dart
```

- It is a brute-force enumeration over ~62 targets per dart (at most 62³ combinations), which is trivially fast. Results are cached per `(remaining, dartsLeft, outRule)`.
- **Re-planning is a first-class operation, not a special case.** The signature takes `dartsLeft` from day one. Example: on 81 the plan is T19 → D12. If the first dart lands in S19, 62 is left with 2 darts, and the trainer immediately shows the new best route, T10 → D16.
- Derived facts such as the maximum checkout and the bogey numbers are **computed by the solver**, not hardcoded. They double as test oracles: for double-out, the max must be 170 (T20 T20 Bull), and the solver must find no 3-dart finish for 169, 168, 166, 165, 163, 162 and 159.

---

## 6. Reasoning engine: why route A beats route B

This is the core differentiator, so the explanation must **come out of the ranking itself** and not be hand-written text that can drift from the logic.

### 6.1 Pipeline

```
enumerateRoutes → evaluators (each → score + evidence) → ranker (weighted sum) → explainer (diff top vs. alternatives → sentences)
```

```ts
interface Evaluator {
  id: string;                        // 'fewest-darts', 'double-quality', 'miss-tolerance', …
  label: string;
  evaluate(route: Route, ctx: EvalContext): { score: number; evidence: Evidence };
}

interface RankedRoute {
  route: Route;
  total: number;
  breakdown: { evaluatorId: string; score: number; weight: number; evidence: Evidence }[];
  pCheckout?: number;                // filled by the probabilistic evaluator (6.3)
}

interface Explanation {
  recommended: RankedRoute;
  alternatives: RankedRoute[];
  reasons: Reason[];                 // structured, so the UI can render, highlight or translate them
}
```

### 6.2 Heuristic evaluators (v1)

| Evaluator | What it measures | Example reason it produces |
|---|---|---|
| **Fewest darts** | Darts needed to finish | "100 is a 2-dart finish (T20 D20). The 3-dart routes waste a dart." |
| **Double quality** | How many times the finishing double can be halved after a miss into the single | "D16 → miss S16 → 16 left (D8) → 8 (D4) … A D16 finish survives 4 misses. D18 only survives one (18 → D9 → odd)." |
| **Miss tolerance** | Simulates realistic misses per dart (treble→single, treble→neighbour, double→single, double→outside) and checks whether a finish is still on with the darts left | "On 81, if T19 lands in S19, 62 remains, which is still a 2-dart finish (T10 D16)." |
| **Bull avoidance** | Penalises aiming at the bull for setup darts (lower hit rate for most players) | "Route via the bull is legal, but S/T on 20 is more forgiving." |
| **Board area** | Rewards staying in one region (less re-aiming) | "T20 → D20 keeps you at the top of the board." |
| **Personal preference** | Favourite doubles and avoided segments from the user profile | "You prefer D16, so 56 → T8 D16 ranks above T16 D4." |
| **Your doubles** (phase 15) | Your measured hit rate on the finishing double ÷ what your scatter predicts; weight 0 until there are measured doubles | "You hit D16 1.40× and D20 0.60× as often as your scatter predicts." |

Weights live in a **strategy profile** (`'standard' | 'conservative' | 'custom'`), so the same engine can reproduce the common checkout charts or adapt to you.

The explainer compares the breakdown of #1 with each alternative and emits the 1–3 criteria with the largest weighted difference as reasons. The UI also shows the full breakdown table and a **miss tree** (aim → possible outcomes → leave → new best route).

### 6.3 Probabilistic evaluator (v2, same interface)

The `Evaluator` interface lets us later plug in an **expected-value scorer**:

- A **`ThrowModel`** gives `P(hit segment | aim target)`. v1 is a simple discrete model (hit / same-number single / neighbours / outside). v2 is a 2D Gaussian scatter around the aim point integrated over the real board geometry, calibrated from **your own logged darts**.
- A DP over `(remaining ≤ 170, dartsLeft ≤ 3)` computes the exact `P(checkout this visit)` and the optimal aim at each step. The state space is tiny.
- The reasoning then becomes quantitative: "T19 D12 finishes 81 in 23 % of visits at your level, T15 D18 in 19 %."

Both evaluators can run side by side, which also lets the app show where "the chart" and "the maths for *your* skill" disagree.

---

## 7. Transitions to finishes ("setup")

This uses the same engine with a different objective, so it needs no new architecture:

```ts
adviseSetup(remaining: number, rules, profile): SetupAdvice
// "From 237, aim to score 137 so 100 is left. Scoring 140 instead leaves 97, which is a worse leave because…"
```

- **Leave value table:** `V(leave)` = quality of a remaining score (heuristic: darts needed + double quality. Probabilistic: P(finish next visit) or expected darts to finish).
- The setup advisor picks the visit target that maximises the expected `V(leave)`, which reuses the `ThrowModel` and the explainer.
- Extending the DP across visits (value iteration over 2–501) produces a complete X01 strategy. That is also the basis for a later **bot opponent**.

---

## 8. Game modes as plugins (path to X01 and training games)

Everything you play is a `GameMode`, a pure reducer over dart events:

```ts
interface GameMode<Config, State> {
  id: string;                               // 'checkout-drill', 'x01', 'around-the-clock', 'bobs-27', …
  name: string;
  configSchema: ZodSchema<Config>;          // drives the generic settings screen
  init(config: Config, players: Player[]): State;
  apply(state: State, event: DartEvent): State;   // pure, deterministic
  prompt(state: State): Prompt;             // what the UI should show ("81 – 3 darts", "Hit D7")
  isFinished(state: State): boolean;
  summary(state: State): ModeSummary;       // feeds stats
}

type DartEvent =
  | { type: 'dart'; dart: Dart; at: number }
  | { type: 'undo' } | { type: 'endVisit' } | { type: 'answer'; route: Route };   // 'answer' for quiz mode
```

- **Event sourcing:** a session is stored as `config + DartEvent[]`. State is derived by replaying the events. Undo, replay, history and statistics then work for every mode, including ones added later.
- **Shared input:** every mode uses the same `DartInputPad` / `Dartboard` component and emits `DartEvent`s, so new modes need no new input UI.
- **Mode registry:** the app lists the registered modes. Adding Bob's 27 means one new folder in `modes/` plus an optional custom view.

---

## 9. Checkout trainer: UX design

### Setup screen
- **Source:** `Random in range` (dual slider, e.g. 2–170, with presets: *2–40 doubles*, *41–100*, *101–170*, *2-dart finishes only*) **or** `Specific finish` (number input / grid of 2–170).
- Toggles: exclude bogeys, darts available (1/2/3), out rule (double/master), strategy profile.
- Later: `Weakest first` (spaced repetition based on your success rate per score).

### Two training styles
1. **Quiz (knowledge):** the app shows a score, you enter the route you would take, and it checks your route against the ranking and shows the explanation. You can train away from the board.
2. **At the board (execution):** the app shows a score, you enter each dart as you throw it, and it **re-plans after every dart**. After the visit you see what you threw against the recommended route, plus the reasoning.

### Trainer screen (mobile-first)
```
┌─────────────────────────────┐
│          81                 │  ← big remaining score
│   ● ● ○   darts left: 2     │
│   Plan: T19 → D12           │  ← collapsible ("hide hints" for testing yourself)
├─────────────────────────────┤
│ [S] [D] [T]  [25] [Bull]    │
│ 1  2  3  4  5  6  7  8  9 10│  ← fast input pad (or tap the SVG dartboard)
│11 12 13 14 15 16 17 18 19 20│
│ [Miss]  [Undo]  [Why? ▸]    │
└─────────────────────────────┘
```

### Route explainer panel ("Why?")
- Recommended route with 1–3 headline reasons.
- An alternatives table: route · darts · double quality · miss tolerance · (P checkout) · total.
- A miss tree for the recommended route: "if dart 1 lands in S19 → 62 left → T10 D16".

---

## 10. Persistence & stats

Repositories (interfaces in `storage`, Dexie implementation):

- `SessionRepository`: mode id, config, event log, timestamps.
- `ProfileRepository`: strategy weights, favourite doubles, out-rule default, calibrated throw model.
- Stats are **derived** in `core/stats` from event logs: checkout % per score and range, darts per finish, route adherence (did you follow the recommendation?), double hit rate per double, and later first-9 average, 3-dart average and so on for X01.

---

## 11. Testing strategy

- **Solver:** property tests (every enumerated route actually sums to the score and ends on a valid out; no route is missed compared to a naive reference implementation). Derived oracles: max 170, the bogey list, and 2-dart max 110 (T20 + Bull).
- **Evaluators/explainer:** golden tests for a curated set of well-known finishes (e.g. 32 → D16, 40 → D20, 100 → T20 D20, 170 → T20 T20 Bull) under the `standard` profile.
- **Modes:** replay tests (event log in, expected state out).

---

## 12. Roadmap

| Phase | Scope |
|---|---|
| **0 – Core spike** ✅ | Board model, X01 rules, solver + re-plan, heuristic evaluators, explainer, tests. Validated through a small CLI (`apps/cli`). |
| **1 – Checkout trainer MVP** ✅ | PWA shell, setup screen, quiz + at-the-board modes, explainer panel, local history |
| **2 – Personalisation** ✅ | Stats per score, weakest-first selection, strategy profile editor, favourite doubles |
| **3 – Transitions** ✅ | Leave value table, setup advisor, "setup drill" mode (e.g. 171–300 → leave a finish) |
| **4 – Probabilistic engine** ✅ | Throw model calibrated from your darts, P(checkout), Gaussian board model |
| **5 – X01 & training games** ✅ (live sync open) | X01 mode (legs/sets, players), Around the Clock, Bob's 27, Cricket, stats dashboard, optional sync |
| **6 – Whole legs & real scatter** ✅ | Leg engine (expected visits from any score), multi-visit set-up advice, computer opponent, dartboard input with landing positions, elliptical scatter with aim bias fitted from your darts (auto-refreshing), settings in exports |
| **7 – Profiles & insights** ✅ | Several players per device (own sessions, settings, stats), X01 games between profiles count for each, insights: hit rates against your scatter, what choices cost, scoring vs finishing, finishing by range, misses, warm-up, pressure, weekly trend, practice suggestions |
| **8 – Where your darts land** ✅ | Board input in every game (aim stored per dart), Bob's 27 dart by dart, X01 visit totals, throw analysis (distance to aim, drift, grouping, across/along the ring, by dart, by target), dots and heat map after every game and in Insights |
| **9 – 121 checkout ladder** ✅ | Finish the target within 9 darts (or 3/6) and it goes up by one; a miss drops back (last checkout, same target, or start). Planned dart by dart, "If I miss?" tree, ladder summary, throw analysis |
| **10 – Automatic backup** ✅ | Backup reminder (home and Play page), one-tap backup through the share sheet (iPhone: Save to Files / iCloud Drive) or a download, every profile's settings in the file, persistent storage request |
| **11 – Training plan & doubles** ✅ | Today's training on the home page (warm-up, your weakest doubles, your weakest finishes, the 121 ladder just below your best), kept for the day; a doubles report from every mode (rate against your scatter, where misses go, safest doubles → favourites) |
| **12 – Scoring trainer** ✅ | Visits at a treble with a one-tap aim switch (bed blocked → T19), average, 100+/140+/180, treble and number rates per aim; where to aim for your scatter (expected points per visit for every treble and the bull) |
| **13 – Goals, streaks & bests** ✅ | Streak of training days, weekly goals (training days, scoring average, doubles rate) on the home page, personal bests per comparable kind on Stats, "New best" on game summaries |
| **14 – Around the Clock variants** ✅ | Jump by ring (double skips one number, treble two), jump by value (to the number after what you scored), bulls to finish (outer 1, bull 2) |
| **15 – Routes from your doubles** ✅ | Measured hit rate ÷ predicted per double feeds both engines (personal throw model; "your doubles" criterion), set-ups included; kept up to date, stored per session, switchable on Strategy |
| **16 – Finish map** ✅ | Every finish 2–170 coloured by your one-visit checkouts (trainer at the board, X01, 121) against your scatter, or by route knowledge (quiz); tap a finish or a row to see details and practise it |
| **17 – Trend charts** ✅ | Week by week on one shared axis: training days, scoring average, doubles rate, checkout rate against your scatter, 121 high; goals drawn in, tap a week for details, 12 weeks / 6 months / 1 year, table view |
| **18 – Session cache** ✅ | Each session's darts and X01 aim ratings worked out once (in memory), refits only when sessions or scatter settings changed, Insights warmed in the background, quadratic groupings made linear |
| **19 – Press and drag on the board** ✅ | On touch screens: press, drag a marker lifted above the finger (the area under it lights up in its own shape and is named), let go to place; zoom-to-tap still works on top; no rectangular focus ring on board areas |
| **20 – Simulated checkouts** ✅ | Checkout trainer style "Simulated": you choose each aim, your scatter decides where it lands, every aim is graded against the best aim from that spot (re-routing after a miss counted separately); kept out of all real stats |
| **21 – Compare two periods** ✅ | `#/compare`: scoring average, doubles, checkouts and scatter in an earlier period against a recent one, with the change and whether it is more than chance; doubles and checkouts judged against what your scatter predicts for what you played |
| **22 – Your board** ✅ | `#/board`: for each target, your average miss (line), spread as a 50% ellipse with its real shape and tilt, and a sentence ("T20: you land 6 mm low, 4 mm left"); all targets on one board or one zoomed in; period and mode filters |
| **23 – Visit and dart breakdown** ✅ | `#/visits`: scoring visits in bands (under 26 … 180) with average, median and spread, points per dart, and hit rate of the 1st, 2nd and 3rd dart against what your scatter predicts, with a fade verdict |
| **24 – Session curve** ✅ | `#/curve`: hit rate against prediction by darts into a sitting (1–9, 10–30, 31–60, 61–100, 101–150, 151+), warm-up and tiredness verdicts, a suggested session length in darts and minutes |
| **25 – CSV export** ✅ | History: "Darts (CSV)" (one row per thrown dart: aim, hit, on target, points, predicted, landing spot) and "Sessions (CSV)" (one row per session: darts, hit rate against prediction, minutes, result) |
| **26 – Where to aim map** ✅ | `#/aim`: the board coloured by what a dart aimed at each spot is worth with your scatter (points per dart, or the chance to check out a score with 1–3 darts), the best spot, a tap readout and the best targets |
| **27 – Heatmap of your darts** ✅ | Your board → Heatmap: a smooth density of every dart entered on the board (filtered by period, mode and target), the hot spot and the beds your darts land in; the Insights "Your throw" heat view uses the same layer |
| **28 – Your legs** ✅ | `#/legs` from X01: first 9 against your later scoring darts leg by leg (strong start / need time to settle), darts at the double per leg won with its spread, week by week and earlier against recent legs |
| **29 – Camera input** ✅ | Camera as a third dart input next to Pad and Board: an automatic scorer sends dart positions (board mm) over a WebSocket, the app records them like board taps; `#/camera` to connect; a simulated scorer from your scatter (in the app, and `npm run scorer-sim` as a network stand-in); correct the last dart, add darts the cameras never saw |
| **30 – Leg timeline** ✅ | X01 end of game (also opened from History): each player's score left against darts thrown, leg by leg, with who threw first, how the leg was won, rounds ahead and lead changes, and a visit-by-visit table |
| **31 – Safe saving & faster leg engine** ✅ | Settings change field by field, so two changes can't undo each other; a note with "Try again" when darts can't be saved; a broken page keeps the menu; damaged sessions are left out of imports and can be deleted in History; leg engine about 4× faster, and right for a score of 1 in straight out |
| **32 – True preview & less work per page** ✅ | The Strategy preview uses the scatter the advice uses; preview and finish map run in a worker; sessions are read from the device once; backup file only when due; analysis pages load when opened |
| **33 – Tablet landscape layout** ✅ | On an iPad in landscape (and on computers) games show scores and hints on the left and the input on the right, without scrolling; the other pages use two or three columns; phones unchanged |
| **34 – Screen stays on, camera reconnects** ✅ | The screen doesn't dim or lock during a game or drill; a lost camera scorer connection comes back by itself, with a note to check the visit; `apps/web` declares React |
| **35 – Finish duel** ✅ | You and the computer race to check out the same finish, three darts at a time; first to 1, 3, 5 or 10 rounds; the computer at your own level or Pro to Beginner |
| **36 – Every game counts, with the right aim** ✅ | X01, 121 and duels count in Insights, Your finishes, weakest-first drills and the training plan, judged against your scatter; X01 scoring has its own line in Trends, Compare and Visits; "Change aim" in every board mode |
| **37 – Every analysis leads to practice** ✅ | Insights suggestions, Your doubles, Explore, Where to aim, Your board, Trends, Compare, Visits, Your legs, Session curve and finished sessions start matching practice with one tap |
| **38 – One plan panel in every finishing mode** ✅ | X01, 121, the finish duel and both trainers at the board share one panel: route or set-up, "Why?", "If I miss?" and the aim; X01's "Why?" opens in the game |
| **39 – Quicker restarts** ✅ | "Play again", "Rematch" and "Train again" start at once; set-up pages open the way you left them; unfinished sessions can be resumed from Home and Play |
| **40 – Cricket** ✅ | A suggested aim, a computer opponent, linked profiles, bests and rematch for Cricket; the saved out rule on the 121 and duel pages; one warm-up verdict |
| **41 – Achievements** ✅ | A block on Stats and a page (`#/achievements`) with counters: treble and bull combinations, high finishes, 9–18 darters, double/double finishes |

## 13. Key design decisions (summary)

1. **A pure core library.** The darts logic is testable, reusable and independent of the UI.
2. **Aim ≠ hit.** Modelling misses explicitly is what makes reasoning, re-planning and the probabilistic engine possible.
3. **Reasoning is generated from evaluator breakdowns**, so it never contradicts the ranking.
4. **Evaluators and throw models are pluggable.** Heuristics now, probability later, user preferences any time.
5. **Game modes are reducers over a shared dart-event log**, which gives undo, history and stats for free in every future mode.
6. **Facts are derived, not hardcoded** (bogeys, max finishes, checkout charts), and they double as test oracles.

## 14. Phase 0 status & known limitations (2026-12-16)

Implemented in `packages/core` (pure TS) and `apps/cli`; 39 tests pass (solver checked against a brute-force search,
derived max checkouts and bogeys, ranking invariants, re-planning, explanations).

Route quality is measured against a reference checkout chart (`npm run progress`); the ratchet in
`packages/core/test/quality/baseline.json` stops regressions.

| Date | Change | Chart agreement |
|---|---|---|
| 2026-12-16 | First heuristic weights | 79.0% |
| 2026-12-16 | Miss tolerance weighted by how often a target is missed (a single is rarely missed, a treble usually is); useful double halvings capped at 3; weights tuned by a sweep over 1 600 weight sets against chart + invariants (board flow ended at weight 0) | 93.8% |

Remaining disagreements are mostly 3-dart routes from 119 to 140 (e.g. 140 → T20 T16 D16 where charts say T20 T20 D10)
and three 2-dart routes (65, 68 → D16 finishes). Tune only against the tests and the chart metric, never by eye.

The principled fix is the probabilistic evaluator from §6.3 (phase 4): a small DP over (remaining, darts) that computes
P(checkout this visit) with re-planning after each dart. It can be brought forward without changing any interface.

## 15. Tracking progress

- `npm test`: every test (regression suite + roadmap specs + route-quality ratchet).
- `npm run progress`: report per roadmap phase (passing / failing / todo specs in `tests/roadmap/phase-N-*.test.ts`
  and `apps/web/test/phase-N-*.test.tsx`), the engine's agreement with the reference checkout chart
  (`packages/core/src/reference/checkout-chart.ts`, ratchet in `packages/core/test/quality/baseline.json`), and the
  regression suite. Planned features are `it.todo` specs; turn them into real tests when the work starts.

## 16. Phase 1 status (2026-12-16)

- `packages/modes`: `GameMode` interface, `replay` with generic undo, seeded RNG, `checkoutDrill` (quiz + board styles,
  random/fixed finishes, summaries), mode registry (future modes listed as planned).
- `packages/storage`: `SessionRepository` / `SettingsRepository` interfaces, in-memory and IndexedDB (Dexie) implementations.
- `apps/web`: React + Vite PWA. Hash routes: home, `#/train` (setup), `#/session/:id` (drill), `#/explore/:score`, `#/history`.
- Not done yet: PNG app icons for iOS home-screen install (only an SVG icon), Zustand (not needed so far: game state comes
  from replaying events, UI state is local).

## 17. Phase 2 status (2026-12-16)

- `packages/modes/src/checkout-drill/stats.ts`: `finishStats` (success per finish across sessions, quiz and board
  separately), `weakestFinishes` (smoothed success rate, so one attempt doesn't dominate), `weaknessWeights`, and
  `deviations` (habits in quiz answers: other finishing double, extra darts, other set-up, routes that don't check out).
  All derived by replaying stored event logs; nothing is stored twice.
- Weakest-first drills: finish source `weighted`. Weights are frozen into the session config at start, so a replay
  always draws the same finishes. Played finishes weigh 0.2 + 10·weakness² (0/3 → 6.9, 3/3 → 0.6); unplayed ones 0.1
  each, so one weak finish still makes up ≥ 20% of a 2–170 drill (spec in `tests/roadmap`). "Train weakest finishes"
  on the stats screen drills only the weakest 8.
- Favourite doubles are a strong preference: marking D20 alone drops chart agreement from 94% to 75%, because many
  routes switch to D20. The strategy screen shows this before you save.
- Personal strategy: `Settings.strategyWeights` + `favouriteDoubles`, copied into each drill config (`weights`) at start,
  so old sessions keep the strategy they were played with. Explore uses the saved profile.
- **Board and quiz kept apart (2026-12-22):** knowing a route isn't checking it out, so `finishStats(sessions, { style })`
  takes `'board'` or `'quiz'` (simulated rounds were never counted).
  - Stats → Your finishes has an "At the board / Quiz" toggle, board by default, with the number of finishes in each.
    Weakest finishes, the totals and the "All finishes" grid follow it; quiz answers never colour a finish you never threw.
  - "Train weakest finishes" starts the drill in the style being viewed.
  - Weakest-first drills are weighted by quiz answers for a quiz and by board rounds otherwise. The training plan's
    "your weakest finishes" item (a drill at the board) uses board rounds only; `PLAN_VERSION` went to 3.
  - Habits come from quiz answers and sit below the grid.
- App: `#/stats` (weakest finishes, habits, heat map 2–170, "Train weakest finishes"), `#/strategy` (favourite
  doubles, weight sliders, live preview: chart agreement and routes that change), "Weakest first" in the setup.
- Board rounds record where darts landed, not where they were aimed, so habits come from quiz answers only.

## 18. Phase 3 status (2026-12-16)

- `packages/core/src/strategy/setup.ts`
  - `leaveValue` / `leaveTable`: how good each score 2–170 is to come back to (best checkout route's ranking total,
    scaled 0–1 by the profile; 0 for bogeys). Follows the player's strategy.
  - `adviseSetup(start, darts)`: a small expected-value DP over one visit. Each aim lands on the target or one of its
    typical misses (miss model + `MISS_RATE`); the visit ends on a leave value, checking out is worth `FINISH_VALUE`
    (1.25), a bust falls back to the start. Re-planning after every dart is built in. Near-ties (< 0.01) go to the
    biggest-scoring aim, so 117 is T20 (→ 57), not the bull. Reasons name the decisive darts: aim vs runner-up, what a
    hit and the usual miss leave, expected leave quality.
  - `judgeSetup`: a player's planned aims vs the advice. The plan is followed while darts hit; after a miss the player
    is assumed to re-plan (best aims), so close calls (237 → T20 T20 Bull leaving 67 vs T20 T20 T20 leaving 57) count
    as spot on. Steps where the runner-up is about as good are marked `closeCall` and explained as such.
- `packages/modes/src/setup-drill`: Setup trainer (quiz: plan the visit; board: enter darts, re-planned per dart).
  Start scores from a range (171–501) plus bogey numbers, frozen per session like the checkout drill.
- App: `#/setup-train`, `#/setup/<id>`, set-up advice in Explore for 171–501 and bogeys, leave-value grid in Explore,
  setup sessions in History.
- Limitation: the DP plans one visit. It doesn't yet weigh "two visits from 300" plans or the opponent; that's the
  phase-4 probabilistic engine (which can reuse `dartOutcomes`).

## 19. Phase 4 status (2026-12-16)

- `packages/core/src/probability/`
  - `geometry.ts`: regulation board in mm; `segmentAt(x, y)`.
  - `throw-model.ts`: `gaussianModel(σ)`: circular 2D Gaussian scatter around the aim point, integrated over the
    board on a 49×49 grid (±3.5σ). Big singles are aimed at the inner or outer single, whichever this σ hits more.
    `SKILL_LEVELS` set by T20 hit rate: pro σ 7 mm (41%), strong 11 (25%), club 17 (12%), beginner 28 (4%).
    `fitThrowModel(darts)`: maximum-likelihood σ (golden-section search, 3–90 mm).
  - `checkout-dp.ts`: `checkoutSolver(model)`: DP over (remaining, darts, visit start) with every aim and every landing
    spot. Ranks by P(checkout this visit) + 0.25 × P(checkout next visit) when it fails (busts return to the start);
    shows the pure P. Routes are valued by following them while darts hit and re-planning after a miss.
  - `explain.ts`: "T19 D12 finishes 81 in 8.1% of visits at this level, T15 D18 in 7.9%."
- `StrategyOptions.throwModel`: `rankRoutes` re-ranks by probability; routes within 2% of the best (`PROBABILITY_TIE`)
  keep the heuristic order, so the chart-like strategy and favourite doubles still break near-ties. Explanations carry
  the probabilities and the standard route when it differs. The setup advisor uses the same model (leave value =
  P(checkout next visit)).
- Chart agreement with the model: pro 95.1%, strong 98.1% (heuristic standard: 93.8%). Club 88.9%, beginner 66.7%:
  that's intended. E.g. a beginner should aim T3 rather than S9 from 41, because a treble aim that misses still lands in
  the big single.
- Calibration: `aimedDarts(sessions)` pairs each board-mode dart with the plan shown at the time (darts thrown with no
  plan on screen are skipped). 30 darts minimum. The app doesn't ask where you actually aimed; players who ignore
  the plan get a noisier fit.
- Settings: `engine` ('standard' | 'skill'), `throwSigma`, `skillSource`; drills copy `throwSigma` into their config.
- Performance: set-up solvers and advice are cached per (start, strategy), so replaying a setup session on every tap
  is instant (was 0.4 s standard / 2.2 s beginner model for 10 rounds). The leave grid in Explore is computed after
  first paint (up to ~1 s cold with a model).
- A calibrated σ is saved as a number: logging more darts doesn't change it until you pick "From my darts" again.
- `npm run progress`'s route-quality line still measures the Standard engine.
- Limitations: circular scatter (real players scatter more vertically), no aim bias, one σ for every target.

### Later additions to the checkout trainer (2026-12-17)

- **Partial credit (quiz).** `routeCredit(verdict)` in core: 1 for the recommendation (or a tie), 0 if it doesn't check out, in between by how close the route comes. With a throw model: value ÷ best value; otherwise `1 − gap / CREDIT_SCALE` (5 = two extra darts at standard weights). Stored as `RoundRecord.credit`; `roundCredit(r)` feeds `summary().successRate` (quiz) and `finishStats` (weakest first), so `FinishStat.successes` can be fractional. `successes` in the session summary still counts best routes only.
- **Set-up bull.** `SETUP_ON_BULL_FACTOR = 0.7` in the target-size rule: the bull as a set-up dart counts as harder than the bull to finish on (only the 50 sets up the double). Changes one chart score, 82 → T14 D20 (both routes are on the chart); agreement unchanged at 93.8%. A general "set-up darts count more" weight was tried and rejected: agreement fell to 90% and routes started finishing on the bull.
- **In the trainer:** a running "N left · k darts in hand" under the quiz answer; "If I miss?" opens the decision tree in the feedback (on your own route) and at the board (for the score you're on).
- **App updates:** the service worker is registered in `main.tsx` (`virtual:pwa-register`, `injectRegister: false`), which reloads the page once a new version is active. The Strategy page shows the build (`VITE_APP_VERSION`: commit · date). Icon files carry a version (`-v2`); bump it when the logo changes.

### Later addition: decision tree (2026-12-17)

`decisionTree(remaining, dartsLeft, route, options, model)` in `packages/core/src/strategy/tree.ts`: dart by dart,
the likely landings of the aimed dart (throw model outcomes ≥ 2%, at most 8, the rest as "elsewhere"), what each
leaves, and the plan from there: your route on a hit, the best route of your strategy after a miss, set-up
advice when nothing can be finished this visit. End states: checkout, bust (back to the visit start), leave
(no darts left). `pFinish` per node is the chance to check out this visit following that plan, summed over all
landings (≥ 1e-5), best-route nodes cached by (score, darts). The root also gives `missesOnFinish`: of the
first darts that miss the plan, the share that still leaves a finish. On the Explore page (`DecisionTree.tsx`,
under the explainer): choose the recommended route or an alternative, or type your own (checked with
`judgeRoute`); chances use your scatter from the settings, routes your strategy. Lines open with `<details>`
for the next dart. Specs: last block of `tests/roadmap/phase-4-probabilistic.test.ts` and of
`apps/web/test/phase-4-ui.test.tsx`.

## 20. Phase 5 status (2026-12-16)

- New modes in `packages/modes/src` (all pure reducers, undo via `replay`):
  - `x01/x01.ts`: any start score, straight / double / master in, double / master / straight out, several players,
    legs per set and sets per match (first to N), leg starter rotates. `x01.hint(state)` gives the checkout route
    (your strategy and skill model) or set-up aims with the leave.
  - `training/around-the-clock.ts` (any segment, doubles or trebles; optional bull), `training/bobs-27.ts`
    (D1–D20 + bull; over at 0 or below), `training/cricket.ts` (15–20 + bull, points on open numbers, solo or more).
- `x01/stats.ts`: 3-dart average, first-9 average, checkout % (legs won per visit that started on a finish), darts at
  a double (darts thrown on a one-dart finish) and their hit rate, highest checkout, 180s; first player = you.
- `packages/storage/src/transfer.ts`: export all sessions to a JSON bundle and import it on another device. Merges by
  session id; the newer `updatedAt` wins. Live sync through a backend stays a roadmap todo: it needs a server and
  accounts.
- App: home cards → `#/play/<mode>` (setup) → `#/game/<id>`; Stats shows an X01 dashboard and training bests above the
  finish stats; History lists every mode, with Export / Import.
- Bob's 27 is entered per round (hits 0–3), not dart by dart; that's how the game is scored.
- X01 hints use the player's whole strategy (favourites, weights, skill model) and are computed after the dart is
  shown (a cold set-up advice with a model can take up to ~1 s). X01 darts by the first player count toward
  calibration, aimed at the hint shown.
- Export / import moves sessions only, not settings (strategy, skill level).

## 21. Phase 6 status (2026-12-16)

- **Leg engine** (`core/probability/leg.ts`): `legSolver(model, outRule)` gives the expected visits to finish from any
  score 2–1001, with the best aim per dart. Starts are solved in increasing order. A visit's value depends on its own
  start (busts, three misses), so each start is solved as a fixed point, V = a / (1 − b), iterated until the aims
  settle (about 2.3 iterations per score). Solving 2–501 takes about 0.4 s (pro) to 1.5 s (beginner) in Node, once
  per model, cached. An X01 game warms it in slices of 12 scores when it opens (`useWarmLegEngine`); in the
  browser that left no task over 50 ms after the first. When it is best, the advice includes a deliberate
  bust, e.g. 3 left on the last dart of a visit from 32: bust back to D16 rather than leave D1.
  Values at 501: pro 5.6, strong 7.4, club 10.9, beginner 17.5 visits. `adviseLeg` gives aims, leave, expected visits and reasons.
  With a skill model, X01 set-up hints use it ("~3.1 visits").
- **Computer opponent** (`modes/x01/bot.ts`): `bots: {playerIndex: σ}` in the X01 config. Aims come from the leg
  engine; landings are sampled from the throw model with a seeded RNG (config seed + game state). The bot's darts are
  stored as ordinary events marked `bot: true`, so replay is deterministic, and Undo takes them back with your last dart.
  `simulateLegs` measures the levels.
- **Elliptical scatter + bias** (`ThrowSpec {sx, sy, bx, by}`, `ellipticalModel`, `throwModelFor`): every model has
  a `spec`, and circular σ is the special case. `fitScatter` is closed-form (per-axis mean = bias, standard deviation = scatter) from
  landing positions; big singles are left out because the exact aim point inside them is unknown.
- **Dartboard input** (`components/Dartboard.tsx`, `DartInput.tsx`): an SVG board where each area is a button. A tap
  records the segment and the landing point in board mm (`at` on dart events). Pad/Board is remembered (`settings.dartInput`).
- **Calibration** (`modes/calibration.ts` `calibrateSkill`): 30+ board-tapped darts → elliptical fit; otherwise the
  circular σ from segments. With "From my darts" selected, the app refits on start and on page changes, but not
  during a game (`app/autoCalibrate.ts`).
- **Settings in exports**: `exportBundle(repos, {settings})` / `importBundle(repos, bundle, {settings})`. History
  includes settings in exports by default; replacing settings on import is opt-in.
- Measured: a bot visit takes ≤ 9 ms, an X01 hint ≤ 30 ms warm, and calibration over 5 X01 sessions 135 ms cold, 1 ms cached.
- Still open: live sync (phase 5). Bots are circular-σ only; the leg engine assumes the same model for every dart.
  Calibration refits on every page change (cheap once cached); it could be limited to when sessions change.

## 22. Phase 7 status (2026-12-16)

- **Profiles** (`storage/profiles.ts`): `Repositories.profiles` (list, create, rename, remove, active,
  setActive, settingsFor). `scopeToProfile(repos, id)` gives the features the same `Repositories` interface,
  showing only that profile's data, so no feature had to change.
  - A session belongs to its `profileId`. Sessions without one belong to the first profile (`'default'`, can't be
    removed), so existing data needed no migration (Dexie v2 only adds a `profiles` table).
  - Settings: the first profile keeps the old `settings` row; others use `settings:<id>`. The active profile is in
    `active-profile`.
  - Removing a profile deletes its own sessions and settings. A game it owns with other profiles in it goes to
    the next linked profile; in games it only joined, its seat becomes a guest.
  - ✕ in a joined profile's History only takes that profile out of the game (`scoped.remove`).
  - Import always merges against all sessions (unscoped). A session without an owner goes to the first profile,
    as for pre-profile data. Settings import into and export from the active profile.
- **Games between profiles**: an X01 config can have `profiles: (id | null)[]` per seat. The scoped view lists
  the game for every linked profile and adds a view-only `seat` (stripped on save). X01 stats, calibration,
  insights, the game-over line and History averages (`summary.averages`) use that seat. Hints still follow the
  game owner's strategy settings for every player.
- **App**: `ProfilesProvider` remounts the pages under the active profile's scoped repositories. The top bar
  has a profile select with "Manage profiles…" → `#/profiles`. X01 setup has "Other profiles playing" checkboxes.
  History exports this profile or all profiles; import adds unknown profiles.
- **Insights** (`modes/insights/insights.ts`, page `#/insights`, linked from Stats), all judged against your own
  scatter, i.e. what a player with your accuracy would do:
  - Targets: doubles, trebles and Bull. Hit rate against `model.p(aim, aim)` with a z-score; 15+ darts and |z| ≥ 1.5
    give "better" / "worse". Better doubles become suggested favourites.
  - Choices: quiz routes and set-ups priced in expected visits with the leg engine
    (`followValue(chosen) − visits(score)`); the costliest choices are listed.
  - Legs: darts per won leg, split at 170 (scoring / finishing), compared with 40 simulated legs of a bot with
    your scatter that always picks the best aim (cached).
  - Finishing by range (X01 and board drills), darts at a double per checkout, bogey leaves.
  - Misses from board taps (scatter shape, bias, per target), hit rate by dart of the visit, warm-up (first 9
    darts of a session against the rest).
  - Pressure: your visits when an opponent is on a finish or in a deciding leg, against the rest.
  - Weekly trend (last 12 weeks) and practice suggestions linking to the right drill or game.
- Speed: insights run in a Web Worker (`apps/web/src/workers/analysis.worker.ts` since phase 32), with a main-thread fallback in
  tests. Cold, at beginner level (10 X01 legs played with skill hints, 40 quiz answers), they took 4.8 s before
  the leg engine kept per-start visit tables (`visitTable`, last 64 starts). Ranking an aim from a new visit start
  used to re-solve visits it had just solved. Now it is 1.6 s and 6 ms warm. Leg values are unchanged.

## 23. Phase 8 status (2026-12-17)

Specs: `tests/roadmap/phase-8-throws.test.ts` (8), `apps/web/test/phase-8-ui.test.tsx` (5). Plan and open
questions: `docs/PHASE-8-PLAN.md`.

- **One walk over every game's darts:** `thrownDarts(session)` in `calibration.ts` gives your darts in order
  for checkout drill, set-up drill, X01 (your seat), Around the Clock, Bob's 27 and Cricket, with the position
  (`at`) and the aim. `aimedDartsOf` (calibration, insights) and `landingsOf` (throw analysis) both use it.
- **Aim stored per dart:** dart events carry `aim?`: the plan or hint shown, the Around the Clock target
  (`atcAim`), the Bob's 27 double (`bobsAim`). A stored aim wins over replaying the plan, so the analysis no
  longer depends on strategy settings. Older sessions still get the aim by replay. Cricket darts have no aim
  (you pick your number): they show on the board but are left out of distance, drift and calibration. Since phase 40
  they have one when the game suggests an aim (§55).
- **Bob's 27 dart by dart:** a `dart` event next to the old `round` (hit count) event; three darts make a
  round, counting hits on the round's double (the bull round: the 50 only). A hit count can't be mixed into a
  round started dart by dart. Old sessions replay unchanged.
- **X01 visit totals:** event `{type:'visit', total, darts?, bust?}`. Refused unless nothing was thrown yet in
  the visit and the player is in (straight in, or already opened). The total must be a three-dart score
  (`isVisitScore` in core: not 163, 166, 169, 172, 173, 175, 176, 178, 179 or above 180). Equal to the score
  = checkout, with a dart count that can finish it (the keypad asks when 1–3 are possible). Over the score or
  leaving 1 (double/master out), or `bust: true` = bust. A total visit has `darts: []`, `before: []` and
  `totalDarts`; use `dartsIn(v)` everywhere darts are counted. Stats: averages count its darts, first 9
  counts its points in proportion, darts-at-double and the doubles hit rate skip it (only checkouts made
  dart by dart count there), the checkout rate per finish visit includes it, the leg shape puts its darts on
  the side of 170 the visit started on.
- **UI:** "Single darts | Visit total" in X01 (setting `x01Entry`, X01 only; `dartInput` stays pad/board for all
  modes); `TotalPad` with Enter score, Bust, Undo. Undo after a total against the computer takes back its
  darts and your total (one undo event per event, as before).
- **Analysis (`packages/modes/src/analysis/throws.ts`):** offsets from the aim point in board mm, split into
  across the ring (towards/away from the bull) and along the ring (clockwise +). Big singles have no exact aim
  point and count only on the board. `analyseThrows` gives the mean and median distance, share within 20 mm,
  bias (accuracy), `drift` in words when a component is ≥ 2 mm and ≥ 2 standard errors, grouping (RMS radius
  around your own average: precision), spread per axis, across/along mean and spread, per target, per dart of
  the visit, and tips (drift, misses mostly across or along the ring, third dart worse than the first).
  `heatGrid` is a Gaussian kernel density (5 mm cells, 6 mm bandwidth) summing to 1.
- **On screen:** `ThrowReport` (dots or heat map on a read-only `Dartboard`, target filter; for one target the
  aim cross, average offset and grouping circle; numbers; per-target table) after every game and board drill
  (`SessionThrows`), and in Insights across sessions (`landings` from the insights worker).
- **Zoom-to-tap:** with `zoom` on, the board's first tap zooms the SVG viewBox to a 90 mm window around that
  spot (about 4.5×: a treble or double ring is ~30 px on a phone instead of ~7), the second tap records the
  point and zooms out; Cancel goes back. Strokes don't scale (`vector-effect`), numbers and marks shrink with the
  zoom. Keyboard entry (Enter/Space) never zooms. Setting `boardZoom` 'auto' | 'on' | 'off': auto = on for a
  coarse pointer (touch), off with a mouse and in tests. "Zoom to tap" checkbox under the Pad/Board choice.
- **Your own aim in X01:** an "Aimed at" row above the input shows the suggestion for the next dart (computed
  with hints off too; then only the row shows it, not the hint panel). "Change aim" makes the next pad or board
  input name the aim (no zoom) instead of a landing; the last own aim stays one tap away, "Use …" goes back to
  the suggestion, and each dart starts from the suggestion again. So a visit can be entered after it was thrown,
  aim and landing per dart. Dart events store `aim` and `ownAim: true` when it differs from the suggestion; the
  landing analysis uses that aim.
- **Choices priced (`packages/modes/src/analysis/choices.ts`):** `x01Choices(session, model)` replays your darts
  with a stored aim and prices each with the leg engine: `followValue([aim], remaining, dartsLeft, visitStart)`
  minus the best aim's value (`ranked(...)[0]`), in expected visits (< 0.005 counts as 0). Phases: scoring
  (> 170), setting up, checkout. `summariseChoices` gives darts, own aims, darts that differed, visits lost (total,
  per leg, by phase) and the costliest choices. Shown after each X01 game ("Your choices", model from your
  settings) and in Insights ("Your aims in X01", plus a practice suggestion above 0.05 visits per leg over 3+
  legs). The best aim is the leg engine's for your scatter, which can differ from the chart-like hint of the
  standard engine.
- **Not built:** aims for visits entered as a total.

## 24. Phase 9 status (2026-12-17)

**121 checkout ladder.** `oneTwentyOne` in `packages/modes/src/training/one-twenty-one.ts` (mode id `'121'`), on the Play page under Finishing.

- Config: `start` (default 121), `visits` 1–3 (3 = 9 darts), `onMiss` `'safe' | 'stay' | 'start'` (back to the last checkout, the same target, or the start), `rounds` (targets; null = until "End game"), plus the drill's strategy fields (`strategyOptions` now takes just those).
- Events: `dart {hit, at?, aim?}` and `end`. A bust ends the visit and the next visit starts from the visit start; after the last visit the target counts as missed. Targets that can't be finished in the allowed visits (bogey numbers with one visit) are skipped (`finishableWithin`); the top is capped (170 / 340 / 501).
- `plan`: best route for the darts in this visit, else the leg engine (skill model, ≤ `LEG_MAX_SCORE`) or `adviseSetup`. `explainCurrent` for Why? and the decision tree.
- Summary: `highest` checkout (your ceiling), successes/rounds, `dartsPerCheckout`. History shows "up to N". `thrownDarts` includes 121, so its darts feed calibration and the throw analysis.
- Specs: `tests/roadmap/phase-9-121.test.ts` (8), `apps/web/test/phase-9-ui.test.tsx` (1).
- Not yet: 121 in Insights (ceiling trend over time), visit-total entry.

## 25. Phase 10 status (2026-12-17)

**Automatic backup.** A web app can't write files on its own, so "automatic" means a reminder plus a one-tap save.

- `packages/storage/src/backup.ts`: `BackupPrefs {lastAt, everyDays (0 = off, default 7), snoozeUntil}`; `backupDue(prefs, sessions, now)`: due when something changed since the last backup and the interval has passed; before the first backup once there are 3 sessions or the oldest is a day old; "Later" snoozes a day. `createBackup(repos)` = export of every profile with sessions and settings, plus `profileSettings` (each profile's settings by id). `backupFileName(now)` = `dft-backup-YYYY-MM-DD.json`. `settingsOf(repos, id)`: the first profile's settings are `repos.settings`, the others' `profiles.settingsFor(id)`.
- `importBundle` with `profileSettings`: new profiles always get their settings back; existing ones only with "replace my settings". The History import passes the unscoped repositories for such files.
- Web: `app/backup.ts` keeps the prefs in localStorage (device, not profile). `useBackup()` prepares the file ahead, so the tap can call `navigator.share({files})` at once (Safari needs the tap); a closed share sheet is not a backup; no file sharing or not allowed → download. `protectStorage()` asks for persistent storage at start. `components/Backup.tsx`: `BackupReminder` (home and Play) and `BackupSection` (History: last backup, Back up now, Remind me).
- Specs: `tests/roadmap/phase-10-backup.test.ts` (5), `apps/web/test/phase-10-ui.test.tsx` (4).
- Not yet: sync between devices (phase 5's todo).

## 26. Phase 11 status (2026-12-17)

**Training plan & doubles report.**

- `packages/modes/src/analysis/doubles.ts`: `doublesReport(sessions, model)` counts every dart aimed at a double or the bull in every mode (via `thrownDarts`), plus Bob's 27 rounds entered as a hit count (3 darts at the round's double, misses without position). Per double: darts, hits, rate, `expected` (`model.p`), misses `inside` (the single / 25), `outside` (off the board), `beside` (a neighbour), `other`; `smoothed` = rate pulled toward expected with 10 prior darts; verdict as in Insights. `safest`: doubles with ≥ 15 darts hit at least as often as expected, best first; `weakest`: ≥ 15 darts, none better than expected, weakest first. Insights take their doubles rows from here (so Bob's 27 hit counts now count there too).
- `packages/modes/src/training/plan.ts`: `trainingPlan({doubles, finishes, ladderHighs, date, outRule})` → four items, each with a title, a "why" for you, a size and a `start` {modeId, config}:
  1. warm-up: Around the Clock, any segment, with the bull;
  1b. scoring (phase 12): the scoring trainer at your best aim, 10 visits;
  2. doubles: Around the Clock on your two weakest doubles, three times round (new optional `AroundTheClockConfig.targets`); without enough data Bob's 27;
  3. finishing: the checkout trainer at the board on your 8 weakest finishes (`weakestOnlyWeights`) when you miss some; else 41–80;
  4. 121 from your best of the last three games minus 10 (61–160), else 101.
- Web: `app/plan.ts` generates the plan once a day per profile and keeps it in localStorage (`dft.plan.<profileId>`) with the session started from each item, so it doesn't shift while you play; items are to do / started (Continue) / done (finished session). `components/TrainingPlan.tsx` on the home page ("New plan" regenerates). `features/doubles/Doubles.tsx` at `#/doubles` (link from the plan): summary, safest / weakest, "Make … my favourite doubles", table. `startDrill` and `startGame` now return the new session id. Around the Clock rounds with a `targets` list stay out of the Games dashboard's best and show "N targets" in History.
- Specs: `tests/roadmap/phase-11-plan.test.ts` (6), `apps/web/test/phase-11-ui.test.tsx` (2).

## 27. Phase 12 status (2026-12-17)

**Scoring trainer.**

- `packages/core/src/probability/scoring.ts`: `expectedPoints(aim, model)` = Σ outcome p × `scoreOf`; `bestScoringAims(model)`: every treble and the bull, most points per visit first, cached by `model.id`. Gaussian results: σ 5 and 10 mm → T20; σ 17 and 25 → T19 just ahead of T20 (59.0 vs 58.1 at 17); σ 35 → T19, T7, T16; σ 50 → T7.
- `packages/modes/src/training/scoring.ts`: mode `scoring`, config `{aim, rounds}` (rounds = visits, null = until "end"). Events `dart {hit, aim, at?}` (every dart stores its aim, so a switch to T19 mid-visit is counted right) and `end`. State: visits (the last may be partial), `byAim` {darts, trebles, number}. `scoringSummary`: average from darts (points / darts × 3), highest, 100+/140+/180 of full visits, treble and number rates; `successes` = 100+ visits. Darts only, no typed visit totals (they would be invisible to `thrownDarts`).
- Wiring: registry (phase 12, in Games and practice); `thrownDarts` branch (dart in visit = position in the visit), so these darts feed your scatter, Insights and landings; Insights' "Work on scoring" and weak-treble suggestions now open the scoring trainer.
- Web: `features/games/Scoring.tsx`. Setup: "Where to aim" (top four aims plus T20, bars per visit), start aim defaults to your best, Visits field. Play: average, this visit, last visit, 100+/180 counts, aim buttons ("Aim T20" …, aria-pressed), pad/board, End. Summary: average, best visit, 100+/140+/180s, treble %, number %, what a player with your scatter averages, table per aim, landings. History shows "Ø avg"; the Games dashboard shows the overall average and the best of sessions with 10+ visits.
- Specs: `tests/roadmap/phase-12-scoring.test.ts` (6), `apps/web/test/phase-12-ui.test.tsx` (1).
- Training plan: a scoring item after the warm-up (`PlanInput.scoring = {aims, averages}`): 10 visits at your best aim from `bestScoringAims`, "beat your best recent average" (sessions with 3+ full visits, last three). `app/plan.ts` has `PLAN_VERSION` (2 then; 3 since the board/quiz split, §17): a plan stored today with an older version is made again, keeping the items already started.

## 28. Phase 13 status (2026-12-17)

**Goals, streaks and personal bests**, all derived from sessions (nothing stored but the goals), so undo, deletes, imports and restores stay right.

- `packages/modes/src/progress/progress.ts`, days as `YYYY-MM-DD` keys from a `dayOf` the app passes (local dates):
  - `trainingDays`: the creation and last-play days of sessions with at least one event left after undo;
  - `streak(days, today)` gives `{current, longest, trainedToday}`; the current streak runs to yesterday until you train today ("train today to keep it");
  - `weekStart` is the Monday of a day.
- Goals: `{kind: 'days' | 'scoring' | 'doubles', target}`; `DEFAULT_GOALS` = train on 4 days; `goalProgress(goal, sessions, {today, dayOf, model})` for the current week gives value, fraction, done and a detail line.
  - Scoring: average over this week's scoring sessions with `MIN_SCORING_VISITS` (3) full visits.
  - Doubles: `doublesReport` rate over this week's sessions.
  - Both need `MIN_GOAL_DARTS` (30).
- Bests: `sessionMetrics(session)` gives the kinds a finished session can set, by comparable key:
  - `scoring-average` (`MIN_BEST_VISITS` = 10 full visits) and `scoring-visit`;
  - `121`;
  - `bobs-27`;
  - `atc:<ring>[:bull]` (full rounds only, no plan rounds);
  - `x01:<start>:average` and `x01:<start>:checkout`.

  The checkout trainer has none: rates over different ranges aren't comparable. `personalBests(sessions)` lists the best of each kind; `newBests(sessions, id)` lists what a session beat, against every earlier session of its kind (a first session isn't news).
- Storage: `Settings.goals?` (optional, so it's in backups with each profile's settings; absent = `DEFAULT_GOALS`).
- Web:
  - `app/progress.ts` provides `dayOf`, `useSessions`, `useGoals` and `useWeek(edited?)`.
  - `components/YourWeek.tsx` is on the home page above today's training: streak, a progress bar per goal, a link to `#/goals`.
  - `features/goals/Goals.tsx`: a kind select (each kind once), a target stepper (doubles in percent), Remove, Add a goal.
  - `components/NewBests.tsx` is on the summaries of X01, Around the Clock, Bob's 27, Cricket (`Done`), 121 and the scoring trainer.
  - The Stats dashboard's "Training games" became "Personal bests" from `personalBests`. This fixes Around the Clock rounds on doubles being compared with any-segment rounds. The X01 dashboard now uses your seat in games between profiles.
- Specs: `tests/roadmap/phase-13-goals.test.ts` (8), `apps/web/test/phase-13-ui.test.tsx` (2).
- Not included: reminders or notifications. Push to an iPhone web app needs a server.

## 29. Phase 14 status (2026-12-17)

**Around the Clock variants.**

- `AroundTheClockConfig.jump?` (ring 'any' only, no `targets`):
  - `'step'` or absent: the next number;
  - `'ring'`: single +1, double +2, treble +3;
  - `'value'`: the number after what you scored (T3 = 9 → 10). Past 20 → the bull, or done without it.
- `bulls?`: bull points to finish (ring 'any'); outer bull 1, bull 2; absent = 1 (one bull of either kind, as before). State `bullPoints`. With ring 'double' the bull stays one bull.
- `atcJumps(config, target)` gives where a single, double or treble takes you (null = done; null overall without jumps), shown under the target.
- `atcAim(target, ring, jump)` is null in the jump variants (you choose the ring), so those darts don't feed a wrong aim into your scatter; it is 'Bull' at the bull.
- Bests: keys `atc:any:<jump>:bull<n>`; the normal keys are unchanged.
- Web:
  - Setup: Mode (Normal / Jump by ring / Jump by value); "What counts" only in Normal; a "Bulls to finish" stepper when the bull is on and any segment counts.
  - Play: a jumps line and "Bulls: n of m".
  - Fixed: a phase 9 rule (`.target [aria-label='Target']`) made the big target number small in Around the Clock and Bob's 27; it now only styles 121's label.
- Specs: `tests/roadmap/phase-14-atc.test.ts` (7), `apps/web/test/phase-14-ui.test.tsx` (1).

## 30. Phase 15 status (2026-12-17)

**Routes from your doubles.**

- **Ratios.** `doubleRatios(report)` in `analysis/doubles.ts` gives, per double with ≥ `MIN_DOUBLE_DARTS` (15) darts, the hit rate ÷ the plain model's prediction.
  - It is pulled toward 1 with `RATIO_PRIOR_DARTS` (30), clamped to 0.6–1.6 and rounded to 0.05; ratios of 1 are left out.
  - **Always measure with the plain model** (`modelOf`, `computeInsights`, `doublesReport`). Measured against itself, every double would read 1 and the feature would erase itself; a UI spec runs the refresh twice to check it doesn't drift.
- **Core.** `StrategyProfile.doubleRatios?`; `customProfile({doubleRatios})` sets the weight of the new criterion `your-doubles` to `YOUR_DOUBLES_WEIGHT` (1).
  - `STANDARD_PROFILE` has weight 0, and the criterion scores 0 without ratios, so rankings and leave values are exactly as before (spec: every score 2–170 with 1–3 darts deep-equal).
  - With ratios the score is 0.5 + (ratio − 1)/1.2, clamped; the explanation names both doubles' ratios.
- **Skill engine.** `personalModel(base, ratios)` scales p(aim D_n → D_n) by the ratio (cap 95%) and shares the rest of the base outcomes in proportion. Its id is `base.id|d:16=1.4,20=0.6`, so the solver caches stay apart. `throwModelFor({…, doubleRatios})` wraps automatically.
- **Measured effect** (D20 0.6, D16 1.4):
  - standard: 56 S16 D20 → T8 D16, 50 → S18 D16; 16 of 169 routes change; 40 stays D20;
  - skill: 40 D20 → S8 D16, 60 → T8 D18;
  - realistic ratios (0.8–1.2) change only 1–3 standard routes.
  - Set-up advice follows through the profile and model.
- **Modes.** `strategyFrom(config)` builds every mode's options in one place (checkout drill, setup drill, X01, 121). `doubleRatios` is stored in each session's config through `strategyConfig`, so replays grade against the routes that were shown.
- **Web.**
  - `Settings.doubleRatios` is kept current by `refreshDoubleRatios` (with the auto-calibration, not during games, saved only when changed). `Settings.useMyDoubles` (absent = on).
  - `ratiosFromSettings`, `profileFromSettings` and `adviceModelOf` (the decision tree) use them; measuring keeps `modelOf`.
  - Strategy: section "Your doubles in routes" with the switch (saves at once) and the ratios. The criterion has no slider.
  - Explore's recommended route has the label "Recommended route".
- **Specs.** `tests/roadmap/phase-15-your-doubles.test.ts` (7), `apps/web/test/phase-15-ui.test.tsx` (2).

## 31. Phase 16 status (2026-12-17)

**Finish map** (`#/finishes`, linked from Stats).

- **Data.** `finishMap(sessions, model, outRule)` in `packages/modes/src/analysis/finishes.ts` gives one cell per score 2–170.
  - Board visits come from three places: one-visit checkout drills at the board, your own X01 visits (your seat) that start on a 3-dart finish, and every visit of the 121 ladder. Each cell counts them per source.
  - The quiz layer has quiz rounds with credit (`roundCredit`).
  - `expected` = `checkoutSolver(model).pFinish(n, 3)` with the **plain** scatter model (`modelOf`), like the doubles report.
- **Verdicts.**
  - Board: under `MIN_MAP_VISITS` (3) the verdict is "few". Otherwise a binomial z-score of checkouts against visits × expected: |z| ≥ `MAP_Z` (1.5) is better or worse, anything else "expected". High finishes therefore rarely read "worse": with a 1% expectation, missing them is normal.
  - Quiz: credit pulled toward 50% (+1/+2): good ≥ 75%, ok ≥ 50%, else weak.
- **Ranges.** `mapRange(cells, from, to)` sums visits, checkouts, the expected checkouts and quiz credit, with its own z-verdict. `mapPracticeWeights(cells, from, to, layer)` gives every finish in the range a weight (0.5 untried; 0.3 + 6·weakness² played), which feeds a `weighted` drill source.
- **Web.** `features/finishes/FinishMap.tsx`:
  - A layer switch: At the board / Routes.
  - A grid in rows of ten. Row buttons are named "Row 40–49"; cell buttons are named "<n>: …" with the counts and verdict. Scores without a finish are disabled.
  - Tapping a finish shows its recommended route (your options), visits by source, your rate vs your scatter, quiz credit, "Practise <n>" (10 rounds of a fixed drill, board or quiz by layer) and "Explore <n>".
  - Tapping a row shows the range totals and "Practise <from>–<to>" (weighted, weakest first). The details scroll into view on a phone.
- **Specs.** `tests/roadmap/phase-16-finish-map.test.ts` (5), `apps/web/test/phase-16-ui.test.tsx` (2).

## 32. Phase 17 status (2026-12-17)

**Trend charts** (`#/trends`, linked from Stats and from Insights' "Week by week").

- **Data.** `weeklyTrends(sessions, {today, dayOf, model, weeks})` in `packages/modes/src/progress/trends.ts` gives one entry per week (Monday, from `weekStart`), oldest first, ending this week. Empty weeks stay in, so gaps show.
  - Per week:
    - training days (`trainingDays`) and the session ids;
    - scoring-trainer average (points/darts);
    - the doubles rate (`doublesReport`);
    - one-visit checkouts with the predicted rate for the same finishes (`mapRange(finishMap(week))`);
    - the highest 121 target checked out.
  - A point needs `MIN_TREND_DARTS` (30) darts for scoring and doubles and `MIN_TREND_VISITS` (5) for checkouts. Below that the value is null, but the counts are kept for the details.
  - The model is the plain scatter (`modelOf`), as for the doubles report and the finish map.
- **Charts** (`features/trends/Trends.tsx`): plain SVG, one chart per measure, small multiples on one week axis, never two y-axes.
  - **Lines and bars:** a 2px green line (validated against the card surface with the dataviz validator), 8px dots with a surface ring, breaks at empty weeks. Training days are bars on 0–7.
  - **Reference lines:** your goal is a dashed 1.5px line in the secondary ink, labelled "Goal …". The checkout chart has a second dashed line, "Your scatter predicts", with hollow markers and a small legend.
  - **Labels:** only the latest value is labelled at its end; the header shows the latest or the selected week's value.
  - **Interaction:** a mouse hover shows a week in every chart (a crosshair). A tap or click keeps it and opens "Week of …" (days, sessions by mode, all four numbers with their counts).
  - **Week buttons:** the training-days chart's week columns are the focusable buttons ("Week of 14 Dec 2026"); the others are hidden from screen readers.
  - **Filters:** 12 weeks / 6 months / 1 year, and Charts / Table ("Trends by week", newest first; a row opens its week).
  - **Width** follows the container (ResizeObserver; 340 in tests). An empty chart says what it needs instead of drawing an empty axis.
- **Specs.** `tests/roadmap/phase-17-trends.test.ts` (5), `apps/web/test/phase-17-ui.test.tsx` (2).

## 33. Phase 18 status (2026-12-17)

**Session cache and speed.**

- **What was measured.** A generated year of play, with aims stored as the app stores them: X01 legs thrown by the bot, board drills, 121 and scoring.
  - Replays are cheap: doubles report 60 ms, trends 100 ms, finish map 30 ms warm at 2,000 sessions.
  - Insights was the problem: 2.1 s at 400 sessions and 12 s at 2,000, on every visit.
  - Its two causes:
    - re-rating every X01 dart against the leg engine (`x01Choices`, about 20 ms per game plus a one-off leg-engine build of about 1 s);
    - grouping darts by target with `[...list, d]`, which copies the whole list for every dart and is quadratic in your darts.
  - (Darts without a stored aim would fall back to the X01 hint, which is far slower. Every dart since phase 8 has its aim stored.)
- **Session cache** (`packages/modes/src/session-cache.ts`).
  - `cachedForSession(s, kind, compute)` keeps a per-session result in memory, keyed by version, kind, id, `updatedAt`, seat, event count and the last event.
  - `thrownDarts` (kind `darts`) and `x01Choices` (kind `choices:<model id>`) go through it. Results are frozen.
  - Sessions without an id or `updatedAt` are never cached.
  - LRU of 20,000 entries; `SESSION_CACHE_VERSION` (bump it when what darts or aim ratings mean changes); `clearSessionCache`, `sessionCacheStats` (hits, misses, size).
  - Nothing is stored on the device or in exports. The main thread and the Insights worker each keep their own; the worker lives for the whole app, so its cache lasts across visits.
- **Linear groupings.** Darts by target in Insights (two places) and in `analysis/throws.ts` now use push.
- **Refits only on change.** `refreshAll(repos)` in `autoCalibrate.ts` runs `refreshCalibration` and `refreshDoubleRatios` (sharing one session list) only when a fingerprint has changed. The fingerprint is the session count, the newest and the sum of `updatedAt`, and `skillSource`, `throwSigma` and `throwSpec`; it is kept per repositories object. `ProfilesProvider` now memoises `scopeToProfile`, so the object stays the same between pages. This fixes the "refits on every page change" limitation.
- **Insights warm-up.** `warmInsights` runs Insights in the worker 4 s after the app opens (once per profile), so the cache and leg engine are ready. `insightSessions(rows)` passes `updatedAt` along. It does nothing where there is no Worker (tests).
- **Result** (same history):

  | | Before | After |
  |---|---|---|
  | Insights, 400 sessions | 2.1 s every visit | 20 ms from the second run (first run 2.4 s, done in the background) |
  | Insights, 2,000 sessions | 12 s every visit | 0.1 s from the second run |
  | Calibration, 2,000 sessions | 0.09 s | 0.05 s, and skipped when nothing changed |
- **Not done.** No persisted cache: the first Insights run after each app start still rates all X01 games, in the background worker. It would need a Dexie store keyed by model id, which changes when the scatter is refitted.
- **Specs.** `tests/roadmap/phase-18-cache.test.ts` (4: identical results cold, warm and uncached; work counted with hits and misses, not timed; invalidation by new dart, undo, seat and model; frozen results) and `apps/web/test/phase-18-ui.test.tsx` (1: refits only after a change).

## 34. Phase 19 status (2026-12-17)

**Press and drag on the board** (`components/Dartboard.tsx`).

- **Touch and pen only** (`pointerType` touch or pen). A mouse still clicks and records at once, so mouse users and the existing UI specs are unchanged.
- **Press, drag, let go.**
  - **Press:** shows a gold marker above the fingertip, so the finger doesn't hide the spot. The gap is `TOUCH_LIFT` (44 px) plus one marker diameter as drawn (`MARKER_R`, about 8 px on a phone, the same zoomed), so about 52 px.
  - **Highlight:** the area under the marker gets a gold outline in its real shape (`areaAt`: wedge path, ring sector, or the bull circles; nothing for a miss).
  - **Label:** a pill (role status "Aiming") names the area. It sits in the half of the board away from the marker, so it never covers where you're aiming.
  - **Moves** update all three. **Releasing** places the dart through the same `place()` as a click; **pointercancel** places nothing.
  - **No double darts:** the click a touch screen fires afterwards is ignored for `CLICK_AFTER_TOUCH_MS` (700 ms).
- **Zoom-to-tap still works on top:** with zoom on, the first release zooms around the marker, and the next press-drag-release records. The zoom bar now says "Now put the marker exactly where the dart landed".
- **Touch handling.** The input board's SVG has `touch-action: none` and no text selection or long-press callout, so dragging never scrolls the page. Board areas have no focus outline: browsers drew it as the area's bounding rectangle over the board.
- **Board positions.** Points come from the SVG's screen matrix, with the lift subtracted. In jsdom (no matrix) the touched area's centre is used, as for clicks.
- **Specs.** `apps/web/test/phase-19-ui.test.tsx` (4: drag and release records the last area once; a miss and a cancel; zoom then record; a mouse click unchanged).

## 35. Phase 20 status (2026-12-21)

**Simulated checkouts**: a third checkout-trainer style, `style: 'sim'`, for practising re-routing after a miss.

- **Flow.** You choose where to aim, on the board (zoom off: the segment is enough) or the pad. `simulatedDart(state, aim)` (`checkout-drill.ts`) draws where it lands from the session's throw model, and the UI stores it as an ordinary `{ type: 'dart', hit, aim }` event. Replays, undo and the session cache stay deterministic.
- **Randomness.** `dartRandom(seed, round, dart)` (`simulate.ts`) fixes each dart's random number by the session seed, the round index and the dart index. Undo and aiming at the same spot again gives the same landing, so a miss can't be re-rolled.
- **The model.** `strategyOptions(config).throwModel`: your scatter (`throwSpec`, else `throwSigma`), with your measured doubles when they are on. `startDrill` always copies the scatter into a sim config, whatever engine is chosen, so the aims are rated by the same model that throws the darts. Without a calibration this is the level's scatter; the setup screen says which.
- **Shared sampling.** `sampleSegment(model, aim, u)` now lives in `simulate.ts`; the computer opponent uses it too.
- **Grading.** Each dart gets an `AimDecision` (`aim`, `hit`, `best`, `credit`, `afterMiss`), on `CurrentRound.decisions` while the round runs and on `RoundRecord.decisions` after it.
  - **This visit can finish** (or it is the last visit): `checkoutSolver`'s new `aimValue(remaining, darts, visitStart, aim)` against `state(...)`. Credit = your value ÷ the best value. `p` and `bestP` are P(checkout this visit).
  - **Setting up a later visit** (6 and 9 darts): `legSolver.followValue([aim])` against `ranked(...)[0]`. Credit = best visits ÷ your visits.
  - **Best aim:** credit ≥ `BEST_AIM` (0.995).
  - **After a miss:** `afterMiss` means the previous dart of the same visit missed what it was aimed at.
- **Summary.** `summary.aims`: decisions, best aims, aims after a miss and how many of those were the best, and the average credit. The summary screen shows "best aims" and "best re-routes after a miss".
- **UI.** `SimRound` shows no plan. A "Hint" button shows it if you ask. After each dart a "Last dart" status reads, for example, "Aimed T19 → S19 (missed) · best aim" or "Better: S18 (12% vs 5% to finish)". The round feedback has a "Your aims" list with an "after a miss" tag.
- **No stale scatter.** `startDrill` drops the strategy fields (`seed`, `favouriteDoubles`, `weights`, `throwSigma`, `throwSpec`, `doubleRatios`) from the remembered config and takes them from the settings only. Without this, one simulated session would leave its scatter in every later board or quiz drill for a standard-engine user.
- **No aim dots on the board.** `DartInput showMarks={false}`: a dot on the tap would suggest the dart landed where you aimed.
- **Speed.** The first graded aim of a 6- or 9-dart finish builds the leg engine, about 0.7 s on a desktop (once per session).
- **Kept out of real stats.** Simulated darts are your model's, not yours, so they are left out of:
  - scatter and doubles calibration (`thrownDarts` reads board sessions only);
  - finish stats, weakest finishes and habits (`playedRounds`);
  - the finish map;
  - Insights (quiz and board only);
  - the History totals.
- **Specs.** `tests/roadmap/phase-20-sim.test.ts` (7, including: the hint is always rated the best aim; trends, doubles and Insights measure the same with or without a simulated session) and `apps/web/test/phase-20-ui.test.tsx` (3, including: a simulated session leaves no scatter in later drills).

- **Graded by aims (follow-up, 2026-12-21).** The skill is choosing the best next dart, and whether the scatter checks out is luck, so a simulated round is graded by its aims.
  - The bar shows "best aims n/m".
  - The feedback title is "Best aim with every dart" or "n of m aims the best", and its colour follows the aims. The result ("Your scatter: checked out in 3 darts") is a muted line under it.
  - The summary leads with best aims, aim quality (average credit) and re-routes after a miss. "Checked out" comes last, and there is no success rate.
  - "Worth another look" lists rounds with an aim that wasn't the best.
  - History shows "n/m best aims".
- **No finish this visit.** When even the best aim has under 0.5% to check out this visit, every aim would read "0% vs 0%". So `gradeAim` adds `next`/`bestNext`, which is P(checkout next visit) averaged over where the dart may land (busts count from the visit start), and `leave`/`bestLeave`. The feedback then reads, for example, "Better: S18, same 40 leave, safer misses (46% vs 37% to finish next visit)". The credit was already based on that value. Where both whole percentages are equal, one decimal is shown.
- **Zoom while aiming.** `DartInput`'s `aim` prop is used for the simulated trainer and for picking your own aim in games. It hides the tap dots and shows the "Zoom to tap" checkbox with its own setting, `aimZoom`, which is off unless ticked. The board-mode `boardZoom` is not touched.

## 36. Phase 21 status (2026-12-21)

**Compare two periods** (`packages/modes/src/progress/compare.ts`, `apps/web/src/features/compare/Compare.tsx`, `#/compare`).

- **API.** `comparePeriods(sessions, { before, after, dayOf, model })` returns one `MetricComparison` per measure: `scoring`, `doubles`, `checkout`, `scatter`. Each has `before` and `after` (`value`, `n`, `expected`), `change` (after − before), `adjustedChange` (doubles and checkouts), `z` (positive = better) and a `verdict`.
- **Periods.** Whole days, both ends included. Sessions are assigned by `dayOf(createdAt)` (local day), as in trends.
- **How each measure is tested:**
  - **Scoring:** totals of full scoring-trainer visits, compared with Welch's t. Different aims, e.g. T20 then T19, are pooled.
  - **Doubles and checkouts:** compared against your scatter, not as raw rates. Per period, observed − expected over trials, using `doublesReport` rows (expected per double) and `finishMap` cells (expected per finish, one-visit board checkouts from the trainer, X01 and 121). The variance is Σ n·p(1−p)/N², and z = Δresidual ÷ √(var₁ + var₂). Playing easier finishes or doubles in one period therefore can't fake progress. The raw rates and "predicted" rates are still shown, and the row says "mostly the mix you played" when the raw change and the adjusted change point different ways.
  - **Scatter:** `calibrateSkill` per period (board positions only). Test on ln σ² with variance ≈ 2/df per side, df = 2n − 2. Smaller is better.
- **The model:** the plain one (`modelOf`), so your recent doubles don't leak into what is "expected".
- **Verdicts:** one rule for every measure. `COMPARE_Z` = 1.96 (two-sided 5%), with minimum data per period in `COMPARE_MIN`: 10 scoring visits, 30 darts at doubles, 10 board finishes, 30 positioned darts. Below that the verdict is `few`. Otherwise it is `better` or `worse`, or `same`, which is shown as "Could be chance" and never as "no change". With four measures tested at once, one of them reads better or worse by chance about 1 time in 5. The page's note keeps that modest.
- **Simulated sessions** (phase 20) drop out through `finishMap`, `doublesReport` and `thrownDarts`.
- **UI:**
  - **Period presets:** last 30 days against the 30 before (the default), against everything before, last 7 against the 7 before, or chosen dates.
  - **Table** "Compare periods": measure, earlier, recent (each with its count and the predicted rate), change, and the verdict as icon plus text (▲ Better, ▼ Worse, ≈ Could be chance, · Not enough data), so colour is never the only cue.
  - **Links** from Trends and Stats.
- **Specs.** `tests/roadmap/phase-21-compare.test.ts` (5):
  - a clear improvement;
  - an easier mix of finishes that must read "same" although the raw rate jumps;
  - too few data;
  - a tighter scatter;
  - day boundaries and simulated sessions.

  `apps/web/test/phase-21-ui.test.tsx` (1): the table with verdicts in words, and switching presets.

## 37. Phase 22 status (2026-12-21)

**Your board** (`#/board`, `apps/web/src/features/board/YourBoard.tsx`; logic in `packages/modes/src/analysis/throws.ts`).

- **`spreadEllipse(points, coverage = 0.5)`.** The covariance of the landing points gives the ellipse's semi-axes and tilt: eigenvalues λ₁ and λ₂ and the long-axis angle θ = ½·atan2(2·cov, var x − var y). It is scaled by k = √(−2·ln(1 − coverage)), so about half your darts land inside (1.18 σ). `angle` is in SVG terms (−θ, since screen y points down). It needs `BOARD_MIN_DARTS` (5).
- **`boardPicture(landings)`.** Every target with an exact aim point (trebles, doubles, the bulls) and at least 5 darts, most darts first. Each has its aim point, its average miss (`bias`), `drift` in words (the same rule as Insights: at least 2 mm and 2 standard errors), the ellipse around its landings and the hit rate. Big singles have no exact aim point and are left out, as in Insights.
- **`landingsIn(sessions, { dayOf, period, modes })`.** Board positions filtered by local day and mode. Simulated darts never count (through `thrownDarts`).
- **The page:**
  - **Filters:** period (all time, last 30 days, last 7 days), mode (only modes you have played) and target.
  - **All targets:** every target's ellipse, average-miss line and aim cross on the whole board.
  - **One target:** the board zooms to it through the new read-only `Dartboard window` prop, and its dots are drawn. Each target gets a sentence such as "T20: you land 6 mm low, 4 mm left on average, spread 14 × 8 mm · 23% in the bed (60 darts)".
  - **Marks:** the ellipse, line and cross have dark rings under them (2 px gold or blue, or white, on a 5 px dark line, non-scaling), so they read on every board colour at any zoom.
- **Specs.** `tests/roadmap/phase-22-board.test.ts` (4):
  - the ellipse's shape and tilt;
  - about half the darts inside;
  - per-target sentences, with too-few targets left out;
  - period, mode and sim filters.

  `apps/web/test/phase-22-ui.test.tsx` (1): the sentence, one ellipse, the dots for one target, and an empty mode.

## 38. Phase 23 status (2026-12-21)

**Visit and dart breakdown** (`#/visits`, `apps/web/src/features/visits/Visits.tsx`; logic in `packages/modes/src/analysis/visits.ts`).

- **`visitBreakdown(sessions, { model, dayOf, period })`.**
  - **`visits`:** full scoring-trainer visits counted in bands: under 26, 26–40, 41–59, 60–99, 100–139, 140–179, 180. Each band has its count and share, and the visits as a whole have their mean, median and standard deviation.
  - **`pointsByDart`:** average points of the 1st, 2nd and 3rd dart in the scoring trainer.
  - **`byDart`:** every aimed dart in every mode, by its place in the visit, with the hit rate and the rate your scatter predicts for the same targets (`model.p(aim, aim)`, the plain model).
- **Fade verdict.** The third dart against the first, each as observed − expected, which is the same residual test as phase 21. The variance is Σ p(1−p)/n² per position. `VISIT_Z` = 1.96 and `MIN_POSITION_DARTS` = 30 per position. The verdict is `fades`, `improves`, `steady` (could be chance) or `few`. A third dart that often goes at a double or the bull therefore isn't called a fade; a spec checks exactly that.
- **Simulated darts** stay out (through `thrownDarts`). The period is by local day.
- **The page:**
  - **Period:** all time, 30 days or 7 days.
  - **Visit scores:** a table with a bar per band. The bars are scaled to the most common band, the share and count are written out, and the average, median and spread are given in a sentence.
  - **Points per dart,** with a hint about a blocked bed when the third dart scores 3 or more points less.
  - **"Darts of a visit" table:** hit rate, predicted rate and darts for each position. The verdict comes in words with advice, never as colour alone.
  - **Link** from Stats.
- **Specs.** `tests/roadmap/phase-23-visits.test.ts` (5):
  - bands, median and spread;
  - points by dart;
  - a real fade;
  - a harder third target that must read "steady";
  - too few darts, period and sim filters.

  `apps/web/test/phase-23-ui.test.tsx` (1).

## 39. Phase 24 status (2026-12-21)

**Session curve** (`#/curve`, `apps/web/src/features/curve/Curve.tsx`; logic in `packages/modes/src/analysis/curve.ts`).

- **`sessionCurve(sessions, { model, dayOf, period })`.**
  - **Sittings:** sessions on the same day that start less than `SITTING_GAP_MIN` (30) minutes after the previous one ended are one sitting. A warm-up round followed by checkout drills therefore counts as one practice.
  - **Dart numbering:** darts come from `thrownDarts` in throw order, so simulated darts stay out. Every thrown dart counts toward the dart number, but only aimed darts are scored.
  - **Stretches:** 1–9, 10–30, 31–60, 61–100, 101–150 and 151+. Each has its hit rate, the rate your scatter predicts for the same targets (`model.p(aim, aim)`), the residual and the sittings that reached it.
  - **Warm-up:** the residual of darts 10–30 against darts 1–9, a z-test as in phases 21 and 23 (`CURVE_Z` = 1.96). The verdict is `warms-up`, `ready` or `few`, and each stretch needs `CURVE_MIN_DARTS` = 30.
  - **Tiredness:** the first judged stretch that is clearly below the best judged stretch before it (z ≤ −1.96). The verdict is `tires` (with `dropFrom` and `drop`), `holds` (with `upTo`) or `few`.
  - **`suggestedDarts`** = `dropFrom` − 1.
  - **`secondsPerDart`:** the median over sittings of 18 darts or more, from session start and end times (breaks inside a sitting included). It turns darts into minutes.
- **The page:**
  - Period filter.
  - A table with a diverging bar per stretch, centred on "as predicted", in green above and gold below. Hit, predicted and dart count are written out, and stretches under 30 darts are greyed out.
  - Warm-up and session-length verdicts in words. Link from Stats.
- **Specs.** `tests/roadmap/phase-24-curve.test.ts` (5):
  - stretches;
  - sittings joined across a short break;
  - warm-up;
  - tiredness with the suggested length and pace;
  - few darts, period and sim filters.

  `apps/web/test/phase-24-ui.test.tsx` (1).

## 40. Phase 25 status (2026-12-22)

**CSV export** (History, next to Export / Import; logic in `packages/modes/src/export/csv.ts`).

- **`toCsv(rows)`:** RFC 4180. Comma separated, dot decimals, CRLF line ends, and cells quoted only when they hold a comma, quote or line break. Booleans are written as 1/0, and null as an empty cell.
- **`dartsCsv(sessions, { model, dayOf, timeOf, profileOf? })`:** one row per thrown dart (`thrownDarts`), oldest session first. Quiz rounds and simulated darts were never thrown, so they stay out.
  - Columns: session, date, time, mode, dart (in session), visit, dart_in_visit, aim, hit, on_target (blank without an aim), points, predicted (`model.p(aim, aim)`, 3 decimals), x_mm and y_mm (board input only, 1 decimal).
- **`sessionsCsv(sessions, { …, describe?, result? })`:** one row per session.
  - Columns: session, date, time, mode, description, finished, minutes, darts, aimed, on_target, hit_rate, predicted and result.
  - The web app passes in History's own description and result text.
- **`profileOf`** adds a first "profile" column. The app uses it when "Export all profiles" is ticked.
- **Web.** The buttons "Darts (CSV)" and "Sessions (CSV)" download `dft-darts-<date>.csv` and `dft-sessions-<date>.csv`.
  - Each file starts with a UTF-8 byte-order mark so Excel reads "–" and "Ø".
  - The measure is the plain `modelOf(settings)`, and the date and time are local.
- **Specs.** `tests/roadmap/phase-25-csv.test.ts` (4): quoting, dart rows, exclusions with the profile column, and session rows. `apps/web/test/phase-25-ui.test.tsx` (1).
- **Known limitation:** German-locale Excel expects semicolons when a file is opened by double-click. Import it with Data → From Text/CSV, or open it in Numbers or Google Sheets.

## 41. Phase 26 status (2026-12-22)

**Where to aim map** (`#/aim`, `apps/web/src/features/aim/AimMap.tsx`; logic in `packages/core/src/probability/aim-map.ts`).

- **`aimMap(spec, valueOf)`:** the value of every aim point on the board (2 mm grid, within the double ring) for any value of a landing segment.
  - **How it is computed:**
    - The landing value is rasterised (2×2 samples per cell) over the board plus a margin of 3.5σ and the bias.
    - The raster is blurred with the throw's Gaussian in two separable passes (sx across, sy up and down), since `ThrowSpec` is axis-aligned.
    - It is read back bilinearly at aim + bias.
  - **Best spot:** the grid maximum, refined to 0.25 mm around it.
  - **Speed:** about 20–70 ms, from ±7 to ±30 mm.
  - **Accuracy:** matches `expectedPoints` at the targets to within about 0.5 point.
- **`pointsAimMap(spec)`:** points per dart.
- **`checkoutAimMap(model, score, darts, outRule)`:** P(checkout this visit), aiming the first dart at the point. After that the solver plays best (`checkoutSolver.state(…).p`). A finish is worth 1 and a bust 0.
  - Measured doubles (`personalModel`) only enter through the later darts, because the map's own dart uses the scatter `spec`.
- **The page:**
  - **Map:** Points or Finish (score plus 1, 2 or 3 darts). The heat map comes from a canvas image under the wires and numbers, on a sequential single-hue amber ramp (dark to bright) with a legend.
  - **Markers:** ✕ for the best spot and ○ for the usual aim (the middle of T20 for points, the engine's best target for a finish).
  - **Readout:** tapping or dragging shows "Aim here (in S20): 5% to check out".
  - **Best spot sentence:** compares the best spot with the middle of the usual target, and notes the bias when it is 3 mm or more.
  - **Best targets:** a table of the six best targets, which doubles as the table view.
  - **Link** from Stats.
- **Specs.** `tests/roadmap/phase-26-aim.test.ts` (4):
  - points against the model;
  - T20 for a tight throw and the lower left for a wide one;
  - the bias shift;
  - checkout maps.

  `apps/web/test/phase-26-ui.test.tsx` (1).

## 42. Phase 27 status (2026-12-22)

**Heatmap of your darts** (Your board → "Heatmap"; logic in `packages/modes/src/analysis/throws.ts`; drawing in `apps/web/src/components/HeatLayer.tsx`).

- **Logic:**
  - **`heatBandwidth(n)`:** the kernel σ for `n` darts, 25·n^(−1/5) kept within 4–15 mm. A few darts read as a cloud, and more darts show finer structure.
  - **`heatGrid`** (phase 8) gains `peak`, the centre of the densest cell, which is your hot spot.
  - **`landingShares(landings)`:** the beds your darts landed in (from the tapped position, with off the board as "Miss"), most first, with darts and share.
- **`HeatLayer`:**
  - Drawn inside a `<Dartboard>`. The board is dimmed, then the density sits on top as a 2 mm canvas image.
  - The tone mapping is a square root, so the edges of the cloud show and not just the peak. The colours come from the shared amber ramp starting at 0.3, and alpha rises with density.
  - The hot spot gets a white ring with a dark halo. The image group is a `role="img"` with "Heatmap of N darts: hot spot in X".
  - The ramp and canvas painting moved to `components/ramp.ts` (`ramp`, `RAMP_CSS`, `paintGrid`), which the aim map (phase 26) now shares.
- **Your board:**
  - "Spread" / "Heatmap" toggle. The heatmap takes every dart on the board, big singles and cricket included, or only darts aimed at the chosen target, within the period and mode filters.
  - A legend, the hot-spot sentence, and a table "Where your darts land" (top 8 beds with a share bar).
- **Insights:** the "Your throw" heat view (also shown after a game) uses `HeatLayer` instead of the old blocky cells.
- **Specs.** `tests/roadmap/phase-27-heat.test.ts` (3): bandwidth, hot spot, and bed shares. `apps/web/test/phase-27-ui.test.tsx` (1).

## 43. Phase 28 status (2026-12-22)

**Your legs** (`#/legs`, link on Stats; logic in `packages/modes/src/x01/legs.ts`; UI in `apps/web/src/features/legs/Legs.tsx`).

- **Leg records:** `x01Legs(sessions, dayOf)` replays every X01 session and keeps one record per leg you threw in (your seat, else the first player): darts and points, the first 9, later scoring darts, won, double out, and darts at the double. `visitPoints(visit, from, to)` gives the points of part of a visit (a bust scores nothing; a total shares its points over its darts). `visitPoints` lives in `x01.ts`, and `x01Stats` now uses it too, so the dashboard and this page agree on the first-9 average (a spec checks this). One small change on the dashboard: a bust visit that spans the 9th dart now adds no points to the first 9 (before, the darts before the bust counted), because a bust scores nothing.
- **First 9:**
  - The verdict does not compare the first 9 with the full-leg average. That one includes the darts at a finish, so almost everyone would look like a strong starter.
  - Instead it compares the first 9 with your **later scoring darts**: darts after the 9th in visits that start above 170, so not yet on a finish.
  - It is paired leg by leg: the mean of (first 9 − later) per leg, with z ≥ 1.96 for "strong start" or "need time to settle". It needs 10 legs with a full first 9 and at least 3 later scoring darts, so it only uses 501 or longer.
  - The table shows first 9, later scoring darts and the whole leg as per-leg averages over the compared legs, so its first 9 − later is exactly the gap the verdict names. The first 9 over all legs (as on the dashboard) is in the note.
- **Darts at the double:**
  - Counts darts thrown while you stand on a one-dart finish (2–40 even, 50), in **double-out** legs only. Under straight out almost every score up to 60 would count.
  - A leg is left out when a visit that started at 170 or less was entered as a total, because its single darts are unknown. The page says how many.
  - Per leg won: the average, and the spread over 1, 2, 3, 4–6 and 7+.
  - Legs where you reached a double without checking out are noted separately.
  - Over time: per week (Monday), up to the last 12 weeks with legs won. The earlier half of your legs won is compared with the recent half (Welch z, 10 legs per half) for "getting quicker", "needs more darts" or "about the same".
- **Specs.** `tests/roadmap/phase-28-legs.test.ts` (8):
  - strong start, slow start, steady and too few;
  - the table's gap equals the verdict's;
  - visits on a finish left out;
  - agreement with the dashboard;
  - darts at the double, the seat and the exclusions;
  - weeks and the change.

  `apps/web/test/phase-28-ui.test.tsx` (1).

## 44. Phase 29 status (2026-12-22)

**Camera input** (protocol and simulated scorer in `packages/modes/src/camera/scorer.ts`; connection in `apps/web/src/app/scorer.tsx`; input in `apps/web/src/components/CameraInput.tsx`; page `#/camera` in `apps/web/src/features/camera/Camera.tsx`; network stand-in `scripts/scorer-sim/`). The message format is written up for whoever builds the scorer in `docs/SCORER-PROTOCOL.md`. No camera hardware exists yet: the user plans a self-built scorer (2–3 USB cameras on a Raspberry Pi or mini PC).

- **A camera dart is a board dart.** The scorer sends a position in board mm (`{type:'dart', x, y, confidence?, id?}`); `scorerDart` turns it into the label with `segmentAt` and keeps the position as `at`. So every game, the throw analysis, calibration and the heatmap take camera darts with no changes. The scorer never decides the segment; the app does, from the position.
- **Messages:** `parseScorerMessage` accepts `hello`, `dart`, `takeout` and `error` (JSON text or object), refuses anything else, and clamps confidence to 0–1. A dart below `LOW_CONFIDENCE` (0.6) is recorded but flagged ("Check this dart"). A dart whose `id` was already seen is dropped. The app sends `{type:'aim', target}` when the aim changes. A real scorer may ignore it; the simulators throw there.
- **Connection (`ScorerProvider`, outside the profiles provider):** one connection for the whole app: `simulated` (in the page, darts from your scatter: `throwSpec` or round `throwSigma`), or `network` (a WebSocket URL). It is saved in `Settings.scorer`. Connecting also sets `dartInput: 'camera'`, and camera input reconnects the saved scorer when it opens. `scorerUrlProblem` warns when the address isn't `ws://`/`wss://`, and when an https page (GitHub Pages) would open a plain `ws://` to another machine. Browsers block that, so Connect is disabled. For `ws://localhost` it only warns (Safari may refuse it).
- **CameraInput:**
  - **The board:** a read-only board shows this visit's darts.
  - **The queue:** darts go through a queue that hands one action per render to the game. `useGame().dispatch` reads the rendered session, so two dispatches in one tick would lose the first.
  - **Correct last dart:** a pad for one dart. It undoes the last dart, then records the new label without a position.
  - **Pull darts out:** the simulated scorer emits a takeout. For a network scorer this button is the fallback when it missed one.
  - **Darts not seen:** a takeout after 1–2 darts asks "Only N darts seen…". *Add a miss* fills in the missing darts as misses. *No, the visit was over* covers a checkout or bust. Darts that come in while the question is open are held, and recorded after the answer, so they never land in the old visit.
  - **Not your turn:** while the input is disabled (the computer's turn), incoming darts are ignored with a note.
  - **Picking an aim** always uses Board, never Camera.
  - **Switching inputs mid-game:** Pad, Board and Camera can be switched at any dart. While Pad or Board is showing, camera input is unmounted, so darts from the scorer are ignored (no double entries). Switching away also drops an open "only N darts seen" question and any darts held for it.
- **Aims passed to the input (`target`):** the X01 aim (suggestion or your own), the drill and 121 plan's next dart, the set-up aim, the Around the Clock aim, the Bob's 27 double and the scoring treble.
- **Network stand-in:** `npm run scorer-sim` (`--port`, `--sigma`, `--manual`) runs a WebSocket server with no dependencies: handshake and text frames by hand, 7/16/64-bit lengths, masked client frames. It throws visits by itself (a dart every 1.5 s, a takeout 2.5 s after the third, 3% of darts "bounce out" and are not sent) at the aim the app sends. It also takes `{type:'throw'}` and `{type:'takeout'}`, which only the simulator understands.
- **Checked in the browser** (mobile size): connected to `npm run scorer-sim` over `ws://localhost`; an X01 leg scored by itself from 501 down to a finish; the aims reached the simulator (T20, T19, S14, D20, D10); the "only 2 darts seen" question came up after a bounce-out. This check found that a dart arriving while the question was open used to replace the question; it is now held. In-app simulated scorer, correction and held darts: UI specs only.
- **Not done or not checkable yet:** real cameras, calibration and dart detection (the scorer program itself); a scorer over `wss://` from the https site; scoring with the camera on a phone; a takeout sent by a real scorer. Visits entered as totals don't apply to the camera.
- **Specs.** `tests/roadmap/phase-29-camera.test.ts` (10):
  - messages read and refused;
  - position → dart, with the low-confidence flag;
  - unseen darts;
  - address warnings;
  - sampled scatter and bias;
  - the simulated scorer repeats for the same seed;
  - the WebSocket simulator: hello, throw at the aim, takeout, long frames, automatic visits.

  `apps/web/test/phase-29-ui.test.tsx` (5).

## 45. Phase 30 status (2026-12-22)

**Leg timeline** (logic in `packages/modes/src/x01/timeline.ts`; card in `apps/web/src/components/LegTimeline.tsx`, shown on the X01 end-of-game screen next to the aim report). It is the first item left on the second list of ideas ("an X01 leg timeline: remaining score per visit, you against your opponent").

- **`legTimelines(state)`:** one entry per leg that has a finished visit. For each player, the steps are their finished visits in order, with the darts thrown in the leg so far (`dartsIn`, so a visit entered as its total counts its darts), the score left (`start − scored`, so a bust stays flat), the points, the result and the single darts. The open visit isn't shown. A player who isn't in yet (double in) stays at the start score.
- **Who led:** round n compares each player's score after their nth visit (or their last one, if they didn't throw that round: the checkout round of the winner). The lowest score leads; a level round has no leader. `ahead` counts the rounds each player led, and `leadChanges` counts when the lead passed from one player to another (a level round in between doesn't count as a change). `starter` is the player of the leg's first visit.
- **The card:**
  - A leg picker when the match had more than one leg (it starts on the last leg).
  - "X threw first · Y checked out N in D darts".
  - With two or more players: "You ahead after a of n rounds, level after b, the lead changed c times."
  - A chart of the score left against darts thrown. Your line is solid green; the others are dashed (cream, gold, grey). A bust is a red ring, a checkout a bigger dot. A line that didn't finish ends with its score.
  - A table, one row per round: "62 → 39", "Bust → 41", "39 out".
  - "You" is the session's seat, as elsewhere. Games reopened from History show the same screen.
- **Checked in the browser** (mobile size): a 301 match against the Beginner computer over two legs. The picker switched legs, busts showed as red rings on a flat line and in red in the table, the checkout in green, and there were no console errors. The check found the last dart tick running into the "darts" label; the right margin is wider now. Not seen: a game between two profiles, three or four players, a leg with visits entered as totals, a long match with many legs in the picker.
- **Specs.** `tests/roadmap/phase-30-timeline.test.ts` (9): visit by visit with darts and score left; a bust stays flat; a visit total moves by its darts; legs kept apart with the starter switching; an unfinished leg; double in; rounds ahead and lead changes; the checkout round; one player. `apps/web/test/phase-30-ui.test.tsx` (2).

## 46. Phase 31 status (2026-12-22)

**Safe saving and a faster leg engine.** It came out of a project review.

- **Settings change field by field.**
  - Before, every `useSettings()` kept its own copy and saved the whole object, so an old copy undid newer changes. In X01, choosing Board and then "Visit total" put the input back on Pad. A stale save could also drop the measured doubles.
  - `SettingsRepository.update(patch)` merges into what is stored at that moment (one transaction in Dexie). `save` replaces everything and is only for imports.
  - `subscribe(listener)` reports every save and update. `useSettings()` listens, so all screens show the same settings, and its second value takes a patch and resolves to false when saving failed. The Dexie store hands out one settings object per profile, so listeners are shared.
  - Strategy page: unsaved edits survive settings that change meanwhile (`dirty`), and the scatter is only saved when you picked a level there.
  - The refit fingerprint now includes `doubleRatios`, so lost ratios are measured again.
- **Failed saves** (`apps/web/src/app/saveStatus.tsx`). `ProfilesProvider` wraps the active profile's repositories with `tracker.guard`. A failed write still rejects, and `SaveNotice` shows it on every page. The newest unsaved version of each session is kept in memory: "Try again" or the next dart stores it. An older save that fails late is ignored.
- **Broken pages.** `ErrorBoundary` around the page (one per route) keeps the menu usable and links to History.
- **Damaged sessions.**
  - `importBundle` checks the shape of each session (config, events, times) and leaves damaged ones out (`skipped`). The app also passes `accepts: isReadableSession` (`packages/modes/src/readable.ts`), which starts the mode with the config and checks the events without replaying them. Sessions of a mode this version doesn't know are kept.
  - History marks a damaged session that is already stored, so it can be deleted. Until then, pages that go through all sessions may show the error, and your scatter isn't refitted.
- **Leg engine.** A state that can't bust with the darts left never returns to the visit's start, so its value is the same for every higher start. It is now worked out once (`sharedV`) instead of once per start and Newton step. Solving to 501 on a Mac: pro 438 → 109 ms, club 828 → 203 ms, beginner 1971 → 512 ms, with identical values.
- **Straight out fixed.** The engine never solved a score of 1, so in straight out every aim that could leave 1 was ignored. It showed up when the specs compared the engine with a plain calculation.
- **Checked in the browser** (mobile size, IndexedDB): the X01 input choice, a simulated full disk with "Try again", a damaged session marked and deleted in History.
- **Specs.** `tests/roadmap/phase-31-safety.test.ts` and `apps/web/test/phase-31-ui.test.tsx`.

## 47. Phase 32 status (2026-12-22)

**A true Strategy preview, and less work per page.** The remaining performance items of the review.

- **Strategy preview fixed.** It used round scatter of the same size, while the advice uses the fitted shape and aim bias (`throwSpec`). Both now go through `throwModelFor` (`strategyPreview` in `packages/core/src/strategy/preview.ts`). Picking a level previews that level's round scatter, as saving it would. Advice in games is unchanged.
- **Analyses in workers** (`apps/web/src/app/analysis.ts`, tasks in `workers/tasks.ts`). `runAnalysis(task, args)` runs Insights in one worker, and the finish map and Strategy preview in a second one, so they never wait for a cold Insights run. Without `Worker` (tests) it runs in place. If a worker fails, everyone waiting gets the error and the next run starts a new one.
- **Sessions read once** (`packages/storage/src/cache.ts`). `App` wraps its repositories with `cacheSessions`: the first `list` reads the store, later saves and deletes are applied to that list. It is dropped when a profile is removed and when the app comes back to the front (another tab may have written). Rows are shared, so treat them as read-only. `list({ modeId })` in Dexie uses the index.
- **Backup file** only built when a backup is due, or on History, where the button is always there. History prepares it again after imports and deletes.
- **Pages on demand.** The 14 analysis and settings pages are separate files, precached for offline use. Play, training, Explore and History stay in the main file, so a game never waits for a download. If a page's file can't be loaded, the error page asks for a reload (`lazyPage`).
- **Measured** (production build, Mac, 1,000 generated sessions, each page opened once after the app had loaded): finish map 0.8 s with no long task on the main thread; Strategy preview 1.6 s including its 0.35 s pause, longest task 79 ms; Home and History under 50 ms. No page read the session list again. Not measured: starting the app with that history, and a phone.
- **Specs.** `tests/roadmap/phase-32-speed.test.ts` and `apps/web/test/phase-32-ui.test.tsx`.

## 48. Phase 33 status (2026-12-22)

**Tablet landscape layout.** Before, an iPad showed the phone's 760 px column, and Undo was below the screen in a game.

- **When it applies.** One media query at the end of `styles.css`: at least 900 px wide, 600 px high, landscape. A phone on its side is too low, and an iPad in portrait or in a narrow split view too narrow: both keep the phone layout. Computers get the wide layout.
- **Play screens** use `PlayArea` (`components/PlayArea.tsx`): children (what you read), `input` (what you tap) and `after`. On a phone they follow each other as before. In landscape the read side is on the left and the input stays in view on the right. The board is as large as the height allows (`--bar` is the top bar's height; it is taller in the installed app). A new play screen should use `PlayArea` too.
- **Other pages.** `.split` puts its two children side by side: Home, Explore, Strategy (the effect beside the sliders), Stats, History, Finish map (details beside the grid). Insights, Your board, Where to aim and the game setups are arranged by CSS alone. Trends, Compare, Your legs and similar pages stay one readable column.
- **Turning the installed app** is allowed: the manifest's `orientation` is `any` (it was `portrait`).
- **Checked in the browser** (Chromium): all ten play screens at 1024×650 with pad and board fit without scrolling; the main pages at 1180×760; page heights at phone width equal to before on 27 pages; 932×430 and 820×1180 keep the phone layout. Not checked on a real iPad.
- **Specs.** `apps/web/test/phase-33-ui.test.tsx`.

## 49. Phase 34 status (2026-12-23)

**Screen stays on, camera reconnects.** The practical fixes left from the project review.

- **Screen** (`apps/web/src/app/KeepAwake.tsx`). `PlayArea` and the feedback between rounds render `<KeepAwake />`, which holds a screen wake lock. Setups, summaries and all other pages don't.
  - The system drops the lock in the background; it is asked for again when the app is back in front. If the browser refuses (low battery, or no tap yet), the next tap asks again.
  - After 15 minutes without a tap or a camera dart the lock is released, so a forgotten game doesn't drain the battery.
  - It needs https (or localhost). In the installed app it needs iOS/iPadOS 18.4 or newer: before that, WebKit ignored the lock in Home Screen apps (WebKit bug 254545).
- **Camera connection** (`apps/web/src/app/scorer.tsx`). A network scorer that drops, or isn't on yet, is tried again after 1, 2, 4, 8 and then every 15 s, and at once when the app comes back to the front or the network returns. An attempt without an answer ends after 10 s. "Disconnect" stops it. An address the browser refuses isn't tried again.
  - The list of dart ids survives a reconnect, so a scorer may send the visit's darts again. Ids must therefore never be reused, even after a restart (`docs/SCORER-PROTOCOL.md`). `npm run scorer-sim` repeated them after a reconnect; fixed.
  - After a gap, the Camera input asks you to check the visit until the darts are pulled out.
  - Known limit: no heartbeat, so a scorer that loses power may look connected until the browser notices.
- **Dependencies.** `react` and `react-dom` are declared in `apps/web`. They were only installed because the test library needs them.
- **Checked in the browser:** a dropped connection and a scorer restart in an X01 game, with darts recorded after both; the lock taken on starting a game and given back on leaving, in Chromium. Not checked on a real iPad or phone.
- **Specs.** `tests/roadmap/phase-34-reliable.test.ts` and `apps/web/test/phase-34-ui.test.tsx`.

## 50. Phase 35 status (2026-12-23)

**Finish duel.** `finishDuel` in `packages/modes/src/training/finish-duel.ts` (mode id `finish-duel`), on the Play page under Finishing.

- **Rules.** Both start on the same finish and take turns of three darts; a bust puts back the visit's start. The first to check out wins the round. Throwing first is an advantage, so the start alternates. The first to `target` rounds wins; "End duel" stops early, without a winner.
- **Finishes** come from a range (3-dart finishes only, never the same twice running). They and the computer's darts are fixed by the config's `seed`, the round and the dart, so replays and undo can't change them.
- **Computer.** It aims like the X01 computer (`engineAim` in `x01/bot.ts`: fewest expected visits) and lands with its level's round scatter. "Your level" uses your measured scatter size, without your aim bias or the shape of your scatter, and is stored as "Even".
- **Your plan** is the one of the 121 ladder (`planFor` since phase 38): the best route, or a set-up when there is no finish.
- **Only your darts count.** The computer's darts are events with `bot: true`; `thrownDarts` and the finish map (own source, `duel`) leave them out. A session in which only the computer has thrown is no training day (X01 too). Your highest duel checkout is a personal best.
- **Shared with X01** (`features/games/computer.ts`, `undoCount`): the computer's pace, warming the leg engine, undo across its darts. X01 no longer offers Undo before your first dart when the computer starts.
- **Screen.** The input stays mounted during the computer's turn (disabled), so camera input keeps its visit; the result of a round is a line above the scores. The rows keep their height, so the buttons don't move when the turn changes.
- **Checked in the browser:** a whole duel, reopening one from History, and X01 against the computer with undo; 1024×650 and phone width, no console errors. Not checked: camera input in a duel, a real iPad or phone.
- **Specs.** `tests/roadmap/phase-35-duel.test.ts` and `apps/web/test/phase-35-ui.test.tsx`.

## 51. Phase 36 status (2026-12-23)

**Every game counts, with the right aim.** Before, each analysis chose its own modes: 121 and duels were missing in Insights, and "weakest finishes" and the training plan saw the checkout trainer only.

- **One source: `yourVisits(session)`** (`packages/modes/src/analysis/your-visits.ts`, cached per session). It lists your complete visits at a real board with their start, result, out rule and points. The finish map, Insights' finishing ranges, `boardFinishStats` and `scoringTotals` read it. A new mode with visits adds its case there. Kept out on purpose: computer and opponent darts, simulated darts, quiz answers and finishes in 6 or 9 darts.
- **Your finishes at the board** (`boardFinishStats`): every mode, each visit with the checkout rate your scatter predicts for its out rule and darts (`FinishStat.expected`).
- **Weak means below your scatter** (`finishWeakness`): the share of the predicted checkouts you are missing, pulled toward 0 with one checkout. Raw rates would call 170 your weakest finish after a few X01 legs. Stats, weakest-first drills at the board, the training plan and practice from the finish map all use it. Quiz answers are still judged by how often they are right.
- **X01 scoring** (`scoringTotals`): visits that start above 170, without those in which you were still getting in (double or master in). It is a separate line in Trends, row in Compare and card in Visits. The scoring trainer's average and the weekly goal are unchanged.
- **Your own aim** (`components/AimRow.tsx`: `useOwnAim`, `AimRow`): "Change aim" as in X01, now also in the checkout trainer at the board, 121, the finish duel and the set-up trainer. The dart stores `aim` and `ownAim: true`. A hidden plan isn't named. Any screen that suggests an aim must use this hook: a wrong stored aim can't be repaired later.
- **Older sessions** count at once, since everything is replayed. Their aims stay as stored.
- **Speed.** Solving every finish takes about 0.6 s per out rule on a Mac, so `boardFinishStats` runs in the analysis worker.
- **Checked in the browser:** changing the aim in a duel, with the computer's turn after it, at phone width (the row shares the plan's lines there) and 1024×650; the other three modes' screens; Stats, Trends, Visits, Compare, Insights and the training plan with 24 generated X01 legs. Not checked: a real iPad or phone, camera input with an own aim.
- **Known limit:** the finish map judges trainer rounds with 1 or 2 darts against a full visit of 3.
- **Specs.** `tests/roadmap/phase-36-every-game.test.ts` and `apps/web/test/phase-36-ui.test.tsx`.

## 52. Phase 37 status (2026-12-23)

**Every analysis leads to practice.** Before, most analysis pages were dead ends, and Insights sent a weak double to the checkout trainer's settings.

- **Ready-made practices** (`packages/modes/src/training/practice.ts`): plain data (`Practice` = title, size, `PracticeStart`), so Insights can make them in the worker. `practiseFinishes`, `practiseTargets`, `practiseScoring`, `practiseSetups` and `practiseDuel` return null when nothing exact can be drilled. `nextPractice(session)` says what a finished session shows you should practise; a new mode adds its case there.
- **One start** (`apps/web/src/app/practice.ts`: `startPractice`): adds your strategy, a seed and the saved out rule, unless the practice has its own. The training plan, Stats and the finish map use it too. A practice never changes the remembered drill set-up.
- **In the app** (`components/Practice.tsx`): `PracticeButton` (one tap, a double tap starts one session), `PracticeCard` ("Practise now": the matching training plan items, made from your latest sessions) and `NextPractice` (end of a session).

| Where | What starts |
|---|---|
| Insights | Each suggestion's own practice: a weak double is thrown at itself, costly quiz routes come back as a quiz, pressure is a finish duel. Page links stay where a page is the answer (Strategy, Where to aim) |
| Your doubles | The two weakest, any double in the table, Bob's 27 |
| Explore | The finish at the board, simulated or as a duel; without a finish, setting up from that score |
| Where to aim | Scoring at your best treble, or the finish shown |
| Your board | The target you look at |
| Trends, Compare | Scoring, doubles, finishing (Compare: what got worse first) |
| Visits, Your legs, Session curve | Scoring; scoring and doubles; a warm-up |
| End of a session | What you just missed: finishes (X01: up to 100), slow targets, doubles without a hit, wasted set-ups |

- **New config fields:** `SetupDrillConfig.scores` (only these start scores) and `chosen` on a weighted finish source (named "Chosen finishes" instead of "Weakest first").
- **Out rule.** Stats and the finish map keep double out, because they only count double-out visits.
- **Not in today's plan.** A practice started from a "Practise now" card doesn't tick off the item on Home.
- **Checked in the browser** with 40 generated sessions. Phone width: Insights, Your doubles, Your legs, Explore. 1024×690: every page in the table except Your doubles; the end of an X01 game; starting a duel, a simulated drill and a set-up drill. Not seen there: the end-of-session button after the other modes (specs only), a real iPad or phone.
- **Known limit:** Insights' "Warm up before you count" compares raw hit rates, so it can disagree with the Session curve, which allows for the targets you threw at.
- **Specs.** `tests/roadmap/phase-37-practice.test.ts` and `apps/web/test/phase-37-ui.test.tsx`.

## 53. Phase 38 status (2026-12-23)

**One plan panel in every finishing mode.** Before, X01's "Why?" left the game for Explore, and in the other modes "Why?" and "If I miss?" often did nothing when there was no finish.

- **One plan** (`packages/modes/src/visit-plan.ts`, `planFor`): `checkout` with the route, `leg` with the leg engine's advice (your scatter known and another visit follows) or `setup` with the set-up advice. The plan carries what explains it, so "Why?" can't explain other aims than the ones on screen. It replaces `planVisit`; X01, 121, the duel and both trainers have `advice(state)`, and their old `hint` / `plan` are built on it.
- **The suggested aims didn't change** (a spec compares them with the old rules). They matter beyond the screen: the first aim is stored with each dart, and calibration reads `x01.hint` for old darts.
- **One panel** (`apps/web/src/components/PlanPanel.tsx`): the label ("Checkout" / "Set up"), route, leave, "Why?", "If I miss?" only on a finish, and the aim row. The details open below the box and close with the next dart, so the pad is back in its place and a hidden plan stays hidden. A set-up by the leg engine shows its expected visits; a bust on purpose is named as one.
- **X01:** hints off still shows only the aim row; with hints on, the panel stays in place while the computer throws. The plan is worked out after the dart is shown and never carries over: until it is ready no aim is suggested (`useX01Plan`). The panel keeps its height meanwhile (`steady`); without that the pad on a phone jumped 40 px after every dart.
- **Checkout trainer at the board:** with no finish left in the round, the panel now plans the best leave, and that aim is stored with the dart. Before, those darts had no aim; with the plan hidden they still have none.
- **Left alone on purpose:** the quiz and simulated rounds, where a plan would give the answer away. The set-up trainer keeps the set-up advice even when your scatter is known, because it grades by the leave.
- **Checked in the browser:** at 390 px X01 on 121 and on 501 (the pad starts at 479 and 474 px, against 485 and 524 with the old two-line box), 121 from 200 and the checkout trainer without a finish; at 1024×690 X01 against the computer with a full turn, the duel and the set-up trainer. Not checked: a real iPad or phone.
- **Specs.** `tests/roadmap/phase-38-plan.test.ts` and `apps/web/test/phase-38-ui.test.tsx`.

## 54. Phase 39 status (2026-12-23)

**Quicker restarts.** Before, "Play again" only opened a set-up page with the defaults, and an unfinished game was only in History.

- **The same again** (`packages/modes/src/training/again.ts`, `rematchConfig`; app: `startRematch`, `components/Again.tsx`). Every end screen starts the same settings with one tap: "Rematch" with an opponent, else "Play again", "Train again" in the trainers. "New set-up" next to it opens the set-up page.
  - A stored config holds what was worked out at the start, so that part is made anew: your strategy as it is now (`withoutStrategy` first, because `strategyConfig` leaves out what is switched off), the seed, the weights of "Weakest first", and the duel's computer at your level. A drill of only some finishes (chosen ones, or the plan's weakest) keeps its weights: it has zeros, "Weakest first" never does.
  - In X01 and the duel the next player starts, as between legs and rounds. A random start was drawn when the game began and can't be drawn again. Cricket always started with the first player; since phase 40 it takes turns too.
- **Set-up pages remember** (`apps/web/src/app/lastSetup.tsx`, `settings.lastSetups`, per profile and mode): the choices on the page when you pressed Start, never the session's config. So "Random" and "Your level" stay that, and scoring keeps following your best aim until you pick another. Practice and rematches don't change them. The form shows once they are loaded; values that don't fit are replaced by the default. The checkout trainer keeps `lastDrillConfig`.
- **Resume** (`openSessions`, `components/Unfinished.tsx`): unfinished sessions with a dart of yours, played in the last 7 days, the last one first; one on Home, up to three on Play. "Hide" only stores a time (`unfinishedHiddenAt`): nothing is deleted, and a hidden session comes back once you play it again.
- **One place** for a session's name and page: `apps/web/src/app/describe.ts` (`describeSession`, `sessionPath`, `modePath`).
- **Checked in the browser:** at 390 px Home, Play, the end of a checkout drill and of a duel, a duel rematch (the computer started) and X01's remembered set-up; at 1024×690 Home and Play. Not checked: a real iPad or phone.
- **Specs.** `tests/roadmap/phase-39-again.test.ts` and `apps/web/test/phase-39-ui.test.tsx`.

## 55. Phase 40 status (2026-12-23)

**Cricket catches up with the other games**, plus two leftovers: the out rule on the 121 and duel pages, and the warm-up advice in Insights.

- **What to aim at** (`packages/modes/src/training/cricket-aim.ts`, `cricketAim`). Each aim (treble and single of 20–15, bull) is worth what it does on average over your scatter: marks that close, points while you lead by less than 40, and most of all a dart that wins the game. Points beyond that lead count nothing, or it would score for ever and never close.
  - The weights (`CRICKET_WEIGHTS`) come from strategies playing each other at pro, club and beginner scatter: 500 to 1,000 games per variant, 2,000 for the winning dart and the final comparison. Against "the highest open number first" it wins about 60%. Extra worth for shutting a number the opponent scores on lost games, so there is none. It is a rule of thumb for the next dart, not a solved game like the leg engine.
  - The hint can be switched off on the set-up page. Games from before have no `hints` and stay without one.
- **Your aim** is stored through `useOwnAim`, as everywhere. Without hints no aim is stored, and none is filled in on replay: in Cricket the number is your choice. A dart on another Cricket number that hardly ever gets there from the suggestion (S20 while it said T18, and you didn't say so) keeps no aim for the analysis; the stored event isn't changed (`meantFor` in `calibration.ts`). Misses on the numbers in between count. Simulated players who always follow the hint are measured right at 7, 17 and 28 mm; a beginner still set to club level comes out at 26.5 instead of 28 until the first measurement.
- **The computer** uses the same function with its own scatter. Its darts depend on the seed, the seat and how many it has thrown, so undo can't re-roll them; undo goes back to your last dart. The visit before the current one stays on screen (`lastVisit`).
- **Who plays** is one piece for X01 and Cricket: `features/games/LineUp.tsx` (`useLineUp`): names, linked profiles, computer, who throws first. The end of a game moved to `Done.tsx`, Cricket's pages to `Cricket.tsx`.
- **Every seat counts:** summaries hold marks per round for each player (`perRound`); the end screen and History use the viewing profile's seat. Marks per round are now 3 × marks / darts, so a visit won with its first dart isn't counted as a full one.
- **Bests:** alone the fewest darts, against others marks per round. The two are never compared.
- **Rematch:** new darts for the computer, the next player starts, your scatter as it is now (`scatterConfig`). This replaces "Cricket always starts with the first player" (§54).
- **Out rule:** the 121 and duel pages play the rule of the last checkout drill you started (`settings.outRule`, stored on Start) and say which one it is (`components/OutRuleNote.tsx`). The duel's range check uses it too.
- **Warm-up:** Insights takes its verdict and its words from the Session curve (`sessionCurve`, `warmupText`). Before, it compared raw hit rates after two sessions and could disagree. The spec in `phase-7-profiles.test.ts` expected that and was changed.
- **On a phone** the marks table has lower rows, so the pad's 15–20 are on screen without scrolling, and the hint keeps one line, so the pad doesn't move between darts.
- **Checked in the browser:** at 390×844 a whole game against the computer (hint, own aim, undo, Resume, end, rematch) and the duel page; at 1024×690 the game page. The linked game, bests, the 121 page and Insights are covered by tests only. Not checked: a real phone or iPad.
- **Specs.** `tests/roadmap/phase-40-cricket.test.ts` and `apps/web/test/phase-40-ui.test.tsx`.

## 56. Phase 41 status (2026-12-23)

**Achievements**, asked for by the user: a block with four counters on top of Stats, and a page (`#/achievements`) with every single one.

- **What counts** (`packages/modes/src/analysis/achievements.ts`, `achievements`):
  - **Combinations:** whole visits of T20, T19, T18, T17, T16 and the inner bull, in any order: 56 of them.
  - **High finishes:** checkouts from 100, by the score at the start of the visit. The list holds the 64 finishes double out allows, plus any made under another out rule.
  - **9–18 darters:** legs of 501 with double out that you won.
  - **Double/double finishes:** checkouts whose last two darts are both doubles, listed by pair. The bull is a double.
- **Its own list of visits,** wider than `yourVisits`: Cricket, set-up drills at the board and finishes over 6 or 9 darts count too, because nothing is compared with a prediction. Never simulated darts, the computer's or an opponent's. "Only X01" leaves everything else out.
- **Visits entered as a total** have no single darts. A total that only one set of three darts makes (180, 177, 170 …) still counts as its combination; the page says how many visits stay unknown.
- Nothing is stored: the counters are worked out from the sessions (cached per session), so they cover all games from before too, and deleting a session takes its counts away.
- **Checked in the browser** with sample games: the Stats block and the page at 390×844, the page at 1024×690. Not checked: a real phone or iPad.
- **Specs.** `tests/roadmap/phase-41-achievements.test.ts` and `apps/web/test/phase-41-ui.test.tsx`.

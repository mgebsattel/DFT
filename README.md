# DFT – Darts Finish Trainer

An offline darts training app (PWA) that runs in the browser and installs on a phone's home screen.
It started as a checkout trainer and now covers finishing, set-ups, scoring, doubles, X01 and training games.
It explains **why** a route is best, adapts the advice to how you actually throw, and keeps your stats, goals and
bests on the device.

**Live:** https://mgebsattel.github.io/DFT/ · Design and status per phase: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) ·
Current state for developers: [docs/SESSION-HANDOFF.md](docs/SESSION-HANDOFF.md)

## What it does

**Finishing**
- **Checkout trainer:** random finishes in a range, your weakest finishes, or one you choose.
  - Quiz mode: name the route.
  - At the board: enter each dart and get a new plan after every miss.
  - Simulated: you choose each aim, your own scatter decides where the dart lands, and every aim is rated against the best one. The session is scored by your aims, not by whether the dice checked out. Practises re-routing after a miss, with optional zoom-to-tap; these darts don't count in your stats.
  - Finishes in 3, 6 or 9 darts; partial credit for close answers.
- **Explore:** the best route for any score, why it beats the alternatives, and a decision tree for "if I miss?".
- **Set-up trainer:** what to score from 171–300 so you leave a good finish.
- **121 ladder:** finish the target and it goes up by one; a miss drops you back.
- **Finish duel:** race the computer to check out the same finish, round by round, against your own level or Pro to Beginner.

**Scoring and doubles**
- **Scoring trainer:** visits at a treble with a one-tap aim switch, average, 100+/140+/180s.
  It also shows where to aim for your scatter (e.g. T19 beats T20 from about 17 mm).
- **Doubles report:** your hit rate on every double from every mode, compared with what your scatter predicts, and where the misses go.
- **Training games:** Around the Clock (normal, jump by ring, jump by value, bulls to finish), Bob's 27, Cricket (with a suggested aim and a computer opponent).

**Games**
- **X01:** 301/501/…, legs and sets, in/out rules, against other profiles or the computer, with optional hints.

**Advice tuned to you**
- **Two strategy engines:**
  - *Standard*: like a checkout chart, with criteria weights you can change. It agrees with a reference chart on 93.8% of finishes.
  - *My skill*: the route with the highest chance to finish for a player who scatters like you.
- **Calibrated from your darts:** with board input, your scatter and aim bias are fitted automatically. On a phone you press, drag a marker to where the dart landed (the area lights up and is named) and let go.
- **Your doubles in routes:** routes lean toward the doubles you hit better than your scatter predicts. You can switch this off on the Strategy page (⚙).
- **Favourite doubles** and your own criteria weights.

**Progress**
- **Today's training** on the home page: warm-up, scoring, your weakest doubles and finishes, and the 121 ladder.
- **Goals and streaks:** weekly goals (training days, scoring average, doubles rate) and a streak of training days.
- **Personal bests** on Stats, with "New best" on game summaries.
- **Finish map:** every finish 2–170, coloured by how often you check it out compared with your scatter (or how well you know the route). Tap a finish or a row to practise it.
- **Trends:** week-by-week charts of training days, scoring average, doubles, checkout rate (against your scatter) and your 121 high, with your goals drawn in.
- **Your board:** for each target, where your darts land: your average miss and your spread as an ellipse with its real shape, plus a sentence like "T20: you land 6 mm low, 4 mm left". All targets at once or one zoomed in, by period and mode.
- **Heatmap of your darts:** on Your board, a density cloud of where your darts really land, your hot spot and the beds they end up in.
- **Your legs (X01):** whether you start legs strongly or need time to settle (first 9 against your later scoring darts), and how many darts you need at the double per leg, week by week.
- **Where to aim:** the board coloured by what each spot is worth with your scatter, for points or for any finish, with your best spot marked.
- **Session curve:** how your darts hold up through a practice, against what your scatter predicts: whether you need a warm-up, when you tire, and a session length that suits you.
- **Camera input (preparation):** Camera as a third way to enter darts, next to Pad and Board, for a future automatic scorer with cameras by the board. Connect it on the Camera page (`#/camera`). A lost connection comes back by itself. Until the hardware exists, a simulated scorer throws with your scatter. The message format for the scorer is in [docs/SCORER-PROTOCOL.md](docs/SCORER-PROTOCOL.md); `npm run scorer-sim` runs a stand-in on your network.
- **Leg timeline (X01):** after a game, each player's score left visit by visit, leg by leg: who threw first, who led and for how many rounds, and how the leg was won.
- **Visits and darts:** how your scoring visits spread (under 26 to 180), points per dart, and whether your third dart fades, measured against what your scatter predicts for the targets.
- **Compare two periods:** last 30 days against the 30 before (or any dates) for scoring, doubles, checkouts and scatter, with whether each change is more than chance. Doubles and checkouts are judged against what your scatter predicts for what you played, so an easier mix doesn't count as progress.
- **Your finishes:** success per finish and your weakest finishes, with darts thrown at the board and quiz answers kept apart (a toggle on Stats), so knowing a route never counts as checking it out.
- **Stats and Insights:** hit rates against your scatter, what your choices cost, scoring vs finishing, pressure, weekly trend.
- **Where your darts land:** heat map, distance to the aim, drift and grouping.
- **Profiles:** several players on one device, each with their own sessions and settings.

## Install on your phone

1. Open https://mgebsattel.github.io/DFT/ on the phone.
2. Install it:
   - iPhone and iPad (Safari): Share → **Add to Home Screen**. On an iPad in landscape the app uses two columns. The screen stays on while you play (in the installed app from iOS/iPadOS 18.4).
   - Android (Chrome): menu → **Install app**.

It then starts full screen and works without internet. New versions load by themselves the next time the app
starts online. The version stamp is at the bottom of the Strategy page.

**Your data stays on the device.** Phone and computer don't share sessions or settings.
- **Back up** from the reminder on the home or Play page. On iPhone, use Save to Files / iCloud Drive.
- **Move data** with History → Export / Import.
- **Spreadsheets:** History → "Darts (CSV)" (every thrown dart with aim, hit, points, prediction and landing spot) and "Sessions (CSV)" (one row per session).
- **On iPhone, use the home-screen app** rather than the Safari tab: Safari may clear data of websites that
  aren't opened for a few weeks. Deleting the home-screen app deletes its data too.

## Run it locally

```bash
npm install
```
```bash
npm run dev
```

The dev server runs at http://localhost:5173. To test on a phone on the same Wi-Fi, run `npm run dev -- --host` and
open the "Network" address it prints. That can't be installed as an app, because phones require HTTPS for that.

```bash
npm run build
```

The build puts static files in `apps/web/dist`. It uses relative paths, so any static HTTPS host works, at the root
or in a sub-folder. To try the build as GitHub Pages serves it (http://localhost:4173/dft/):

```bash
npm run preview -w @dft/web -- --base /dft/
```

**Deployment:** every push to `main` runs typecheck, tests and build in GitHub Actions (`.github/workflows/deploy.yml`)
and publishes `apps/web/dist` to GitHub Pages, about two minutes later.

App icons are rendered from the logo by `npx tsx scripts/make-icons.ts` (into `apps/web/public`).

## Command-line tool

```bash
npm run dft -- explain 81                                  # route, reasons, comparison table, miss tree
npm run dft -- explain 62 --darts 2 --fav 16               # 2 darts left, D16 as favourite double
npm run dft -- drill --min 41 --max 100                    # quiz: type the route you'd take
npm run dft -- drill --min 61 --max 120 --mode board --hints   # enter what you throw, re-plans each dart
npm run dft -- table --from 2 --to 170                     # recommended route for every score
npm run dft -- bogeys                                      # max checkouts and scores without a finish
```

Dart input: `T20 D16 S5 5 25 Bull Miss`. Type `q` to quit a drill.

## Development

```bash
npm test
```
```bash
npm run typecheck
```
```bash
npm run progress
```

- `npm test` runs every test: the regression suite, the roadmap specs and the route-quality ratchet.
- `npm run progress` reports each roadmap phase (0–35) and the route quality against the reference chart.

| Folder | Contents |
|---|---|
| `packages/core` | Pure darts logic, no UI or I/O: board, X01 rules, route search, evaluators, explainer, set-up advice, probability engine (throw models, checkout and leg solvers) |
| `packages/modes` | Game and training modes as pure reducers over dart events, plus analysis: calibration, insights, doubles report, training plan, goals and bests |
| `packages/storage` | Sessions, settings and profiles (in-memory and IndexedDB), export/import |
| `apps/web` | The PWA (React) |
| `apps/cli` | Command-line tool on top of `@dft/core` |
| `tests/roadmap`, `apps/web/test` | Acceptance specs per roadmap phase (logic and UI) |
| `scripts/progress.ts` | The progress report |

New features follow the phase workflow in [docs/SESSION-HANDOFF.md](docs/SESSION-HANDOFF.md): specs first, then
code, then a status section in ARCHITECTURE.

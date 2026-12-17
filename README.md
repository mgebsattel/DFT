# DFT – Darts Finish Trainer

Train darts checkouts: random finishes in a range or a finish of your choice, the recommended route,
**why** it beats the alternatives, and re-planning after every dart. Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Setup

```bash
npm install
```

## App

```bash
npm run dev        # http://localhost:5173
npm run build      # the finished app (static files) in apps/web/dist
npm run preview -w @dft/web -- --base /dft/   # try the build as a host would serve it: http://localhost:4173/dft/
```

## On your phone

**Quick test on your home Wi-Fi** (Mac and phone on the same network): run `npm run dev -- --host` and open
the "Network" address it prints on the phone. Works fully, but only while the Mac runs it, and it can't be
installed as an app (phones only allow that over HTTPS).

**As an app, offline and on the home screen:** publish `apps/web/dist` on any static host with HTTPS. The build
uses relative paths, so it works at a domain root or in a sub-folder.

1. `npm run build`
2. Publish `apps/web/dist`, for example:
   - **Netlify Drop**: drag the `dist` folder onto https://app.netlify.com/drop (free account; you get an
     address like `https://name.netlify.app`).
   - **Cloudflare Pages**: Workers & Pages → Create → Pages → upload the `dist` folder.
   - **GitHub Pages** (set up in this project): `.github/workflows/deploy.yml` checks, builds and publishes
     the app on every push to `main`. Once, in the repository: Settings → Pages → Source: **GitHub Actions**.
     The app then runs at `https://<user>.github.io/<repo>/`; each push is online about two minutes later
     (progress in the repository's Actions tab).
3. Open the address on the phone once, then install it:
   - iPhone (Safari): Share → **Add to Home Screen**.
   - Android (Chrome): menu → **Install app**.

After that it starts full-screen like an app and works without internet. To update: build and upload again.
The app picks up the new version the next time it starts online.

**Your data stays on the device.** Phone and computer don't share sessions or settings. Move them with
History → Export / Import. On iPhone, use the home-screen app rather than the Safari tab: Safari may clear data of
websites not opened for a few weeks. An occasional export is a good backup.

App icons are rendered from the logo by `npx tsx scripts/make-icons.ts` (into `apps/web/public`).

## Command-line trainer (phase 0)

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
npm test          # all tests: regression suite, roadmap specs, route-quality ratchet
npm run progress  # progress report per roadmap phase + route quality vs reference chart
npm run typecheck
```

- `packages/core` – pure darts logic, no UI or I/O: board, X01 rules, solver, evaluators, ranker, explainer
- `packages/modes` – game/training modes as pure reducers over dart events (checkout drill)
- `packages/storage` – repositories for sessions and settings (in-memory, IndexedDB)
- `apps/web` – the PWA
- `apps/cli` – command-line harness on top of `@dft/core`
- `tests/roadmap` – acceptance specs per roadmap phase (`it.todo` = planned)

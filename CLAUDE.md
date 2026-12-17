# DFT – Darts Finish Trainer

Start by reading `docs/SESSION-HANDOFF.md` (current state, conventions, open items). `docs/ARCHITECTURE.md` has the design and one status section per phase.

- Check with `npm test`, `npm run typecheck`, `npm run build` and `npm run progress`.
- New phases: specs first (`tests/roadmap/phase-N-*.test.ts`, `apps/web/test/phase-N-ui.test.tsx`), add the phase to `PHASES` in `scripts/progress.ts`, then a status section in ARCHITECTURE.
- Git repository (branch `main`, GitHub user `mgebsattel`). Commit or push only when asked. A push to `main` deploys the web app to GitHub Pages (`.github/workflows/deploy.yml`), so keep `main` passing.

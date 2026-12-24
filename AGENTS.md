# AGENTS.md

Guidance for AI agents working in this repository.

## What this project is

**Siege by Trebuchet** — a browser-based 3D physics puzzle game. Players operate trebuchets to destroy modular, destructible castles across 10 progressively harder levels. Three.js rendering + Rapier physics, TypeScript + Vite, JSON-driven levels, local progression via `localStorage`. Desktop + mobile from day one. MVP scope only — no backend, accounts, multiplayer, procedural generation or monetisation.

The master plan is [`ROADMAP.md`](ROADMAP.md); the frozen source specification is [`siege_by_trebuchet_technical_specification.md`](siege_by_trebuchet_technical_specification.md) (§-references in the roadmap point into it). Stage-by-stage plans live in `docs/plans/`; the post-MVP expansion (levels 11–20 + four new ammo types) is planned in [`docs/plans/phase-8-expansion.md`](docs/plans/phase-8-expansion.md).

## Commands

```bash
npm run dev          # Vite dev server
npm run build        # tsc --noEmit && vite build
npm run lint         # eslint .
npm run format:check # prettier --check .   (npm run format to fix)
npm test             # vitest run (unit tests)
npm run test:e2e     # playwright test (browser tests)
```

Useful one-off scripts (`node scripts/<name>.mjs`):

- `balance.mjs <level_id>` — simulate careful/casual players against a level.
- `make-thumbnails.mjs` — regenerate level select thumbnails.
- `make-levels.mjs` — level authoring helper.

## Architecture (locked decisions — do not revisit without owner approval)

- **D1 UI:** plain TypeScript + HTML/CSS. No React.
- **D2 Sync:** fixed 60 Hz Rapier step; Three.js renders interpolated state every rAF (accumulator pattern).
- **D3 Layering:** strict separation — `src/physics/` (Rapier only), `src/render/` (Three.js only), `src/game/` orchestrates and owns outcomes. Render never decides gameplay; gameplay never reads the scene graph for state.
- **D4 Trebuchet:** real rigid-body simulation (revolute joint + motor torque, counterweight mass, sling constraint), not cosmetic animation.
- **D5 Trajectory preview:** ballistic approximation, recomputed on parameter change, labelled approximate.
- **D6 Castle:** no joints between blocks by default (gravity/friction stacking); Rapier fixed joints with `breakForce` only where a level explicitly uses `connections`.
- **D7 Damage:** `impactEnergy × materialMult × projectileMult`, ½mv² with velocity clamp, applied above an impulse threshold.
- **D8 Destruction:** HP 0 → remove body, pooled debris (2–4 pieces + puff), radial impulse to neighbours, debris lifetime + hard cap (default 120).
- **D9 Persistence:** `localStorage` behind a `SaveStore` interface.
- **D10 Assets:** Blender → GLB into `public/assets/`; `assetCatalog.json` maps model id → path + collider hints. Grey-box first: gameplay never waits on final art.

## Conventions

- **Branches:** `stage-N/<topic>` per stage; merge to `main` at each gate. Stages are built sequentially on the previous branch.
- **Commits:** small, imperative, prefixed with the stage task (e.g. `stage-6: ...`).
- **Docs:** tuning numbers go in `docs/balance.md`, not code comments. Asset requirements in `docs/asset-spec.md`. Anything cut from MVP goes to `docs/backlog.md`.
- **Testing:** Vitest unit tests (from Stage 3 on), Playwright E2E (from Stage 4 on). Every stage ends at a gate demonstrable in a real browser.
- **Spec changes:** the spec is frozen per stage; re-sync plans if §-numbered content changes. Agreed deviations from the spec are recorded in ROADMAP.md §"Current Status".

## Current state (2026-12-23)

**The MVP is released.** Stages 0-7 are complete and merged into `main`; deployed at https://psylsph.github.io/castle-attack/ and tagged `v0.1.0-mvp`. All stage branches are merged. Remaining open items are owner device checks only (listed in ROADMAP.md "Current Status"): iPhone FPS on level 10, browser-matrix rows (Firefox/WebKit/Edge/Safari/Android), human playthrough of levels 1-10, and touch checks on both phones. Backlog candidates (code-split bundle, spec section-23 expansions) are in `docs/backlog.md`. The Stage 8 expansion (levels 11–20, four new ammo types; plan in `docs/plans/phase-8-expansion.md`) is built on `stage-8/expansion` but not merged: it awaits the owner's playthrough. Merging to `main` deploys.

# Siege by Trebuchet — Roadmap

**Master plan for the MVP.** Detailed stage-by-stage implementation plans live in [`docs/plans/`](docs/plans/). This file is the hub: scope, locked decisions, phase index, sequencing, risks, and the definition of done.

**Source specification:** [`siege_by_trebuchet_technical_specification.md`](siege_by_trebuchet_technical_specification.md) (v2.0). Section references (§) below point into it.

**Scope:** MVP only (spec §22). Backend, accounts, leaderboards, multiplayer, procedural generation and monetisation are out of scope; they only influence architecture where noted.

---

## Current Status (2026-12-23)

**The MVP is released.** Stages 0–7 are done apart from owner device checks. Deployed at <https://psylsph.github.io/castle-attack/>, tagged `v0.1.0-mvp`. Latest work: branch `stage-7/testing-release`, merged into `main`.

| Stage                   | State                                          | Still open                                                                     |
| ----------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------ |
| 0–4                     | Complete                                       | —                                                                              |
| 5 — Polish              | Complete, bar one check                        | Every screen usable by touch on a real phone. Sound was approved by the owner. |
| 6 — Levels              | Built, balanced with simulated players, merged | Human playthrough of 1–10 (T6.15) and the iPhone FPS check below               |
| 7 — Testing and release | Released: deployed and tagged                  | Owner device checks: iPhone FPS, the browser-matrix rows, human playthrough    |

**Branches:** every stage branch is merged into `main` (fast-forward, 2026-12-23). `main` and `stage-7/testing-release` are pushed to `origin`; the tag `v0.1.0-mvp` points at the release commit.

**Last checks:** 150 unit + physics tests and 13 browser tests pass on `stage-7/testing-release` (2026-12-23); the deployed build smoke-tested clean (1.49 s first load, level_010 playable, no errors).

**Stage 7 progress:**

- [x] T7.1 unit coverage gaps closed (SaveStore failure branches, preview renderer, weakening/proximity queries, session queries, degenerate health states).
- [x] T7.2 physics stability suite: `tests/physics/stability.test.ts` — 1000-step tower, no tunnelling at 80 m/s, debris cap under a 150-block storm, chain-shot joint at 60 m/s.
- [x] T7.3 E2E: phone-viewport touch smoke added (390×844); win/loss/save/restart paths already covered.
- [x] T7.4 measured: first load 422 ms / 3.37 MB cold cache; level_010 worst frame 12.3 ms, 102 draw calls (`scripts/measure-perf.mjs`, production build). Mobile needs a real phone — owner.
- [x] T7.5 nothing misses a target on desktop; code-splitting goes to the backlog.
- [x] T7.6 memory gate: `tests/e2e/memory.spec.ts` — geometry count plateaus after the first pass over all ten levels (shared asset cache, by design); heap within 10%.
- [x] T7.7 partial: Chrome desktop 13/13. Firefox/WebKit are not supported by Playwright 1.66 on this distro (ubuntu20.04), Edge is absent — those rows plus Safari and Android are owner tasks; `SIEGE_BROWSER` selects the engine.
- [x] T7.9 build clean; only `BASE_URL` and the deliberate `?debug` overlay gate touch `import.meta.env`.
- [x] `docs/release-notes.md` drafted; `docs/backlog.md` created.
- [x] T7.10 deployed: GitHub Pages via `.github/workflows/deploy.yml` on every push to `main`; relative asset base (the first deploy 404'd on models — fixed by resolving `ResourceManager` URLs against `import.meta.env.BASE_URL`).
- [x] T7.11 smoke-tested: deployed URL loads, opens level_010 and fires five shots without errors (desktop). Both phones — owner.
- [x] T7.12 `docs/release-notes.md` finalised; tag `v0.1.0-mvp`.
- [x] T7.13 DoD swept: 8 of 10 §6 items ticked; the performance mobile clause and the browser matrix await owner devices.

**To finish Stage 6:**

- [x] Level 9 measured again (`node scripts/balance.mjs --runs 14 level_004 level_009`): careful 100%, casual 86%. Level 4 is unchanged; level 9 keeps its win rate after the reinforced row was removed, with the median shots to win down from 6 to 4. No retune needed.
- [x] Level 9 thumbnail retaken (`scripts/make-thumbnails.mjs`; all ten regenerated).
- [x] Browser tests rerun: 11 pass.
- [x] `docs/balance.md`: castle hills note and the level 4 and 9 figures added (`b7a4d55`).
- [ ] Owner: lowest FPS on level 10 on the iPhone. An earlier check showed 60, before the river and extra trees.
- [ ] Owner: play levels 1–10 in order and note any that are too hard, too easy or dull.

**Post-MVP — Stage 8 expansion** ([plan](docs/plans/phase-8-expansion.md)): built on `stage-8/expansion` (2026-12-24), not merged or released. Levels 11–20 and four new ammo types; figures and changes from the plan are in `docs/balance.md`. Still open: owner playthrough of 11–20, then merge (which deploys) and tag `v0.2.0-expansion`.

**Changes from the spec, agreed with the owner:**

- The desert setting is replaced by a green river valley. Every setting has higher hills and a river between the trebuchet and the castle; levels 4 and 9 stand on hills.
- Special ammo unlocks at levels 3, 5, 7, 9 and 10, because the spec's levels 15 and 20 do not exist in the MVP.
- Heavier counterweights hit harder, in exchange for range.

The checklist in section 6 stays unticked until Stage 7 verifies it.

---

## 1. Project Summary

Browser-based 3D physics puzzle game: players operate trebuchets to destroy modular, destructible castles across 10 progressively harder levels. Three.js rendering, Rapier.js physics, Blender-produced GLB assets, TypeScript + Vite, JSON-driven levels, local progression. Desktop + mobile from day one.

---

## 2. Locked Architecture Decisions

Resolved before any code is written so stages don't stall. Full rationale in each stage plan.

| #   | Decision            | Choice                                                                                                                                                                                                                         |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | UI framework        | Plain TypeScript + HTML/CSS. No React for MVP (spec §4.1 marks it optional)                                                                                                                                                    |
| D2  | Physics/render sync | Fixed 60 Hz Rapier step; Three.js renders interpolated state every rAF (accumulator pattern)                                                                                                                                   |
| D3  | Layering            | Strict separation: `physics/` (Rapier only), `render/` (Three.js only), `game/` orchestrates and owns outcomes. Render never decides gameplay; gameplay never reads the scene graph for state                                  |
| D4  | Trebuchet           | Real rigid-body simulation: arm on a revolute joint driven by motor torque, counterweight mass, sling constraint released at the configured angle. Not cosmetic animation (spec §10.2)                                         |
| D5  | Trajectory preview  | Ballistic approximation integrator (ignores sling/collisions), recomputed on parameter change, labelled as approximate (spec §10.3)                                                                                            |
| D6  | Castle structure    | Default: **no joints** between blocks — independent dynamic bodies stacked by gravity/friction. Optional `connections` add Rapier fixed joints with `breakForce` only where level design demands (spec §8.2 stability warning) |
| D7  | Damage              | `damage = impactEnergy × materialMult × projectileMult`, impact energy = ½mv² with velocity clamp; applied on collision events above an impulse threshold (spec §9.4)                                                          |
| D8  | Destruction         | HP 0 → remove body, spawn 2–4 pooled debris pieces + particle puff, radial impulse to neighbours, debris lifetime + hard cap (default 120) (spec §9.5–9.6)                                                                     |
| D9  | Persistence         | `localStorage` behind a `SaveStore` interface; backend swaps the implementation later (spec §4.3, §20)                                                                                                                         |
| D10 | Assets              | Blender → GLB into `public/assets/`; `assetCatalog.json` maps model id → GLB path + collider hints (spec §7)                                                                                                                   |

---

## 3. Stage Index

Each stage has its own detailed plan file. Do not start a stage before its **prerequisites** are met; every stage ends at a **gate** that must be demonstrable in a browser.

| Stage | Plan file                                                           | Focus                                                          | Gate                                                | Est.        |
| ----- | ------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------- | ----------- |
| 0     | [phase-0-scaffolding.md](docs/plans/phase-0-scaffolding.md)         | Vite/TS project, tooling, deps                                 | Dev server + build pass                             | 0.5 d       |
| 1     | [phase-1-foundation.md](docs/plans/phase-1-foundation.md)           | Game loop, physics world, scene, camera, input                 | Falling box + pan/zoom on desktop & phone           | 2 d         |
| 2     | [phase-2-trebuchet.md](docs/plans/phase-2-trebuchet.md)             | Physics trebuchet, firing, trajectory preview, camera tracking | Physics-driven launch; preview ≈ actual shot        | 3 d         |
| 3     | [phase-3-castle.md](docs/plans/phase-3-castle.md)                   | Modular castle, damage, destruction, debris                    | 150-block tower collapses at ≥50 FPS                | 3 d         |
| 4     | [phase-4-gameplay.md](docs/plans/phase-4-gameplay.md)               | Levels, ammo, scoring, stars, progression, full loop           | One level playable end-to-end with persistence      | 3 d         |
| 5     | [phase-5-polish.md](docs/plans/phase-5-polish.md)                   | Final assets, environments, effects, audio, UI                 | Spec visual direction recognisable; all UI on phone | 4 d         |
| 6     | [phase-6-levels.md](docs/plans/phase-6-levels.md)                   | Author + balance levels 001–010                                | 10 levels, progressive, all solvable                | 4 d         |
| 7     | [phase-7-testing-release.md](docs/plans/phase-7-testing-release.md) | Tests, perf, browser matrix, deploy                            | MVP shipped, spec §22 green                         | 3 d         |
| —     | [asset-pipeline.md](docs/plans/asset-pipeline.md)                   | Blender track (parallel, starts Stage 2)                       | Final GLBs in engine, visually QA'd                 | ~4 d spread |

**Total estimate: ~20 working days** for one developer; the asset track parallelises with Stages 2–5.

---

## 4. Sequencing

```text
Stage 0 ──► Stage 1 ──► Stage 2 ──► Stage 3 ──► Stage 4 ──► Stage 5 ──► Stage 6 ──► Stage 7
               │            │            │
               │            └──── asset pipeline (parallel track) ────┘
               └── performance instrumentation added here, enforced at every later gate
```

Rules:

1. **Grey-box first.** No gameplay stage waits on final art. Primitive placeholders stand in until GLBs land (see asset-pipeline.md).
2. **Gates are hard.** A stage is not done until its gate is demonstrated in a real browser (desktop + phone where applicable).
3. **Spec is frozen per stage.** The spec has uncommitted edits; re-sync the plan if §-numbered content changes.

---

## 5. Risk Register

| Risk                                                | Likelihood | Impact | Mitigation                                                                                                                              |
| --------------------------------------------------- | ---------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Rapier joint instability with many connected blocks | Med        | High   | D6 (no default joints); gravity stacking; joints only where designed with break forces; stress test at Stage 3 gate                     |
| Trebuchet release timing hard to tune               | Med        | High   | Stage 2 isolates it; documented fallback: hybrid mode (simulate arm, derive release velocity analytically) if pure physics proves flaky |
| Mobile perf collapse during large collapses         | Med        | Med    | Debris cap, sleeping bodies, simplified colliders, LOD; perf instrumentation from Stage 1, enforced at every gate                       |
| Asset production slips                              | High       | Med    | Grey-box-first policy; asset track never blocks gameplay stages                                                                         |
| Levels unsolvable or trivial                        | Med        | Med    | Stage 6 solvability pass with recorded par scores; tuning via `materials.json` only                                                     |
| Scope creep toward spec §23 expansions              | High       | Med    | Spec §22 checklist is the contract; extras go to `docs/backlog.md`                                                                      |
| Spec changes mid-build                              | Low        | Low    | Plans cite spec §-numbers; re-sync on spec freeze                                                                                       |

---

## 6. Definition of Done (MVP — spec §22)

Verified against the deployed build (<https://psylsph.github.io/castle-attack/>) on 2026-12-23, except where noted.

- [x] Three.js rendering + Rapier physics in separate layers, fixed timestep, interpolated rendering.
- [x] One functional physics-driven trebuchet with power / angle / counterweight / sling controls.
- [x] Ammunition set implemented per spec §11 (stone + specials with unlock gating).
- [x] Modular destructible castle: damage states, natural collapse, pooled debris.
- [x] Camera pan/zoom + projectile tracking; desktop and mobile controls.
- [x] 10 JSON-defined levels, progressive difficulty, each solvable within its ammo budget.
- [x] Scoring, 1–3 stars, local progression with unlocks, ammo-point economy.
- [x] Result screen with retry / next / menu flow.
- [ ] Performance: 60 FPS desktop ✓ (worst frame 12.3 ms local, min 263 FPS deployed), initial load < 3 s ✓ (1.49 s deployed) — the 30+ FPS mid-range mobile clause needs the owner's iPhone check.
- [ ] Browser matrix: Chrome desktop ✓ (13/13 e2e); Firefox, Edge, Safari and Android rows need machines this dev box cannot run (Playwright 1.66 has no Firefox/WebKit builds for ubuntu20.04) — owner.

---

## 7. Working Conventions

- **Branches:** `stage-N/<topic>` per stage; merge to `main` at each gate.
- **Commits:** small, imperative, referencing the stage task id (e.g. `stage-1: add fixed-step game loop`).
- **Docs:** tuning numbers live in `docs/balance.md`, not code comments; asset requirements in `docs/asset-spec.md` (created in Stage 2).
- **Testing:** Vitest unit tests from Stage 3 onward; Playwright E2E from Stage 4 onward; full matrix in Stage 7.
- **Backlog:** anything cut from MVP goes to `docs/backlog.md` with a one-line rationale.

# Siege by Trebuchet — Roadmap

**Master plan for the MVP.** Detailed stage-by-stage implementation plans live in [`docs/plans/`](docs/plans/). This file is the hub: scope, locked decisions, phase index, sequencing, risks, and the definition of done.

**Source specification:** [`siege_by_trebuchet_technical_specification.md`](siege_by_trebuchet_technical_specification.md) (v2.0). Section references (§) below point into it.

**Scope:** MVP only (spec §22). Backend, accounts, leaderboards, multiplayer, procedural generation and monetisation are out of scope; they only influence architecture where noted.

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

- [ ] Three.js rendering + Rapier physics in separate layers, fixed timestep, interpolated rendering.
- [ ] One functional physics-driven trebuchet with power / angle / counterweight / sling controls.
- [ ] Ammunition set implemented per spec §11 (stone + specials with unlock gating).
- [ ] Modular destructible castle: damage states, natural collapse, pooled debris.
- [ ] Camera pan/zoom + projectile tracking; desktop and mobile controls.
- [ ] 10 JSON-defined levels, progressive difficulty, each solvable within its ammo budget.
- [ ] Scoring, 1–3 stars, local progression with unlocks, ammo-point economy.
- [ ] Result screen with retry / next / menu flow.
- [ ] Performance: 60 FPS desktop, 30+ FPS mid-range mobile; initial load < 3 s.
- [ ] Browser matrix: Chrome, Firefox, Safari (desktop + iOS), Edge, Android Chrome.

---

## 7. Working Conventions

- **Branches:** `stage-N/<topic>` per stage; merge to `main` at each gate.
- **Commits:** small, imperative, referencing the stage task id (e.g. `stage-1: add fixed-step game loop`).
- **Docs:** tuning numbers live in `docs/balance.md`, not code comments; asset requirements in `docs/asset-spec.md` (created in Stage 2).
- **Testing:** Vitest unit tests from Stage 3 onward; Playwright E2E from Stage 4 onward; full matrix in Stage 7.
- **Backlog:** anything cut from MVP goes to `docs/backlog.md` with a one-line rationale.

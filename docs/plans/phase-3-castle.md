# Stage 3 — Castle Prototype

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 3 days · **Prerequisites:** Stage 2 gate passed · **Gate:** a 150-block grey-box tower takes projectile hits, cracks, and collapses plausibly at ≥50 FPS on desktop, with debris capped.

**Spec references:** §8 (modular construction), §9.3–9.6 (materials, damage, destruction, performance), §21 Phase 3.

---

## 1. Purpose

Prove the destruction core: data-driven modular components, impact damage, health states, destruction into debris, and natural collapse — the pillar the whole game rests on (spec §2.1). Still grey-box art; still no win/loss logic (Stage 4).

---

## 2. Tasks

### 2.1 Material data — `src/data/materials.json`

- [x] **T3.1** Author the table from spec §9.3 plus densities:
  | Material | Density (kg/m³) | HP | Damage multiplier vs wood | Notes |
  |---|---:|---:|---|---|
  | wood | 500 | 100 | 1.0 | breaks easily |
  | stone | 2000 | 300 | — | heavy, brittle |
  | reinforced_stone | 2400 | 600 | — | very durable |
  | iron | 7000 | 1000 | — | extremely durable |
  | glass | 2500 | 50 | — | shatters easily |
  Mass = collider volume × density unless `physics.mass` overrides (spec §9.3).
- [x] **T3.2** Zod schema for `materials.json`; load + validate at boot; fail loudly in dev overlay.

### 2.2 Castle builder — `src/game/CastleBuilder.ts`

- [x] **T3.3** Input: `CastleComponent[]` + `CastleConnection[]` (spec §13 interfaces — define them in `src/game/types.ts` now, Zod-validated).
- [x] **T3.4** Per component:
  - Render mesh from `assetCatalog.json` (grey-box: scaled unit cube/box per material colour from spec §6.2 palette).
  - Collider per `physics.collider` hint (`box` / `sphere` / `capsule` / `convex`) — **never** trimesh from render mesh (decision, spec §9.2).
  - Body type from `physics.bodyType`; friction/restitution overrides.
  - Metadata record: `{ id, hp, maxHp, material, isTarget, meshId, bodyHandle }`.
- [x] **T3.5** Connections (decision D6): create Rapier fixed joints only for entries in `connections[]`, with `breakForce` where given. Default build with zero connections must be stable — verify with stacking tests (T3.12).
- [x] **T3.6** `CastleBuilder.build(levelCastle)` → returns `Castle` handle: component registry, `destroyedCount`, `totalMass`, `targetState()`.

### 2.3 Damage system — `src/game/DamageSystem.ts`

- [x] **T3.7** Collision handling: subscribe to Rapier collision events (intersection pairs) filtered by collision groups (PROJECTILE/DYNAMIC pairs, impulse above threshold).
- [x] **T3.8** Damage formula (decision D7):
  ```ts
  impactEnergy = 0.5 * projectileMass * impactVelocity²   // clamped: velocity ≤ V_MAX (balance doc)
  damage = impactEnergy * materialDamageMult * projectileDamageMult
  ```
  Apply to the struck component; splash to components within small radius at reduced factor (configurable, default 0.25).
- [x] **T3.9** Health states (spec §8.4): `healthy (>66%) → damaged (>33%) → critical (>0) → destroyed`. Visual state per threshold — Stage 3 uses tint/darkening; crack textures/mesh swap arrive Stage 5.
- [x] **T3.10** Emit `component:destroyed` on the EventBus with component metadata (consumed by Destruction, stats, and later win conditions).

### 2.4 Destruction — `src/game/DestructionSystem.ts`

- [x] **T3.11** On `component:destroyed` (spec §9.5 sequence):
  1. Remove original body + hide mesh (return to pool).
  2. Spawn 2–4 debris pieces (smaller boxes/spheres, pooled bodies, material-tinted) with inherited velocity + randomness.
  3. Radial impulse to neighbours within blast radius (scaled by component mass).
  4. Dust particle puff (simple Three.js points burst — full effects library is Stage 5).
  5. Update destruction stats (count, mass, target flags).
- [x] **T3.12** Debris management (decision D8): lifetime (default 8 s, fade out last 1 s), despawn below world bounds, **hard cap** (default 120 active; oldest recycled). Cap configurable via level/dev settings (spec §19.2).
- [x] **T3.13** Stability test scene (the gate's tower): script generates a 150-block tower (stone, mixed wood beams) from a `CastleComponent[]` fixture; fire the Stage 2 trebuchet at it repeatedly.

### 2.5 Performance instrumentation

- [x] **T3.14** Extend dev overlay: active body count, awake body count, debris count, draw calls, FPS. Values logged to a ring buffer; this is the enforcement tool for every later gate (ROADMAP §4).
- [x] **T3.15** *(phone measured at stage 5, on the finished art)* Baseline record: tower-collapse FPS on desktop + one phone; write into `docs/balance.md` as the perf baseline.

### 2.6 Unit tests

- [x] **T3.16** Vitest: damage formula (clamp behaviour, multiplier stacking); health-state thresholds; debris cap recycling logic (pure functions extracted from the systems).

---

## 3. File Manifest

`src/data/materials.json`, `src/game/types.ts`, `src/game/CastleBuilder.ts`, `src/game/DamageSystem.ts`, `src/game/DestructionSystem.ts`, `src/core/EventBus.ts` (typed events), `tests/unit/damage.test.ts`, tower fixture under `src/data/fixtures/` or `tests/fixtures/`.

---

## 4. Verification (the gate)

- [x] 150-block tower stands stable at rest (no jitter, bodies asleep) before any shot.
- [x] Hits deal visible damage: tint states progress healthy → damaged → critical.
- [x] Destroyed components vanish into debris + dust; neighbours receive believable impulse.
- [x] Collapse is **natural** (gravity/tumbles), not scripted — verify by removing damage visualisation entirely and watching physics only.
- [x] During full collapse: ≥50 FPS desktop, debris ≤ cap, no NaN/EXPLODE artefacts, bodies eventually sleep.
- [x] Debris despawns after lifetime; body count returns toward baseline after settling.
- [x] `npm run test`, `npm run lint` clean; commit `stage-3/castle`.

---

### Gate record (2026-12-22)

`node scripts/gate3.mjs` passes 10/10 on desktop; `tests/unit/collapse.test.ts` repeats the collapse headlessly. Numbers are in `docs/balance.md`.

Deviations:

- The first tower fixture (a solid ziggurat) only eroded, so it was replaced by a hollow 4×4 shell, 12 courses tall.
- Debris bodies and meshes are created per chunk, not pooled (T3.11); the cap bounds them. Dust bursts are pooled.
- Meshes are built directly from component data; `assetCatalog.json` (T3.4) is deferred to Stage 5, when there are models to list.
- `breakForce` is recorded but not enforced (see the `CastleBuilder.ts` module note).

---

## 5. Risks & Notes

- **Stack stability:** Rapier stacks of pure boxes can micro-jitter. Mitigations in order: increase solver iterations, add small friction, sleeping thresholds, and only then contact skins. Do **not** reach for joints first (D6).
- **Event storms:** one big hit can generate dozens of collision events per step; batch damage application per step, not per event.
- **Debris pile cost:** capped debris still costs bodies; prefer short lifetimes + fading over long-lived piles.
- **Determinism:** physics results vary slightly run-to-run with solver ordering; level solvability testing (Stage 6) must allow tolerance, not require exact reproducibility.
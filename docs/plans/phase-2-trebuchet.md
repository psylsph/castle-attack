# Stage 2 — Trebuchet Prototype

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 3 days · **Prerequisites:** Stage 1 gate passed · **Gate:** player adjusts parameters, fires, and a **physics-driven** launch occurs; trajectory preview roughly matches the actual shot; camera tracks flight.

**Spec references:** §7.3 (trebuchet models), §9.2 (physics bodies), §10 (mechanics), §10.3 (trajectory), §14 (loop steps 3, 8–10), §21 Phase 2.
**Parallel:** asset track begins (see [asset-pipeline.md](asset-pipeline.md)); grey-box primitives stand in until GLBs land.

---

## 1. Purpose

The trebuchet is the game's core mechanism and its hardest physics problem (decision D4: real simulation, not animation). This stage isolates it: arm, counterweight, sling, release, projectile flight, preview, and camera tracking — with a static ground and no castle.

---

## 2. Tasks

### 2.1 Grey-box model — `blender/` + `src/game/Trebuchet.ts`

- [ ] **T2.1** Define grey-box dimensions now (final art must match — write into `docs/asset-spec.md`, created by this task):
  - Frame: A-frame wooden supports, footprint ≈ 4 m × 3 m, pivot height ≈ 5 m.
  - Arm: long arm ≈ 8 m, pivot at 1/4 from short end (short end 2 m for counterweight, long end 6 m for sling).
  - Counterweight: box ≈ 1×1×1.5 m hanging from short end.
  - Sling: 2 m pouch + cords from long arm end.
  - Origins: arm origin **at the pivot**; counterweight origin at its top hook; sling origin at attach point (spec §7.3 requirement).
- [ ] **T2.2** Build grey-box from Three.js primitives mirroring those dimensions (boxes/cylinders) so physics and visuals share one transform source. Replace with GLB in Stage 5 without touching physics code.

### 2.2 Physics assembly — `src/game/Trebuchet.ts`

- [ ] **T2.3** Bodies (spec §9.2):
  - Frame: **fixed** body (compound of box colliders for the two A-frames + base).
  - Arm: **dynamic** body, box/capsule collider, connected to frame via `RevoluteImpulseJoint` at the pivot (axis horizontal, perpendicular to swing plane).
  - Counterweight: dynamic body, attached to arm short end via fixed joint (or spherical joint allowing slight swing — choose fixed first, revisit if unstable).
  - Sling + projectile: projectile is a dynamic sphere body; during aiming it is **kinematic-position-controlled** at the sling end; on release it becomes dynamic.
- [ ] **T2.4** Aiming state (pre-fire): arm held at pullback angle via motor/position control on the revolute joint (Rapier `configureMotorPosition` or per-step torque toward target). Parameters per spec §10.1:
  | Param | Range | Default |
  |---|---|---|
  | Pullback | 0–180° | 45° |
  | Release angle | −30…+30° | 0° |
  | Counterweight mass | 100–500 kg | 200 kg |
  | Sling length | 50–150 units | 100 units |
  Counterweight mass change → recreate/resize its collider+mass (cheap, once per aim phase).
- [ ] **T2.5** Firing sequence (spec §10.2), as an explicit state machine `idle → loaded → firing → released → resetting`:
  1. `fire()`: release the holding motor; apply gravity-driven motion (counterweight drops).
  2. Track arm angular velocity; when the arm passes the **release angle** threshold, break the projectile's attachment (set it dynamic with current velocity + sling tip velocity).
  3. `released`: projectile is free; trebuchet continues simulating (arm swings, counterweight swings) — no teleporting back.
  4. `resetting`: after projectile resolves (impact or out of bounds) and arm velocity < ε, smoothly re-hold the arm at the configured pullback for the next shot.
- [ ] **T2.6** Release-velocity documentation: log/measure release speed vs (counterweight mass, pullback, sling length); produce the first `docs/balance.md` table. This data feeds Stage 4 scoring sanity and Stage 6 level design.

### 2.3 Trajectory preview — `src/game/TrajectoryPreview.ts`

- [ ] **T2.7** Ballistic integrator (decision D5): from release position + velocity + release angle, integrate `p += v·dt; v += g·dt (+ wind)` at fixed small dt; stop at ground or N points.
- [ ] **T2.8** Render as dotted line (Three.js `Line` with dashed material or instanced small spheres); recompute on every parameter change (throttled to input events, not per-frame).
- [ ] **T2.9** Accuracy check: compare preview endpoint vs actual landing point across 10 parameter combos; record deviation in `docs/balance.md`. Acceptance: preview within ~10% of range at default settings (sling effects make exact match impossible by design — spec §10.3 calls it an approximation).

### 2.4 Camera tracking — `src/render/CameraRig.ts`

- [ ] **T2.10** On fire: `trackPoint(projectilePos)` with configurable blend speed; ease back to default pose after projectile resolves. Toggleable in dev overlay (final setting is Stage 5).

### 2.5 Controls UI (minimal) — `src/input/ControlsUI.ts` + `src/ui/`

- [ ] **T2.11** HTML overlay: power (pullback) slider, angle slider, counterweight slider (locked at 200 until Stage 4 unlocks), FIRE button + Space key. Values bind live to `Trebuchet` aim state; sliders update the preview instantly.
- [ ] **T2.12** Touch-first sizing (spec §16): sliders ≥ 44 px touch targets, layout works in landscape phone; desktop keyboard arrows nudge angle/power.

### 2.6 Unit tests

- [ ] **T2.13** Vitest: release-angle threshold detection (given arm angle series, find release frame); preview integrator (known ballistic case: 45° launch, v₀=20, g=9.81 → range ≈ v₀²/g).

---

## 3. File Manifest

`src/game/Trebuchet.ts`, `src/game/TrajectoryPreview.ts`, `src/input/ControlsUI.ts`, `docs/asset-spec.md` (trebuchet section), `docs/balance.md` (created), `tests/unit/trebuchet.test.ts`, grey-box in `src/game/` or temporary Blender export in `blender/`.

---

## 4. Verification (the gate)

- [ ] Fire produces a launch driven by counterweight drop + arm rotation — **no scripted/cosmetic animation** (verify: disable motor hold mid-swing, arm behaviour still physical).
- [ ] Parameter changes visibly change the shot (heavier counterweight → faster/flatter; longer sling → different release).
- [ ] Preview line tracks parameters and roughly matches actual flight (T2.9 deviation recorded).
- [ ] Camera follows projectile and returns to default.
- [ ] Sliders + FIRE work on desktop and phone; Space fires on desktop.
- [ ] Trebuchet resets for a second shot without manual intervention.
- [ ] `npm run test`, `npm run lint` clean; commit `stage-2/trebuchet`.

---

## 5. Risks & Fallbacks

| Risk | Fallback |
|---|---|
| Revolute-joint arm oscillates or explodes at high counterweight masses | Increase solver iterations; cap counterweight at tuning max; reduce arm mass ratio |
| Sling release timing inconsistent | Hybrid mode (ROADMAP risk #2): simulate arm, but compute release velocity from an energy model calibrated to T2.6 data; document deviation from spec §10.2 |
| Projectile tunnels through ground at high speed | CCD (`ccd: true`) on projectile body; cap max velocity in balance doc |
| Holding motor fights physics during aim | Use position motor with soft stiffness; or kinematic-hold during `loaded` state, switch to dynamic on `fire()` |
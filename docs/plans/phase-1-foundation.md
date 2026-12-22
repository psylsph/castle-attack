# Stage 1 — Technical Foundation

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 2 days · **Prerequisites:** Stage 0 gate passed · **Gate:** a dynamic box falls and sleeps in a lit scene; camera pan/zoom works on desktop **and** a phone browser.

**Spec references:** §4.2 (physics), §5 (architecture), §6.3–6.4 (camera, lighting), §9.1 (physics world), §16 (controls), §21 Phase 1.

---

## 1. Purpose

Prove the three hardest infrastructure pieces before any gameplay: the **fixed-step loop**, the **Rapier world**, and the **render/camera/input stack**. Everything later (trebuchet, castle, debris) is built on these.

---

## 2. Tasks

### 2.1 Core loop — `src/core/GameLoop.ts`

- [x] **T1.1** Implement the accumulator pattern (decision D2):
  - `requestAnimationFrame` drives rendering; physics steps in fixed `1/60 s` increments.
  - Accumulator: `acc += min(dt, MAX_FRAME)` (clamp `MAX_FRAME = 0.1 s` to avoid spiral-of-death after tab switches).
  - While `acc >= STEP`: `physics.step(STEP)`, `acc -= STEP`.
  - Expose `alpha = acc / STEP` so renderers can interpolate between previous and current physics transforms.
  - `start() / stop() / pause() / resume()`; pause on `visibilitychange` hidden.
- [x] **T1.2** Typed callback registration: `onPhysicsStep(fn)`, `onRenderFrame(fn(alpha))`. Game layer registers here later; Stage 1 only needs a debug consumer.
- [x] **T1.3** Unit-testable time math: extract `advance(acc, dt)` returning `{steps, alpha}`; Vitest cases for dt=0, dt huge, exact multiples of STEP.

### 2.2 Physics — `src/physics/`

- [x] **T1.4** `PhysicsWorld.ts`:
  - `await RAPIER.init()` (compat build), create `World` with gravity from a config object (default `{x:0, y:-9.81, z:0}`), `numSolverIterations` default.
  - `step(dt)` wrapper; `removeRigidBody`, `createRigidBody` helpers that register into `BodyRegistry`.
  - Enable sleeping (`ra` settings: bodies sleep when below velocity thresholds — Rapier default behaviour; verify, don't fight it).
- [x] **T1.5** `collisionGroups.ts`: define interaction-mask constants per ROADMAP/asset plans:
  | Group | Bits | Interacts with |
  |---|---|---|
  | STATIC | 1 | DYNAMIC, PROJECTILE |
  | DYNAMIC (castle) | 2 | STATIC, DYNAMIC, PROJECTILE, DEBRIS |
  | PROJECTILE | 4 | STATIC, DYNAMIC, DEBRIS |
  | DEBRIS | 8 | STATIC, DYNAMIC |
  Encoded as `(memberships << 16) | filter` helpers; document in file header.
- [x] **T1.6** `BodyRegistry.ts`: `Map<number, EntityHandle>` rigid-body handle → game entity; used by collision events later. Stage 1 only needs add/remove + lookup.
- [x] **T1.7** Debug scene: ground plane (fixed body, box collider 200×1×200) + one dynamic box (1 m³, mass 1) spawned 10 m up.

### 2.3 Rendering — `src/render/`

- [x] **T1.8** `Scene.ts`:
  - WebGLRenderer (antialias true, `powerPreference: "high-performance"`), ACESFilmic tone mapping, `outputColorSpace = SRGBColorSpace`.
  - Resize handling (ResizeObserver + devicePixelRatio clamp ≤ 2 for mobile perf).
  - Sky: gradient background (spec §6.2 bright blue) — simple shader or `Scene.background` colour + fog for now; final sky is Stage 5.
- [x] **T1.9** Lighting per spec §6.4: `HemisphereLight` (sky/ground), `DirectionalLight` sun with shadows (shadow map 2048 desktop / 1024 mobile heuristic, tight frustum around play area), low `AmbientLight` fill. Shadows only on important objects (`castShadow`/`receiveShadow` flags as data, not guesswork).
- [x] **T1.10** Physics→render sync for the debug box: each render frame, lerp position/quaternion between previous and current transform using `alpha` (T1.3). Verify no jitter at 60 Hz.
- [x] **T1.11** `MeshPool.ts` (stub now, used Stage 3+): `get(materialKey) / release(mesh)` — implement minimal version so Stage 3 doesn't refactor.

### 2.4 Camera — `src/render/CameraRig.ts`

- [x] **T1.12** Perspective camera, side-on gameplay view (spec §6.3): positioned to see trebuchet (future) and castle area together; store `DEFAULT_POSE`.
- [x] **T1.13** Controls: horizontal pan (mouse drag / one-finger drag), zoom (wheel / pinch) with min/max distance, limited vertical movement, `resetToDefault()`.
- [x] **T1.14** Clamp logic: camera target stays within a configurable bounds box so the player can never lose the play area (spec §6.3).
- [x] **T1.15** `trackPoint(v3, blend)` API stub for Stage 2 projectile tracking (lerp target toward point).

### 2.5 Input — `src/input/InputManager.ts`

- [x] **T1.16** Unified pointer abstraction emitting: `drag(dx, dy)`, `pinch(scale)`, `wheel(delta)`, `tap(x, y)`, plus keyboard (`Space`, arrows, `Escape`). Pointer Events API covers mouse+touch+pen in one path.
- [x] **T1.17** Wire drags/pinch/wheel to `CameraRig`. Prevent page scroll/zoom on the canvas (`touch-action: none`).

### 2.6 Assets stub — `src/core/ResourceManager.ts`

- [x] **T1.18** `GLTFLoader` wrapper with in-flight cache (`Map<string, Promise<GLTF>>`), `load(id)` / `dispose()`. Stage 1 test: export a plain cube GLB from Blender (or `gltf-pipeline`/hand-written minimal GLB) into `public/assets/models/test/` and load it in place of the debug box mesh.

---

## 3. File Manifest

`src/core/GameLoop.ts`, `src/core/ResourceManager.ts`, `src/physics/PhysicsWorld.ts`, `src/physics/BodyRegistry.ts`, `src/physics/collisionGroups.ts`, `src/render/Scene.ts`, `src/render/CameraRig.ts`, `src/render/MeshPool.ts`, `src/input/InputManager.ts`, `src/main.ts` (wires everything), `tests/unit/gameloop.test.ts`, `public/assets/models/test/cube.glb`.

---

## 4. Verification (the gate)

- [x] Debug box falls, lands, **sleeps** (verify body `isSleeping()` true after settling); no jitter while sleeping.
- [x] Interpolated motion is smooth (no stepping artifacts) at 60 Hz.
- [x] Lighting/shadows visible; tone mapping matches spec §6.2 warm look.
- [x] Desktop: drag pans, wheel zooms, bounds clamp holds, reset works.
- [x] **Phone browser:** one-finger pan + pinch zoom work; no page scrolling gestures; canvas fills viewport in landscape and portrait.
- [x] `npm run test` passes (game-loop time math); `npm run lint` clean.
- [x] Dev overlay (temporary): FPS counter + body count printed — this instrumentation stays through Stage 7 (ROADMAP §4 rule 2).
- [x] Commit `stage-1/foundation`, merge at gate.

---

## 5. Risks & Notes

- **Interpolation correctness:** store `prevTransform` *before* each physics step, not after — the classic bug. T1.3 unit tests catch it.
- **Rapier sleeping + interpolation:** a sleeping body's transform stops updating; render must not keep interpolating toward stale data. Snap when `isSleeping()`.
- **Mobile DPR:** clamping to 2 is a perf decision; revisit in Stage 7 if quality complaints.
- **Do not** add OrbitControls from three/examples — the custom rig keeps camera policy (clamps, tracking, reset) in our code per spec §6.3.
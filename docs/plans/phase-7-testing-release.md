# Stage 7 — Testing, Performance & Release

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 3 days · **Prerequisites:** Stage 6 gate passed · **Gate:** MVP shipped — ROADMAP §6 Definition of Done fully green on a deployed static build, verified on real devices.

**Spec references:** §19 (performance), §21 Phase 7, §22 (MVP), §24 (success criteria).

---

## 1. Purpose

Harden, measure, and ship. Convert everything proven manually in earlier stages into automated tests, close performance gaps, run the browser matrix, and deploy.

---

## 2. Tasks

### 2.1 Automated test suite

- [ ] **T7.1** Unit (Vitest) — extend Stage 3–4 suites to full coverage of pure logic:
  - Damage formula + clamps; health thresholds.
  - Level schema: valid fixtures pass; each invalid fixture fails with the right field path.
  - Scoring/star boundaries; win/loss evaluation.
  - Ammo economy; SaveStore versioning/migration.
  - Game-loop time math (from Stage 1).
  - Target: all `src/game/` pure functions covered; no coverage target enforced beyond that.
- [ ] **T7.2** Physics stability suite (headless Rapier in Vitest, no rendering):
  - 150-block stack: 1000 steps, no NaN, no explosion, bodies settle to sleep.
  - Max-velocity projectile: no tunnelling through ground/walls (CCD check).
  - Debris cap enforced under synthetic destruction storm.
  - Chain-shot joint survives max-velocity impact without exploding.
- [ ] **T7.3** E2E (Playwright):
  - Menu → level select → play level_001 → fire → result screen.
  - Win path and loss path (use a debug level with 100% threshold).
  - Save persistence across reload (stars, ammo points).
  - Mobile viewport smoke test (390×844): canvas renders, touch controls present.
  - Runs against `vite preview` build, not dev server.

### 2.2 Performance hardening

- [ ] **T7.4** Measure against spec §19 targets on reference hardware:
  | Target | Measure | Tool |
  |---|---|---|
  | 60 FPS desktop mid-range | level_010 collapse | dev overlay + Chrome performance panel |
  | 30–60 FPS mid-range mobile | same, real phone | remote debugging / overlay |
  | Initial load < 3 s | cold cache | Lighthouse / network waterfall |
- [ ] **T7.5** Optimise whatever misses:
  - Draw calls: material batching, geometry merge for static scenery, instancing audit.
  - Textures: size audit, mipmaps, compression (T5.3 follow-through).
  - Physics: body count during collapse, sleeping coverage, debris cap tuning.
  - Bundle: code-split Three.js/Rapier if load time demands; asset preloading hints.
- [ ] **T7.6** Memory-leak check: scripted 10× load/unload of different levels in Playwright; JS heap + Three.js `renderer.info` (geometries/textures/programs) return to baseline ±10%.

### 2.3 Browser & device matrix

- [ ] **T7.7** Run the full matrix (spec §3, ROADMAP §6):
  | Browser | Device | Check |
  |---|---|---|
  | Chrome | desktop | full playthrough |
  | Firefox | desktop | full playthrough |
  | Safari | desktop (macOS) | full playthrough + audio unlock |
  | Edge | desktop | smoke |
  | Safari | iOS (real device) | touch, audio, perf |
  | Chrome | Android (real device) | touch, perf |
  Record results + issues in `docs/balance.md` or a `docs/release-notes.md`.
- [ ] **T7.8** Fix matrix blockers; Safari/iOS first (usually the stragglers: audio gesture, WebGL context loss, touch gestures).

### 2.4 Release

- [ ] **T7.9** Production build check: `npm run build` clean, no dev-only code paths leaked (debug menu behind `import.meta.env.DEV`).
- [ ] **T7.10** Deploy to static hosting (choose one: GitHub Pages / Netlify / Cloudflare Pages); configure SPA fallback + correct base path for assets.
- [ ] **T7.11** Smoke-test the deployed URL on desktop + both phones; verify asset paths, audio, save persistence domain.
- [ ] **T7.12** Tag `v0.1.0-mvp`; write `docs/release-notes.md` (scope, known limits, backlog pointer).
- [ ] **T7.13** Final DoD sweep: walk ROADMAP §6 checklist item by item against the deployed build; anything unmet → fix or move to `docs/backlog.md` with explicit sign-off.

---

## 3. File Manifest

`tests/unit/*` (expanded), `tests/physics/*`, `tests/e2e/*` (expanded), `docs/release-notes.md`, `docs/backlog.md` (created if not already), deploy config (e.g. `.github/workflows/deploy.yml` or platform config).

---

## 4. Verification (the gate)

- [ ] `npm run test` + `npm run test:e2e` green in CI-less local run (and CI if added).
- [ ] Perf targets met or explicitly waived in writing (balance doc).
- [ ] Memory baseline restored after 10 load/unload cycles.
- [ ] Full browser matrix passed or blockers waived with rationale.
- [ ] Deployed build plays level_001→010 on desktop + iOS + Android.
- [ ] `v0.1.0-mvp` tagged; ROADMAP §6 DoD checklist fully ticked.

---

## 5. Risks & Notes

- **iOS WebGL context loss:** test backgrounding the tab mid-flight; add `webglcontextlost/restored` handlers if absent.
- **Static hosting + WASM:** rapier3d-compat inlines WASM (Stage 0 decision) — verify no fetch-path issues on the chosen host.
- **Perf waivers:** any target missed must be written down with device + numbers; silent waivers are how MVPs slip.
- **Post-MVP:** everything from spec §23 (more weapons, editor, multiplayer, backend) goes to `docs/backlog.md`, never into this stage.
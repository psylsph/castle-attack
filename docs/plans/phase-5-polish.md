# Stage 5 — Visual & Audio Polish

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 4 days (partially parallel with asset production) · **Prerequisites:** Stage 4 gate passed; asset track delivering GLBs (see [asset-pipeline.md](asset-pipeline.md)) · **Gate:** the spec §6 visual direction is recognisable in a screenshot of a real level; every UI screen reachable and usable on a phone.

**Spec references:** §6 (visual direction), §7 (assets), §12 (environments), §15 (UI), §18 (effects/audio), §19 (performance), §21 Phase 5.

---

## 1. Purpose

Replace all grey-box with final assets, add the four environments, the effects library, damage-state visuals, audio, and the full UI polish — without regressing performance or gameplay.

---

## 2. Tasks

### 2.1 Asset integration

- [x] **T5.1** Wire `assetCatalog.json` (model id → GLB path) into `ResourceManager`; `CastleBuilder` and `Trebuchet` swap grey-box for GLB clones. Clone strategy: clone scene graphs per component, sharing materials/geometries (plain `Object3D` clones are fine at this scale; verify draw calls in the dev overlay).
- [x] **T5.2** Texture audit: atlas where beneficial (spec §19.1), max 1024² for castle pieces, 512² for props; KTX2/basis optional later — not MVP.
- [x] **T5.3** GLB compression: run `gltf-transform optimize` (draco or meshopt) on exported models; measure before/after size; target < 5 MB total for MVP asset set. *Result: no compression needed: models total 1.0 MB uncompressed.*

### 2.2 Environments — `src/render/environments/`

- [x] **T5.4** Four presets per spec §12, each a config object (sky colour/gradient, fog, hemisphere + sun colour/intensity/angle, terrain material, background props):
  | Preset | Key traits |
  |---|---|
  | countryside_day | green hills, trees, blue sky, warm sun |
  | desert | pale sand, blue sky, date palms, mud-brick houses, separate mesas (reworked after playtest: the castle blended in) |
  | snow | cool light, white terrain, pines |
  | sunset | orange sky, long shadows, silhouette mood |
- [x] **T5.5** Environment applied per level via `environment.background`; transitions on level load (fade).
- [x] **T5.6** Scenery instancing: repeated props (trees, rocks, fences) via `InstancedMesh`; LOD for distant mountains (spec §19.1). *Result: mountains are ~400 triangles each, so no LOD.*

### 2.3 Damage-state visuals

- [x] **T5.7** Crack/damage overlays per spec §8.4: at `damaged` swap to crack texture variant; at `critical` add second variant + slight geometry jitter; destroyed → debris (already Stage 3). Implement as material-swap table per material type, not per-instance shaders (perf).

### 2.4 Effects library — `src/render/effects/`

- [x] **T5.8** Per spec §18.1, Three.js points / instanced meshes / lightweight shaders:
  | Effect | Technique | Budget |
  |---|---|---|
  | Projectile trail | ribbon/points trail | 1 per projectile |
  | Fire trail + fire pot DoT visuals | points + flicker light | limited count |
  | Smoke / dust clouds | billboard particles, pooled | 60 particles/burst |
  | Stone debris chunks | already Stage 3 rigid debris | capped |
  | Wood splinters | small instanced shards | capped |
  | Explosion (flash + shockwave ring + particles) | pooled | 1 per blast |
  | Impact flash/sparks | points burst | short-lived |
  | Victory confetti/banner effect | particles | result screen |
- [x] **T5.9** Global particle budget guard: max active particles configurable; degrade gracefully (skip oldest) on mobile (spec §19).

### 2.5 Audio — `src/audio/AudioManager.ts` + `public/assets/audio/`

- [x] **T5.10** Sound list per spec §18.2: trebuchet load, wood creak, release, projectile flight (whoosh loop), stone impact, wood break, stone collapse (rumble), explosion, fire, victory, defeat, UI clicks. Sources: freesound/CC0 or generated placeholders — licence log in `docs/asset-spec.md`. *Result: synthesised at runtime, so no audio files or licences.*
- [x] **T5.11** Spatialisation: `PositionalAudio` for impacts/explosions at world position; UI sounds 2D. Volume mixer + mute persisted via SaveStore (T4.20 settings).
- [x] **T5.12** Audio unlock on first user gesture (mobile Safari requirement); preload policy: UI + trebuchet sounds immediate, rest lazy. *Result: sound confirmed good by the owner (2026-12-22).*

### 2.6 UI polish

- [x] **T5.13** Visual design pass per spec §6.1/§6.2 palette: menus, HUD, result screen; readable fonts, warm medieval styling without dark/grim imagery.
- [x] **T5.14** Responsive layouts: landscape-first, portrait fallback; safe-area insets for notched phones; test 360×640 → 1920×1080.
- [x] **T5.15** Loading screen with asset progress bar (ResourceManager progress); target initial load < 3 s desktop (spec §19) — measure with Lighthouse/network panel.
- [x] **T5.16** Settings screen: audio, camera tracking, trajectory guide, physics assist toggle (spec §10.4 — assist mode UI: suggested angle/power hints; implementation stub acceptable if Stage 6 balance needs it).
- [x] **T5.17** Accessibility basics: keyboard operable menus, focus states, reduced-motion respects (skip camera shake/particles heavy modes).

### 2.7 Performance regression check

- [x] **T5.18** Re-run Stage 3 baseline (150-block tower collapse) with final assets: desktop ≥ 60 FPS, phone ≥ 30 FPS; draw calls, texture memory, GLB size recorded in `docs/balance.md`. Optimise before proceeding if regressed. *Result: passes on desktop and on an iPhone (lowest 60 FPS); see balance.md.*

---

## 3. File Manifest

`src/render/environments/*`, `src/render/effects/*`, `src/audio/AudioManager.ts`, `src/data/assetCatalog.json`, `public/assets/{models,textures,audio,ui,backgrounds}/…`, `src/ui/Settings.ts`, updated `src/ui/*` styles.

---

## 4. Verification (the gate)

- [x] Screenshot of a loaded level matches spec §6 direction (warm, colourful, readable silhouettes) — compare against `docs/art/over-view.png` reference.
- [x] All four environments load per level config without visual bugs.
- [x] Damage states visible at a glance during a collapse.
- [x] Effects fire for: trail, impact, destruction dust, explosion, victory; particle cap enforced on mobile.
- [ ] Audio plays for all §18.2 events; spatial impacts audible; mute works; no autoplay violation on iOS.
- [ ] UI complete on phone: menu → select → play → result → settings, all touch-reachable.
- [x] Load < 3 s desktop; perf baseline not regressed (T5.18).
- [x] Commit `stage-5/polish`.

---

## 5. Risks & Notes

- **Asset dependency:** if final GLBs slip, ship Stage 5 with grey-box + final UI/audio and defer T5.1–T5.3 — gameplay stages must not block (ROADMAP rule 1).
- **Draw-call explosion:** many cloned castle components can spike draw calls; batch materials, merge static geometry where possible, monitor in dev overlay.
- **Mobile audio:** iOS requires user-gesture unlock and no preloading of large buffers before gesture; T5.12 handles it.
- **Effects vs perf:** every particle system gets a budget line in the table above; "nice to have" effects go to `docs/backlog.md`.
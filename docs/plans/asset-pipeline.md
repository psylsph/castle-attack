# Asset Pipeline — Blender Track (Parallel)

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Runs parallel to Stages 2–5** · **Gate:** final GLB asset set in `public/assets/`, validated in-engine, visually QA'd against `docs/art/` references.

**Spec references:** §6 (visual direction), §7 (Blender pipeline), §25.2.
**Tooling:** Blender 5.3.1 with MCP addon on port 9876; pi `blender` MCP server connected (26 tools: `execute_blender_code`, screenshots, viewport renders) — asset creation and QA can be scripted/iterated through it.

---

## 1. Principles

1. **Grey-box first** (ROADMAP rule 1): gameplay stages never wait on final art. This track produces final assets *for* Stage 5; Stages 2–4 use primitives.
2. **Every asset is data-driven**: registered in `assetCatalog.json` with collider hints; the engine never hardcodes model paths.
3. **Re-runnable export**: model tweaks must not require engine changes or manual re-export bookkeeping.
4. **Browser-realtime budgets** (spec §7.1, §19.1).

---

## 2. Asset Spec Document (first task of this track)

- [ ] **A.1** Write `docs/asset-spec.md` covering, per asset class:
  - **Units/orientation:** 1 unit = 1 metre; +Y up; forward −Z; origins at pivot/bottom-centre per class (trebuchet arm origin at pivot — spec §7.3).
  - **Poly budgets:** wall section ≤ 1.5k tris; tower ≤ 3k; gatehouse ≤ 4k; trebuchet ≤ 8k (arm/counterweight/sling as separate objects); ammo ≤ 300; environment props ≤ 1k; decorations ≤ 200.
  - **Material set:** shared PBR materials per spec §6.2 palette (warm grey stone, sandstone, warm brown timber, terracotta roofs, deep red banners, dark iron, natural green grass). Max 2 material slots per mesh.
  - **Naming:** `cat_name_variant` (e.g. `walls_straight_reinforced`, `towers_square_small`, `ammo_stone_ball`) matching `assetCatalog.json` ids.
  - **Texture rules:** ≤ 1024² for castle pieces, ≤ 512² props; atlases where beneficial (Stage 5 T5.2).
  - **Audio licences:** log source + licence for every sound in Stage 5.

---

## 3. Modelling Order (dependency-driven)

- [ ] **A.2 — Block kit** (needed by Stages 3–5 grey-box upgrade): stone block, wood beam, reinforced stone block, iron plate, glass pane — each as a clean box-family mesh with slight bevel/chamfer for the stylised look (spec §6.1).
- [ ] **A.3 — Wall set** (spec §7.2): straight / short / tall / reinforced / damaged / battlement / corner / foundation sections. Damaged variants double as damage-state meshes (Stage 5 T5.7).
- [ ] **A.4 — Tower set:** square / round / small / large towers, roofs (conical, sloped, flat), battlements, floors, foundations.
- [ ] **A.5 — Gatehouse set:** basic / reinforced gatehouse, wooden gate, iron-reinforced gate, portcullis, roof, decorative archway.
- [ ] **A.6 — Trebuchets** (spec §7.3): basic / heavy / advanced. **Critical:** throwing arm, counterweight and sling as *separate objects* with origins at their physical pivots; frame separate. These must match Stage 2 grey-box dimensions exactly (T2.1) — model to the documented dimensions, not the reverse.
- [ ] **A.7 — Ammunition** (spec §7.4): stone ball, fire pot, plague barrel, explosive barrel, chain shot (two balls + chain visual), spiked ball. Consistent scale; each with a documented simple collider (sphere/cylinder/compound).
- [ ] **A.8 — Environment** (spec §7.5 + §12): grass/terrain tiles, rocks, trees (3 species for the 4 biomes), bushes, fences, roads, water plane, mountain backdrops (LOD-friendly), small buildings, siege-equipment props.
- [ ] **A.9 — Decorations** (spec §7.2): flags, banners, shields, torches, windows, doors, wooden supports, decorative stonework.
- [ ] **A.10 — Effects meshes** (spec §18.1 support): debris chunk variants (stone/wood), explosion flash billboard set if not pure shader.

---

## 4. Export Pipeline

- [ ] **A.11** `blender/scripts/export_glb.py`:
  - Iterates a manifest (collection name → output path under `public/assets/models/…` per spec §7.6 tree).
  - Applies consistent transforms (scale 1, rotation applied, origin preserved), exports GLB 2.0 with embedded buffers.
  - Writes/updates `assetCatalog.json` entries: `{ id, path, colliders: [{shape, dims}], tris, materials }`.
  - Idempotent: re-running after tweaks changes only what changed.
- [ ] **A.12** Post-export optimisation: `gltf-transform optimize` (draco or meshopt compression, texture resize per spec) into `public/assets/models/` final location; keep raw exports out of the repo (or in `blender/exports/` gitignored).
- [ ] **A.13** Blender MCP workflow for iteration:
  - Batch-generate/modify via `execute_blender_code` (e.g. parametric wall variants from one script).
  - Visual QA: `get_screenshot_of_window_as_image` / `render_thumbnail_to_path` after each batch; compare against `docs/art/over-view.png` + `art-work.png` direction.
  - Keep `.blend` sources in `blender/` (committed; they're the source of truth).

---

## 5. In-Engine Validation

- [ ] **A.14** Per-batch checklist (run in Stage 5 integration, T5.1–T5.3):
  - Model loads via `assetCatalog.json` without errors.
  - Origin/pivot correct in-engine (arm rotates around pivot, not mesh centre).
  - Collider hint matches visual bounds (no floating/sinking components in castle assembly).
  - Tri count within budget; draw calls sane.
  - Silhouette readable at gameplay camera distance (spec §2.2, §6.1).
- [ ] **A.15** Final asset-set audit: total GLB size < 5 MB (Stage 5 T5.3 target), texture memory report, no missing-file warnings (`ResourceManager` logs).

---

## 6. Schedule Fit

| Game stage | Asset dependency |
|---|---|
| Stage 2 (trebuchet) | none (grey-box); A.6 trebuchet models due by Stage 5 |
| Stage 3 (castle) | none (grey-box); A.2–A.5 due by Stage 5 |
| Stage 4 (gameplay) | none |
| Stage 5 (polish) | **all of A.2–A.10** integrated + validated |
| Stage 6 (levels) | thumbnails (T6.2) need final assets in place |

---

## 7. Risks & Notes

- **Scope is large** (spec §7.2 lists ~30 asset classes). MVP cut line: block kit + walls + towers + basic gatehouse + basic/advanced trebuchet + 4 ammo types + countryside environment are **required**; desert/snow/sunset props, decorations, extra ammo visuals are **best-effort** — cut to `docs/backlog.md` if slipping.
- **Trebuchet art ↔ physics coupling:** A.6 must match T2.1 dimensions; any dimension change ripples into Stage 2 tuning. Freeze dimensions before final modelling.
- **MCP-assisted modelling** speeds variants but hero assets (trebuchets, gatehouse) benefit from hand-finish; don't let batch generation dictate quality bar.
# Stage 6 — Level Development

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 4 days · **Prerequisites:** Stage 5 gate passed (final assets + environments available) · **Gate:** levels 001–010 all playable, progressively harder, each solvable within its ammo budget with ≥1 star; unlock schedule fires at the right levels.

**Spec references:** §11 (unlock levels), §12 (environments), §13 (level format), §17 (progression unlocks), §21 Phase 6.

---

## 1. Purpose

Author, tune and validate the ten MVP levels as pure JSON (spec §2.4: content through level definitions, not code). This stage is design + iteration, with tooling to make iteration fast.

---

## 2. Level Design Tooling (do first)

- [x] **T6.1** Dev-only level helpers:
  - `/level` URL param or debug menu to jump straight to any level id.
  - Instant retry preserving aim settings. *(The Retry button does this; R stays camera reset.)*
  - Stats overlay: damage %, shots, settle time, FPS.
  - "Copy result" button dumping level-run stats to clipboard for balance notes.
- [x] **T6.2** Thumbnail capture script (Playwright): load each level, frame camera, screenshot → `public/assets/ui/thumbnails/level_0NN.png` for level select (replaces Stage 4 placeholders).
- [x] **T6.3** Solvability harness: scripted "auto-player" is **not** required; instead a documented manual test matrix per level (see §4).

> **Result.** Goals, shot counts and layouts were tuned from the sketches below; the
> built levels are in `scripts/make-levels.mjs` and their figures in `docs/balance.md`.
> Level 2 kept its stage 4 castle, "Over the Wall".

---

## 3. The Ten Levels

Difficulty ramp per spec §2.5 and §17 unlock table. Each entry: design intent, castle sketch, ammo budget, win condition, unlock delivered.

- [x] **T6.4 — level_001 "First Strike"** (difficulty 1, countryside)
  Single stone tower, 3 shots, destroy 80%. Teaches aim + power. No unlocks.
- [x] **T6.5 — level_002 "Gatehouse Approach"** (difficulty 1, countryside)
  Wall section + basic gatehouse; wood gate (weak point). 4 shots, destroy 70% or destroy the gate (`destroySpecific`).
- [x] **T6.6 — level_003 "Twin Towers"** (difficulty 2, countryside)
  Two square towers + connecting wall; reinforce one side with stone, leave one weak. 5 shots, destroy both tower tops (`destroyTarget` on tower-top ids).
- [x] **T6.7 — level_004 "Mixed Fortifications"** (difficulty 2, river valley)
  Mixed stone/wood compound; introduces material reading (spec §2.2). 5 shots, destroy 75%.
- [x] **T6.8 — level_005 "Fire From Above"** (difficulty 3, river valley) — **unlock: Fire Pot**
  Wooden-platform fortification; stone alone inefficient. 4 shots, destroy 80%; fire pot DoT shines.
- [x] **T6.9 — level_006 "Windward Keep"** (difficulty 3, snow) — **unlock: improved counterweight (spec §17)**
  Wind vector introduced (spec §13 environment.wind); tower height demands angle correction. 5 shots, destroy keep 85%.
- [x] **T6.10 — level_007 "The Reinforced Wall"** (difficulty 3, snow)
  Reinforced-stone wall (600 HP) fronting a wood-supported keep; teach targeting supports over brute force. 6 shots, destroy the keep (`destroyTarget`).
- [x] **T6.11 — level_008 "Precision Shot"** (difficulty 4, sunset) — **unlock: sling adjustments (spec §17)**
  Distant small targets behind a shield wall; long sling + angle precision required. 5 shots, destroy 3 specific targets.
- [x] **T6.12 — level_009 "Plague Works"** (difficulty 4, sunset) — **unlock: Plague Barrel**
  Durability-weakening puzzle: plague barrel softens reinforced sections before the killing blow. 6 shots, destroy 85%.
- [x] **T6.13 — level_010 "The Grand Fortress"** (difficulty 5, countryside) — **finale**
  Gatehouse + twin towers + keep + battlements; multiple routes; all previously unlocked ammo available (Chain Shot + Explosive Barrel unlocks land at completion per spec §17). 8 shots, destroy 90% + keep target.

For each level: write `src/data/levels/level_0NN.json`, set `parScore`, `maxAmmo`, `difficulty`, environment preset, `availableAmmo`, win/lose conditions.

---

## 4. Balancing & Solvability Pass

- [x] **T6.14** *(simulated players, not manual runs)* Per-level test matrix (record in `docs/balance.md`):
  - Solvable with default ammo only (for levels before their unlock).
  - Solvable within `maxAmmo` with ≥1 star by a competent player (3 manual runs each).
  - Not trivially solvable with one lucky shot (no single-shot 3★ paths unless intended).
  - Special ammo (where unlocked) offers a *meaningful but not mandatory* advantage (spec §11.7).
- [ ] **T6.15** *(simulated; waiting for a human playthrough)* Difficulty curve check: play 001→010 in sequence; note where frustration spikes; adjust HP/mass/geometry via JSON + `materials.json` only — no engine changes.
- [x] **T6.16** Economy check: total ammo points earnable across 10 levels vs costs of specials; ensure a 1–2★ player can still finish later levels (spec §11.7 balance goal).
- [x] **T6.17** *(ammo unlocks moved to 3/5/7/9/10 with the owner's agreement; see balance.md)* Update unlock table in `Progression.ts` to match spec §17 exactly:
  | Level | Unlock |
  |---|---|
  | 1–4 | basic trebuchet |
  | 5 | Fire Pot |
  | 5–7 | improved counterweight |
  | 8 | sling adjustments |
  | 10 | Plague Barrel |
  | 13+ | advanced trebuchet (post-MVP levels; stub the entry) |
  | 15 | Chain Shot (stub) |
  | 20 | Explosive Barrel (stub) |
  Note: spec §11 unlock levels (15/20) exceed the 10-level MVP — implement the data + gating, gate the *content* to what exists; document in balance doc.
- [x] **T6.18** Run thumbnails (T6.2) for all 10; wire into level select.

---

## 5. File Manifest

`src/data/levels/level_001.json` … `level_010.json`, `docs/balance.md` (level matrix), `public/assets/ui/thumbnails/*`, dev helpers in `src/` (debug menu), minor `Progression.ts` updates.

---

## 6. Verification (the gate)

- [x] All 10 levels load, validate, and play without engine code changes per level.
- [x] Test matrix (T6.14) complete and recorded for every level.
- [x] Unlock schedule fires correctly at levels 5, 8, 10 (and stubs listed for 13+/15/20).
- [x] Thumbnails visible in level select; stars/locks render correctly.
- [ ] Sequential playthrough 001→010 feels progressively harder (notes in balance doc).
- [x] Commit `stage-6/levels`.

---

## 7. Risks & Notes

- **Solver variance:** physics isn't perfectly deterministic across machines; solvability means "robustly solvable", verified on desktop + one phone, with tolerance.
- **Over-tuning:** resist adjusting materials.json to fix one level — fix the level JSON. Materials are global.
- **Level 010 scope:** it's the hardest to balance; build it last and give it the most iteration budget.
- **No procedural generation** (spec §23) — hand-authored JSON only.
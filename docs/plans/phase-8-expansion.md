# Stage 8 — Expansion: Levels 11–20 and New Ammunition

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 6–8 days · **Prerequisites:** MVP released (`v0.1.0-mvp`); the open owner device checks do **not** block this stage · **Gate:** levels 011–020 playable from level select, progressively harder, each solvable within its ammo budget with ≥1 star; four new ammo types unlock, cost and appear correctly; a `v0.1.0` save loads intact; full test suite green.

**Spec references:** §11 (ammunition system + economy), §13 (level format), §17 (progression unlocks), §23 (future expansions — this stage delivers the "additional ammunition" line; catapults/ballistae and new environments stay in `docs/backlog.md`).

**Branch:** `stage-8/expansion` off `main`. Commits prefixed `stage-8:`.

---

> **Status (2026-12-24):** built; T8.22 (tag) waits for the owner playthrough. Goals on 13, 14, 16, 18 and 20 were lowered to meet the T8.17 win rates, and quake's clock and the boulder's launch speed differ from §2: see `docs/balance.md`.

## 1. Purpose

Double the campaign and deepen the ammo economy without touching locked architecture (D1–D10). Everything here is content + small strategy code:

- **Levels are data-only** — `LevelLoader` auto-discovers `src/data/levels/*.json` via `import.meta.glob`, so levels 11–20 are new JSON files, no registry changes.
- **Ammo is mostly data** — `ammunition.json` + the `AMMO_IDS` enum; effects run as strategy classes in `game/Projectile.ts`. New ammo that reuses `burn`/`weaken`/`explode` is a data change; genuinely new behaviour adds one strategy class + a zod union member.

---

## 2. New Ammunition (the "weapons")

Four additions: **two data-only** (reuse existing effects), **two with a new effect strategy**. All reuse the existing `ball`/`barrel` meshes from `assetCatalog.json` (colour-only differences) — no Blender work, per D10 grey-box-first.

| Id | Name | Mechanism | Effect code | Cost | Unlock |
|---|---|---|---|---|---|
| `boulder` | Boulder | Heavy, slow, blunt: mass 22, damageMult 0.9, cheap. Throughput vs. throughput-per-point lesson. | none (data-only) | 1 | 11 |
| `breach_shot` | Breach Shot | **Pierces**: passes through up to 2 components per flight, damaging each on contact instead of being consumed on the first hit. Anti-wall. | new `pierce` strategy | 3 | 13 |
| `quake_shot` | Quake Shot | **Brittle** debuff: struck components take +50% damage for 8 s (mirror of `weaken` — amplifies follow-up shots instead of lowering durability). | new `brittle` strategy | 4 | 15 |
| `wildfire_pot` | Wildfire Pot | Reuses `burn` with a larger radius (4.5 m) and shorter duration; the area-denial pot. | none (data-only) | 4 | 17 |

Tasks:

- [x] **T8.1** Extend `src/data/ammunition.ts`: add the four ids to `AMMO_IDS`, extend `effectSchema` with `pierce` (`maxPierces`, per-hit damage falls back to the normal impact formula) and `brittle` (`damageAmp`, `duration`, `radius`); add entries to `ammunition.json`. Unit tests: schema parses, every id in `AMMO_IDS` has a def, `canUseAmmo`/`grantEarnedAmmo` handle the new ids.
- [x] **T8.2** `pierce` strategy in `game/Projectile.ts`: on contact, apply damage normally but do **not** consume the projectile until `maxPierces` contacts or the projectile is spent (rest/timeout logic in `Trebuchet.ts` already ends flights). Must respect the debris cap and the collision-group filtering in `DamageSystem` (a pierced component that dies mid-flight must not break the contact loop). Unit tests + one physics test (pierce through a 3-block wall, expect ≥2 damaged).
- [x] **T8.3** `brittle` strategy: radius-tagged components carry a timed damage multiplier consumed by `DamageSystem.applyHit` (which already reads `materialMultipliers` — add the temporary amp alongside, expiring on a timer, cleared on body removal). Unit tests: amp applies, expires, stacks are not multiplicative (take the max).
- [x] **T8.4** HUD check at 390 px: the ammo strip will show up to 10 chips on level 020. Verify wrap/scroll keeps every chip tappable; fix `src/ui/ui.css` only if needed. Phone-viewport E2E covers this.
- [x] **T8.5** Save compatibility: a `v0.1.0` save (`unlockedAmmo` with the original six ids, stars across 10 levels) loads with the 20-level table; new ammo is granted via the existing `grantEarnedAmmo` path when the reached level qualifies. Unit test with a fixture save.
- [x] **T8.6** `docs/asset-spec.md`: note the four new ammo entries are colour variants of existing meshes (no new GLB); `docs/balance.md`: cost/mass/damage figures and the unlock table (11/13/15/17), replacing the spec §17 stub rows for 13+/15/20 with the agreed expansion schedule.

---

## 3. Levels 11–20

Difficulty ramp continues from 5 → keeps 5 for the back half (MVP tops out at difficulty 5); environments reuse the existing presets only (`countryside_day`, snow, sunset, river-valley terrain) — new environments stay in the backlog. Each level gets `id`, `name`, `difficulty`, `maxAmmo`, `availableAmmo` (must include `stone`), win/lose conditions, and a `requiredStars` value that keeps the select-screen gate monotonic.

Castle authoring: extend `scripts/make-levels.mjs` helpers rather than hand-writing 6,000-line JSON; keep block counts at or below level_010's (perf guard — iPhone FPS on 010 is still an open owner check).

- [x] **T8.7 — level_011 "The Beacon Hills"** (difficulty 3, countryside) — **unlock: Boulder**
  Elevated castle; longer shot demands angle/power correction. Teaches the boulder's mass-vs-range trade. 6 shots, destroy 75%.
- [x] **T8.8 — level_012 "The Watch Line"** (difficulty 3, snow)
  Three towers in a row, mixed stone/wood; throughput and target choice. 6 shots, destroy both outer towers (`destroyTarget`).
- [x] **T8.9 — level_013 "The Iron Gate"** (difficulty 4, countryside) — **unlock: Breach Shot**
  Reinforced-stone gatehouse fronting a wood yard; pierce teaches "thin the wall, then finish it". 6 shots, destroy the gate (`destroySpecific`).
- [x] **T8.10 — level_014 "The Granary"** (difficulty 4, sunset)
  Flammable wood district with a stone storehouse; burn + boulder efficiency puzzle. 5 shots, destroy 80%.
- [x] **T8.11 — level_015 "The Frozen Bastion"** (difficulty 4, snow) — **unlock: Quake Shot**
  Tall single keep; quake → follow-up combo puzzle (amp window rewards fast second shots). 6 shots, destroy the keep (`destroyTarget`).
- [x] **T8.12 — level_016 "Twin Keeps"** (difficulty 5, countryside)
  Two symmetric keeps, one reinforced, one timber; route choice matters. 7 shots, destroy 85% + one keep target.
- [x] **T8.13 — level_017 "The River Crossing"** (difficulty 5, river valley) — **unlock: Wildfire Pot**
  Compound split by a ravine/river gap; area burn clears the near bank before the long shot. 7 shots, destroy 85%.
- [x] **T8.14 — level_018 "The Barracks Lines"** (difficulty 5, sunset)
  Wide low compound, many weak points; ammo-efficiency puzzle (stars reward few shots). 6 shots, destroy 80%.
- [x] **T8.15 — level_019 "The Black Keep"** (difficulty 5, snow)
  All-stone exterior, timber interior; combo puzzle — quake amp + breach pierce, or go around. 7 shots, destroy the keep (`destroyTarget`).
- [x] **T8.16 — level_020 "The Imperial Citadel"** (difficulty 5, countryside) — **finale**
  Gatehouse + twin towers + keep + battlements at the largest block budget ≤ level_010; all ten ammo types available. 9 shots, destroy 90% + keep target.

For each: author JSON, set `parScore`/`maxAmmo`/`difficulty`/`requiredStars`, environment preset, `availableAmmo`, win/lose conditions.

---

## 4. Balance & Validation

- [x] **T8.17** `scripts/balance.mjs` simulated players (careful/casual) for 011–020; targets recorded in `docs/balance.md`: careful ≥ 90% win, casual ≥ 70% win, median shots ≤ `maxAmmo` − 1. No single-shot 3★ paths unless intended (same rules as T6.14).
- [x] **T8.18** Regression: levels 001–010 untouched — their `availableAmmo` lists do not include the new ammo, so old solutions stand. Rerun `balance.mjs` on 004 and 009 (the two retuned in stage 6/7) to confirm figures unchanged.
- [x] **T8.19** Economy check across 20 levels: total earnable ammo points vs. cumulative costs of the four new specials; a 1–2★ player can still finish 020 (spec §11.7 goal).
- [x] **T8.20** E2E: load-and-fire smoke for each new level (reuse the level_010 smoke pattern); memory gate (`tests/e2e/memory.spec.ts`) rerun over all 20 levels — geometry plateau must still hold; phone-viewport touch smoke on level_020 (10-chip ammo strip).
- [x] **T8.21** `scripts/make-thumbnails.mjs` regenerate all 20 thumbnails; level select shows 011–020 with correct star gating.

---

## 5. Release

- [ ] **T8.22** `docs/release-notes.md`: v0.2.0 section (10 levels, 4 ammo, pierce/brittle mechanics); tag `v0.2.0-expansion` **after** the owner playthrough of 011–020, mirroring the MVP process. Deploy happens automatically on merge to `main` (existing Pages workflow).
- [x] **T8.23** ROADMAP.md: add a short post-MVP section pointing at this plan; move the spec §23 "additional ammunition" backlog line to done, keep catapults/ballistae/environments in `docs/backlog.md`.

---

## 6. Gate Checklist

- [x] Level select lists 20 levels; 011–020 each playable start-to-finish in a real browser (desktop + phone viewport).
- [x] Four new ammo unlock at 11/13/15/17, charge ammo points, and their effects behave per §2 (pierce counts, brittle amp expiry).
- [x] A save from `v0.1.0-mvp` loads with stars/progression intact.
- [x] `npm run lint && npm run format:check && npm test && npm run build && npm run test:e2e` all green.
- [x] `docs/balance.md` has figures for all 20 levels; thumbnails regenerated.
- [ ] Owner: human playthrough of 011–020 noted in ROADMAP (may land after the tag decision).

---

## 7. Risks

| Risk | Mitigation |
|---|---|
| `pierce` interacting with a component that dies mid-contact (debris removal inside the contact callback) | Consume contacts defensively: snapshot the hit list before applying; physics test T8.2 covers it. |
| 10 ammo chips overflow the phone HUD | T8.4 explicitly gates 390 px; E2E T8.20. |
| Level 020 perf on already-weak devices | Block budget capped at level_010's count; memory gate rerun (T8.20); iPhone check folds into the existing owner-check list. |
| Brittle amp leaking across shots/levels | Timer owned by `DamageSystem`, cleared on body removal and level teardown; unit-tested. |
| Economy inflation (more levels → more points → everything always affordable) | T8.19 checks cumulative costs vs. earnable points; retune `cost` fields (data-only) if needed. |
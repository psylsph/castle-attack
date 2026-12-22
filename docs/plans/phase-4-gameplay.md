# Stage 4 — Gameplay Loop

**Roadmap:** [ROADMAP.md](../../ROADMAP.md) · **Estimate:** 3 days · **Prerequisites:** Stage 3 gate passed · **Gate:** one JSON-defined level is playable end-to-end — aim, fire, destroy, win/lose evaluated, score + stars awarded, progression persisted across reload.

**Spec references:** §11 (ammunition), §13 (level format), §14 (gameplay loop), §15 (UI), §17 (scoring/progression), §21 Phase 4.

---

## 1. Purpose

Turn the Stage 2–3 prototypes into a complete game loop: data-driven levels, ammunition variety, win/loss evaluation, scoring, stars, unlocks, and persistence — with the full menu → play → result UI flow.

---

## 2. Tasks

### 2.1 Level system — `src/game/LevelLoader.ts` + `src/data/levels/`

- [x] **T4.1** Zod schemas mirroring spec §13 exactly: `Level`, `CastleComponent`, `CastleConnection`, `TerrainDefinition`, `WinCondition`, `LoseCondition`, `Vector3`. Unknown fields rejected in dev, tolerated in prod (log warning).
- [x] **T4.2** `LevelLoader.load(id)`: fetch JSON from `src/data/levels/` (bundled via `import.meta.glob`), validate, then hand to `CastleBuilder` / environment setup. Validation errors surface in the dev overlay with the JSON path of the offending field — never a crash.
- [x] **T4.3** Author `level_001.json` (simple tower, spec §13.1 example expanded into a real playable layout) as the integration test level.
- [x] **T4.4** Environment stub per level: gravity + wind from `environment`, background colour/fog per `background` id (final environments are Stage 5), terrain from `terrain[]` (fixed colliders).

### 2.2 GameState machine — `src/game/GameState.ts`

- [x] **T4.5** Lifecycle: `loading → aiming → flight → evaluating → result`, with `paused` overlay state. Transitions driven by EventBus events (projectile resolved, win/lose met, ammo exhausted).
- [x] **T4.6** Turn resolution: after each shot, wait for physics to settle (all relevant bodies sleeping or N-second timeout) **and** debris to clear, then evaluate. Prevents "won while debris still flying" artefacts.
- [x] **T4.7** Level teardown on retry/next/menu: remove all bodies/meshes, dispose resources, reset progression-in-flight state. Memory check: 10 load/unload cycles, heap returns to baseline (formalised in Stage 7, smoke-tested here).

### 2.3 Ammunition — `src/data/ammunition.json` + `src/game/Projectile.ts`

- [x] **T4.8** Data table from spec §11 (mass, damage multiplier, cost, unlock level, special behaviour id):
  | Ammo | Mass | Mult | Cost | Unlock | Special |
  |---|---:|---:|---:|---|---|
  | stone | 10 | 1.0 | 0 | 1 | — |
  | fire_pot | 8 | 0.8 | 2 | 5 | DoT 10/s × 5 s |
  | plague_barrel | 12 | 0.6 | 3 | 10 | −50% durability 10 s nearby |
  | chain_shot | 15 | 1.2 | 4 | 15 | two 7.5 kg balls + joint |
  | explosive_barrel | 10 | 2.0 | 5 | 20 | radius 100, base 500 dmg |
  | spiked_ball | (TBD) | (TBD) | (TBD) | progression | wood bonus / reinforced penalty |
- [x] **T4.9** `Projectile.ts` spawn per type: collider per spec §9.2 (sphere / cylinder / compound); chain shot = two bodies + revolute/ball joint; fire pot trail = Stage 2 trail reuse (fire visual Stage 5).
- [x] **T4.10** Special behaviours as small strategy objects keyed by id (`AmmoEffect` interface: `onImpact(ctx)`, `onTick(ctx, dt)`), so new ammo never touches core code (spec §17 requirement).
- [x] **T4.11** Ammo picker UI: horizontal strip of owned ammo with counts/costs; disabled state for unaffordable/unlocked; keyboard 1–6 on desktop.
- [x] **T4.12** Economy hooks (spec §11.7): points earned per result (3★=10, 2★=7, 1★=5), costs deducted on use, daily bonus stub (+5, date-gated via SaveStore).

### 2.4 Win/loss & scoring — `src/game/WinLossEvaluator.ts`

- [x] **T4.13** Win conditions (spec §13): `destroyPercentage` (of destructible mass or count — pick mass, document in balance doc), `destroySpecific` (targetIds), `destroyTarget` (isTarget components). All conditions in `winConditions[]` must hold.
- [x] **T4.14** Lose conditions: `ammoDepleted` (no ammo left and castle still standing after settle), `timeExpired` (if `timeLimit`), `castleStable` (settled with < threshold damage — optional, use sparingly).
- [x] **T4.15** Scoring (spec §17): inputs = damage %, shots used, accuracy (hits/shots), time, remaining ammo. Weights in `docs/balance.md`; stars 1–3 from score thresholds per level (`parScore`). Pure function → unit-testable.
- [x] **T4.16** Result screen (spec §15.4): win/lose banner, score, stars (animated fill), damage %, shots, time, unlock notifications, Retry / Next / Menu buttons.

### 2.5 Progression & persistence — `src/game/Progression.ts` + `src/core/SaveStore.ts`

- [x] **T4.17** `SaveStore` interface: `load(): SaveData | null`, `save(data)`, versioned schema + migration hook. Implementation: `localStorage` (decision D9).
- [x] **T4.18** `SaveData`: `{ version, stars: {levelId: n}, ammoPoints, unlockedAmmo[], lastDailyBonus, settings }`.
- [x] **T4.19** Unlock gating per spec §17 table (levels → trebuchet features + ammo). Level select shows locked levels with required stars.
- [x] **T4.20** Settings stub persisted: sound on/off, camera tracking on/off, trajectory guide on/off (spec §10.4 accessibility hooks land here; UI in Stage 5).

### 2.6 UI screens — `src/ui/`

- [x] **T4.21** Main menu (spec §15.1): title, total stars, ammo points, Play, Settings.
- [x] **T4.22** Level select (spec §15.2): grid of level cards — number, name, difficulty, stars earned, locked state. Thumbnails placeholder (grey-box render) until Stage 6 capture script.
- [x] **T4.23** HUD (spec §15.3): level name, pause, score, remaining ammo, selected ammo, power/angle controls (reuse Stage 2 ControlsUI), FIRE. Readable, non-obstructive; mobile layout pass.
- [x] **T4.24** Pause overlay: resume / retry / menu / settings.

### 2.7 Tests

- [x] **T4.25** Vitest: level schema valid/invalid fixtures; scoring function (thresholds, star boundaries); win-condition evaluation against mocked castle stats; ammo cost/economy maths; SaveStore version migration.
- [x] **T4.26** Playwright E2E (first use): menu → level select → play level_001 → fire → result screen appears; reload → stars persist.

---

## 3. File Manifest

`src/game/LevelLoader.ts`, `src/game/GameState.ts`, `src/game/Projectile.ts`, `src/game/WinLossEvaluator.ts`, `src/game/Progression.ts`, `src/core/SaveStore.ts`, `src/data/ammunition.json`, `src/data/levels/level_001.json`, `src/ui/Menu.ts`, `src/ui/LevelSelect.ts`, `src/ui/HUD.ts`, `src/ui/ResultScreen.ts`, `tests/unit/{levels,scoring,progression}.test.ts`, `tests/e2e/loop.spec.ts`.

---

## 4. Verification (the gate)

- [x] level_001 plays end-to-end: load → aim → fire → settle → evaluate → result.
- [x] Winning and losing both reachable (temporarily set threshold 100% to force a loss).
- [x] Stars/score awarded correctly; retry resets the level fully; next-level button works when unlocked.
- [x] Ammo picker respects unlocks/costs; spending persists across reload.
- [x] Invalid level JSON shows a dev error, not a crash.
- [x] E2E test passes; unit tests pass; lint clean.
- [x] Commit `stage-4/gameplay`.

### Gate record (2026-12-22)

`npm run test:e2e` plays the loop in Chrome (win, loss, retry, reload, ammo
spending, pause, broken level, ten restarts). `tests/unit/session.test.ts` plays
both levels and all six ammo types headlessly.

Deviations:

- T4.7 checks geometry, texture and scene-node counts across ten restarts, not the
  JavaScript heap; Stage 7 covers that.
- T4.20: the sound setting is saved but has nothing to control until Stage 5.
- T4.24: settings are reachable from both the menu and the pause overlay.
- A second level (`level_002`) was added so "next level" could be tested. Level
  JSON is generated by `scripts/make-levels.mjs`.
- `castleStable` is implemented as "the castle outlasted a shot".

---

## 5. Risks & Notes

- **Settle detection:** "physics settled" is fuzzy; combine sleeping check + timeout + max-velocity check. Too eager = premature evaluation; too lazy = boring waits. Tune in `docs/balance.md`.
- **Ammo specials balance:** explosive barrel (500 base dmg, radius 100 units) can trivialise levels — its cost (5) and unlock (level 20) are the balance; verify in Stage 6, don't re-tune core damage for it.
- **Chain-shot joint:** two bodies + joint is the most fragile ammo; test tunnelling and joint explosion at high velocity early (T4.9).
- **Don't build the level editor** (spec §23) — JSON files by hand are enough for 10 levels.
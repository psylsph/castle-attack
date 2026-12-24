# Balance

Tuning data for the trebuchet (stage 2, T2.6). Feeds Stage 4 scoring sanity and
Stage 6 level design. All figures from headless simulation of the real rigid-body
mechanism (`src/game/Trebuchet.ts`), 60 Hz fixed step, Rapier, 8 solver iterations.

Release angle for every row below is the default (0° → ~45° launch loft) unless
the row varies it. "Range" = horizontal distance from the pivot to first ground
contact.

## Release-speed measurements

Re-measured in stage 4, after release moved to the exact crossing angle (below).

| Config | Pullback° | CW mass kg | Sling units | Release speed m/s | Apex m | Range m | Preview range m |
|---|---|---|---|---|---|---|---|
| default | 45 | 200 | 100 | 27.66 | 29.43 | 82.09 | 81.68 |
| pullback low | 0 | 200 | 100 | 24.89 | 25.72 | 67.22 | 66.70 |
| pullback 90 | 90 | 200 | 100 | 29.79 | 32.54 | 94.76 | 94.24 |
| pullback high | 180 | 200 | 100 | 30.65 | 33.86 | 100.16 | 99.55 |
| light cw | 45 | 100 | 100 | 28.24 | 30.26 | 85.58 | 85.02 |
| heavy cw | 45 | 500 | 100 | 26.25 | 27.49 | 74.24 | 73.84 |
| short sling | 45 | 200 | 50 | 25.69 | 26.39 | 71.38 | 70.90 |
| long sling | 45 | 200 | 150 | 29.64 | 32.67 | 93.54 | 93.25 |
| release +15° | 45 | 200 | 100 | 20.49 | 24.53 | 35.43 | 35.24 |
| release −15° | 45 | 200 | 100 | 27.30 | 20.54 | 78.06 | 77.46 |
| release +30° | 45 | 200 | 100 | 14.65 | 17.00 | 5.81 | 5.72 |
| release −30° | 45 | 200 | 100 | 20.89 | 13.25 | 42.57 | 42.24 |

## Findings

1. **Release speed is ~independent of counterweight mass** (100→28.24, 200→27.66,
   500→26.25 m/s). The launch is gravity-driven, so a heavier counterweight has
   more driving force *and* proportionally more inertia (Galileo). The slight
   drop at 500 kg is arm inertia + joint losses becoming relatively larger.
   **Gameplay implication:** counterweight mass is *not* a power dial — pullback
   and sling length are. (Stage 4 may repurpose mass for "shot feel" instead.)
2. **Speed rises with pullback** (more counterweight drop): 0°→24.89, 45°→27.66,
   180°→30.65 m/s. Range peaks near 150° and dips slightly by 180°.
3. **Longer sling → faster release** (v = ω·R with larger R): 50→25.69,
   100→27.66, 150→29.64 m/s.
4. **Release angle trades speed against loft.** Releasing early (+30° → φ≈165°)
   means the counterweight has barely fallen → slow (14.65 m/s) + steep → very
   short (5.81 m). Releasing late (−30° → φ≈105°) is faster (20.89) but flat
   (42.57 m). The default (0° → φ≈135°) gives the **maximum speed and optimal
   ~45° loft → longest range (82.09 m)**. Release angle is a fine-trim control,
   not a range control.

## Release timing and trajectory preview (T2.7–T2.9, revised in stage 4)

- **Release point.** The arm turns about 7° per physics step. Releasing on the
  first step past the release angle made range jump by up to 13 m between
  neighbouring power settings, so some distances could not be hit. The shot now
  leaves at the exact release angle, with the arm speed interpolated within the
  step.
- **Preview.** The release is found by swinging a throwaway copy of the machine
  (about 1 ms, cached per setting) and the arc is integrated from there. This
  replaces a speed formula that was up to 44% wrong at ±30° release. Predicted
  range is within 0.7 m at every setting in the table above.

## Damage model (stage 3, T3.7–T3.10)

Spec §9.4 "suggested initial model", implemented in `src/game/DamageSystem.ts`:

```
impactEnergy = 0.5 · projectileMass · min(impactSpeed, V_MAX)²
damage       = impactEnergy · materialDamageMult · projectileDamageMult
```

`impactSpeed` is the projectile velocity captured on the physics step *before*
the collision step (a post-solve read would miss the impact — the shot may have
stopped or bounced). Only PROJECTILE ↔ castle-component collision pairs count
(collision-group filter); hits with `impactEnergy < minImpactEnergy` are
tlancing contacts and are ignored. Components within `splashRadius` of the
impact point take `splashFactor` of the direct damage (T3.8).

Stage 6 raised `projectileDamageMult` to 0.05, so a default shot now deals about
206 and stone breaks in 2 hits. The stage 3 figures below are kept for reference.

With the stage-3 defaults (`projectileDamageMult = 0.03`, 10 kg projectile) and
the release speeds above, a default shot (28.73 m/s → 4127 J) deals **~124
damage per direct hit**. Impact speed is approximated by release speed
(same-elevation target); the real capture varies with trajectory geometry:

| Material | HP | Direct hits to destroy |
|---|---:|---:|
| Glass | 50 | 1 |
| Wood | 100 | 1 |
| Stone | 300 | 3 |
| Reinforced stone | 600 | 5 |
| Iron | 1000 | 9 |

Stone — the primary castle material — cracks visibly before it breaks:
hit 1 → 176/300 (damaged, ≤ ⅔), hit 2 → 52/300 (critical, ≤ ⅓), hit 3 →
destroyed. Splash (25%) chips neighbours and accelerates collapse.

`V_MAX = 60 m/s` clamps extreme velocities (spec §9.4 balancing limit): the
observed max release is 33 m/s, so normal shots are never clamped — only
pathologically accelerated projectiles (e.g. a long free-fall) hit the cap
(18000 J → 540 damage). All `materialDamageMult` values are currently 1.0 (the
stage-4 tuning hook); HP is the only per-material differentiator for now.

Health states (spec §8.4, `healthStateFor`): healthy > ⅔ · damaged > ⅓ ·
critical > 0 · destroyed ≤ 0. Stage 3 expresses them as grey-box tint
darkening (`STATE_TINT_FACTOR`: 1.0 / 0.72 / 0.5 / 0.35); crack textures and
mesh swaps arrive in stage 5.

## Physics limits (spec §19.2)

- Observed max release speed ≈ **33 m/s** (pullback 180°). Projectile CCD is on;
  ground is a 1 m-thick static slab — no tunnelling observed at these speeds.
- Solver iterations: **8** (joints stable at all counterweight masses tested).
- Active bodies during a shot: 5 (frame, arm, counterweight, projectile, ground)
  — well under any debris budget; castle debris (Stage 3) adds more.

## Destruction and collapse (stage 3, T3.11–T3.15)

A destroyed component pushes live neighbours away with an impulse of
`destroyedMass · blastSpeed · (1 − distance / blastRadius)`. Headless sweep on the
150-block tower: surviving blocks that fell more than 3 m after 8 default shots,
for debris seeds 1 and 2:

| `blastSpeed` / `blastRadius` | Fallen | Result |
|---|---:|---|
| 2 m/s / 2.5 m | 11, 18 | wall slumps, tower mostly stands |
| 4 m/s / 2.5 m | 30, 21 | partial |
| 4 m/s / 3.5 m | 32, 29 | partial |
| 6 m/s / 2.5 m | 1, 22 | unreliable |
| **6 m/s / 3.5 m** | **46, 46** | collapses by shot 3–4 (chosen) |
| 8 m/s / 3.5 m | 48, 37 | no gain |

A neighbour's speed after a blast is capped at 12 m/s. Without the cap, several
components breaking together threw blocks 80 m.

Performance baseline, 4 default shots (`node scripts/gate3.mjs`, which opens `/?level=tower`; 1280×720, headless
Chrome on the desktop GPU, vsync off):

| Measure | Desktop | Phone |
|---|---:|---|
| Minimum FPS (0.5 s window) | 1009 | not measured |
| Worst single frame | 23.3 ms | not measured |
| Peak debris (cap 120) | 20 | not measured |
| Peak awake bodies | 163 | not measured |
| Peak draw calls | 330 | not measured |


## Tuning constants (in code)

| Constant | File | Value |
|---|---|---|
| `RELEASE_ARM_BASE_DEG` | `src/game/Trebuchet.ts` | 135 (→ ~45° loft at releaseAngle 0) |
| `LOADED_ARM_MIN/MAX_DEG` | `src/game/Trebuchet.ts` | 180 / 220 (pullback → loaded angle) |
| `SETTLE_TIMEOUT` | `src/game/Trebuchet.ts` | 2.0 s (re-hold cap; see reset note) |
| Projectile mass / radius | `src/game/Trebuchet.ts` | 10 kg / 0.25 m |
| `projectileDamageMult` (default) | `src/game/DamageSystem.ts` | 0.05 (0.03 until stage 6) |
| `maxImpactVelocity` (V_MAX) | `src/game/DamageSystem.ts` | 60 m/s |
| `minImpactEnergy` | `src/game/DamageSystem.ts` | 100 J |
| `splashRadius` / `splashFactor` | `src/game/DamageSystem.ts` | 2 m / 0.25 |
| `blastSpeed` / `blastRadius` | `src/game/DestructionSystem.ts` | 6 m/s / 3.5 m |
| `RELEASE_TIMEOUT` | `src/game/Trebuchet.ts` | 15 s (backstop if the shot never rests) |
| `projAngularDamping` | `src/game/Trebuchet.ts` | 1.0 |

**Reset note:** a steep early release leaves the arm + pendulum counterweight
oscillating past any velocity epsilon, so re-hold uses a 2 s settle timeout after
the projectile comes to rest (guarantees the trebuchet reloads for the next shot).

## Gameplay (stage 4)

**Ruined** means destroyed, or moved more than 1.5 m from where it stood. Shots
break few blocks outright and gravity does the rest, so win conditions and score
use ruined mass, not destroyed count.

**Score** (max 10,000) = 6000 · ruined fraction + 2000 · ammo left + 1500 ·
accuracy + 500 · time left. Time runs over 180 s, or the level's limit. A shot is
on target only if the castle is the first thing it strikes. Stars: any win 1,
≥ 75% of par 2, ≥ par 3 (default par 7000).

**Settling** (T4.6): a shot is judged once the trebuchet has reloaded and all
blocks and debris have been slower than 0.4 m/s for 0.5 s, with no fire still
burning, or after 8 s. Stationary debris does not hold it up. Shots take about
7–12 s from firing to the next decision.

**Ammo choices the spec left open:**

- Explosion radius is 3 m. The spec's "100 units" is 1 m at the sling's scale,
  smaller than a block's neighbours.
- Plague barrel's "50% durability" doubles damage taken. Its 10 s count only while
  a shot is in play, otherwise it would expire while the player aims.
- Spiked ball: 14 kg, 1.1×, wood 1.5×, reinforced stone 0.5×, cost 3, level 3.
- Wind is an acceleration (m/s²) on the projectile until it first lands.

**Economy:** every win pays its star reward, including replays. Ammo is paid for on
firing. Ammo unlocks on *reaching* a level number, i.e. completing the one before.
Unlock levels changed in stage 6 (see below).

## Visuals and performance (stage 5)

The same run as the stage 3 baseline, on the finished art (production build,
1280×720, desktop GPU, vsync off):

| Measure | Stage 4 grey-box | Stage 5 | Phone |
|---|---:|---:|---|
| Minimum FPS | 1313 | 1855 | 60 (iPhone) |
| Worst single frame | 12.7 ms | 13.2 ms | not measured |
| Peak draw calls | 334 | 76 | not measured |

- **Phone:** lowest reading seen by the player on an iPhone, 2026-12-22 (model not
  recorded). Target 30. The other phone rows were not read.
- **Draw calls:** castle pieces are instanced per model and damage state.
- **Warm-up:** drawing one frame with the hidden effects shown at level load removed
  a 41 ms stall when the first shot left the sling. Compiling shaders was not enough.
- **Size:** models 1.0 MB, textures 0.4 MB, whole first load 3.3 MB. Ready to play in
  0.8 s at 50 Mbit/s (0.5 s locally); target 3 s.
- **Particles:** at most 1000 alive (350 on touch devices, 40% of that with reduced
  motion); the oldest are reused first.
- **Touch devices** skip normal maps and use a 1024² shadow map.

**Assist** (spec §10.4) suggests the power whose predicted arc strikes the front wall
half-way up, under a standing target. Aiming at the target itself knocks it off but
leaves the tower. Headless, it wins level 1 in 3 shots and level 2 in 2.

## Levels (stage 6)

Playtest feedback after stage 5: "a little too hard". `node scripts/balance.mjs`
plays each level with stone only and measures it. Every player aims at the suggested
power plus an error: *careful* up to 5°, *casual* up to 20° (3–4 m of range). Before
the changes a casual player won level 1 in 33% of runs. These are simulated players;
only people can judge whether the curve feels right.

| Level | Shots | Goal | Careful wins | Casual wins | Casual shots, median |
|---|---:|---|---:|---:|---:|
| 1 First Strike | 6 | 40% | 100% | 93% | 4 |
| 2 Over the Wall | 6 | banner + 30% | 100% | 100% | 2 |
| 3 Twin Towers | 8 | 2 banners | 100% | 93% | 5 |
| 4 Mixed Fortifications | 7 | 50% | 100% | 93% | 4 |
| 5 Fire From Above | 8 | 45% | 100% | 100% | 4 |
| 6 Windward Keep | 9 | 40%, headwind 1.2 m/s² | 100% | 86% | 4 |
| 7 The Reinforced Wall | 7 | banner + 25% | 100% | 100% | 3 |
| 8 Precision Shot | 9 | 3 banners | 100% | 93% | 5 |
| 9 Plague Works | 10 | 45% | 100% | 86% | 4 |
| 10 The Grand Fortress | 12 | banner + 38% | 100% | 93% | 10 |

14 runs per player and level. No level needs special ammo.

**What made it easier:** stronger shots (stone breaks in 2 hits, not 3), lower goals,
more shots, a hint before the first shot, and Retry keeping the last aim.

**Castle hills:** the levels 4 and 9 castles stand on solid hills, like the rest of
the scenery (see Settings below). Remasured 2026-12-23 with 14 runs: level 4 is
unchanged (casual 93%, median 4 shots); level 9 keeps its 86% casual wins after one
reinforced row was removed, but the median shots to win fell from 6 to 4 (the table
above carries the new figure). A stubborn player, who re-aims at the same spot,
finishes level 4 in 3 shots and level 9 in 6.

**Ammo unlocks** differ from spec §17, whose levels 15 and 20 do not exist: spiked ball
3, fire pot 5, chain shot 7, plague barrel 9, explosive barrel 10. Saves from before
the change are given what they have earned when the game loads.

**Fire pot** was no better than a stone on level 5, so it now burns at 24/s over 2.6 m
(was 10/s over 1.6 m). Median careful shots there: 5 with stone, 3 with fire. Plague
on level 9 took casual wins from 83% to 100%, measured with 9 shots allowed.

**Stars needed** for level *n* are at most *n* − 1, so one star each is always enough.

**Assist fix:** it aimed at turrets beside the firing line, which no shot can reach, and
ignored walls in the way. It now considers only what stands on the line.

**Finale performance** (254 pieces, desktop GPU, vsync off): minimum 751 FPS, worst
frame 15.5 ms, 101 draw calls. Not measured on a phone.

**Counterweight** (unlocked at level 5) now also sets damage: ×0.92 at 100 kg, ×1 at the
standard 200 kg, ×1.25 at 500 kg, in exchange for up to 8 m of range. ×1.75 and ×1.375
were tried: careful players then won levels 7 and 9 with one shot every time. At ×1.25
that is still true of level 9, whose goal could rise if playtests find it too easy.
Measure with `--counterweight 500`.

**Fine aim:** Power and Release have − and + buttons: one degree a tap, repeating while held.

**Settings:** the spec's desert was dropped after playtesting; castles belong in green,
hilly country near rivers. Every setting now has higher hills and a river across the field
at x ≈ 27, well short of every castle (x ≥ 57), so it does not affect play. It is drawn
only: the physics ground is flat, and a shot landing there splashes and vanishes.

## Expansion: levels 11–20 (stage 8)

`node scripts/balance.mjs --runs 14 level_011 …`, stone only, 2026-12-24. Median shots
count wins. The script now uses two processes unless told otherwise (`--jobs`).

| Level | Shots | Goal | Careful wins | Careful median | Casual wins | Casual median |
|---|---:|---|---:|---:|---:|---:|
| 11 The Beacon Hills | 6 | 75% | 100% | 4 | 86% | 3.5 |
| 12 The Watch Line | 6 | 2 banners | 100% | 5 | 71% | 5 |
| 13 The Iron Gate | 6 | 30% of the gate | 100% | 2 | 86% | 4 |
| 14 The Granary | 5 | 70% | 100% | 3 | 71% | 4 |
| 15 The Frozen Bastion | 6 | banner + 55% | 100% | 2 | 86% | 4 |
| 16 Twin Keeps | 7 | banner + 60% | 93% | 4 | 100% | 5.5 |
| 17 The River Crossing | 7 | 85% | 100% | 3 | 79% | 4 |
| 18 The Barracks Lines | 6 | 55% | 93% | 5 | 79% | 6 |
| 19 The Black Keep | 7 | banner + 45% | 100% | 2 | 71% | 4 |
| 20 The Imperial Citadel | 12 | banner + 60% | 100% | 6 | 71% | 8 |

Targets: careful ≥ 90%, casual ≥ 70%, median ≤ shots − 1. All met except the casual
median on level 18, which is one shot over. No level needs special ammo.

**Goals differ from the plan** on 13 (30% of the gate), 14 (70%, was 80%), 16 (60%, was
85%), 18 (55%, was 80%) and 20 (60% and 12 shots, was 90% and 9): stone could not reach
the planned figures often enough. Levels 15 and 19 also ask for some ruin, not only the
banner. Level 11 steps back to difficulty 3 after the finale of the first ten.

**Mounds:** most of these castles have a small hill per building, so knocked-off blocks
roll away and count as ruined. Keep neighbouring mounds about the same height: the
assist aims at a fraction of the castle's height above its lowest block, and uneven
mounds make it aim into the hillside. Farther castles (x ≥ 68) are easier for a player
with a shaky aim, because range changes less per degree of power up there.

**Hills no longer shake castles down.** Blocks resting on a hill's many-sided hull never
settled. Left alone for a minute, level 4 crept 1.4 m and drafts of 16 and 20 fell by
themselves. A flat box now carries the castle. This touches two released levels, measured
again: level 4 careful 100%, casual 86% (was 93%); level 9 careful 100%, casual 100% (was
86%). With 14 runs, those are differences of one and two games.

### New ammo

| Ammo | Mass | Damage | Cost | Level | Behaviour |
|---|---:|---:|---:|---:|---|
| Boulder | 22 kg | 0.9 | 1 | 11 | leaves at 92% speed, so about 15% less range |
| Breach shot | 12 kg | 1.2 | 3 | 13 | flies through 2 pieces, keeping 85% speed each time |
| Quake shot | 14 kg | 1.0 | 4 | 15 | +50% damage taken for 8 s within 4 m |
| Wildfire pot | 8 kg | 0.8 | 4 | 17 | burns at 36/s for 3 s within 4.5 m |

These follow the MVP's unlocks at 3, 5, 7, 9 and 10; spec §17's levels 13+, 15 and 20 are
superseded.

- **Launch speed** (`launchSpeed`) is new: mass alone never changes the launch, so a
  boulder would have had no drawback. The aiming arc and the assist follow it.
- **Quake's 8 s start when its own shot has settled.** A shot takes about 5 s to land and
  as long again to settle, so a clock started on impact ran out before the next hit. About
  3 s are left when the following shot lands: it helps one shot, not two. Quake and plague
  do not multiply; the stronger counts.

**Economy:** a one-star player earns 5 points a level, 95 before level 20 without daily
bonuses or replays. One of each special costs 29, one of each new kind 12. Stone is free
and wins every level, so nobody can get stuck.

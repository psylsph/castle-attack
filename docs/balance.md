# Balance

Tuning data for the trebuchet (stage 2, T2.6). Feeds Stage 4 scoring sanity and
Stage 6 level design. All figures from headless simulation of the real rigid-body
mechanism (`src/game/Trebuchet.ts`), 60 Hz fixed step, Rapier, 8 solver iterations.

Release angle for every row below is the default (0° → ~45° launch loft) unless
the row varies it. "Range" = horizontal distance from the pivot to first ground
contact.

## Release-speed measurements

| Config | Pullback° | CW mass kg | Sling units | Release speed m/s | Apex m | Range m |
|---|---|---|---|---|---|---|
| default | 45 | 200 | 100 | 28.73 | 29.25 | 88.79 |
| pullback low | 0 | 200 | 100 | 25.67 | 25.75 | 71.50 |
| pullback high | 180 | 200 | 100 | 33.01 | 34.14 | 115.88 |
| light cw | 45 | 100 | 100 | 29.31 | 30.29 | 92.17 |
| heavy cw | 45 | 500 | 100 | 26.90 | 27.26 | 78.16 |
| short sling | 45 | 200 | 50 | 26.68 | 26.25 | 77.11 |
| long sling | 45 | 200 | 150 | 30.78 | 32.45 | 101.30 |
| release +30° | 45 | 200 | 100 | 15.09 | 17.64 | 7.47 |
| release −30° | 45 | 200 | 100 | 22.59 | 13.11 | 45.40 |

## Findings

1. **Release speed is ~independent of counterweight mass** (100→29.31, 200→28.73,
   500→26.90 m/s). The launch is gravity-driven, so a heavier counterweight has
   more driving force *and* proportionally more inertia (Galileo). The slight
   drop at 500 kg is arm inertia + joint losses becoming relatively larger.
   **Gameplay implication:** counterweight mass is *not* a power dial — pullback
   and sling length are. (Stage 4 may repurpose mass for "shot feel" instead.)
2. **Speed rises with pullback** (more counterweight drop): 0°→25.67, 45°→28.73,
   180°→33.01 m/s. Monotonic; pullback is the primary power control.
3. **Longer sling → faster release** (v = ω·R with larger R): 50→26.68,
   100→28.73, 150→30.78 m/s.
4. **Release angle trades speed against loft.** Releasing early (+30° → φ≈165°)
   means the counterweight has barely fallen → slow (15.09 m/s) + steep → very
   short (7.47 m). Releasing late (−30° → φ≈105°) is faster (22.59) but flat
   (45.40 m). The default (0° → φ≈135°) gives the **maximum speed and optimal
   ~45° loft → longest range (88.79 m)**. Release angle is a fine-trim control,
   not a range control.

## Trajectory-preview calibration (T2.7–T2.9)

The preview (decision D5, spec §10.3) is an approximation of the simulated shot.
Release speed is estimated as

```
drop  = armShort · (sin φ_release − sin φ_loaded)     // counterweight hook drop
ω    ≈ sqrt(2 · g · drop) / armShort                  // mass-independent (Galileo)
v     = R_sling · ω · PREVIEW_CALIBRATION             // R_sling = 6 + slingLength
```

with `PREVIEW_CALIBRATION = 1.39` (folds in the spherical-joint counterweight
swing + joint losses; `Trebuchet.ts`). Launch direction is the clockwise tangent
at release (elevation = φ_release − 90°).

**Fit quality** (predicted vs measured release speed):

| Config | Predicted m/s | Measured m/s | Error |
|---|---|---|---|
| default | 28.63 | 28.73 | **0.3%** ✓ |
| pullback low | 25.63 | 25.67 | 0.2% ✓ |
| pullback high | 35.44 | 33.01 | 7.4% |
| light cw | 28.63 | 29.31 | 2.3% ✓ |
| heavy cw | 28.63 | 26.90 | 6.4% |
| short sling | 26.57 | 26.68 | 0.4% ✓ |
| long sling | 30.69 | 30.78 | 0.3% ✓ |
| release +30° | 20.09 | 15.09 | 33% ✗ |
| release −30° | 32.51 | 22.59 | 44% ✗ |

- **Within ~10% at default and across the standard operating range** (T2.9
  acceptance: "~10% of range at default settings" — met, 0.3% on speed).
- **Known limitation:** extreme release trims (|releaseAngle| > ~15°) overestimate
  speed by up to ~44%. The arm's angular velocity at extreme release points does
  not follow `sqrt(drop)` because the spherical-jointed counterweight is a coupled
  pendulum (its swing phase feeds back on the arm). Acceptable for a prototype
  preview; a refinement (lookup table over release angle) is a Stage 5+ option.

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

Performance baseline, 4 default shots (`node scripts/gate3.mjs`, 1280×720, headless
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
| `PREVIEW_CALIBRATION` | `src/game/Trebuchet.ts` | 1.39 |
| `RELEASE_ARM_BASE_DEG` | `src/game/Trebuchet.ts` | 135 (→ ~45° loft at releaseAngle 0) |
| `LOADED_ARM_MIN/MAX_DEG` | `src/game/Trebuchet.ts` | 180 / 220 (pullback → loaded angle) |
| `SETTLE_TIMEOUT` | `src/game/Trebuchet.ts` | 5.0 s (re-hold cap; see reset note) |
| Projectile mass / radius | `src/game/Trebuchet.ts` | 10 kg / 0.25 m |
| `projectileDamageMult` (default) | `src/game/DamageSystem.ts` | 0.03 |
| `maxImpactVelocity` (V_MAX) | `src/game/DamageSystem.ts` | 60 m/s |
| `minImpactEnergy` | `src/game/DamageSystem.ts` | 100 J |
| `splashRadius` / `splashFactor` | `src/game/DamageSystem.ts` | 2 m / 0.25 |
| `blastSpeed` / `blastRadius` | `src/game/DestructionSystem.ts` | 6 m/s / 3.5 m |
| `RELEASE_TIMEOUT` | `src/game/Trebuchet.ts` | 15 s (backstop if the shot never rests) |
| `projAngularDamping` | `src/game/Trebuchet.ts` | 1.0 |
| `STATE_TINT_FACTOR` (healthy/damaged/critical/destroyed) | `src/game/DamageSystem.ts` | 1.0 / 0.72 / 0.5 / 0.35 |

**Reset note:** a steep early release leaves the arm + pendulum counterweight
oscillating past any velocity epsilon, so re-hold uses a 5 s settle timeout after
the projectile comes to rest (guarantees the trebuchet reloads for the next shot).
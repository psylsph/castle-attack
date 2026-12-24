# Asset Specification

Dimensional contract between the physics simulation (grey-box) and the final 3D
art. **The art must match these numbers** so visuals stay aligned with colliders.
See "Model and texture pipeline" at the end for how the art is built.

Coordinate system (all assets): **+X is the firing direction** (toward the
target), **+Y is up**, the machine stands at the origin. Units are **metres**
unless a parameter is explicitly in "units" (see §Trebuchet → Sling).

---

## Trebuchet

Reference implementation: `src/game/Trebuchet.ts` (physics),
`src/render/TrebuchetView.ts` (models). Physics decision
**D4**: real rigid-body simulation, not animation.

### Coordinate conventions

| Item | Value |
|---|---|
| Firing direction | +X |
| Swing plane | X–Y (arm rotates about the **Z** axis) |
| Pivot point | `(0, 5, 0)` — 5 m above ground |
| Arm angle φ | Angle of the long-arm direction (pivot → sling end) from +X, CCW-positive |

### Frame (fixed body)

| Part | Dimensions (m) | Position |
|---|---|---|
| Base slab | 4.0 (X) × 0.3 (Y) × 3.0 (Z) | centred `(0, 0.15, 0)`; footprint 4 × 3 m |
| Side supports ×2 | 0.3 × 0.3 cross-section, 5.0 tall | at `Z = ±1.2`, ground → pivot height |
| Pivot | — | `(0, 5, 0)`, axis along Z |

> The grey-box uses two vertical **side supports** (the arm + counterweight swing
> *between* them at Z=0, so they never strike them). The final art may render them
> as A-frames, but must keep the supports **outside** the swing plane
> (`|Z| ≥ ~1.0`) and within the 4 × 3 m footprint.

### Arm (dynamic body)

| Item | Value |
|---|---|
| Total length | 8.0 m — **long end 6.0 m** (pivot → sling), **short end 2.0 m** (pivot → counterweight); pivot at 1/4 from the short end |
| Cross-section | 0.3 × 0.3 m |
| Long end (sling attach) | arm-local `(+4, 0, 0)` |
| Short end (counterweight) | arm-local `(−4, 0, 0)` |
| Pivot (revolute joint anchor) | arm-local `(−2, 0, 0)` |

**Origin note (deliberate deviation from spec §7.3):** the arm *body* origin sits
at the **geometric centre** (4 m from each end), not at the pivot. Rationale: a
symmetric collider centred on the body origin puts the centre of mass at the
origin (clean, predictable rotational dynamics), and the grey-box/GLB mesh is
then centred on the body origin so `syncRender` needs no offset. The physics is
identical to a pivot origin (the centre of mass simply orbits the pivot at 2 m).
**The final arm GLB must be authored with its origin at the geometric centre**;
the pivot is a known point 2 m toward the short end.

### Counterweight (dynamic body)

| Item | Value |
|---|---|
| Box | 1.0 (X) × 1.5 (Y) × 1.0 (Z) m |
| Origin | **top hook** (spec §7.3 ✓); collider hangs below the origin (Y offset −0.75) |
| Joint | spherical joint at the arm's short end (hangs + swings like a real hinged weight) |
| Mass | parameterised **100–500 kg**, default 200 (set via collider mass, not geometry) |

### Projectile

| Item | Value |
|---|---|
| Shape | sphere, radius **0.25 m** |
| Mass | **10 kg** (stone ball, spec §11.1) |
| Collider | simple sphere (spec §9.2 — never use visual geometry as the collider) |

### Sling

| Item | Value |
|---|---|
| Model | cord from the long-arm end (radius 6.0 m) to the projectile, which sits in a pouch at the sling tip |
| Length | parameterised **50–150 units**, default 100. **1 unit = 1 cm** → 0.5–1.5 m, default 1.0 m |
| Projectile radius | placed at `(6.0 + slingLengthMetres)` from the pivot, along the arm direction |

> The plan's earlier "2 m pouch" figure is superseded by the spec §10.1
> parameterised length (50–150 units). Final art: a cord + pouch mesh whose tip
> tracks the projectile; the grey-box renders the sling as a single line.

### Physics ↔ visual contract

- Every moving part's visual transform is driven by its rigid body
  (`TrebuchetView.update()`); physics and visuals share one transform source.
- Colliders are simplified primitives (boxes/sphere), **never** the render mesh.
- Author each GLB to match the body frame documented above.

---

## Model and texture pipeline (stage 5)

Both scripts run headless and overwrite their outputs, so edit the scripts rather
than the GLBs. `$B` is the Blender 5.3 binary; the optional argument writes a
contact sheet.

```
$B -b --factory-startup -P blender/scripts/textures.py
$B -b --factory-startup -P blender/scripts/build_assets.py -- preview.png
```

| Output | Contents |
|---|---|
| `public/assets/models/{castle,trebuchet,ammo,scenery}.glb` | geometry, UVs and material *names* |
| `public/assets/textures/*.jpg` | 256² tiles, one tile per metre; `_n` normal, `_damaged`, `_critical` |
| `src/data/assetCatalog.json` | model id → file, triangles, materials (generated) |
| `blender/siege-assets.blend` | the built scene, for looking at |

- Materials live in `src/render/materials.ts`, one shared material per name.
- **Castle models fill a unit cube** centred on the origin and are stretched by the
  component's `scale`, so they always match the collider. `roof` pairs with the
  `pyramid` collider hint; everything else uses `box`.
- **Ammo** and `sling_pouch` are authored at 1 m radius. Barrels are 1.3 radii
  half-height, matching `BARREL_HALF_HEIGHT`.
- **Stage 8 ammo** adds no GLB. `modelOf` in `ammunition.json` borrows a model and
  `color` tints it: boulder ← stone, breach shot ← chain shot, quake shot ← spiked
  ball, wildfire pot ← fire pot.
- **Scenery** has its origin at ground level.

## Licences

- Models and textures: generated by the scripts above; nothing third-party.
- Sounds: synthesised at runtime by `src/audio/synth.ts`; there are no audio files.
- Font: Almendra, SIL Open Font License 1.1, via `@fontsource/almendra`.

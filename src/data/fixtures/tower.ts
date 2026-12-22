import type { CastleComponent } from '../../game/types';

/**
 * Stage 3 gate tower fixture (T3.13).
 *
 * A script-generated 150-block grey-box tower: a stepped stone ziggurat with
 * wooden beam buttresses. The trebuchet stands at the origin and fires toward
 * +X, so the tower is placed downrange at {@link TOWER_ORIGIN_X}.
 *
 * Shape rationale (plan §4): every ziggurat layer is a square grid fully
 * supported by the layer below it and blocks are perfectly aligned with no
 * initial penetration, so the tower stands stable at rest (bodies settle and
 * sleep). Destroying a lower layer removes the support for everything above,
 * so the tower collapses plausibly under projectile fire.
 */

/** Downrange offset of the tower axis from the trebuchet (which fires +X). */
export const TOWER_ORIGIN_X = 45;

/** Ziggurat layer sizes, bottom → top. 7²+6²+…+1² = 140 stone blocks. */
const LAYER_SIZES = [7, 6, 5, 4, 3, 2, 1] as const;

/** Wooden buttress grid flanking the base: z = ±4, x = −2..+2 → 10 blocks. */
const BUTTRESS_X = [-2, -1, 0, 1, 2] as const;
const BUTTRESS_Z = [-4, 4] as const;

function block(
  id: string,
  x: number,
  y: number,
  z: number,
  material: CastleComponent['material'],
  health: number,
): CastleComponent {
  return {
    id,
    model: 'block',
    position: { x, y, z },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    material,
    health,
    physics: { bodyType: 'dynamic', collider: 'box' },
    isTarget: false,
  };
}

/**
 * Build the 150-block gate tower: 140 stone ziggurat blocks + 10 wooden
 * buttress blocks. Component ids are unique (`stone_n` / `wood_n`).
 */
export function buildTowerFixture(): CastleComponent[] {
  const components: CastleComponent[] = [];
  let n = 0;

  // Stepped stone ziggurat: layer `layer` is a `size`×`size` grid centred on
  // the tower axis, one block tall, resting exactly on the layer below.
  LAYER_SIZES.forEach((size, layer) => {
    const half = (size - 1) / 2;
    const y = layer + 0.5;
    for (let gx = 0; gx < size; gx += 1) {
      for (let gz = 0; gz < size; gz += 1) {
        components.push(
          block(
            `stone_${n}`,
            TOWER_ORIGIN_X + (gx - half),
            y,
            gz - half,
            'stone',
            300,
          ),
        );
        n += 1;
      }
    }
  });

  // Wooden beam buttresses flanking the base at ground level, touching the
  // 7×7 base edge — the "mixed wood beams" of the gate scene.
  for (const bz of BUTTRESS_Z) {
    for (const bx of BUTTRESS_X) {
      components.push(
        block(`wood_${n}`, TOWER_ORIGIN_X + bx, 0.5, bz, 'wood', 100),
      );
      n += 1;
    }
  }

  return components;
}
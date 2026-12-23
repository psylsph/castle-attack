/**
 * Stage 4 — whole levels played headlessly (T4.5–T4.10): fire → settle →
 * evaluate → result, both outcomes, and each ammo type through real physics.
 */
import { describe, expect, it } from 'vitest';
import { PHYSICS_STEP } from '../../src/core/GameLoop';
import { loadAmmunition, type AmmoId } from '../../src/data/ammunition';
import { loadMaterials } from '../../src/data/materials';
import { suggestPower } from '../../src/game/assist';
import { LevelLoader, type Level } from '../../src/game/LevelLoader';
import { integrateBallistic } from '../../src/game/TrajectoryPreview';
import { LevelSession, type LevelResult } from '../../src/game/LevelSession';
import { ruinedFraction } from '../../src/game/WinLossEvaluator';

const loader = LevelLoader.bundled();
const materials = loadMaterials();
const ammo = loadAmmunition();

/** Small repeatable generator for debris launches. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

interface Game {
  session: LevelSession;
  result: () => LevelResult | null;
  /** Fire and run until the next decision; returns simulated seconds. */
  shoot: () => number;
}

async function play(
  id: string,
  change: (level: Level) => void = () => undefined,
): Promise<Game> {
  const level = structuredClone(loader.load(id));
  change(level);
  const session = await LevelSession.create(level, {
    materials,
    ammo,
    random: seeded(7),
  });
  let result: LevelResult | null = null;
  session.eventBus.on('level:finished', (r) => {
    result = r;
  });
  for (let i = 0; i < 60; i += 1) session.step(PHYSICS_STEP);
  return {
    session,
    result: () => result,
    shoot: () => {
      expect(session.fire()).toBe(true);
      let steps = 0;
      while (
        session.state.phase !== 'aiming' &&
        session.state.phase !== 'result'
      ) {
        session.step(PHYSICS_STEP);
        steps += 1;
        if (steps > 40 / PHYSICS_STEP) throw new Error('shot never resolved');
      }
      return steps * PHYSICS_STEP;
    },
  };
}

/** Set the power whose previewed arc passes nearest a point, as a player would. */
function aimAt(session: LevelSession, x: number, y: number): void {
  let best = { pullbackDeg: 45, miss: Infinity };
  for (let pullbackDeg = 0; pullbackDeg <= 180; pullbackDeg += 3) {
    session.trebuchet.setConfig({ pullbackDeg });
    const { position, velocity } = session.trebuchet.getPredictedRelease();
    const arc = integrateBallistic(position, velocity, -9.81, 1 / 60, 600, 0);
    const miss = Math.min(...arc.map((p) => Math.hypot(p.x - x, p.y - y)));
    if (miss < best.miss) best = { pullbackDeg, miss };
  }
  session.trebuchet.setConfig({ pullbackDeg: best.pullbackDeg });
}

describe('playing a level', () => {
  it.each([
    { id: 'level_001', x: 67.5, y: 5 },
    { id: 'level_002', x: 75, y: 5 },
  ])(
    '$id can be won with aimed stone shots',
    async ({ id, x, y }) => {
      const game = await play(id);
      expect(game.session.status().ruinedMass).toBe(0);
      aimAt(game.session, x, y);
      const waits: number[] = [];
      while (game.result() === null) waits.push(game.shoot());
      const result = game.result();
      console.log(
        id,
        JSON.stringify(result),
        waits.map((w) => w.toFixed(1)),
      );
      expect(result?.won).toBe(true);
      expect(result?.stars).toBeGreaterThanOrEqual(1);
      expect(game.session.fire()).toBe(false); // finished
      game.session.dispose();
    },
    30_000,
  );

  it('is lost when the ammo runs out', async () => {
    const game = await play('level_001', (level) => {
      level.maxAmmo = 1;
      level.winConditions = [{ type: 'destroyPercentage', threshold: 100 }];
    });
    game.shoot();
    expect(game.result()).toMatchObject({ won: false, stars: 0, shotsUsed: 1 });
    game.session.dispose();
  });

  it('is lost when time runs out while aiming, but not while paused', async () => {
    const game = await play('level_001', (level) => {
      level.timeLimit = 3;
      level.loseConditions = [{ type: 'timeExpired' }];
    });
    game.session.state.setPaused(true);
    for (let i = 0; i < 300; i += 1) game.session.step(PHYSICS_STEP);
    expect(game.result()).toBeNull();
    expect(game.session.fire()).toBe(false);
    game.session.state.setPaused(false);
    for (let i = 0; i < 180; i += 1) game.session.step(PHYSICS_STEP);
    expect(game.result()?.won).toBe(false);
    game.session.dispose();
  });
});

describe('counterweight', () => {
  it('hits harder the heavier it is, at the same spot', async () => {
    const firstHit = async (counterweightMass: number): Promise<number> => {
      const { session, shoot } = await play('level_001');
      session.trebuchet.setConfig({ counterweightMass });
      aimAt(session, 67.5, 5);
      let damage = 0;
      session.eventBus.on('component:damaged', ({ hp, maxHp }) => {
        if (damage === 0) damage = maxHp - hp;
      });
      session.eventBus.on('component:destroyed', ({ metadata }) => {
        if (damage === 0) damage = metadata.maxHp;
      });
      shoot();
      session.dispose();
      return damage;
    };
    const light = await firstHit(100);
    const heavy = await firstHit(500);
    expect(light).toBeGreaterThan(0);
    expect(heavy).toBeGreaterThan(light);
  }, 30_000);
});

describe('castle hills', () => {
  it.each(['level_004', 'level_009'])(
    '%s stands still on its hill',
    async (id) => {
      const { session } = await play(id);
      const [hill] = session.level.environment.terrain;
      expect(hill?.collider).toBe('hill');
      for (let i = 0; i < 180; i += 1) session.step(PHYSICS_STEP);
      for (const [name, c] of session.castle.components) {
        const start = session.level.castle.components.find(
          (part) => part.id === name,
        );
        expect(start).toBeDefined();
        const at = c.body.translation();
        expect(Math.abs(at.y - (start?.position.y ?? 0))).toBeLessThan(0.1);
        expect(Math.abs(at.x - (start?.position.x ?? 0))).toBeLessThan(0.1);
      }
      session.dispose();
    },
    30_000,
  );
});

describe('assist', () => {
  it.each(loader.ids)(
    'its suggested power wins %s',
    async (id) => {
      const game = await play(id);
      const { session } = game;
      const before = session.trebuchet.getConfig();
      const powers: number[] = [];
      while (game.result() === null) {
        const power = suggestPower(session);
        expect(power).not.toBeNull();
        powers.push(power ?? 0);
        // Asking must not move the machine.
        if (powers.length === 1) {
          expect(session.trebuchet.getConfig()).toEqual(before);
        }
        session.trebuchet.setConfig({ pullbackDeg: power ?? 0 });
        game.shoot();
      }
      console.log(id, 'assist', powers, JSON.stringify(game.result()));
      expect(game.result()?.won).toBe(true);
      session.dispose();
    },
    30_000,
  );
});

describe('ammunition in play', () => {
  it.each(Object.keys(ammo) as AmmoId[])(
    '%s flies, hits and resolves',
    async (id) => {
      const game = await play('level_001', (level) => {
        level.winConditions = [{ type: 'destroyPercentage', threshold: 100 }];
      });
      const { session } = game;
      const bodies = session.physics.bodyCount;
      session.selectAmmo(id);
      let hit = false;
      session.eventBus.on('projectile:impact', ({ componentId }) => {
        hit ||= componentId !== null;
      });
      const wait = game.shoot();
      let lost = 0;
      let destroyed = 0;
      for (const c of session.castle.components.values()) {
        lost += c.metadata.maxHp - c.metadata.hp;
        if (!c.destroyed) {
          const p = c.body.translation();
          expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
          expect(Math.abs(p.x)).toBeLessThan(150); // no joint explosion
        } else destroyed += 1;
      }
      console.log(
        id,
        'hp lost',
        lost.toFixed(0),
        'destroyed',
        destroyed,
        'wait',
        wait.toFixed(1),
      );
      expect(hit).toBe(true);
      expect(lost).toBeGreaterThan(0);
      // The chain-shot partner is cleaned up with the shot.
      expect(session.physics.bodyCount).toBe(
        bodies -
          session.castle.destroyedCount +
          session.destruction.debrisCount,
      );
      session.dispose();
    },
    30_000,
  );
});

describe('session queries (T7.1)', () => {
  it('reports ammo, elapsed time and castle status', async () => {
    const game = await play('level_001');
    const { session } = game;
    expect(session.selectedAmmo).toBe('stone');
    expect(session.shotsUsed).toBe(0);
    const maxAmmo = session.ammoLeft;
    expect(maxAmmo).toBeGreaterThan(0);
    expect(session.elapsed).toBeGreaterThan(0); // 60 warm-up steps ran
    expect(session.burning).toEqual([]);
    expect(session.weakened).toEqual([]);
    expect(ruinedFraction(session.status())).toBe(0);
    game.shoot();
    expect(session.shotsUsed).toBe(1);
    expect(session.ammoLeft).toBe(maxAmmo - 1);
    expect(ruinedFraction(session.status())).toBeGreaterThanOrEqual(0);
    session.dispose();
  });
});

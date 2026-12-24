/**
 * Plays levels headlessly, as players of different skill, to measure difficulty.
 *
 * Usage: node scripts/balance.mjs [--runs 10] [--ammo stone] [--counterweight 200] [level_001 ...]
 *
 * `--ammo quake_shot,stone` fires the listed kinds in turn, over and over.
 * `--players careful,casual` plays only those. `--open` ignores the goals, fires
 * every shot and lists the ruined % after each: use it to choose a goal.
 *
 * Physics only, so it is all CPU: two processes by default, `--jobs 8` for speed.
 *
 * Every player aims with the suggested power, plus an error drawn afresh for each
 * shot. "careful" is off by up to 5°, "casual" by up to 20° (3–4 m of range),
 * and "stubborn" never touches the controls. The levels are split between
 * processes. A run is repeatable: seeds are fixed.
 */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PLAYERS = { careful: 5, casual: 20, stubborn: null };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: 'string', default: '10' },
    ammo: { type: 'string', default: 'stone' },
    counterweight: { type: 'string', default: '200' },
    players: { type: 'string', default: Object.keys(PLAYERS).join(',') },
    open: { type: 'boolean', default: false },
    jobs: { type: 'string', default: '2' },
  },
});

function seeded(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

async function worker() {
  const vite = await createServer({
    root: ROOT,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    // Never touch the dev server's own dependency cache.
    cacheDir: `node_modules/.vite-balance/${process.pid}`,
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const load = (path) => vite.ssrLoadModule(path);
  const [{ LevelLoader }, { LevelSession }, { suggestPower }, A, M] =
    await Promise.all([
      load('/src/game/LevelLoader.ts'),
      load('/src/game/LevelSession.ts'),
      load('/src/game/assist.ts'),
      load('/src/data/ammunition.ts'),
      load('/src/data/materials.ts'),
    ]);
  const loader = LevelLoader.bundled();
  const options = { ammo: A.loadAmmunition(), materials: M.loadMaterials() };

  const play = async ({ id, player, seed, ammo, counterweightMass, open }) => {
    const random = seeded(seed + 1);
    const level = structuredClone(loader.load(id));
    if (open) {
      // More than everything, so that no shot ends the level early.
      level.winConditions = [{ type: 'destroyPercentage', threshold: 101 }];
    }
    const ruined = [];
    const session = await LevelSession.create(level, {
      ...options,
      random,
    });
    let result = null;
    session.eventBus.on('level:finished', (r) => (result = r));
    for (let i = 0; i < 60; i += 1) session.step(1 / 60);
    const settled = session.status().ruinedMass;
    session.trebuchet.setConfig({ counterweightMass });
    const kinds = ammo.split(',');
    const spread = PLAYERS[player];
    while (result === null) {
      const kind = kinds[session.shotsUsed % kinds.length];
      if (kind !== session.selectedAmmo) session.selectAmmo(kind);
      if (spread !== null) {
        const best = suggestPower(session) ?? 45;
        const power = best + (random() * 2 - 1) * spread;
        session.trebuchet.setConfig({
          pullbackDeg: Math.min(180, Math.max(0, Math.round(power))),
        });
      }
      if (!session.fire()) throw new Error(`${id}: could not fire`);
      while (session.state.phase !== 'aiming' && result === null) {
        session.step(1 / 60);
      }
      const { ruinedMass, totalMass } = session.status();
      ruined.push(Math.round((100 * ruinedMass) / totalMass));
    }
    session.dispose();
    return { id, player, settled, ruined, ...result };
  };
  process.on('message', async (job) => {
    if (job === null) {
      await vite.close();
      process.exit(0);
    }
    process.send(await play(job));
  });
  process.send(loader.ids);
}

async function main() {
  const runs = Number(values.runs);
  const count = Math.max(
    1,
    Math.min(Number(values.jobs) || 1, availableParallelism() - 2),
  );
  const results = [];
  let jobs = null;
  const next = (child) => child.send(jobs.shift() ?? null);
  await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise((done, fail) => {
          const child = fork(fileURLToPath(import.meta.url), {
            env: { ...process.env, BALANCE_WORKER: '1' },
          });
          child.on('message', (message) => {
            if (Array.isArray(message)) {
              const ids = positionals.length > 0 ? positionals : message;
              jobs ??= ids.flatMap((id) =>
                values.players.split(',').flatMap((player) =>
                  // Without aiming error every run is the same but for debris.
                  Array.from(
                    { length: player === 'stubborn' ? 2 : runs },
                    (_, seed) => ({
                      id,
                      player,
                      seed,
                      ammo: values.ammo,
                      counterweightMass: Number(values.counterweight),
                      open: values.open,
                    }),
                  ),
                ),
              );
            } else results.push(message);
            next(child);
          });
          child.on('exit', (code) =>
            code === 0 ? done() : fail(new Error(`worker exit ${code}`)),
          );
        }),
    ),
  );
  const mean = (rows, key) =>
    rows.reduce((sum, r) => sum + r[key], 0) / rows.length;
  const table = Object.entries(
    Object.groupBy(results, (r) => `${r.id} ${r.player}`),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, rows]) => {
      const wins = rows.filter((r) => r.won);
      return {
        run: key,
        'won %': Math.round((100 * wins.length) / rows.length),
        'shots to win': wins
          .map((r) => r.shotsUsed)
          .sort()
          .join(' '),
        stars: wins
          .map((r) => r.stars)
          .sort()
          .join(' '),
        'ruined %': Math.round(mean(rows, 'damagePercent')),
        score: Math.round(mean(rows, 'score')),
        settled: Math.max(...rows.map((r) => r.settled)),
      };
    });
  if (values.open) {
    for (const [key, rows] of Object.entries(
      Object.groupBy(results, (r) => `${r.id} ${r.player}`),
    ).sort(([a], [b]) => a.localeCompare(b))) {
      console.log(key);
      rows[0].ruined.forEach((_, shot) => {
        const after = rows.map((r) => r.ruined[shot]).sort((a, b) => b - a);
        console.log(`  after ${shot + 1}:`, after.join(' '));
      });
    }
    return;
  }
  console.table(table);
}

await (process.env.BALANCE_WORKER === undefined ? main() : worker());

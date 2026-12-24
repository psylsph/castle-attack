/**
 * Stage 3 browser gate (plan §4): fires default shots at the 150-block tower in
 * real Chrome and checks stability, collapse, FPS, the debris cap and errors.
 * Repeated-shot behaviour is covered faster by tests/unit/collapse.test.ts.
 *
 * Usage: node scripts/gate3.mjs [screenshotDir]   (needs `npm run dev`)
 * Run it alone: anything else using the GPU distorts the FPS figure.
 */
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const URL = process.env.SIEGE_URL ?? 'http://localhost:5173/?level=tower&debug';
const SHOTS = 4;
const shotDir = process.argv[2];

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=vulkan',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--disable-gpu-vsync',
    '--disable-frame-rate-limit',
  ],
});

let pass = true;
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => window.siegeDebug !== undefined);
  await page.waitForTimeout(3000); // settle and sleep

  const survey = () =>
    page.evaluate(() => {
      const d = window.siegeDebug.session;
      window.__start ??= new Map(
        [...d.castle.components].map(([id, c]) => [id, c.body.translation()]),
      );
      let awake = 0;
      let nan = 0;
      let fallen = 0;
      for (const [id, c] of d.castle.components) {
        if (c.destroyed) continue;
        const t = c.body.translation();
        const s = window.__start.get(id);
        if (!Number.isFinite(t.x + t.y + t.z)) nan += 1;
        if (!c.body.isSleeping()) awake += 1;
        // Same measure as collapse.test.ts: a one-course slump is no collapse.
        if (s.y - t.y > 3) fallen += 1;
      }
      return {
        awake,
        nan,
        fallen,
        destroyed: d.castle.destroyedCount,
        debris: d.destruction.debrisCount,
        bodies: d.physics.bodyCount,
      };
    });
  const screenshot = async (name) => {
    if (shotDir === undefined) return;
    await page.evaluate(() => {
      const { cameraRig, session } = window.siegeDebug;
      // Borrow a Vector3 from the page; the module's THREE is not global.
      cameraRig.trackPoint(
        session.trebuchet.getProjectilePosition().set(81, 6, 0),
        1,
        30,
      );
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(shotDir, `gate3-${name}.png`) });
  };

  const initial = await survey();
  console.log('initial', JSON.stringify(initial));
  await page.evaluate(() => window.siegeDebug.perf.clear());

  const perf = [];
  for (let i = 1; i <= SHOTS; i += 1) {
    await page.evaluate(() => window.siegeDebug.session.fire());
    await page.waitForFunction(
      () => window.siegeDebug.session.state.phase === 'aiming',
      null,
      { timeout: 25000 },
    );
    perf.push(
      ...(await page.evaluate(() => {
        const samples = window.siegeDebug.perf.toArray();
        window.siegeDebug.perf.clear();
        return samples;
      })),
    );
    console.log(`shot ${i}`, JSON.stringify(await survey()));
  }
  await screenshot('collapsed');
  await page.waitForTimeout(10000); // debris lifetime (8 s) + settling
  const final = await survey();
  console.log('final', JSON.stringify(final));

  const max = (key) => Math.max(...perf.map((s) => s[key]));
  const minFps = Math.min(...perf.map((s) => s.fps));
  console.log(
    'perf',
    JSON.stringify({
      samples: perf.length,
      minFps: Math.round(minFps),
      worstFrameMs: +max('worstFrameMs').toFixed(1),
      maxDebris: max('debris'),
      maxAwake: max('awake'),
      maxDrawCalls: max('drawCalls'),
    }),
  );

  const checks = {
    'tower at rest and asleep before firing':
      initial.awake <= 2 && initial.nan === 0,
    'components destroyed': final.destroyed > 0,
    'tower collapsed (≥30 surviving blocks fell >3 m)': final.fallen >= 30,
    'FPS ≥ 50 throughout': minFps >= 50,
    'debris ≤ 120': max('debris') <= 120,
    'debris despawned': final.debris === 0,
    'body count = baseline − destroyed':
      final.bodies === initial.bodies - final.destroyed,
    'no NaN': final.nan === 0,
    'bodies sleep afterwards': final.awake <= 2,
    'no console errors': errors.length === 0,
  };
  for (const [name, ok] of Object.entries(checks)) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    pass &&= ok;
  }
  if (errors.length > 0) console.log(errors);
} finally {
  await browser.close();
}
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exitCode = pass ? 0 : 1;

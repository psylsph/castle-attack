/**
 * Stage 7 perf measurement (T7.4): cold-cache first load, then FPS while a
 * chosen level is shot at, against a production build. Perf samples need the
 * dev overlay, which `?debug` enables in production (the only way to read
 * FPS on a real phone).
 *
 * Usage: SIEGE_URL=http://localhost:4173 LEVEL=level_010 SHOTS=5 \
 *        node scripts/measure-perf.mjs
 * Run it alone: anything else using the GPU distorts the FPS figure.
 */
import { chromium } from '@playwright/test';

const base = process.env.SIEGE_URL ?? 'http://localhost:4173';
const level = process.env.LEVEL ?? 'level_010';
const shots = Number(process.env.SHOTS ?? 5);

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

try {
  // ---------------------------------------------------- cold-cache load time
  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const page = await context.newPage();
    await page.goto(base, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.siegeDebug !== undefined, {
      timeout: 30_000,
    });
    const load = await page.evaluate(() => {
      const resources = performance.getEntriesByType('resource');
      return {
        readyMs: Math.round(performance.now()),
        bytes: resources.reduce((sum, r) => sum + (r.transferSize ?? 0), 0),
        requests: resources.length,
      };
    });
    console.log('first load', JSON.stringify(load));
    await context.close();
  }

  // ------------------------------------------------------- FPS during shots
  {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    });
    const errors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}/?debug`);
    await page.waitForFunction(() => window.siegeDebug !== undefined);
    await page.evaluate(async (id) => {
      await window.siegeDebug.openLevel(id);
    }, level);
    await page.waitForTimeout(3000); // settle and sleep
    await page.evaluate(() => window.siegeDebug.perf.clear());

    const perf = [];
    // A spread of pullbacks so some shots reach the castle and collapse it.
    const powers = [60, 90, 120, 150, 180, 45, 75, 105, 135, 165];
    for (let i = 0; i < shots; i += 1) {
      const fired = await page.evaluate(
        async (pullback) => {
          const { session } = window.siegeDebug;
          session.trebuchet.setConfig({ pullbackDeg: pullback });
          return session.fire();
        },
        powers[i % powers.length],
      );
      if (!fired) break;
      await page.waitForFunction(
        () =>
          ['aiming', 'result'].includes(window.siegeDebug.session.state.phase),
        null,
        { timeout: 30_000 },
      );
      perf.push(
        ...(await page.evaluate(() => {
          const samples = window.siegeDebug.perf.toArray();
          window.siegeDebug.perf.clear();
          return samples;
        })),
      );
      const status = await page.evaluate(() => {
        const d = window.siegeDebug.session;
        const s = d.status();
        return {
          ruined: Math.round((s.ruinedMass / s.totalMass) * 100),
          debris: d.destruction.debrisCount,
          phase: d.state.phase,
        };
      });
      console.log(`shot ${i + 1}`, JSON.stringify(status));
      if (status.phase === 'result') break;
    }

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
    const pass = minFps >= 30 && max('debris') <= 120 && errors.length === 0;
    console.log(
      pass ? 'RESULT: PASS (≥30 FPS floor, cap, no errors)' : 'RESULT: FAIL',
    );
    if (errors.length > 0) console.log(errors);
    process.exitCode = pass ? 0 : 1;
  }
} finally {
  await browser.close();
}

/**
 * Stage 7 (T7.6): every level loaded and unloaded, twice. The geometry count
 * rises on the first pass and then plateaus — shared asset geometries upload
 * to the GPU when a model is first drawn and are cached on purpose (the
 * per-level disposal is exact, proven by the restart test in loop.spec.ts).
 * The second pass must not grow the counters further, and the JS heap after
 * a forced GC must stay within 10% of baseline.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SAVE_KEY = 'siege-by-trebuchet.save';

/** Seed progress before the page's first script runs (no daily-bonus shift). */
async function seedSave(page: Page): Promise<void> {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  const save = {
    version: 1,
    stars: {},
    ammoPoints: 0,
    unlockedAmmo: ['stone'],
    lastDailyBonus: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    settings: { sound: true, cameraTracking: true, trajectoryGuide: true },
  };
  await page.addInitScript(
    ([key, value]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    },
    [SAVE_KEY, JSON.stringify(save)] as const,
  );
}

/** The parts of the running app these tests look at. */
interface MemoryApp {
  openLevel(id: string): Promise<void>;
  scene: {
    scene: { children: unknown[] };
    renderer: {
      info: { memory: { geometries: number; textures: number } };
    };
  };
}

interface Counters {
  geometries: number;
  textures: number;
  nodes: number;
}

/** Two frames so freshly drawn geometry is counted. */
async function counters(page: Page): Promise<Counters> {
  return page.evaluate(async () => {
    const app = (window as unknown as { siegeDebug: MemoryApp }).siegeDebug;
    for (let i = 0; i < 2; i += 1) {
      await new Promise((done) => requestAnimationFrame(done));
    }
    const info = app.scene.renderer.info;
    return {
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      nodes: app.scene.scene.children.length,
    };
  });
}

async function load(page: Page, id: string): Promise<void> {
  await page.evaluate(async (level) => {
    const app = (window as unknown as { siegeDebug: MemoryApp }).siegeDebug;
    await app.openLevel(level);
  }, id);
  await counters(page);
}

/** JS heap after a forced garbage collection (Chrome only; the config uses it). */
async function usedHeap(page: Page, cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage');
  return page.evaluate(
    () =>
      (
        performance as unknown as {
          memory?: { usedJSHeapSize: number };
        }
      ).memory?.usedJSHeapSize ?? 0,
  );
}

test('ten levels load and unload without leaking', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  await seedSave(page);
  await page.goto('/');
  await page.waitForFunction(() => 'siegeDebug' in window);
  const cdp = await context.newCDPSession(page);
  const ids = [
    'level_001',
    'level_002',
    'level_003',
    'level_004',
    'level_005',
    'level_006',
    'level_007',
    'level_008',
    'level_009',
    'level_010',
  ];

  await load(page, 'level_001');
  const baseHeap = await usedHeap(page, cdp);

  // First pass: new models upload their shared geometry as they appear.
  for (const id of ids) await load(page, id);
  const plateau = await counters(page);

  // Second pass: everything is cached, so the counters must hold.
  for (const id of ids) await load(page, id);
  const final = await counters(page);
  expect(final.geometries).toBeLessThanOrEqual(plateau.geometries);
  expect(final.textures).toBeLessThanOrEqual(plateau.textures);
  expect(final.nodes).toBe(plateau.nodes);

  const finalHeap = await usedHeap(page, cdp);
  expect(finalHeap).toBeLessThanOrEqual(baseHeap * 1.1);
});

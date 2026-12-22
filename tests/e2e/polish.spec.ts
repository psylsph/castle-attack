/** Stage 5 gate: sound, settings, environments and effects in a real browser. */
import { expect, test, type Page } from '@playwright/test';

/** The parts of the running app these tests look at. */
interface DebugApp {
  audio: { running: boolean; played: Map<string, number> };
  effects: { activeCount: number; budget: number };
  loader: { raw: Map<string, object> };
  openLevel(id: string): Promise<void>;
}

/** Enough of the camera to ask where a point lands on the screen. */
interface ViewApp {
  cameraRig: {
    camera: {
      position: {
        clone(): {
          set(
            x: number,
            y: number,
            z: number,
          ): { project(camera: unknown): { x: number } };
        };
      };
    };
  };
}

/** Runs in the page, so it can use nothing from this file. */
const sounds = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(() => {
    const app = (window as unknown as { siegeDebug: DebugApp }).siegeDebug;
    return Object.fromEntries(app.audio.played);
  });

async function ready(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      problems.push(m.text());
    }
  });
  await page.goto('/');
  await page.waitForFunction(() => 'siegeDebug' in window);
  return problems;
}

test('sounds start with the first click and follow the shot', async ({
  page,
}) => {
  const problems = await ready(page);
  expect(await sounds(page)).toEqual({});
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: /First Strike/ }).click();
  await page.getByRole('button', { name: 'Fire', exact: true }).click();
  await expect
    .poll(async () => Object.keys(await sounds(page)), { timeout: 15_000 })
    .toEqual(
      expect.arrayContaining([
        'click',
        'creak',
        'release',
        'flight',
        'stone_impact',
      ]),
    );
  const { active, budget } = await page.evaluate(() => {
    const { effects } = (window as unknown as { siegeDebug: DebugApp })
      .siegeDebug;
    return { active: effects.activeCount, budget: effects.budget };
  });
  expect(active).toBeGreaterThan(0);
  expect(active).toBeLessThanOrEqual(budget);
  expect(problems).toEqual([]);
});

test('sound off is silent, volume and assist are remembered', async ({
  page,
}) => {
  await ready(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Sound').uncheck();
  await page.getByLabel('Volume').fill('30');
  await page.getByLabel('Suggest how hard to pull').check();
  const before = await sounds(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: /First Strike/ }).click();
  await expect(page.getByText(/^try \d+°$/)).toBeVisible();
  await page.getByRole('button', { name: 'Fire', exact: true }).click();
  await page.waitForTimeout(2500);
  expect(await sounds(page)).toEqual(before);
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Sound')).not.toBeChecked();
  await expect(page.getByLabel('Volume')).toHaveValue('30');
});

test('turning the phone keeps the castle in view', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await ready(page);
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: /First Strike/ }).click();
  await expect(page.getByText('6 shots left')).toBeVisible();
  const castleX = (): Promise<number> =>
    page.evaluate(() => {
      const { cameraRig } = (window as unknown as { siegeDebug: ViewApp })
        .siegeDebug;
      const { camera } = cameraRig;
      const at = camera.position.clone().set(69, 4, 0);
      return at.project(camera).x;
    });
  expect(Math.abs(await castleX())).toBeLessThan(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => Math.abs(await castleX())).toBeLessThan(1);
});

test('every environment loads from the level file', async ({ page }) => {
  const problems = await ready(page);
  for (const id of ['river_valley', 'snow_day', 'sunset', 'countryside_day']) {
    await page.evaluate(async (background) => {
      const app = (window as unknown as { siegeDebug: DebugApp }).siegeDebug;
      const level = structuredClone(app.loader.raw.get('level_001')) as {
        environment: { background: string };
      };
      level.environment.background = background;
      app.loader.raw.set('level_001', level);
      await app.openLevel('level_001');
      await new Promise((done) => requestAnimationFrame(done));
    }, id);
    await expect(page.getByText('6 shots left')).toBeVisible();
  }
  expect(problems).toEqual([]);
});

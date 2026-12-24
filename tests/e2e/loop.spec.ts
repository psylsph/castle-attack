/**
 * Stage 4 gate (T4.26): the whole loop through the real UI — menu, level
 * select, playing, both outcomes, saving, and a broken level.
 */
import { expect, test, type Page } from '@playwright/test';

const SAVE_KEY = 'siege-by-trebuchet.save';

/** Seed progress before the page's first script runs, but not on reloads. */
async function seedSave(page: Page, change: object): Promise<void> {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  const save = {
    version: 1,
    stars: {},
    ammoPoints: 0,
    unlockedAmmo: ['stone'],
    // Already claimed today, so the daily bonus does not shift the numbers.
    lastDailyBonus: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    settings: { sound: true, cameraTracking: true, trajectoryGuide: true },
    ...change,
  };
  await page.addInitScript(
    ([key, value]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    },
    [SAVE_KEY, JSON.stringify(save)] as const,
  );
}

async function openLevel(page: Page, name: RegExp): Promise<void> {
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name }).click();
  await expect(
    page.getByRole('button', { name: 'Fire', exact: true }),
  ).toBeEnabled();
}

/** Fire until the result screen appears. */
async function playOut(page: Page, maxShots: number): Promise<void> {
  const fire = page.getByRole('button', { name: 'Fire', exact: true });
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  for (let shot = 0; shot < maxShots; shot += 1) {
    await fire.click();
    await expect(fire).toBeDisabled();
    await expect(retry.or(page.locator('.fire:enabled'))).toBeVisible({
      timeout: 40_000,
    });
    if (await retry.isVisible()) return;
  }
  throw new Error('level never finished');
}

test('win level 1, keep the stars after a reload, go to level 2', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await seedSave(page, {});
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(
    page.getByRole('button', { name: /Over the Wall/ }),
  ).toBeDisabled();
  await page.getByRole('button', { name: /First Strike/ }).click();
  await playOut(page, 6);

  await expect(page.getByRole('heading', { name: 'Victory' })).toBeVisible();
  await expect(page.getByText(/Ammo points/)).toBeVisible();
  await page.getByRole('button', { name: 'Next level' }).click();
  await expect(page.getByText('Over the Wall')).toBeVisible();
  await expect(page.getByText('6 shots left')).toBeVisible();

  await page.reload();
  await expect(page.getByText(/^[123] of 60 stars/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('lose by missing every shot, then retry a clean level', async ({
  page,
}) => {
  await seedSave(page, {});
  await page.goto('/');
  await page.waitForFunction(
    () => (window as unknown as DebugWindow).siegeDebug !== undefined,
  );
  // Two shots prove the same as five and save half a minute.
  await page.evaluate(() => {
    const raw = (window as unknown as DebugWindow).siegeDebug?.loader.raw;
    raw?.set('level_001', { ...(raw.get('level_001') as object), maxAmmo: 2 });
  });
  await openLevel(page, /First Strike/);
  await page.getByRole('slider', { name: 'Power' }).fill('0'); // falls short
  await playOut(page, 2);
  await expect(
    page.getByRole('heading', { name: 'The castle stands' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Next/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('2 shots left')).toBeVisible();
  await expect(page.getByText(/^0% ruined/)).toBeVisible();
});

test('ammo costs points, saved at once; locked ammo is not offered', async ({
  page,
}) => {
  await seedSave(page, {
    ammoPoints: 3,
    unlockedAmmo: ['stone', 'fire_pot', 'plague_barrel'],
  });
  await page.goto('/');
  await openLevel(page, /First Strike/);
  await expect(page.getByRole('button', { name: /Explosive/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Fire Pot/ }).click();
  await page.keyboard.press('Space');
  await expect(page.getByText('1 point', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/1 ammo point$/)).toBeVisible();
  await openLevel(page, /First Strike/);
  await expect(page.getByRole('button', { name: /Fire Pot/ })).toBeDisabled();
});

test('pause stops the level; settings stick', async ({ page }) => {
  await seedSave(page, {});
  await page.goto('/');
  await openLevel(page, /First Strike/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Show the aiming arc').uncheck();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(
    page.getByRole('button', { name: 'Fire', exact: true }),
  ).toBeEnabled();
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Show the aiming arc')).not.toBeChecked();
});

test('plus and minus buttons fine-tune the aim', async ({ page }) => {
  await seedSave(page, {});
  await page.goto('/');
  await openLevel(page, /First Strike/);
  const power = page.getByRole('slider', { name: 'Power' });
  const more = page.getByRole('button', { name: 'More power' });
  await more.click();
  await expect(power).toHaveValue('46');
  await page.getByRole('button', { name: 'Less power' }).click();
  await expect(power).toHaveValue('45');
  await page.getByRole('button', { name: 'Less release' }).click();
  await expect(page.getByRole('slider', { name: 'Release' })).toHaveValue('-1');

  await more.dispatchEvent('click'); // as a keyboard or screen reader does
  await expect(power).toHaveValue('46');

  await more.hover();
  await page.mouse.down();
  await expect.poll(() => power.inputValue().then(Number)).toBeGreaterThan(50);
  await page.mouse.up();
  const released = await power.inputValue();
  await page.waitForTimeout(300);
  await expect(power).toHaveValue(released);

  await power.fill('180');
  await more.click();
  await expect(power).toHaveValue('180');
  await page.getByRole('button', { name: 'Fire', exact: true }).click();
  await expect(more).toBeDisabled();
});

/** The running app, reached through its debug handle. */
interface DebugApp {
  openLevel(id: string): Promise<void>;
  loader: { raw: Map<string, unknown> };
  scene: {
    scene: { children: unknown[] };
    renderer: { info: { memory: { geometries: number; textures: number } } };
  };
}
interface DebugWindow {
  siegeDebug?: DebugApp;
}

test('restarting a level ten times leaves nothing behind', async ({ page }) => {
  await seedSave(page, {});
  await page.goto('/');
  await openLevel(page, /First Strike/);
  const measure = () =>
    page.evaluate(async () => {
      const app = (window as unknown as DebugWindow).siegeDebug;
      if (app === undefined) throw new Error('app not ready');
      await app.openLevel('level_001');
      // Two frames: geometry is counted once it has been drawn.
      for (let i = 0; i < 2; i += 1) {
        await new Promise((done) => requestAnimationFrame(done));
      }
      const { geometries, textures } = app.scene.renderer.info.memory;
      return { geometries, textures, nodes: app.scene.scene.children.length };
    });
  const first = await measure();
  let last = first;
  for (let i = 0; i < 10; i += 1) last = await measure();
  expect(last).toEqual(first);
});

test('a broken level shows what is wrong instead of crashing', async ({
  page,
}) => {
  await seedSave(page, {});
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await page.waitForFunction(
    () => (window as unknown as DebugWindow).siegeDebug !== undefined,
  );
  await page.evaluate(() => {
    const raw = (window as unknown as DebugWindow).siegeDebug?.loader.raw;
    raw?.set('level_002', {
      ...(raw.get('level_002') as object),
      maxAmmo: 'lots',
    });
  });
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: /Unreadable level/ }).click();
  await expect(page.getByText(/maxAmmo: /)).toBeVisible();
  await page.getByRole('button', { name: 'Back to levels' }).click();
  await page.getByRole('button', { name: /First Strike/ }).click();
  await expect(page.getByText('6 shots left')).toBeVisible();
});

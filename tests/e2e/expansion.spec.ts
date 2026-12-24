/** Stage 8 (T8.4, T8.20): levels 11–20 load and fire; ten ammo chips on a phone. */
import { expect, test, type Page } from '@playwright/test';

const SAVE_KEY = 'siege-by-trebuchet.save';
const LEVEL_IDS = Array.from(
  { length: 20 },
  (_, i) => `level_${String(i + 1).padStart(3, '0')}`,
);
const AMMO = [
  'stone',
  'fire_pot',
  'plague_barrel',
  'spiked_ball',
  'chain_shot',
  'explosive_barrel',
  'boulder',
  'breach_shot',
  'quake_shot',
  'wildfire_pot',
];

interface DebugWindow {
  siegeDebug: { openLevel(id: string): Promise<unknown> };
}

/** One star on each of the first `cleared` levels, everything affordable. */
async function start(page: Page, cleared: number): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  const save = {
    version: 1,
    stars: Object.fromEntries(LEVEL_IDS.slice(0, cleared).map((id) => [id, 1])),
    ammoPoints: 100,
    unlockedAmmo: AMMO,
    lastDailyBonus: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    settings: { sound: false, cameraTracking: true, trajectoryGuide: true },
  };
  await page.addInitScript(
    ([key, value]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    },
    [SAVE_KEY, JSON.stringify(save)] as const,
  );
  await page.goto('/');
  await page.waitForFunction(() => 'siegeDebug' in window);
  return errors;
}

test('level select lists twenty levels and gates them by stars', async ({
  page,
}) => {
  await start(page, 10);
  await page.getByRole('button', { name: 'Play' }).click();
  const cards = page.locator('.level-card');
  await expect(cards).toHaveCount(20);
  await expect(cards.nth(10)).toBeEnabled();
  await expect(cards.nth(11)).toBeDisabled();
  await expect(cards.nth(19)).toContainText('Needs 19 stars');
});

test('levels 11 to 20 load and take a shot', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await start(page, 19);
  const fire = page.getByRole('button', { name: 'Fire', exact: true });
  for (const id of LEVEL_IDS.slice(10)) {
    await page.evaluate(
      (level) =>
        (window as unknown as DebugWindow).siegeDebug
          .openLevel(level)
          .then(() => undefined),
      id,
    );
    await expect(fire).toBeEnabled();
    await fire.click();
    await expect(fire).toBeDisabled();
    await expect(fire).toBeEnabled({ timeout: 40_000 }); // the shot resolved
  }
  expect(errors).toEqual([]);
});

test('phone: all ten ammo chips can be tapped on level 20', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const errors = await start(page, 19);
  await page.getByRole('button', { name: 'Play' }).tap();
  await page.getByRole('button', { name: /Imperial Citadel/ }).tap();
  const chips = page.locator('.ammo');
  await expect(chips).toHaveCount(10);
  for (let i = 0; i < 10; i += 1) {
    await chips.nth(i).tap();
    await expect(chips.nth(i)).toHaveAttribute('aria-pressed', 'true');
    const box = await chips.nth(i).boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  }
  await page.getByRole('button', { name: 'Fire', exact: true }).tap();
  await expect(page.getByText('11 shots left')).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

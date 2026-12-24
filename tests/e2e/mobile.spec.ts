/** Stage 7 (T7.3): a phone-shaped, touch-only smoke test of the whole loop. */
import { expect, test, type Page } from '@playwright/test';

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

test('phone viewport: the canvas renders and touch controls fire the shot', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await seedSave(page);
  await page.goto('/');
  await page.waitForFunction(() => 'siegeDebug' in window);

  // The canvas fills the phone screen.
  const canvas = page.locator('#game');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(300);
  expect(box!.height).toBeGreaterThan(700);

  // Menu → level select → level, all by tap.
  await page.getByRole('button', { name: 'Play' }).tap();
  await page.getByRole('button', { name: /First Strike/ }).tap();
  await expect(page.getByText('6 shots left')).toBeVisible();

  // Touch controls are present: aim sliders, fine-aim buttons, Fire.
  await expect(page.getByRole('slider', { name: 'Power' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Release' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More power' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Less power' })).toBeVisible();
  const fire = page.getByRole('button', { name: 'Fire', exact: true });
  await expect(fire).toBeEnabled();
  await fire.tap();
  await expect(fire).toBeDisabled(); // the shot is away
  expect(errors).toEqual([]);
  await context.close();
});

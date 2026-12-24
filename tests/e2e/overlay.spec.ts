import { expect, test } from '@playwright/test';

/** The FPS overlay is a debugging aid: players must never see it. */
test('the FPS overlay shows only with ?debug', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => 'siegeDebug' in window);
  await expect(page.locator('.dev-overlay')).toHaveCount(0);

  await page.goto('/?debug');
  await expect(page.locator('.dev-overlay')).toBeVisible();
});

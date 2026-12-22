/**
 * Photographs every level's castle for the level select screen.
 *
 * Usage: SIEGE_URL=http://localhost:4173 node scripts/make-thumbnails.mjs
 * (needs a running dev or preview server; run after changing a level or model)
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.env.SIEGE_URL ?? 'http://localhost:5173';
const out = fileURLToPath(
  new URL('../public/assets/ui/thumbnails/', import.meta.url),
);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-gl=angle', '--use-angle=vulkan', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no fade-in
  await page.goto(base);
  await page.waitForFunction(() => window.siegeDebug !== undefined);
  await page.addStyleTag({
    content: '#ui, .dev-overlay { visibility: hidden !important }',
  });
  const ids = await page.evaluate(() => window.siegeDebug.loader.ids);
  for (const id of ids) {
    await page.evaluate(async (level) => {
      const app = window.siegeDebug;
      await app.openLevel(level);
      app.session.state.setPaused(true);
      app.view.preview.setVisible(false);
      app.cameraRig.setInsets(0, 0);
      const parts = app.session.level.castle.components;
      const xs = parts.map((c) => c.position.x);
      const left = Math.min(...xs) - 2;
      const right = Math.max(...xs) + 2;
      const top = Math.max(...parts.map((c) => c.position.y)) + 2;
      const { fov, aspect } = app.cameraRig.camera;
      const fit = 2 * Math.tan((fov * Math.PI) / 360);
      const distance = Math.max((right - left) / (fit * aspect), top / fit) + 5;
      const target = app.cameraRig.camera.position.clone();
      target.set((left + right) / 2, top * 0.45, 0);
      app.cameraRig.setDefaultPose({
        target,
        distance,
        yaw: -0.45,
        pitch: 0.2,
      });
      app.cameraRig.resetToDefault();
    }, id);
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${out}${id}.jpg`,
      type: 'jpeg',
      quality: 80,
    });
    console.log(id);
  }
} finally {
  await browser.close();
}

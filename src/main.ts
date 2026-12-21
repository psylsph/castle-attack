/**
 * Stage 0 smoke entry point (phase-0 T0.9).
 *
 * No game code yet — Stages 1+ replace this with the real bootstrap
 * (game loop, physics world, renderer). For now it only confirms the page
 * loads and the canvas placeholder is present.
 */
const canvas = document.querySelector<HTMLCanvasElement>('#game');

if (canvas) {
  console.info(
    '[siege-by-trebuchet] stage-0 scaffold ok: canvas#game found (%dx%d)',
    canvas.width,
    canvas.height,
  );
} else {
  console.error('[siege-by-trebuchet] stage-0 scaffold: canvas#game missing');
}

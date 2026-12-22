/** Entry point: start Rapier, then the app. */
import RAPIER from '@dimforge/rapier3d-compat';
import { App } from './App';
import { AssetLibrary } from './render/AssetLibrary';
import { isCoarsePointer } from './render/device';

declare global {
  interface Window {
    /** The running app, for the browser gates and the console. */
    siegeDebug?: App;
  }
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (canvas === null) throw new Error('Missing #game canvas');
  const bar = document.querySelector<HTMLProgressElement>('#loading progress');
  const [assets] = await Promise.all([
    AssetLibrary.load({
      normalMaps: !isCoarsePointer(),
      onProgress: (fraction) => {
        if (bar !== null) bar.value = fraction;
      },
    }),
    RAPIER.init(),
  ]);
  const app = new App(canvas, assets);
  await app.start();
  document.querySelector('#loading')?.remove();
  window.siegeDebug = app;
}

/** Boot failures (bad data, no WebGL) must be visible, not a stuck loader. */
main().catch((error: unknown) => {
  console.error(error);
  document.querySelector('#loading')?.remove();
  const message = document.createElement('pre');
  message.style.cssText =
    'position:fixed;inset:8px auto auto 8px;margin:0;padding:8px;z-index:30;' +
    'color:#ff8a80;background:#14161a;white-space:pre-wrap';
  message.textContent = `Failed to start: ${
    error instanceof Error ? error.message : String(error)
  }`;
  document.body.append(message);
});

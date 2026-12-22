/**
 * Composition root (stage 2). Boots the engine and wires the trebuchet
 * prototype together:
 *
 *   PhysicsWorld + Scene + CameraRig   (stage 1 foundation)
 *   Trebuchet                          (stage 2 rigid-body machine, D4)
 *   TrajectoryPreview                  (stage 2 approximate ballistic arc, D5)
 *   ControlsUI                         (stage 2 aim/fire overlay, spec §16)
 *
 * The trebuchet advances with the fixed 60 Hz step (`fixedUpdate` runs just
 * before `physics.step`) and copies physics transforms to its grey-box meshes
 * each rendered frame. The camera tracks the projectile in flight and eases
 * back to the default pose once it resolves (T2.10).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GameLoop, PHYSICS_STEP } from './core/GameLoop';
import { InputManager, type InputKeyCode } from './input/InputManager';
import { ControlsUI } from './input/ControlsUI';
import { INTERACTION_GROUPS } from './physics/collisionGroups';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { CameraRig, type CameraBounds } from './render/CameraRig';
import { Scene } from './render/Scene';
import {
  DEFAULT_TREBUCHET_CONFIG,
  Trebuchet,
  type TrebuchetState,
} from './game/Trebuchet';
import { TrajectoryPreview } from './game/TrajectoryPreview';

declare global {
  interface Window {
    siegeDebug?: SiegeDebug;
  }
}

interface SiegeDebug {
  physics: PhysicsWorld;
  scene: Scene;
  cameraRig: CameraRig;
  trebuchet: Trebuchet;
  preview: TrajectoryPreview;
  controls: ControlsUI;
  loop: GameLoop;
  input: InputManager;
}

/** Camera target bounds, widened so tracked flight covers the full range. */
const CAMERA_BOUNDS: CameraBounds = { minX: -40, maxX: 140, minY: 0.5, maxY: 45 };
const TRACK_BLEND = 0.12;
const RETURN_BLEND = 0.08;
const PULLBACK_NUDGE = 3;
const ANGLE_NUDGE = 1;

/** Static ground: a fixed slab collider whose top surface sits at y = 0. */
/** Ground uses entity id 0; the trebuchet owns ids 1–4 (Trebuchet EID). */
const GROUND_ENTITY_ID = 0;

function buildGround(physics: PhysicsWorld, scene: Scene): void {
  const groundBody = physics.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
    { entityId: GROUND_ENTITY_ID },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.cuboid(100, 0.5, 100)
      .setFriction(0.9)
      .setRestitution(0)
      .setCollisionGroups(INTERACTION_GROUPS.STATIC),
    groundBody,
  );

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: 0x74a654 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.001;
  ground.receiveShadow = true;
  scene.scene.add(ground);
}

function createDevOverlay(): HTMLDivElement {
  const overlay = document.createElement('div');
  overlay.style.position = 'fixed';
  overlay.style.top = '8px';
  overlay.style.left = '8px';
  overlay.style.zIndex = '10';
  overlay.style.color = '#cdd3dc';
  overlay.style.font = '12px/1.4 monospace';
  overlay.style.background = 'rgba(20, 22, 26, 0.6)';
  overlay.style.padding = '6px 8px';
  overlay.style.borderRadius = '6px';
  overlay.style.pointerEvents = 'none';
  overlay.textContent = 'FPS: --';
  return overlay;
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (canvas === null) throw new Error('Missing #game canvas');
  const loading = document.querySelector('#loading');

  await RAPIER.init();
  // Extra solver iterations keep the revolute/spherical joints stiff (balance.md).
  const physics = await PhysicsWorld.create({ numSolverIterations: 8 });

  const scene = new Scene({ canvas });
  const cameraRig = new CameraRig({
    aspect: window.innerWidth / window.innerHeight,
    bounds: CAMERA_BOUNDS,
  });
  scene.onResize((width, height) => cameraRig.setViewport(width, height));
  cameraRig.setViewport(window.innerWidth, window.innerHeight);

  buildGround(physics, scene);

  // The trebuchet machine + its approximate trajectory preview.
  const trebuchet = new Trebuchet(physics, scene.scene, DEFAULT_TREBUCHET_CONFIG);
  const preview = new TrajectoryPreview(scene.scene, { groundY: 0 });
  preview.update(trebuchet.getPredictedRelease());

  const overlay = createDevOverlay();
  document.body.appendChild(overlay);

  function fire(): void {
    if (trebuchet.state !== 'loaded') return;
    trebuchet.fire();
  }

  const controls = new ControlsUI(
    {
      onAimChange: (change) => {
        trebuchet.setConfig(change);
        preview.update(trebuchet.getPredictedRelease());
      },
      onFire: fire,
    },
    trebuchet.getConfig(),
  );

  function nudgeAim(key: 'pullbackDeg' | 'releaseAngleDeg', delta: number): void {
    if (trebuchet.state !== 'loaded') return;
    const config = { ...trebuchet.getConfig() };
    const min = key === 'pullbackDeg' ? 0 : -30;
    const max = key === 'pullbackDeg' ? 180 : 30;
    config[key] = THREE.MathUtils.clamp(config[key] + delta, min, max);
    trebuchet.setConfig(config);
    preview.update(trebuchet.getPredictedRelease());
    controls.syncFromConfig(trebuchet.getConfig());
  }

  const input = new InputManager(canvas, {
    onDrag: (dx, dy) => cameraRig.pan(dx, dy),
    onPinch: (scale) => cameraRig.zoom(scale),
    onWheel: (delta) => cameraRig.wheelZoom(delta),
    onKeyDown: (key: InputKeyCode): void => {
      switch (key) {
        case 'Escape':
          cameraRig.resetToDefault();
          break;
        case 'Space':
          fire();
          break;
        case 'ArrowUp':
          nudgeAim('pullbackDeg', PULLBACK_NUDGE);
          break;
        case 'ArrowDown':
          nudgeAim('pullbackDeg', -PULLBACK_NUDGE);
          break;
        case 'ArrowRight':
          nudgeAim('releaseAngleDeg', ANGLE_NUDGE);
          break;
        case 'ArrowLeft':
          nudgeAim('releaseAngleDeg', -ANGLE_NUDGE);
          break;
      }
    },
  });

  const loop = new GameLoop();
  // Trebuchet state advances before the physics step so kinematic targets and
  // the release switch take effect in the same step (validated by the probe).
  loop.onPhysicsStep(() => {
    trebuchet.fixedUpdate(PHYSICS_STEP);
  });
  loop.onPhysicsStep(() => {
    physics.step(PHYSICS_STEP);
  });

  // null forces the transition logic to run once on the first frame, applying
  // the correct initial UI/preview state (the trebuchet starts 'loaded').
  let lastState: TrebuchetState | null = null;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let fps = 0;

  loop.onRenderFrame((dt) => {
    // React to trebuchet state transitions (fire / resolve / re-load).
    if (trebuchet.state !== lastState) {
      const nowLoaded = trebuchet.state === 'loaded';
      if (lastState === 'loaded' && !nowLoaded) {
        // Just fired: start tracking the projectile.
        cameraRig.trackPoint(trebuchet.getProjectilePosition(), TRACK_BLEND);
      }
      if (trebuchet.state === 'resetting') {
        // Projectile resolved: stop tracking and ease the camera home (T2.10).
        cameraRig.clearTracking();
        cameraRig.easeToDefault(RETURN_BLEND);
      }
      controls.setAimEnabled(nowLoaded);
      preview.setVisible(nowLoaded);
      if (nowLoaded) preview.update(trebuchet.getPredictedRelease());
      lastState = trebuchet.state;
    }

    // Continuous smooth tracking while the projectile is in the air.
    if (trebuchet.state === 'firing' || trebuchet.state === 'released') {
      cameraRig.trackPoint(trebuchet.getProjectilePosition(), TRACK_BLEND);
    }

    trebuchet.syncRender();
    cameraRig.update();
    scene.render(cameraRig.camera);

    fpsAccum += dt;
    fpsFrames += 1;
    if (fpsAccum >= 0.5) {
      fps = fpsFrames / fpsAccum;
      fpsAccum = 0;
      fpsFrames = 0;
    }
    overlay.textContent =
      `FPS: ${fps.toFixed(0)} · Bodies: ${physics.bodyCount} · ` +
      `State: ${trebuchet.state}`;
  });

  loop.start();
  loading?.remove();

  window.siegeDebug = { physics, scene, cameraRig, trebuchet, preview, controls, loop, input };
}

void main();
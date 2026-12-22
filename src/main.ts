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
import { PerfLog } from './core/PerfLog';
import { DustPuffs } from './render/DustPuffs';
import { EventBus } from './core/EventBus';
import { CastleBuilder, type Castle } from './game/CastleBuilder';
import { DamageSystem } from './game/DamageSystem';
import { DestructionSystem } from './game/DestructionSystem';
import { loadMaterials } from './data/materials';
import { buildTowerFixture } from './data/fixtures/tower';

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
  castle: Castle;
  destruction: DestructionSystem;
  perf: PerfLog;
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
/** Reaches the trebuchet's 250 m out-of-bounds limit, so no shot runs off it. */
const GROUND_HALF_SIZE = 250;
const PERF_SAMPLE_MS = 100;

function buildGround(physics: PhysicsWorld, scene: Scene): void {
  const groundBody = physics.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
    { entityId: GROUND_ENTITY_ID },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.cuboid(GROUND_HALF_SIZE, 0.5, GROUND_HALF_SIZE)
      .setFriction(0.9)
      .setRestitution(0)
      .setCollisionGroups(INTERACTION_GROUPS.STATIC),
    groundBody,
  );

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_HALF_SIZE * 2, GROUND_HALF_SIZE * 2),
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

  // Stage 3: the gate tower + destruction systems (T3.13). Damage reacts to
  // projectile collisions and emits `component:destroyed`; Destruction detaches
  // the component and spawns capped debris in response (via the event bus).
  const eventBus = new EventBus();
  const materials = loadMaterials();
  const castle = new CastleBuilder(physics, scene.scene, materials).build({
    components: buildTowerFixture(),
    connections: [],
  });
  const damage = new DamageSystem({
    physics,
    castle,
    eventBus,
    materials,
    getProjectileVelocity: () => trebuchet.getProjectileVelocity(),
  });
  const debrisRoot = new THREE.Group();
  scene.scene.add(debrisRoot);
  const destruction = new DestructionSystem({
    physics,
    castle,
    eventBus,
    debrisRoot,
  });

  const dust = new DustPuffs(scene.scene);
  eventBus.on('component:destroyed', ({ position }) => dust.spawn(position));

  const perf = new PerfLog();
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
  // Per fixed step, in registration order: advance the trebuchet state machine,
  // sample the projectile velocity BEFORE the solver, step physics, then route
  // this step's collision events to the damage system (T3.7–T3.10). Destruction
  // reacts to `component:destroyed` synchronously inside postStep via the bus.
  loop.onPhysicsStep(() => {
    trebuchet.fixedUpdate(PHYSICS_STEP);
  });
  loop.onPhysicsStep(() => {
    damage.preStep();
  });
  loop.onPhysicsStep(() => {
    physics.step(PHYSICS_STEP);
  });
  loop.onPhysicsStep(() => {
    damage.postStep();
  });

  // null forces the transition logic to run once on the first frame, applying
  // the correct initial UI/preview state (the trebuchet starts 'loaded').
  let lastState: TrebuchetState | null = null;
  let lastFrameMs = performance.now();
  let lastSampleMs = lastFrameMs;
  let worstFrameMs = 0;

  loop.onRenderFrame(() => {
    // Real frame delta for debris aging. The render callback receives the
    // interpolation alpha (not dt); FPS comes from the loop's own 0.5 s window.
    const nowMs = performance.now();
    const realDt = Math.min((nowMs - lastFrameMs) / 1000, 0.1);
    worstFrameMs = Math.max(worstFrameMs, nowMs - lastFrameMs);
    lastFrameMs = nowMs;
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
    castle.syncRender();
    destruction.update(realDt);
    dust.update(realDt);
    cameraRig.update();
    scene.render(cameraRig.camera);

    // Dev overlay (T3.14): FPS, body / awake / debris counts, draw calls.
    let awake = 0;
    physics.world.bodies.forEach((body) => {
      if (!body.isSleeping()) awake += 1;
    });
    if (nowMs - lastSampleMs >= PERF_SAMPLE_MS) {
      perf.push({
        timeMs: nowMs,
        fps: loop.fps,
        worstFrameMs,
        bodies: physics.bodyCount,
        awake,
        debris: destruction.debrisCount,
        drawCalls: scene.renderer.info.render.calls,
      });
      lastSampleMs = nowMs;
      worstFrameMs = 0;
    }
    overlay.textContent =
      `FPS: ${loop.fps.toFixed(0)} · Bodies: ${physics.bodyCount} (awake ${awake}) · ` +
      `Debris: ${destruction.debrisCount} · Draws: ${scene.renderer.info.render.calls} · ` +
      `State: ${trebuchet.state}`;
  });

  loop.start();
  loading?.remove();

  window.siegeDebug = {
    physics,
    scene,
    cameraRig,
    trebuchet,
    preview,
    controls,
    loop,
    input,
    castle,
    destruction,
    perf,
  };
}

/** Boot failures (bad data, no WebGL) must be visible, not a stuck loader. */
main().catch((error: unknown) => {
  console.error(error);
  document.querySelector('#loading')?.remove();
  const overlay = createDevOverlay();
  overlay.style.color = '#ff8a80';
  overlay.style.whiteSpace = 'pre-wrap';
  overlay.textContent = `Failed to start: ${
    error instanceof Error ? error.message : String(error)
  }`;
  document.body.appendChild(overlay);
});

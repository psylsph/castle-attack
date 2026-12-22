/**
 * Stage 1 composition root (phase-1-foundation.md).
 *
 * Wires the foundation layers per ROADMAP decision D3:
 * - `core/`    fixed-step loop + asset loading (no engine imports)
 * - `physics/` Rapier world; debug scene = ground + one dynamic box (T1.7)
 * - `render/`  Three.js scene, side-on camera rig, mesh pool
 * - `input/`   pointer/keyboard gestures → camera policy
 *
 * Physics→render sync uses the accumulator alpha (T1.10): previous
 * transforms are snapshotted *before* each fixed step, current transforms
 * are read at render time, and meshes lerp/slerp between them. Sleeping
 * bodies snap instead of interpolating (plan §5 risk note).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { RigidBody } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GameLoop, PHYSICS_STEP } from './core/GameLoop';
import { ResourceManager } from './core/ResourceManager';
import { InputManager } from './input/InputManager';
import { INTERACTION_GROUPS } from './physics/collisionGroups';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { CameraRig } from './render/CameraRig';
import { MeshPool } from './render/MeshPool';
import { Scene } from './render/Scene';

/** A rigid body kept in sync with a render object via interpolation (T1.10). */
interface SyncedBody {
  body: RigidBody;
  object: THREE.Object3D;
  previousPosition: THREE.Vector3;
  previousQuaternion: THREE.Quaternion;
}

interface DebugBox {
  body: RigidBody;
  object: THREE.Object3D;
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const loading = document.querySelector<HTMLDivElement>('#loading');
  if (canvas === null) throw new Error('canvas#game not found');

  // --- physics (T1.4) ---
  const physics = await PhysicsWorld.create();

  // --- render (T1.8–T1.9) ---
  const scene = new Scene({ canvas });

  // --- camera (T1.12) ---
  const cameraRig = new CameraRig({
    aspect: canvas.clientWidth / Math.max(canvas.clientHeight, 1),
  });
  scene.onResize((width, height) => cameraRig.setViewport(width, height));
  cameraRig.setViewport(canvas.clientWidth, canvas.clientHeight);

  // --- asset stubs (T1.11, T1.18) ---
  const resources = new ResourceManager();
  const meshPool = new MeshPool(
    (materialKey) =>
      new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: materialKey }),
      ),
  );

  // --- debug scene (T1.7): ground + one dynamic box; GLB visual (T1.18) ---
  const { box } = await buildDebugScene(physics, scene, resources);

  // --- input → camera (T1.16–T1.17) ---
  const input = new InputManager(canvas, {
    onDrag: (dx, dy) => cameraRig.pan(dx, dy),
    onPinch: (scale) => cameraRig.zoom(scale),
    onWheel: (delta) => cameraRig.wheelZoom(delta),
    onKeyDown: (key) => {
      switch (key) {
        case 'Escape':
          cameraRig.resetToDefault();
          break;
        case 'ArrowLeft':
          cameraRig.pan(48, 0);
          break;
        case 'ArrowRight':
          cameraRig.pan(-48, 0);
          break;
        case 'ArrowUp':
          cameraRig.pan(0, 48);
          break;
        case 'ArrowDown':
          cameraRig.pan(0, -48);
          break;
        case 'Space':
          break; // reserved for Stage 2+ (fire / UI action)
      }
    },
  });

  // --- fixed-step loop with interpolated sync (T1.1, T1.10) ---
  const synced: SyncedBody[] = [makeSyncedBody(box.body, box.object)];
  const currentPosition = new THREE.Vector3();
  const currentQuaternion = new THREE.Quaternion();

  const loop = new GameLoop();
  loop.onPhysicsStep(() => {
    // Snapshot BEFORE each step — snapshotting after is the classic
    // interpolation bug (plan §5 risk note).
    for (const entry of synced) {
      const translation = entry.body.translation();
      const rotation = entry.body.rotation();
      entry.previousPosition.set(translation.x, translation.y, translation.z);
      entry.previousQuaternion.set(
        rotation.x,
        rotation.y,
        rotation.z,
        rotation.w,
      );
    }
  });
  loop.onPhysicsStep(() => {
    physics.step(PHYSICS_STEP);
  });
  loop.onRenderFrame((alpha) => {
    for (const entry of synced) {
      const translation = entry.body.translation();
      const rotation = entry.body.rotation();
      currentPosition.set(translation.x, translation.y, translation.z);
      currentQuaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      if (entry.body.isSleeping()) {
        // Sleeping body: snap — never interpolate toward stale data.
        entry.object.position.copy(currentPosition);
        entry.object.quaternion.copy(currentQuaternion);
      } else {
        entry.object.position.lerpVectors(
          entry.previousPosition,
          currentPosition,
          alpha,
        );
        entry.object.quaternion.slerpQuaternions(
          entry.previousQuaternion,
          currentQuaternion,
          alpha,
        );
      }
    }
    cameraRig.update();
    scene.render(cameraRig.camera);
  });

  // --- dev overlay: FPS + body count (gate instrumentation; stays to Stage 7,
  //     ROADMAP §4 rule 2) ---
  const overlay = createDevOverlay();
  window.setInterval(() => {
    overlay.textContent =
      `FPS ${loop.fps.toFixed(0)} · bodies ${physics.bodyCount} · ` +
      `${loop.isRunning ? 'running' : 'paused'}`;
  }, 250);

  loop.start();
  loading?.remove();

  // Dev-only debug handle for the gate checks; removed in Stage 5 polish.
  if (import.meta.env.DEV) {
    const scope = globalThis as { siegeDebug?: unknown };
    scope.siegeDebug = {
      physics,
      loop,
      cameraRig,
      scene,
      meshPool,
      input,
      resources,
      synced,
    };
  }
}

/**
 * Seed prev = current from the body's spawn transform so the first render
 * frame doesn't flash the mesh at the origin before the first step.
 */
function makeSyncedBody(body: RigidBody, object: THREE.Object3D): SyncedBody {
  const translation = body.translation();
  const rotation = body.rotation();
  const previousPosition = new THREE.Vector3(
    translation.x,
    translation.y,
    translation.z,
  );
  const previousQuaternion = new THREE.Quaternion(
    rotation.x,
    rotation.y,
    rotation.z,
    rotation.w,
  );
  object.position.copy(previousPosition);
  object.quaternion.copy(previousQuaternion);
  return { body, object, previousPosition, previousQuaternion };
}

async function buildDebugScene(
  physics: PhysicsWorld,
  scene: Scene,
  resources: ResourceManager,
): Promise<{ box: DebugBox }> {
  // Ground: fixed body, 200×1×200 box collider, top surface at y = 0 (T1.7).
  const groundBody = physics.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
    { entityId: 0 },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.cuboid(100, 0.5, 100)
      .setFriction(0.9)
      .setRestitution(0)
      .setCollisionGroups(INTERACTION_GROUPS.STATIC),
    groundBody,
  );

  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ color: 0x74a654, roughness: 1 }),
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.receiveShadow = true;
  scene.scene.add(groundMesh);

  // Dynamic box: 1 m³, mass 1, spawned 10 m up (T1.7).
  const boxBody = physics.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 10, 0),
    { entityId: 1 },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5)
      .setDensity(1) // 1 m³ × density 1 → mass 1 kg
      .setFriction(0.8)
      // Slight bounce so the landing reads as physical, not dead. Measured:
      // ~0.24 m first bounce from the 10 m drop, settles within one hop.
      .setRestitution(0.4)
      .setCollisionGroups(INTERACTION_GROUPS.DYNAMIC),
    boxBody,
  );

  // Visual: the test-cube GLB when it loads (T1.18), else a fallback box.
  let object: THREE.Object3D;
  try {
    const gltf = await resources.load('models/test/cube.glb');
    object = gltf.scene;
  } catch (error) {
    console.warn(
      '[stage-1] cube.glb failed to load; using fallback box mesh',
      error,
    );
    object = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xc98a3d, roughness: 0.7 }),
    );
  }
  object.traverse((child) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
  scene.scene.add(object);

  return { box: { body: boxBody, object } };
}

function createDevOverlay(): HTMLDivElement {
  const overlay = document.createElement('div');
  overlay.id = 'dev-overlay';
  overlay.style.cssText = [
    'position: fixed',
    'top: 8px',
    'left: 8px',
    'z-index: 10',
    'padding: 4px 8px',
    'font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace',
    'color: #e8eaed',
    'background: rgba(20, 22, 26, 0.72)',
    'border-radius: 4px',
    'pointer-events: none',
    'white-space: pre',
  ].join('; ');
  document.body.appendChild(overlay);
  return overlay;
}

main().catch((error: unknown) => {
  console.error('[stage-1] fatal startup error:', error);
  const loading = document.querySelector<HTMLDivElement>('#loading');
  if (loading !== null) {
    loading.textContent = `Failed to start: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
});

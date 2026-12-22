import * as THREE from 'three';
import type { AssetLibrary } from './AssetLibrary';
import { isCoarsePointer } from './device';
import { EnvironmentView } from './environments/EnvironmentView';
import type { EnvironmentPreset } from './environments/presets';

/** Shadows cover the play area: trebuchet at x = -10, castles up to x = 90. */
const SHADOW_CENTRE_X = 45;
const SUN_DISTANCE = 90;

export interface SceneOptions {
  canvas: HTMLCanvasElement;
}

export type ResizeListener = (width: number, height: number) => void;

/**
 * Three.js scene + renderer (stage 1, T1.8–T1.9).
 *
 * Owns the WebGLRenderer, scene-graph root, lighting and resize handling.
 * Per ROADMAP decision D3 this layer never makes gameplay decisions.
 */
export class Scene {
  readonly scene = new THREE.Scene();
  readonly renderer: THREE.WebGLRenderer;

  private readonly sun = new THREE.DirectionalLight();
  private readonly hemisphere = new THREE.HemisphereLight();
  private preset: EnvironmentPreset | null = null;
  private environment: EnvironmentView | null = null;

  private readonly resizeListeners: ResizeListener[] = [];
  private readonly resizeObserver: ResizeObserver;

  constructor(options: SceneOptions) {
    const { canvas } = options;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.addLighting();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();
  }

  /** Register a listener fired after every resize (camera aspect, etc.). */
  onResize(listener: ResizeListener): void {
    this.resizeListeners.push(listener);
  }

  /** Switch sky, light, ground and scenery. Cheap if nothing changes. */
  setEnvironment(preset: EnvironmentPreset, assets: AssetLibrary): void {
    if (preset === this.preset) return;
    this.preset = preset;
    this.environment?.dispose();
    this.environment = new EnvironmentView(assets, preset);
    this.scene.add(this.environment.root);
    // Fog matches the horizon, so distant hills melt into the sky.
    this.scene.fog = new THREE.Fog(preset.sky.horizon, ...preset.fog);

    const { sun, hemisphere } = preset;
    this.hemisphere.color.set(hemisphere.sky);
    this.hemisphere.groundColor.set(hemisphere.ground);
    this.hemisphere.intensity = hemisphere.intensity;
    this.sun.color.set(sun.color);
    this.sun.intensity = sun.intensity;
    const up = THREE.MathUtils.degToRad(sun.elevation);
    const around = THREE.MathUtils.degToRad(sun.azimuth);
    // From behind the trebuchet, so the face it shoots at is lit.
    this.sun.position.set(
      SHADOW_CENTRE_X - Math.cos(up) * Math.cos(around) * SUN_DISTANCE,
      Math.sin(up) * SUN_DISTANCE,
      Math.cos(up) * Math.sin(around) * SUN_DISTANCE,
    );
  }

  /**
   * Upload every texture and draw one frame with the hidden effects shown, so
   * the first shot does not stutter. Compiling alone is not enough: drivers
   * finish their work on the first real draw.
   */
  warmUp(assets: AssetLibrary, camera: THREE.Camera): void {
    for (const texture of assets.materials.textures) {
      this.renderer.initTexture(texture);
    }
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((object) => {
      if (!object.visible) hidden.push(object);
    });
    for (const object of hidden) object.visible = true;
    this.renderer.render(this.scene, camera);
    for (const object of hidden) object.visible = false;
  }

  /** Pixels per metre at one metre away, for sizing particles. */
  pointScale(camera: THREE.PerspectiveCamera): number {
    const height = this.renderer.domElement.height;
    return height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  }

  /** `dt` moves the clouds; pass 0 to hold them still. */
  render(camera: THREE.Camera, dt: number): void {
    this.environment?.update(dt, camera);
    this.renderer.render(this.scene, camera);
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.renderer.dispose();
  }

  private addLighting(): void {
    // Colours, strengths and the sun's direction come from the environment.
    this.scene.add(this.hemisphere);
    const { sun } = this;
    sun.target.position.set(SHADOW_CENTRE_X, 0, 0);
    sun.castShadow = true;
    const shadowMapSize = isCoarsePointer() ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    const extent = 60;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 220;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.scene.add(sun.target);
  }

  private handleResize(): void {
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    // Clamp devicePixelRatio to 2 for mobile perf (plan T1.8 note).
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);

    for (const listener of this.resizeListeners) listener(width, height);
  }
}

import * as THREE from 'three';

/** Bright blue sky (spec §6.2). Final sky is Stage 5; colour + fog for now. */
const SKY_COLOR = 0x87ceeb;
const FOG_NEAR = 150;
const FOG_FAR = 520;
const SHADOW_CENTRE_X = 45;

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

  private readonly resizeListeners: ResizeListener[] = [];
  private readonly resizeObserver: ResizeObserver;

  constructor(options: SceneOptions) {
    const { canvas } = options;

    this.scene.background = new THREE.Color(SKY_COLOR);
    this.scene.fog = new THREE.Fog(SKY_COLOR, FOG_NEAR, FOG_FAR);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.addLighting();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();
  }

  /** Register a listener fired after every resize (camera aspect, etc.). */
  onResize(listener: ResizeListener): void {
    this.resizeListeners.push(listener);
  }

  /** Sky and fog share a colour so the ground fades into the horizon. */
  setSky(color: number): void {
    this.scene.background = new THREE.Color(color);
    this.scene.fog = new THREE.Fog(color, FOG_NEAR, FOG_FAR);
  }

  render(camera: THREE.Camera): void {
    this.renderer.render(this.scene, camera);
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.renderer.dispose();
  }

  private addLighting(): void {
    // Hemisphere: cool sky bounce over warm ground bounce (spec §6.1).
    const hemi = new THREE.HemisphereLight(0xbdd7ee, 0x8f7f5a, 0.7);
    this.scene.add(hemi);

    // Low ambient fill so shadows never crush to black.
    const ambient = new THREE.AmbientLight(0xffffff, 0.18);
    this.scene.add(ambient);

    // Directional sun with shadows (spec §6.4). Map size is a
    // desktop/mobile heuristic; frustum stays tight around the play area
    // because dynamic shadows are reserved for important objects.
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    // Centred between the trebuchet (x = 0) and the castle (x ≈ 88).
    sun.position.set(SHADOW_CENTRE_X + 35, 50, 22);
    sun.target.position.set(SHADOW_CENTRE_X, 0, 0);
    sun.castShadow = true;
    const shadowMapSize = isCoarsePointer() ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    const extent = 60;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 160;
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

/** Mobile heuristic: touch-primary device (coarse pointer). */
function isCoarsePointer(): boolean {
  return window.matchMedia('(pointer: coarse)').matches;
}

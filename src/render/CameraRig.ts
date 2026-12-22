import * as THREE from 'three';

/** Camera pose: look-at target plus orbit-style offset parameters (T1.12). */
export interface CameraPose {
  /** Look-at point in world space. */
  target: THREE.Vector3;
  /** Distance from target to camera (zoom level). */
  distance: number;
  /** Azimuth around the target in radians; 0 = camera on the +Z side. */
  yaw: number;
  /** Elevation above the target plane in radians. */
  pitch: number;
}

/** Axis-aligned bounds the camera target is clamped to (T1.14, spec §6.3). */
export interface CameraBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface CameraRigOptions {
  aspect: number;
  fov?: number;
  defaultPose?: CameraPose;
  bounds?: CameraBounds;
  minDistance?: number;
  maxDistance?: number;
}

/**
 * Default side-on gameplay pose (spec §6.3): camera on the +Z side,
 * slightly elevated, framing the drop zone and the future
 * trebuchet-and-castle line.
 */
export const DEFAULT_POSE: CameraPose = {
  target: new THREE.Vector3(0, 4, 0),
  distance: 30,
  yaw: 0,
  pitch: 0.16,
};

const DEFAULT_BOUNDS: CameraBounds = {
  minX: -70,
  maxX: 70,
  minY: 0.5,
  maxY: 26,
};
const DEFAULT_MIN_DISTANCE = 7;
const DEFAULT_MAX_DISTANCE = 90;
const NEAR_PLANE = 0.1;
const FAR_PLANE = 900;

/**
 * Side-on gameplay camera with pan / zoom / reset policy
 * (stage 1, T1.12–T1.15).
 *
 * Deliberately NOT OrbitControls (plan §5 note): camera policy — bounds
 * clamps, limited vertical movement, projectile tracking — stays in our
 * code per spec §6.3.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private pose: CameraPose;
  private defaultPose: CameraPose;
  private readonly bounds: CameraBounds;
  private readonly minDistance: number;
  private readonly maxDistance: number;
  private viewportHeight: number;
  private insetTop = 0;
  private insetBottom = 0;
  private trackedPoint: THREE.Vector3 | null = null;
  private trackBlend = 0;
  private trackDistance: number | null = null;
  private returningToDefault = false;
  private returnBlend = 0;

  constructor(options: CameraRigOptions) {
    this.camera = new THREE.PerspectiveCamera(
      options.fov ?? 50,
      options.aspect,
      NEAR_PLANE,
      FAR_PLANE,
    );
    this.defaultPose = clonePose(options.defaultPose ?? DEFAULT_POSE);
    this.pose = clonePose(this.defaultPose);
    this.bounds = options.bounds ?? { ...DEFAULT_BOUNDS };
    this.minDistance = options.minDistance ?? DEFAULT_MIN_DISTANCE;
    this.maxDistance = options.maxDistance ?? DEFAULT_MAX_DISTANCE;
    this.viewportHeight = Math.max(window.innerHeight || 1, 1);
    this.applyToCamera();
  }

  /** Update viewport size (from Scene resize); keeps pan speed resolution-independent. */
  setViewport(width: number, height: number): void {
    if (height <= 0) return;
    this.camera.aspect = width / height;
    this.viewportHeight = height;
    this.applyInsets();
  }

  /**
   * Pixels covered by interface at the top and bottom. The view is centred in
   * what is left, so the controls do not hide the castle.
   */
  setInsets(top: number, bottom: number): void {
    this.insetTop = top;
    this.insetBottom = bottom;
    this.applyInsets();
  }

  private applyInsets(): void {
    const height = this.viewportHeight;
    const width = height * this.camera.aspect;
    const shift = (this.insetBottom - this.insetTop) / 2;
    // Also updates the projection matrix.
    this.camera.setViewOffset(width, height, 0, shift, width, height);
  }

  /**
   * Pan the target by a screen-pixel delta (T1.13).
   * Content follows the pointer: dragging right moves the camera target
   * left. Vertical movement is possible but bounded (T1.14).
   */
  pan(dxPixels: number, dyPixels: number): void {
    const unitsPerPixel = this.unitsPerPixel();
    this.pose.target.x -= dxPixels * unitsPerPixel;
    this.pose.target.y += dyPixels * unitsPerPixel;
    this.clampTarget();
  }

  /**
   * Zoom by a pinch scale factor (T1.13): scale > 1 (fingers apart)
   * zooms in; clamped to [minDistance, maxDistance].
   */
  zoom(scale: number): void {
    if (scale <= 0) return;
    this.pose.distance = THREE.MathUtils.clamp(
      this.pose.distance / scale,
      this.minDistance,
      this.maxDistance,
    );
  }

  /** Wheel zoom; delta in pixels (scroll down = zoom out). */
  wheelZoom(deltaPixels: number): void {
    const factor = Math.exp(deltaPixels * 0.0012);
    this.pose.distance = THREE.MathUtils.clamp(
      this.pose.distance * factor,
      this.minDistance,
      this.maxDistance,
    );
  }

  /** Change the pose that reset and ease-back return to (per level). */
  setDefaultPose(pose: CameraPose): void {
    this.defaultPose = clonePose(pose);
    this.defaultPose.distance = THREE.MathUtils.clamp(
      pose.distance,
      this.minDistance,
      this.maxDistance,
    );
  }

  /** Restore the default gameplay pose and stop tracking (T1.13). */
  resetToDefault(): void {
    this.pose = clonePose(this.defaultPose);
    this.trackedPoint = null;
  }

  /**
   * Track a world point (T1.15 stub for Stage 2 projectile tracking):
   * while tracking, the target lerps toward the point each frame, and the
   * zoom toward `distance` when given.
   */
  trackPoint(point: THREE.Vector3, blend: number, distance?: number): void {
    this.trackDistance = distance ?? null;
    this.trackedPoint = point.clone();
    this.trackBlend = THREE.MathUtils.clamp(blend, 0, 1);
  }

  clearTracking(): void {
    this.trackedPoint = null;
  }

  /**
   * Ease the whole pose back to the default (stage 2, T2.10): each frame the
   * target / distance / yaw / pitch lerp toward the default pose until close
   * enough, then stop. Unlike {@link resetToDefault} (an instant snap) this is
   * smooth — used to return the camera home after a tracked shot.
   */
  easeToDefault(blend: number): void {
    this.trackedPoint = null;
    this.returningToDefault = true;
    this.returnBlend = THREE.MathUtils.clamp(blend, 0, 1);
  }

  /** Apply per-frame updates: tracking lerp, clamps, camera placement. */
  update(): void {
    if (this.trackedPoint !== null) {
      this.pose.target.lerp(this.trackedPoint, this.trackBlend);
      if (this.trackDistance !== null) {
        this.pose.distance +=
          (Math.min(this.trackDistance, this.defaultPose.distance) -
            this.pose.distance) *
          this.trackBlend;
      }
      this.returningToDefault = false;
    } else if (this.returningToDefault) {
      const d = this.defaultPose;
      this.pose.target.lerp(d.target, this.returnBlend);
      this.pose.distance +=
        (d.distance - this.pose.distance) * this.returnBlend;
      this.pose.yaw += (d.yaw - this.pose.yaw) * this.returnBlend;
      this.pose.pitch += (d.pitch - this.pose.pitch) * this.returnBlend;
      const settled =
        this.pose.target.distanceTo(d.target) < 0.05 &&
        Math.abs(this.pose.distance - d.distance) < 0.05;
      if (settled) {
        this.pose = clonePose(d);
        this.returningToDefault = false;
      }
    }
    this.clampTarget();
    this.applyToCamera();
  }

  /** Current distance (tests / debug). */
  get distance(): number {
    return this.pose.distance;
  }

  /** Current look-at target (tests / debug). */
  get target(): THREE.Vector3 {
    return this.pose.target;
  }

  /** World units per screen pixel at the current distance (for pan). */
  private unitsPerPixel(): number {
    const vFov = (this.camera.fov * Math.PI) / 180;
    return (2 * this.pose.distance * Math.tan(vFov / 2)) / this.viewportHeight;
  }

  private clampTarget(): void {
    this.pose.target.x = THREE.MathUtils.clamp(
      this.pose.target.x,
      this.bounds.minX,
      this.bounds.maxX,
    );
    this.pose.target.y = THREE.MathUtils.clamp(
      this.pose.target.y,
      this.bounds.minY,
      this.bounds.maxY,
    );
    // Side-on plane: no depth pan in Stage 1.
    this.pose.target.z = 0;
  }

  private applyToCamera(): void {
    const { target, distance, yaw, pitch } = this.pose;
    const cosPitch = Math.cos(pitch);
    this.camera.position.set(
      target.x + distance * cosPitch * Math.sin(yaw),
      target.y + distance * Math.sin(pitch),
      target.z + distance * cosPitch * Math.cos(yaw),
    );
    this.camera.lookAt(target);
  }
}

function clonePose(pose: CameraPose): CameraPose {
  return {
    target: pose.target.clone(),
    distance: pose.distance,
    yaw: pose.yaw,
    pitch: pose.pitch,
  };
}

/**
 * Application shell (stage 4): owns the renderer, camera, input, UI and save
 * data, and runs one {@link LevelSession} at a time.
 *
 * Rules live in `game/`; this file only connects them to the screen.
 */
import * as THREE from 'three';
import { GameLoop, PHYSICS_STEP } from './core/GameLoop';
import { PerfLog } from './core/PerfLog';
import {
  LocalStorageSaveStore,
  newSave,
  type SaveData,
  type SaveStore,
  type Settings,
} from './core/SaveStore';
import { loadAmmunition, type AmmoId } from './data/ammunition';
import { buildTowerLevel } from './data/fixtures/tower';
import { loadMaterials } from './data/materials';
import {
  LevelLoader,
  type Level,
  type TrebuchetFeature,
} from './game/LevelLoader';
import { LevelSession, type LevelResult } from './game/LevelSession';
import {
  canUseAmmo,
  claimDailyBonus,
  completeLevel,
  DAILY_BONUS,
  grantEarnedAmmo,
  isLevelUnlocked,
  localDay,
  reachedLevel,
  spendAmmo,
  totalStars,
  unlockedFeatures,
} from './game/Progression';
import { suggestPower } from './game/assist';
import type { TrebuchetConfig } from './game/Trebuchet';
import { ruinedFraction, SCORE_WEIGHTS } from './game/WinLossEvaluator';
import { ControlsUI } from './input/ControlsUI';
import { InputManager, type InputKeyCode } from './input/InputManager';
import { AudioManager } from './audio/AudioManager';
import type { AssetLibrary } from './render/AssetLibrary';
import { CameraRig, type CameraPose } from './render/CameraRig';
import { isCoarsePointer, prefersReducedMotion } from './render/device';
import { Effects } from './render/effects/Effects';
import { presetFor } from './render/environments/presets';
import { Scene } from './render/Scene';
import { SessionView } from './render/SessionView';
import { button, el } from './ui/dom';
import { HUD, type AmmoOption } from './ui/HUD';
import { levelSelectScreen } from './ui/LevelSelect';
import {
  errorScreen,
  menuScreen,
  pauseScreen,
  settingsScreen,
} from './ui/Menu';
import { resultScreen } from './ui/ResultScreen';
import './ui/ui.css';

const TRACK_BLEND = 0.12;
const TRACK_DISTANCE = 34;
const RETURN_BLEND = 0.08;
const PULLBACK_NUDGE = 3;
const ANGLE_NUDGE = 1;
const HUD_INTERVAL_MS = 150;
const PERF_SAMPLE_MS = 100;
/** Particles alive at once (T5.9). */
const PARTICLES_DESKTOP = 1000;
const PARTICLES_TOUCH = 350;
const FADE_MS = 400;
/** Wait for a slider to rest before working out a suggestion (~30 ms). */
const ASSIST_DELAY_MS = 120;
/** Dev-only stage 3 performance scene: `?level=tower`. Never saved. */
const SANDBOX_ID = 'tower';

const FEATURE_NAMES: Record<TrebuchetFeature, string> = {
  counterweight:
    'adjustable counterweight (heavier hits harder but falls shorter)',
  sling: 'adjustable sling',
};

export class App {
  readonly loop = new GameLoop();
  readonly perf = new PerfLog();
  readonly cameraRig: CameraRig;
  readonly scene: Scene;
  readonly effects: Effects;
  readonly audio: AudioManager;
  session: LevelSession | null = null;
  private view: SessionView | null = null;

  private readonly assets: AssetLibrary;
  private readonly calm = prefersReducedMotion();
  private readonly fade = el('div', { className: 'fade' });
  private assistTimer = 0;

  private readonly loader = LevelLoader.bundled();
  private readonly materials = loadMaterials();
  private readonly ammo = loadAmmunition();
  private readonly store: SaveStore = new LocalStorageSaveStore();
  private save: SaveData;
  private dailyNotice: string | null = null;

  private readonly overlay = el('div', { className: 'overlay' });
  private readonly hud: HUD;
  private readonly controls: ControlsUI;
  private readonly devOverlay: HTMLElement | null;
  private lastResult: LevelResult | null = null;

  /** True while the player is in a level, false when one is just a backdrop. */
  private playing = false;
  /** Bumped per load so a slow, superseded load can tell it is stale. */
  private loadToken = 0;
  private lastFrameMs = performance.now();
  private lastHudMs = 0;
  private lastSampleMs = 0;
  private worstFrameMs = 0;
  private viewWidth = 0;

  constructor(canvas: HTMLCanvasElement, assets: AssetLibrary) {
    this.assets = assets;
    this.scene = new Scene({ canvas });
    this.effects = new Effects(this.scene.scene, {
      budget: isCoarsePointer() ? PARTICLES_TOUCH : PARTICLES_DESKTOP,
      calm: this.calm,
    });
    this.cameraRig = new CameraRig({
      aspect: window.innerWidth / window.innerHeight,
      bounds: { minX: -40, maxX: 140, minY: 0.5, maxY: 60 },
      maxDistance: 240,
    });
    this.scene.onResize((width, height) => {
      this.cameraRig.setViewport(width, height);
      this.frameLevel();
      // Turning a phone needs a new view; its address bar sliding away (a change
      // of height only) must not undo the player's own panning.
      if (width !== this.viewWidth) this.cameraRig.resetToDefault();
      this.viewWidth = width;
    });
    this.cameraRig.setViewport(window.innerWidth, window.innerHeight);

    this.save = grantEarnedAmmo(
      this.store.load() ?? newSave(),
      this.loader.ids,
      this.ammo,
    );
    const claimed = claimDailyBonus(this.save, localDay(new Date()));
    if (claimed !== this.save) {
      this.dailyNotice = `Daily bonus: +${DAILY_BONUS} ammo points`;
      this.updateSave(claimed);
    }

    this.audio = new AudioManager(this.save.settings);
    this.hud = new HUD({ pause: () => this.pause() });
    this.controls = new ControlsUI(this.hud.controls, {
      onAimChange: (change) => {
        this.session?.trebuchet.setConfig(change);
        this.refreshPreview();
        if (!('pullbackDeg' in change)) this.refreshAssist();
      },
      onFire: () => this.fire(),
    });
    document.body.append(
      el('div', { attrs: { id: 'ui' } }, [
        this.fade,
        this.hud.root,
        this.overlay,
      ]),
    );
    this.listenForAudio();
    const query = new URLSearchParams(window.location.search);
    if (query.has('debug')) {
      this.devOverlay = el('span');
      document.body.append(
        el('div', { className: 'dev-overlay' }, [
          this.devOverlay,
          button('Copy result', () => void this.copyResult()),
        ]),
      );
    } else {
      this.devOverlay = null;
    }

    new InputManager(canvas, {
      onDrag: (dx, dy) => this.cameraRig.pan(dx, dy),
      onPinch: (scale) => this.cameraRig.zoom(scale),
      onWheel: (delta) => this.cameraRig.wheelZoom(delta),
      onKeyDown: (key) => this.onKey(key),
    });
    this.loop.onPhysicsStep(() => this.session?.step(PHYSICS_STEP));
    this.loop.onRenderFrame(() => this.renderFrame());
  }

  async start(): Promise<void> {
    const level = new URLSearchParams(window.location.search).get('level');
    // Jumping straight to a level is a development shortcut.
    const jump =
      level === SANDBOX_ID ||
      ((import.meta.env.DEV || this.devOverlay !== null) &&
        this.loader.ids.includes(level ?? ''));
    if (level !== null && jump) await this.openLevel(level);
    else await this.showMenu();
    this.loop.start();
  }

  /** Put the last result on the clipboard for the balance notes. */
  private async copyResult(): Promise<void> {
    if (this.lastResult === null) return;
    await navigator.clipboard
      .writeText(JSON.stringify(this.lastResult))
      .catch(console.warn);
  }

  /** Browsers only allow sound after the player has done something. */
  private listenForAudio(): void {
    for (const type of ['pointerdown', 'pointerup', 'keydown'] as const) {
      window.addEventListener(type, () => this.audio.unlock(), {
        capture: true,
      });
    }
    window.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('button')) {
        this.audio.play('click');
      }
    });
    document.addEventListener('visibilitychange', () =>
      this.audio.setHidden(document.hidden),
    );
  }

  // ------------------------------------------------------------- screens

  private showScreen(screen: HTMLElement | null): void {
    this.overlay.replaceChildren(...(screen === null ? [] : [screen]));
    this.overlay.hidden = screen === null;
    // Keyboard and screen-reader users land in the new screen.
    screen?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  }

  private async showMenu(): Promise<void> {
    this.playing = false;
    this.hud.setVisible(false);
    this.renderMenu();
    // An untouched level makes the menu's background.
    const first = this.loader.ids[0];
    if (first !== undefined) await this.loadSession(first).catch(console.error);
  }

  private renderMenu(): void {
    this.showScreen(
      menuScreen(
        {
          stars: totalStars(this.save),
          maxStars: this.loader.ids.length * 3,
          ammoPoints: this.save.ammoPoints,
          notice: this.dailyNotice,
        },
        {
          play: () => this.showLevels(),
          settings: () => this.showSettings(() => this.renderMenu()),
        },
      ),
    );
    this.dailyNotice = null;
  }

  private showLevels(): void {
    const cards = this.loader.ids.map((id, i) => {
      const info = this.levelInfo(id);
      return {
        id,
        number: i + 1,
        info,
        earned: this.save.stars[id] ?? 0,
        unlocked: isLevelUnlocked(this.save, info?.requiredStars ?? 0),
      };
    });
    this.showScreen(
      levelSelectScreen(cards, totalStars(this.save), {
        open: (id) => void this.openLevel(id),
        back: () => this.renderMenu(),
      }),
    );
  }

  private showSettings(back: () => void): void {
    this.showScreen(
      settingsScreen(this.save.settings, {
        change: (settings) => this.applySettings(settings),
        back,
      }),
    );
  }

  private pause(): void {
    const { session } = this;
    if (!this.playing || session === null) return;
    session.state.setPaused(true);
    if (!session.state.paused) return; // already finished
    this.showScreen(
      pauseScreen({
        resume: () => this.resume(),
        retry: () => void this.retry(),
        settings: () => this.showSettings(() => this.pause()),
        menu: () => void this.showMenu(),
      }),
    );
  }

  private resume(): void {
    this.session?.state.setPaused(false);
    this.showScreen(null);
  }

  // -------------------------------------------------------------- levels

  private readLevel(id: string): Level {
    return id === SANDBOX_ID ? buildTowerLevel() : this.loader.load(id);
  }

  private levelInfo(id: string): Level | null {
    try {
      return this.readLevel(id);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  /** Start the level again, keeping the aim: most retries adjust the last shot. */
  private async retry(): Promise<void> {
    const { session } = this;
    if (session === null) return;
    await this.openLevel(session.level.id, session.trebuchet.getConfig());
  }

  private async openLevel(id: string, aim?: TrebuchetConfig): Promise<void> {
    try {
      if (!(await this.loadSession(id))) return;
    } catch (error) {
      console.error(error);
      this.playing = false;
      this.hud.setVisible(false);
      this.showScreen(
        errorScreen(
          error instanceof Error ? error.message : String(error),
          () => this.showLevels(),
        ),
      );
      return;
    }
    const { session } = this;
    if (session === null) return;
    this.playing = true;
    if (aim !== undefined) session.trebuchet.setConfig(aim);
    const { name, description, environment } = session.level;
    this.hud.setLevel(name, description, environment.wind.x);
    this.hud.setVisible(true);
    this.controls.setFeatures([
      ...session.level.trebuchet.unlockedFeatures,
      ...unlockedFeatures(reachedLevel(this.save, this.loader.ids)),
    ]);
    this.controls.syncFromConfig(session.trebuchet.getConfig());
    session.eventBus.on('game:phase', ({ to }) => this.onPhase(to));
    session.eventBus.on('level:finished', (result) => this.onFinished(result));
    this.onPhase('aiming');
    this.updateHud();
    // Again, now that the size of the controls is known.
    this.frameLevel();
    this.cameraRig.resetToDefault();
    this.showScreen(null);
  }

  /** Replace the current session. False if a newer load overtook this one. */
  private async loadSession(id: string): Promise<boolean> {
    this.loadToken += 1;
    const token = this.loadToken;
    const level = this.readLevel(id);
    const session = await LevelSession.create(level, {
      materials: this.materials,
      ammo: this.ammo,
    });
    if (token !== this.loadToken) {
      session.dispose();
      return false;
    }
    this.view?.dispose();
    this.session?.dispose();
    this.session = session;
    this.view = new SessionView(
      this.scene.scene,
      this.assets,
      session,
      this.ammo,
    );
    this.scene.setEnvironment(
      presetFor(level.environment.background),
      this.assets,
    );
    this.effects.attach(session);
    this.scene.warmUp(this.assets, this.cameraRig.camera);
    this.audio.attach(session);
    if (!this.calm) {
      this.fade.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: FADE_MS,
        easing: 'ease-out',
      });
    }
    this.frameLevel();
    this.cameraRig.resetToDefault();
    return true;
  }

  private onPhase(phase: string): void {
    const aiming = phase === 'aiming';
    this.controls.setAimEnabled(aiming);
    if (aiming) {
      this.refreshPreview();
      this.refreshAssist();
      this.cameraRig.clearTracking();
      this.cameraRig.easeToDefault(RETURN_BLEND);
    }
    this.view?.preview.setVisible(aiming && this.save.settings.trajectoryGuide);
    this.refreshAmmo();
  }

  private onFinished(result: LevelResult): void {
    this.lastResult = result;
    const { ids } = this.loader;
    const index = ids.indexOf(result.levelId);
    let unlocks: string[] = [];
    let pointsEarned = 0;
    if (index >= 0) {
      const done = completeLevel(
        this.save,
        result.levelId,
        result.stars,
        ids,
        this.ammo,
      );
      this.updateSave(done.save);
      pointsEarned = done.pointsEarned;
      unlocks = [
        ...done.newAmmo.map((id) => this.ammo[id].name),
        ...done.newFeatures.map((feature) => FEATURE_NAMES[feature]),
      ];
    }
    const nextId = index >= 0 ? ids[index + 1] : undefined;
    const requiredStars =
      nextId === undefined ? 0 : (this.levelInfo(nextId)?.requiredStars ?? 0);
    this.playing = false;
    this.hud.setVisible(false);
    this.showScreen(
      resultScreen(
        {
          result,
          levelName: this.session?.level.name ?? '',
          pointsEarned,
          unlocks,
          next:
            nextId === undefined
              ? null
              : {
                  unlocked: isLevelUnlocked(this.save, requiredStars),
                  requiredStars,
                },
        },
        {
          retry: () => void this.retry(),
          next: () => {
            if (nextId !== undefined) void this.openLevel(nextId);
          },
          menu: () => void this.showMenu(),
        },
      ),
    );
  }

  // ------------------------------------------------------------- playing

  private fire(): void {
    const { session } = this;
    if (session === null || !this.playing) return;
    const id = session.selectedAmmo;
    if (!canUseAmmo(this.save, this.ammo, id) || !session.fire()) return;
    // Paid on use, and saved at once so a reload cannot refund the shot.
    if (this.ammo[id].cost > 0) {
      this.updateSave(spendAmmo(this.save, this.ammo, id));
      this.refreshAmmo();
    }
    this.updateHud();
  }

  private ammoOptions(): AmmoOption[] {
    return (this.session?.level.availableAmmo ?? [])
      .filter((id) => this.save.unlockedAmmo.includes(id))
      .map((id) => ({
        id,
        name: this.ammo[id].name,
        cost: this.ammo[id].cost,
        color: this.ammo[id].color,
        usable: canUseAmmo(this.save, this.ammo, id),
      }));
  }

  private refreshAmmo(): void {
    const { session } = this;
    if (session === null) return;
    const aiming = session.state.phase === 'aiming';
    const options = this.ammoOptions();
    const current = options.find((o) => o.id === session.selectedAmmo);
    if (aiming && current?.usable !== true) {
      const fallback = options.find((o) => o.usable);
      if (fallback !== undefined) this.loadAmmo(fallback.id);
    }
    this.hud.setAmmo(
      options,
      session.selectedAmmo,
      this.save.ammoPoints,
      aiming,
      (id) => this.pickAmmo(id),
    );
  }

  private pickAmmo(id: AmmoId): void {
    if (this.session?.state.phase !== 'aiming') return;
    this.loadAmmo(id);
    this.refreshAmmo();
  }

  /** Heavy ammo flies shorter, so the arc and the suggestion follow it. */
  private loadAmmo(id: AmmoId): void {
    this.session?.selectAmmo(id);
    this.refreshPreview();
    this.refreshAssist();
  }

  /** Returns true when the key was used, so the page ignores it. */
  private onKey(key: InputKeyCode): boolean {
    const { session } = this;
    if (session === null || !this.playing) return false;
    if (key === 'Escape') {
      if (session.state.paused) this.resume();
      else this.pause();
      return true;
    }
    if (session.state.paused) return false; // leave keys to the menu buttons
    switch (key) {
      case 'Space':
        this.fire();
        break;
      case 'ArrowUp':
        this.nudge('pullbackDeg', PULLBACK_NUDGE, 0, 180);
        break;
      case 'ArrowDown':
        this.nudge('pullbackDeg', -PULLBACK_NUDGE, 0, 180);
        break;
      case 'ArrowRight':
        this.nudge('releaseAngleDeg', ANGLE_NUDGE, -30, 30);
        break;
      case 'ArrowLeft':
        this.nudge('releaseAngleDeg', -ANGLE_NUDGE, -30, 30);
        break;
      case 'KeyR':
        this.cameraRig.resetToDefault();
        break;
      default: {
        // 1–9, then 0 for the tenth.
        const slot = (Number(key.slice(-1)) + 9) % 10;
        const option = this.ammoOptions()[slot];
        if (option?.usable === true) this.pickAmmo(option.id);
      }
    }
    return true;
  }

  private nudge(
    key: 'pullbackDeg' | 'releaseAngleDeg',
    delta: number,
    min: number,
    max: number,
  ): void {
    const { session } = this;
    if (session?.state.phase !== 'aiming') return;
    const { trebuchet } = session;
    trebuchet.setConfig({
      [key]: THREE.MathUtils.clamp(
        trebuchet.getConfig()[key] + delta,
        min,
        max,
      ),
    });
    this.controls.syncFromConfig(trebuchet.getConfig());
    this.refreshPreview();
    if (key !== 'pullbackDeg') this.refreshAssist();
  }

  private refreshPreview(): void {
    const { session } = this;
    if (session === null) return;
    this.view?.preview.update(session.trebuchet.getPredictedRelease());
  }

  /** Assist setting (spec §10.4): suggest a power for the current aim. */
  private refreshAssist(): void {
    window.clearTimeout(this.assistTimer);
    this.controls.setSuggestion(null);
    if (!this.save.settings.assist) return;
    this.assistTimer = window.setTimeout(() => {
      const { session } = this;
      if (!this.playing || session?.state.phase !== 'aiming') return;
      this.controls.setSuggestion(suggestPower(session));
    }, ASSIST_DELAY_MS);
  }

  // -------------------------------------------------------------- saving

  private updateSave(save: SaveData): void {
    this.save = save;
    this.store.save(save);
  }

  private applySettings(settings: Settings): void {
    this.updateSave({ ...this.save, settings });
    this.audio.setSettings(settings);
    this.view?.preview.setVisible(
      this.playing &&
        settings.trajectoryGuide &&
        this.session?.state.phase === 'aiming',
    );
    this.refreshAssist();
  }

  // ----------------------------------------------------------- rendering

  /** Fit the trebuchet and the whole castle in the default view. */
  private frameLevel(): void {
    const { session } = this;
    if (session === null) return;
    const { top, bottom } = this.hud.insets();
    this.cameraRig.setInsets(top, bottom);
    const xs = session.level.castle.components.map((c) => c.position.x);
    const left = session.level.trebuchet.position.x - 8;
    const right = Math.max(...xs) + 8;
    const { fov, aspect } = this.cameraRig.camera;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const distance = (right - left) / (2 * halfHeight * aspect);
    const pose: CameraPose = {
      target: new THREE.Vector3((left + right) / 2, distance * 0.08, 0),
      distance,
      yaw: 0,
      pitch: 0.16,
    };
    this.cameraRig.setDefaultPose(pose);
  }

  private trackShot(): void {
    const { session } = this;
    if (session === null || !this.playing) return;
    if (!this.save.settings.cameraTracking) return;
    if (session.state.phase !== 'flight') return;
    // Once the shot is over this stops, leaving the view on the impact.
    if (
      session.trebuchet.state === 'firing' ||
      session.trebuchet.state === 'released'
    ) {
      this.cameraRig.trackPoint(
        session.trebuchet.getProjectilePosition(),
        TRACK_BLEND,
        TRACK_DISTANCE,
      );
    }
  }

  private updateHud(): void {
    const { session } = this;
    if (session === null) return;
    const goal = session.level.winConditions
      .map((c) =>
        c.type === 'destroyPercentage'
          ? `goal ${c.threshold}%`
          : session.castle.targetState().size > 1 || c.type !== 'destroyTarget'
            ? 'bring down the targets'
            : 'bring down the target',
      )
      .join(', ');
    const { timeLimit } = session.level;
    const ruined = ruinedFraction(session.status());
    this.hud.update({
      // Bonuses for accuracy, time and spare shots are added at the end.
      score: Math.round(SCORE_WEIGHTS.damage * ruined),
      damagePercent: ruined * 100,
      goal,
      shotsLeft: session.ammoLeft,
      shotsUsed: session.shotsUsed,
      timeLeft: timeLimit === undefined ? null : timeLimit - session.elapsed,
    });
  }

  private renderFrame(): void {
    const nowMs = performance.now();
    const frameMs = nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;
    this.worstFrameMs = Math.max(this.worstFrameMs, frameMs);

    this.trackShot();
    this.view?.update();
    this.cameraRig.update();
    const { camera } = this.cameraRig;
    const dt = Math.min(frameMs / 1000, 0.1);
    const playDt = this.session?.state.paused === true ? 0 : dt;
    this.effects.update(playDt, this.scene.pointScale(camera));
    this.audio.update(camera);
    this.scene.render(camera, this.calm ? 0 : dt);

    if (this.playing && nowMs - this.lastHudMs >= HUD_INTERVAL_MS) {
      this.lastHudMs = nowMs;
      this.updateHud();
    }
    if (
      this.devOverlay !== null &&
      nowMs - this.lastSampleMs >= PERF_SAMPLE_MS
    ) {
      this.lastSampleMs = nowMs;
      this.samplePerformance(nowMs, this.devOverlay);
    }
  }

  private samplePerformance(timeMs: number, overlay: HTMLElement): void {
    const { session } = this;
    if (session === null) return;
    let awake = 0;
    session.physics.world.bodies.forEach((body) => {
      if (!body.isSleeping()) awake += 1;
    });
    const sample = {
      timeMs,
      fps: this.loop.fps,
      worstFrameMs: this.worstFrameMs,
      bodies: session.physics.bodyCount,
      awake,
      debris: session.destruction.debrisCount,
      drawCalls: this.scene.renderer.info.render.calls,
    };
    this.worstFrameMs = 0;
    this.perf.push(sample);
    overlay.textContent =
      `FPS ${sample.fps.toFixed(0)} · bodies ${sample.bodies} ` +
      `(${awake} awake) · debris ${sample.debris} · draws ${sample.drawCalls} · ` +
      `${(ruinedFraction(session.status()) * 100).toFixed(1)}% · ` +
      `shot ${session.shotsUsed} `;
  }
}

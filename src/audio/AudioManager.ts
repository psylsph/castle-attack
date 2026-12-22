/**
 * Plays the synthesised sounds (stage 5, T5.10–T5.12).
 *
 * World sounds are placed in 3D and heard from the camera; UI sounds are flat.
 * Nothing exists until {@link AudioManager.unlock} runs inside a user gesture,
 * as mobile Safari requires, so every call before that is a silent no-op.
 */
import type * as THREE from 'three';
import type { Settings } from '../core/SaveStore';
import type { LevelSession } from '../game/LevelSession';
import type { Vector3 } from '../game/types';
import { LOOPS, SOUND_NAMES, synthesise, type SoundName } from './synth';

/** Needed the moment a level starts; the others are made while idle. */
const FIRST: readonly SoundName[] = ['click', 'creak', 'release', 'load'];
/** Repeats of one sound closer together than this merge into one (s). */
const MIN_GAP = 0.07;
const MAX_VOICES = 14;
/** The camera is usually 50–90 m away, so sounds carry that far. */
const FULL_VOLUME_DISTANCE = 35;
const FADE = 0.08;

const GAIN: Record<SoundName, number> = {
  click: 0.3,
  load: 0.45,
  creak: 0.5,
  release: 0.8,
  flight: 0.45,
  stone_impact: 1,
  ground_impact: 0.7,
  wood_break: 0.7,
  glass_break: 0.6,
  collapse: 0.8,
  explosion: 1.2,
  fire: 0.6,
  victory: 0.7,
  defeat: 0.6,
};

interface Loop {
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: PannerNode;
}

export class AudioManager {
  /** How often each sound has started (browser tests, console). */
  readonly played = new Map<SoundName, number>();
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<SoundName, AudioBuffer>();
  private readonly loops = new Map<SoundName, Loop>();
  private readonly lastStart = new Map<SoundName, number>();
  private voices = 0;
  private hidden = false;
  private settings: Pick<Settings, 'sound' | 'volume'>;
  private session: LevelSession | null = null;
  private unsubscribe: (() => void)[] = [];

  constructor(settings: Pick<Settings, 'sound' | 'volume'>) {
    this.settings = settings;
  }

  get running(): boolean {
    return this.context?.state === 'running';
  }

  /** Call from a user gesture. Safe to call on every one. */
  unlock(): void {
    if (this.context === null) {
      if (typeof AudioContext === 'undefined') return;
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
      this.applyVolume();
      for (const name of FIRST) this.buffer(name);
      this.prepareRest();
    }
    // iOS also stops the context after calls and app switches.
    if (this.context.state !== 'running' && !this.hidden) {
      this.context.resume().catch(() => undefined);
    }
  }

  setSettings(settings: Pick<Settings, 'sound' | 'volume'>): void {
    this.settings = settings;
    this.applyVolume();
  }

  /** Silence a tab the player has left. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    const { context } = this;
    if (context === null) return;
    (hidden ? context.suspend() : context.resume()).catch(() => undefined);
  }

  play(name: SoundName, at?: Vector3): void {
    const { context, master } = this;
    if (context === null || master === null || !this.settings.sound) return;
    if (context.state !== 'running' && name !== 'click') return;
    const now = context.currentTime;
    if (now - (this.lastStart.get(name) ?? -1) < MIN_GAP) return;
    if (this.voices >= MAX_VOICES) return;
    this.lastStart.set(name, now);
    this.played.set(name, (this.played.get(name) ?? 0) + 1);

    const source = context.createBufferSource();
    source.buffer = this.buffer(name);
    const gain = context.createGain();
    gain.gain.value = GAIN[name];
    source.connect(gain);
    let last: AudioNode = gain;
    if (at !== undefined) {
      // World sounds vary a little so repeats do not sound stamped.
      source.playbackRate.value = 0.88 + Math.random() * 0.24;
      const panner = this.createPanner(at);
      gain.connect(panner);
      last = panner;
    }
    last.connect(master);
    this.voices += 1;
    source.onended = () => {
      this.voices -= 1;
      last.disconnect();
    };
    source.start();
  }

  attach(session: LevelSession): void {
    for (const off of this.unsubscribe) off();
    for (const name of LOOPS) this.stopLoop(name);
    this.session = session;
    const { eventBus, trebuchet } = session;
    const machine = trebuchet.position;
    this.unsubscribe = [
      eventBus.on('shot:fired', () => this.play('creak', machine)),
      eventBus.on('shot:released', () => this.play('release', machine)),
      eventBus.on('projectile:impact', ({ position, componentId }) =>
        this.play(
          componentId === null ? 'ground_impact' : 'stone_impact',
          position,
        ),
      ),
      eventBus.on('projectile:exploded', ({ position }) =>
        this.play('explosion', position),
      ),
      eventBus.on('component:destroyed', ({ position, metadata }) => {
        const { material } = metadata;
        if (material === 'wood') this.play('wood_break', position);
        else if (material === 'glass') this.play('glass_break', position);
        else this.play('collapse', position);
      }),
      eventBus.on('game:phase', ({ from, to }) => {
        if (from === 'evaluating' && to === 'aiming') {
          this.play('load', machine);
        }
      }),
      eventBus.on('level:finished', ({ won }) =>
        this.play(won ? 'victory' : 'defeat'),
      ),
    ];
  }

  /** Once a frame: listen from the camera and keep the loops in step. */
  update(camera: THREE.Camera): void {
    const { context, session } = this;
    if (context === null || session === null) return;
    const { listener } = context;
    const { x, y, z } = camera.position;
    // Firefox only has the older setter. The camera always faces -Z.
    if ('positionX' in listener) {
      listener.positionX.value = x;
      listener.positionY.value = y;
      listener.positionZ.value = z;
    } else {
      (listener as AudioListener).setPosition(x, y, z);
    }

    const active = !session.state.paused && this.settings.sound;
    this.setLoop(
      'flight',
      active && session.shotAirborne
        ? session.trebuchet.getProjectilePosition()
        : null,
    );
    const burning = active ? session.burning[0] : undefined;
    const fire =
      burning === undefined ? undefined : session.castle.getComponent(burning);
    this.setLoop(
      'fire',
      fire === undefined || fire.destroyed ? null : fire.body.translation(),
    );
  }

  // ------------------------------------------------------------ internals

  private applyVolume(): void {
    const { sound, volume } = this.settings;
    if (this.master !== null) this.master.gain.value = sound ? volume : 0;
  }

  private buffer(name: SoundName): AudioBuffer {
    const made = this.buffers.get(name);
    if (made !== undefined) return made;
    const context = this.context as AudioContext;
    const samples = synthesise(name, context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.getChannelData(0).set(samples);
    this.buffers.set(name, buffer);
    return buffer;
  }

  /** One sound per timer tick, so no frame carries them all. */
  private prepareRest(): void {
    const next = SOUND_NAMES.find((name) => !this.buffers.has(name));
    if (next === undefined) return;
    window.setTimeout(() => {
      this.buffer(next);
      this.prepareRest();
    }, 60);
  }

  private createPanner(at: Vector3): PannerNode {
    return new PannerNode(this.context as AudioContext, {
      panningModel: 'equalpower',
      distanceModel: 'inverse',
      refDistance: FULL_VOLUME_DISTANCE,
      rolloffFactor: 0.8,
      positionX: at.x,
      positionY: at.y,
      positionZ: at.z,
    });
  }

  private setLoop(name: SoundName, at: Vector3 | null): void {
    if (at === null) {
      this.stopLoop(name);
      return;
    }
    let loop = this.loops.get(name);
    if (loop === undefined) {
      const { context, master } = this;
      if (context === null || master === null) return;
      const source = context.createBufferSource();
      source.buffer = this.buffer(name);
      source.loop = true;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, context.currentTime);
      gain.gain.linearRampToValueAtTime(GAIN[name], context.currentTime + FADE);
      const panner = this.createPanner(at);
      source.connect(gain).connect(panner).connect(master);
      source.start();
      loop = { source, gain, panner };
      this.loops.set(name, loop);
      this.played.set(name, (this.played.get(name) ?? 0) + 1);
    }
    loop.panner.positionX.value = at.x;
    loop.panner.positionY.value = at.y;
    loop.panner.positionZ.value = at.z;
  }

  private stopLoop(name: SoundName): void {
    const loop = this.loops.get(name);
    if (loop === undefined || this.context === null) return;
    this.loops.delete(name);
    const now = this.context.currentTime;
    loop.gain.gain.setTargetAtTime(0, now, FADE / 3);
    loop.source.onended = () => loop.panner.disconnect();
    loop.source.stop(now + FADE * 2);
  }
}

/**
 * Typed publish/subscribe event bus (stage 3; manifest: src/core/EventBus.ts).
 *
 * Decouples the systems that produce game events (damage → destruction →
 * stats → win conditions) from the systems that react to them. Payloads are
 * typed per event name via {@link EventPayloads}, so a malformed emit or
 * subscribe is a compile error rather than a runtime surprise.
 *
 * `on()` returns an unsubscribe function; `clear()` drops everything (level
 * teardown / test isolation).
 */
import type { AmmoId } from '../data/ammunition';
import type { GamePhase } from '../game/GameState';
import type { LevelResult } from '../game/LevelSession';
import type {
  ComponentMetadata,
  HealthState,
  MaterialName,
  Vector3,
} from '../game/types';

/** Payload carried by each game event. Extend as new events are needed. */
export interface EventPayloads {
  'component:damaged': {
    id: string;
    material: MaterialName;
    hp: number;
    maxHp: number;
    state: HealthState;
  };
  'component:destroyed': {
    metadata: ComponentMetadata;
    position: Vector3;
  };
  /** A projectile touched something other than its own trebuchet. */
  'projectile:impact': {
    position: Vector3;
    /** Struck castle component, or null for the ground, terrain or debris. */
    componentId: string | null;
  };
  /** An explosive projectile went off. */
  'projectile:exploded': { position: Vector3 };
  'shot:fired': { ammo: AmmoId };
  'shot:released': { ammo: AmmoId };
  'game:phase': { from: GamePhase; to: GamePhase };
  'level:finished': LevelResult;
}

export type EventName = keyof EventPayloads;

export class EventBus {
  // Handlers are stored under a `never`-parameter signature (the standard
  // contravariance trick for a heterogeneous handler map without `any`);
  // `emit` casts back to the event-specific signature at the call site.
  private readonly handlers = new Map<
    EventName,
    Set<(payload: never) => void>
  >();

  /** Subscribe to `event`; returns an unsubscribe function. */
  on<K extends EventName>(
    event: K,
    handler: (payload: EventPayloads[K]) => void,
  ): () => void {
    let set = this.handlers.get(event);
    if (set === undefined) {
      set = new Set<(payload: never) => void>();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  /**
   * Emit `event` to all current subscribers. The handler set is snapshotted so
   * a handler that subscribes/unsubscribes during the emit cannot mutate the
   * iteration (new subscribers are not called by the emit in progress).
   */
  emit<K extends EventName>(event: K, payload: EventPayloads[K]): void {
    const set = this.handlers.get(event);
    if (set === undefined) return;
    for (const handler of [...set]) {
      (handler as (payload: EventPayloads[K]) => void)(payload);
    }
  }

  /** Drop all subscribers. */
  clear(): void {
    this.handlers.clear();
  }
}

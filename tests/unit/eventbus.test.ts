/**
 * EventBus behaviour (stage 3): typed delivery, unsubscribe, no-subscriber
 * emits, and clear().
 */
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/EventBus';
import type { ComponentMetadata } from '../../src/game/types';

const meta = (over: Partial<ComponentMetadata> = {}): ComponentMetadata => ({
  id: 'block-1',
  hp: 0,
  maxHp: 300,
  material: 'stone',
  isTarget: false,
  meshId: 'mesh-1',
  bodyHandle: 7,
  ...over,
});

describe('EventBus', () => {
  it('delivers the payload to a subscriber', () => {
    const bus = new EventBus();
    const seen: number[] = [];
    bus.on('component:damaged', (p) => seen.push(p.hp));
    bus.emit('component:damaged', {
      id: 'a',
      material: 'wood',
      hp: 50,
      maxHp: 100,
      state: 'damaged',
    });
    expect(seen).toEqual([50]);
  });

  it('supports multiple subscribers and per-subscriber unsubscribe', () => {
    const bus = new EventBus();
    let count = 0;
    const off1 = bus.on('component:destroyed', () => {
      count += 1;
    });
    bus.on('component:destroyed', () => {
      count += 1;
    });
    const payload = { metadata: meta(), position: { x: 0, y: 0, z: 0 } };
    bus.emit('component:destroyed', payload);
    expect(count).toBe(2);
    off1();
    bus.emit('component:destroyed', payload);
    expect(count).toBe(3);
  });

  it('ignores emits with no subscribers', () => {
    const bus = new EventBus();
    expect(() =>
      bus.emit('component:damaged', {
        id: 'a',
        material: 'glass',
        hp: 1,
        maxHp: 50,
        state: 'critical',
      }),
    ).not.toThrow();
  });

  it('clear() removes all handlers', () => {
    const bus = new EventBus();
    let count = 0;
    bus.on('component:destroyed', () => {
      count += 1;
    });
    bus.clear();
    bus.emit('component:destroyed', {
      metadata: meta(),
      position: { x: 1, y: 2, z: 3 },
    });
    expect(count).toBe(0);
  });

  it('a handler subscribing during emit is not called by that emit', () => {
    const bus = new EventBus();
    let secondCalled = 0;
    bus.on('component:destroyed', () => {
      bus.on('component:destroyed', () => {
        secondCalled += 1;
      });
    });
    bus.emit('component:destroyed', {
      metadata: meta(),
      position: { x: 0, y: 0, z: 0 },
    });
    expect(secondCalled).toBe(0); // snapshot semantics: new subscriber waits
  });
});

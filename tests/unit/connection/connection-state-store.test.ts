import { describe, expect, it } from 'vitest';
import ConnectionStateStore from '../../../src/connection/connection-state-store.js';
import type {
  ConnectionSnapshot,
  ConnectionState,
  ConnectionStateListener,
} from '../../../src/index.js';

describe('ConnectionStateStore', (): void => {
  it('should provide an immutable initial snapshot', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const snapshot: ConnectionSnapshot = store.getSnapshot();

    expect(snapshot).toEqual({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
      reconnectAttempt: 0,
      pendingRequests: 0,
      bufferedAmount: 0,
      lastCloseCode: null,
      nextReconnectAt: null,
    });

    expect(Object.isFrozen(snapshot)).toBe(true);

    expect(Reflect.set(snapshot, 'state', 'connected')).toBe(false);

    expect(store.getSnapshot()).toBe(snapshot);
  });

  it('should immediately deliver the current snapshot', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const snapshots: ConnectionSnapshot[] = [];

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      snapshots.push(snapshot);
    });

    expect(snapshots).toHaveLength(1);

    expect(snapshots[0]).toBe(store.getSnapshot());
  });

  it('should publish changes without mutating previous snapshots', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const snapshots: ConnectionSnapshot[] = [];

    const initial: ConnectionSnapshot = store.getSnapshot();

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      snapshots.push(snapshot);
    });

    store.update({
      state: 'connecting',
    });

    store.update({
      state: 'connected',
      connectedAt: 123456,
    });

    expect(snapshots).toHaveLength(3);

    expect(initial.state).toBe('disconnected');
    expect(initial.ready).toBe(false);
    expect(initial.connectedAt).toBeNull();

    expect(snapshots[1]?.state).toBe('connecting');
    expect(snapshots[1]?.ready).toBe(false);

    expect(snapshots[2]?.state).toBe('connected');
    expect(snapshots[2]?.ready).toBe(true);
    expect(snapshots[2]?.connectedAt).toBe(123456);

    expect(Object.isFrozen(store.getSnapshot())).toBe(true);
  });

  it('should avoid redundant snapshots and notifications', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const snapshots: ConnectionSnapshot[] = [];

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      snapshots.push(snapshot);
    });

    const initial: ConnectionSnapshot = store.getSnapshot();

    store.update({});

    store.update({
      state: 'disconnected',
      pendingRequests: 0,
    });

    expect(store.getSnapshot()).toBe(initial);

    expect(snapshots).toHaveLength(1);
  });

  it('should publish metadata changes without a state transition', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    store.update({
      state: 'connected',
      connectedAt: 123456,
    });

    const snapshots: ConnectionSnapshot[] = [];

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      snapshots.push(snapshot);
    });

    store.update({
      pendingRequests: 2,
      bufferedAmount: 128,
    });

    expect(snapshots).toHaveLength(2);

    expect(snapshots[0]?.pendingRequests).toBe(0);
    expect(snapshots[0]?.bufferedAmount).toBe(0);

    expect(snapshots[1]).toEqual({
      state: 'connected',
      ready: true,
      connectedAt: 123456,
      reconnectAttempt: 0,
      pendingRequests: 2,
      bufferedAmount: 128,
      lastCloseCode: null,
      nextReconnectAt: null,
    });
  });

  it('should support independent subscriptions and idempotent unsubscription', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const states: ConnectionState[] = [];

    const listener: ConnectionStateListener = (snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    };

    const unsubscribeFirst: () => void = store.subscribe(listener);

    const unsubscribeSecond: () => void = store.subscribe(listener);

    expect(states).toEqual(['disconnected', 'disconnected']);

    unsubscribeFirst();
    unsubscribeFirst();

    store.update({
      state: 'connecting',
    });

    expect(states).toEqual(['disconnected', 'disconnected', 'connecting']);

    unsubscribeSecond();

    store.update({
      state: 'connected',
      connectedAt: 123456,
    });

    expect(states).toHaveLength(3);
  });

  it('should isolate synchronous and asynchronous listener failures', async (): Promise<void> => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const states: ConnectionState[] = [];

    store.subscribe((): void => {
      throw new Error('Synchronous listener failure.');
    });

    store.subscribe((): Promise<void> => {
      return Promise.reject(new Error('Asynchronous listener failure.'));
    });

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    expect((): void => {
      store.update({
        state: 'connecting',
      });
    }).not.toThrow();

    await Promise.resolve();

    expect(states).toEqual(['disconnected', 'connecting']);

    expect(store.getSnapshot().state).toBe('connecting');
  });

  it('should not publish obsolete snapshots after a reentrant update', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const firstStates: ConnectionState[] = [];

    const secondStates: ConnectionState[] = [];

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      firstStates.push(snapshot.state);

      if (snapshot.state === 'connecting') {
        store.update({
          state: 'connected',
          connectedAt: 123456,
        });
      }
    });

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      secondStates.push(snapshot.state);
    });

    store.update({
      state: 'connecting',
    });

    expect(firstStates).toEqual(['disconnected', 'connecting', 'connected']);

    expect(secondStates).toEqual(['disconnected', 'connected']);

    expect(store.getSnapshot().state).toBe('connected');
  });

  it('should handle subscription changes during notification', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const existingStates: ConnectionState[] = [];

    const newStates: ConnectionState[] = [];

    let unsubscribeExisting: () => void = (): void => {
      // Replaced before the first state change.
    };

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'connecting') {
        unsubscribeExisting();

        store.subscribe((current: ConnectionSnapshot): void => {
          newStates.push(current.state);
        });
      }
    });

    unsubscribeExisting = store.subscribe((snapshot: ConnectionSnapshot): void => {
      existingStates.push(snapshot.state);
    });

    store.update({
      state: 'connecting',
    });

    store.update({
      state: 'connected',
      connectedAt: 123456,
    });

    expect(existingStates).toEqual(['disconnected']);

    expect(newStates).toEqual(['connecting', 'connected']);
  });

  it('should preserve the terminal snapshot and notify late subscribers only once', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const snapshots: ConnectionSnapshot[] = [];

    const unsubscribe: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      snapshots.push(snapshot);
    });

    store.update({
      state: 'disposed',
      lastCloseCode: 1000,
    });

    const terminal: ConnectionSnapshot = store.getSnapshot();

    expect(terminal.state).toBe('disposed');

    expect(terminal.ready).toBe(false);

    expect(terminal.lastCloseCode).toBe(1000);

    expect(Object.isFrozen(terminal)).toBe(true);

    store.update({
      state: 'connected',
      connectedAt: 123456,
    });

    store.update({
      lastCloseCode: 1006,
    });

    expect(store.getSnapshot()).toBe(terminal);

    expect(snapshots).toHaveLength(2);

    expect(snapshots[1]).toBe(terminal);

    const lateSnapshots: ConnectionSnapshot[] = [];

    const unsubscribeLate: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      lateSnapshots.push(snapshot);
    });

    expect(lateSnapshots).toEqual([terminal]);

    unsubscribe();
    unsubscribe();

    unsubscribeLate();
    unsubscribeLate();

    store.update({
      state: 'disconnected',
    });

    expect(lateSnapshots).toEqual([terminal]);

    expect(store.getSnapshot()).toBe(terminal);
  });

  it('should deliver terminal snapshots during reentrant publication', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const firstStates: ConnectionState[] = [];

    const secondStates: ConnectionState[] = [];

    const lateStates: ConnectionState[] = [];

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      firstStates.push(snapshot.state);

      if (snapshot.state === 'connecting') {
        store.update({
          state: 'disposed',
        });
      }

      if (snapshot.state === 'disposed') {
        store.subscribe((current: ConnectionSnapshot): void => {
          lateStates.push(current.state);
        });
      }
    });

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      secondStates.push(snapshot.state);
    });

    store.update({
      state: 'connecting',
    });

    expect(firstStates).toEqual(['disconnected', 'connecting', 'disposed']);

    expect(secondStates).toEqual(['disconnected', 'disposed']);

    expect(lateStates).toEqual(['disposed']);

    store.update({
      state: 'connected',
    });

    expect(store.getSnapshot().state).toBe('disposed');

    expect(firstStates).toHaveLength(3);

    expect(secondStates).toHaveLength(2);

    expect(lateStates).toHaveLength(1);
  });

  it('should return an inactive subscription when disposal occurs during initial notification', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const states: ConnectionState[] = [];

    const unsubscribe: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);

      if (snapshot.state === 'disconnected') {
        store.update({
          state: 'disposed',
        });
      }
    });

    const terminal: ConnectionSnapshot = store.getSnapshot();

    expect(states).toEqual(['disconnected', 'disposed']);

    expect(terminal.state).toBe('disposed');

    unsubscribe();
    unsubscribe();

    store.update({
      state: 'connected',
    });

    expect(states).toEqual(['disconnected', 'disposed']);

    expect(store.getSnapshot()).toBe(terminal);

    const lateStates: ConnectionState[] = [];

    const unsubscribeLate: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      lateStates.push(snapshot.state);
    });

    unsubscribeLate();
    unsubscribeLate();

    expect(lateStates).toEqual(['disposed']);

    expect(store.getSnapshot()).toBe(terminal);
  });

  it('should safely release subscriptions removed during terminal notification', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const firstStates: ConnectionState[] = [];

    const secondStates: ConnectionState[] = [];

    let unsubscribeFirst: () => void = (): void => {
      // Replaced before terminal notification.
    };

    let unsubscribeSecond: () => void = (): void => {
      // Replaced before terminal notification.
    };

    unsubscribeFirst = store.subscribe((snapshot: ConnectionSnapshot): void => {
      firstStates.push(snapshot.state);

      if (snapshot.state === 'disposed') {
        unsubscribeFirst();

        unsubscribeSecond();
      }
    });

    unsubscribeSecond = store.subscribe((snapshot: ConnectionSnapshot): void => {
      secondStates.push(snapshot.state);
    });

    store.update({
      state: 'disposed',
    });

    const terminal: ConnectionSnapshot = store.getSnapshot();

    expect(firstStates).toEqual(['disconnected', 'disposed']);

    expect(secondStates).toEqual(['disconnected']);

    unsubscribeFirst();
    unsubscribeSecond();

    unsubscribeFirst();
    unsubscribeSecond();

    const lateStates: ConnectionState[] = [];

    const unsubscribeLate: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      lateStates.push(snapshot.state);
    });

    unsubscribeLate();

    store.update({
      state: 'connected',
    });

    expect(firstStates).toEqual(['disconnected', 'disposed']);

    expect(secondStates).toEqual(['disconnected']);

    expect(lateStates).toEqual(['disposed']);

    expect(store.getSnapshot()).toBe(terminal);
  });

  it('should publish only the final snapshot of nested batches', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const snapshots: ConnectionSnapshot[] = [];

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      snapshots.push(snapshot);
    });

    store.batch((): void => {
      store.update({
        state: 'connected',
      });

      store.batch((): void => {
        store.update({
          pendingRequests: 2,
        });

        expect(store.getSnapshot().pendingRequests).toBe(2);

        expect(snapshots).toHaveLength(1);
      });

      store.update({
        pendingRequests: 1,
      });

      expect(snapshots).toHaveLength(1);
    });

    expect(snapshots).toHaveLength(2);

    expect(snapshots[1]).toBe(store.getSnapshot());

    expect(snapshots[1]).toMatchObject({
      state: 'connected',
      ready: true,
      pendingRequests: 1,
    });
  });

  it('should restore snapshot publication after a batch throws', (): void => {
    const store: ConnectionStateStore = new ConnectionStateStore();

    const states: ConnectionState[] = [];

    store.subscribe((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    expect((): void => {
      store.batch((): void => {
        store.update({
          state: 'connecting',
        });

        throw new Error('Fixture batch failure.');
      });
    }).toThrow('Fixture batch failure.');

    expect(states).toEqual(['disconnected', 'connecting']);

    store.update({
      state: 'connected',
    });

    expect(states).toEqual(['disconnected', 'connecting', 'connected']);
  });
});

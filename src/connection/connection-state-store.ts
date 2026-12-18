import type { ConnectionSnapshot, ConnectionStateListener } from './connection-state.js';

type ConnectionSnapshotValues = Omit<ConnectionSnapshot, 'ready'>;

interface StateSubscription {
  listener: ConnectionStateListener | undefined;

  lastSnapshot: ConnectionSnapshot | undefined;

  owner: Set<StateSubscription> | undefined;
}

function releaseSubscription(subscription: StateSubscription): void {
  const owner: Set<StateSubscription> | undefined = subscription.owner;

  subscription.owner = undefined;
  subscription.listener = undefined;
  subscription.lastSnapshot = undefined;

  owner?.delete(subscription);
}

function createUnsubscribe(subscription: StateSubscription): () => void {
  return (): void => {
    releaseSubscription(subscription);
  };
}

function inactiveUnsubscribe(): void {
  // A terminal snapshot does not create an active subscription.
}

function createSnapshot(values: ConnectionSnapshotValues): ConnectionSnapshot {
  return Object.freeze({
    state: values.state,
    ready: values.state === 'connected',
    connectedAt: values.connectedAt,
    reconnectAttempt: values.reconnectAttempt,
    pendingRequests: values.pendingRequests,
    bufferedAmount: values.bufferedAmount,
    lastCloseCode: values.lastCloseCode,
    nextReconnectAt: values.nextReconnectAt,
  });
}

function areSnapshotsEqual(first: ConnectionSnapshot, second: ConnectionSnapshot): boolean {
  return (
    first.state === second.state &&
    first.ready === second.ready &&
    first.connectedAt === second.connectedAt &&
    first.reconnectAttempt === second.reconnectAttempt &&
    first.pendingRequests === second.pendingRequests &&
    first.bufferedAmount === second.bufferedAmount &&
    first.lastCloseCode === second.lastCloseCode &&
    first.nextReconnectAt === second.nextReconnectAt
  );
}

export default class ConnectionStateStore {
  private snapshot: ConnectionSnapshot = createSnapshot({
    state: 'disconnected',
    connectedAt: null,
    reconnectAttempt: 0,
    pendingRequests: 0,
    bufferedAmount: 0,
    lastCloseCode: null,
    nextReconnectAt: null,
  });

  private readonly subscriptions: Set<StateSubscription> = new Set<StateSubscription>();

  private publishing: boolean = false;

  getSnapshot(): ConnectionSnapshot {
    return this.snapshot;
  }

  subscribe(listener: ConnectionStateListener): () => void {
    if (this.snapshot.state === 'disposed') {
      this.notifyListener(listener, this.snapshot);

      return inactiveUnsubscribe;
    }

    const subscription: StateSubscription = {
      listener,
      lastSnapshot: this.snapshot,
      owner: this.subscriptions,
    };

    this.subscriptions.add(subscription);

    this.notifyListener(listener, this.snapshot);

    return createUnsubscribe(subscription);
  }

  update(changes: Partial<ConnectionSnapshotValues>): void {
    if (this.snapshot.state === 'disposed') {
      return;
    }

    const nextSnapshot: ConnectionSnapshot = createSnapshot({
      ...this.snapshot,
      ...changes,
    });

    if (areSnapshotsEqual(this.snapshot, nextSnapshot)) {
      return;
    }

    this.snapshot = nextSnapshot;

    this.publish();
  }

  private publish(): void {
    if (this.publishing) {
      return;
    }

    this.publishing = true;

    try {
      let snapshot: ConnectionSnapshot;

      do {
        snapshot = this.snapshot;

        const subscriptions: StateSubscription[] = [...this.subscriptions];

        for (const subscription of subscriptions) {
          if (snapshot !== this.snapshot) {
            break;
          }

          const listener: ConnectionStateListener | undefined = subscription.listener;

          if (listener === undefined || subscription.lastSnapshot === snapshot) {
            continue;
          }

          subscription.lastSnapshot = snapshot;

          this.notifyListener(listener, snapshot);
        }
      } while (snapshot !== this.snapshot);
    } finally {
      this.publishing = false;

      if (this.snapshot.state === 'disposed') {
        for (const subscription of this.subscriptions) {
          releaseSubscription(subscription);
        }
      }
    }
  }

  private notifyListener(listener: ConnectionStateListener, snapshot: ConnectionSnapshot): void {
    try {
      const result: unknown = listener(snapshot);

      if (result !== undefined) {
        void Promise.resolve(result).catch((): void => {
          // Asynchronous listener failures must not affect
          // connection state management.
        });
      }
    } catch {
      // Synchronous listener failures must not affect
      // connection state management.
    }
  }
}

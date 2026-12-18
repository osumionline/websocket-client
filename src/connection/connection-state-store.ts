import type { ConnectionSnapshot, ConnectionStateListener } from './connection-state.js';

type ConnectionSnapshotValues = Omit<ConnectionSnapshot, 'ready'>;

interface StateSubscription {
  readonly listener: ConnectionStateListener;

  lastSnapshot: ConnectionSnapshot;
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

      return (): void => {
        // A terminal snapshot does not create an active subscription.
      };
    }
    const subscription: StateSubscription = {
      listener,
      lastSnapshot: this.snapshot,
    };

    this.subscriptions.add(subscription);

    this.notifyListener(listener, this.snapshot);

    return (): void => {
      this.subscriptions.delete(subscription);
    };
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

          if (!this.subscriptions.has(subscription) || subscription.lastSnapshot === snapshot) {
            continue;
          }

          subscription.lastSnapshot = snapshot;

          this.notifyListener(subscription.listener, snapshot);
        }
      } while (snapshot !== this.snapshot);
    } finally {
      this.publishing = false;

      if (this.snapshot.state === 'disposed') {
        this.subscriptions.clear();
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

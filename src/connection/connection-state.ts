export type ConnectionState =
  'disconnected' | 'connecting' | 'connected' | 'closing' | 'reconnecting' | 'disposed';

export interface ConnectionSnapshot {
  readonly state: ConnectionState;

  readonly ready: boolean;

  /**
   * Connection establishment timestamp in Unix milliseconds.
   */
  readonly connectedAt: number | null;

  readonly reconnectAttempt: number;

  readonly pendingRequests: number;

  readonly bufferedAmount: number;

  readonly lastCloseCode: number | null;

  /**
   * Scheduled reconnection timestamp in Unix milliseconds.
   */
  readonly nextReconnectAt: number | null;
}

/**
 * Observe connection state snapshots.
 *
 * Return values are ignored. Asynchronous listener failures
 * are isolated from connection state management.
 */
export type ConnectionStateListener = (snapshot: ConnectionSnapshot) => unknown;

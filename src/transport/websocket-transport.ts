export type TransportReadyState = 'connecting' | 'open' | 'closing' | 'closed';

export type TransportEvent =
  | {
      readonly type: 'open';
    }
  | {
      readonly type: 'message';
      readonly data: unknown;
    }
  | {
      readonly type: 'error';
    }
  | {
      readonly type: 'close';
      readonly code: number;
      readonly wasClean: boolean;
    };

export type TransportListener = (event: TransportEvent) => void;

export interface WebSocketTransport {
  /**
   * Current physical transport state.
   */
  readonly readyState: TransportReadyState;

  /**
   * Number of outgoing application bytes currently buffered.
   */
  readonly bufferedAmount: number;

  /**
   * Submit a text message to the transport.
   *
   * A successful call does not guarantee remote delivery.
   */
  send(data: string): void;

  /**
   * Request transport closure.
   *
   * The close event indicates actual transport closure.
   */
  close(code?: number, reason?: string): void;

  /**
   * Register a transport event listener.
   *
   * Returns an idempotent unsubscribe function.
   */
  subscribe(listener: TransportListener): () => void;
}

/**
 * Create an independent transport and initiate its connection.
 *
 * Initial transport events must be deferred until the caller
 * has had an opportunity to register its listeners.
 */
export type WebSocketTransportFactory = (
  url: string,
  protocols?: readonly string[],
) => WebSocketTransport;

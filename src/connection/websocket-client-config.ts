import type { WebSocketTransportFactory } from '../transport/websocket-transport.js';

export type WebSocketUrlProvider = (signal: AbortSignal) => string | Promise<string>;

export interface WebSocketClientConfig {
  /**
   * Static URL or provider evaluated for each connection attempt.
   */
  readonly url: string | WebSocketUrlProvider;

  /**
   * WebSocket subprotocols in preference order.
   */
  readonly protocols?: readonly string[];

  /**
   * Factory used to create each independent physical transport.
   */
  readonly transportFactory?: WebSocketTransportFactory;

  /**
   * Connection attempt timeout, including URL resolution.
   *
   * Defaults to 10000 milliseconds.
   */
  readonly connectionTimeoutMs?: number;

  /**
   * Maximum time to wait for physical transport closure.
   *
   * Defaults to 5000 milliseconds.
   */
  readonly closingTimeoutMs?: number;
}

export interface NormalizedConnectionConfig {
  readonly url: string | WebSocketUrlProvider;

  readonly protocols: readonly string[];

  readonly transportFactory: WebSocketTransportFactory;

  readonly connectionTimeoutMs: number;

  readonly closingTimeoutMs: number;
}

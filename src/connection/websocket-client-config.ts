import type { WebSocketTransportFactory } from '../transport/websocket-transport.js';
import type { CorrelationIdGenerator } from '../requests/correlation-id-allocator.js';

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

  /**
   * Default request deadline in milliseconds.
   *
   * Defaults to 10000 milliseconds.
   */
  readonly requestTimeoutMs?: number;

  /**
   * Maximum number of simultaneously pending requests.
   *
   * Defaults to 32.
   */
  readonly maxPendingRequests?: number;

  /**
   * Maximum UTF-8 byte length of a single outgoing application message.
   *
   * Defaults to 65536 bytes.
   */
  readonly maxOutgoingMessageBytes?: number;

  /**
   * Maximum buffered outgoing application bytes after adding a message.
   *
   * Defaults to 262144 bytes.
   */
  readonly maxBufferedOutgoingBytes?: number;

  /**
   * Optional synchronous UUID version 4 generator for controlled testing.
   *
   * Must not deliberately reuse identifiers during the client lifetime.
   * Defaults to cryptographically secure UUID version 4 generation.
   */
  readonly correlationIdGenerator?: CorrelationIdGenerator;
}

export interface NormalizedConnectionConfig {
  readonly url: string | WebSocketUrlProvider;

  readonly protocols: readonly string[];

  readonly transportFactory: WebSocketTransportFactory;

  readonly connectionTimeoutMs: number;

  readonly closingTimeoutMs: number;

  readonly requestTimeoutMs: number;

  readonly maxPendingRequests: number;

  readonly maxOutgoingMessageBytes: number;

  readonly maxBufferedOutgoingBytes: number;

  readonly correlationIdGenerator: CorrelationIdGenerator;
}

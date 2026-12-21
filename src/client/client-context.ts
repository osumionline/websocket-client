import type { ConnectionAttempt } from '../connection/connection-attempt.js';
import ConnectionStateStore from '../connection/connection-state-store.js';
import normalizeConnectionConfig from '../connection/normalize-connection-config.js';
import type {
  NormalizedConnectionConfig,
  WebSocketClientConfig,
} from '../connection/websocket-client-config.js';
import { CorrelationIdAllocator } from '../requests/correlation-id-allocator.js';
import { PendingRequestManager } from '../requests/pending-request-manager.js';
import type { WebSocketTransport } from '../transport/websocket-transport.js';

/**
 * Resources and stable identity belonging to one connection attempt.
 */
export interface ClientConnection {
  readonly generation: symbol;

  readonly attempt: ConnectionAttempt;

  pending: Promise<void> | undefined;

  transport: WebSocketTransport | undefined;

  unsubscribe: (() => void) | undefined;
}

/**
 * Private per-client connection and request management state.
 */
export interface ClientContext {
  readonly config: NormalizedConnectionConfig;

  readonly stateStore: ConnectionStateStore;

  readonly correlationIdAllocator: CorrelationIdAllocator;

  readonly pendingRequests: PendingRequestManager;

  lifecycleGeneration: symbol;

  connection: ClientConnection | undefined;

  closing: Promise<void> | undefined;

  reconnection: Promise<void> | undefined;

  disposal: Promise<void> | undefined;
}

/**
 * Creates independent client state without starting a connection or request.
 *
 * @param config - Public client configuration.
 * @returns Normalized configuration and independent client resources.
 * @throws WebSocketConfigurationError if configuration is invalid.
 */
export function createClientContext(config: WebSocketClientConfig): ClientContext {
  const normalizedConfig: NormalizedConnectionConfig = normalizeConnectionConfig(config);

  const stateStore: ConnectionStateStore = new ConnectionStateStore();

  return {
    config: normalizedConfig,
    stateStore,
    correlationIdAllocator: new CorrelationIdAllocator(normalizedConfig.correlationIdGenerator),
    pendingRequests: new PendingRequestManager(normalizedConfig.maxPendingRequests, stateStore),
    lifecycleGeneration: Symbol(),
    connection: undefined,
    closing: undefined,
    reconnection: undefined,
    disposal: undefined,
  };
}

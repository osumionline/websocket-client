import { WebSocketConfigurationError } from '../errors/websocket-configuration-error.js';
import createNativeWebSocketTransport from '../transport/create-native-websocket-transport.js';
import type { WebSocketTransportFactory } from '../transport/websocket-transport.js';
import type {
  NormalizedConnectionConfig,
  WebSocketUrlProvider,
} from './websocket-client-config.js';
import validateWebSocketUrl from './validate-websocket-url.js';
import { generateCorrelationId } from '../requests/correlation-id-allocator.js';
import type { CorrelationIdGenerator } from '../requests/correlation-id-allocator.js';
import isValidTimeout from '../core/is-valid-timeout.js';
import ContractRegistry from '../contracts/contract-registry.js';

const DEFAULT_CONNECTION_TIMEOUT_MS: number = 10000;
const DEFAULT_CLOSING_TIMEOUT_MS: number = 5000;
const DEFAULT_REQUEST_TIMEOUT_MS: number = 10000;
const DEFAULT_MAX_PENDING_REQUESTS: number = 32;
const DEFAULT_MAX_OUTGOING_MESSAGE_BYTES: number = 65536;
const DEFAULT_MAX_BUFFERED_OUTGOING_BYTES: number = 262144;

function isConfigurationObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUrlProvider(value: unknown): value is WebSocketUrlProvider {
  return typeof value === 'function';
}

function isTransportFactory(value: unknown): value is WebSocketTransportFactory {
  return typeof value === 'function';
}

function normalizeProtocols(value: unknown): readonly string[] {
  if (value === undefined) {
    return Object.freeze([]);
  }

  if (!Array.isArray(value)) {
    throw new WebSocketConfigurationError('protocols', 'WebSocket protocols must be an array.');
  }

  const candidates: readonly unknown[] = value;
  const protocols: string[] = [];
  const uniqueProtocols: Set<string> = new Set<string>();

  for (const candidate of candidates) {
    if (
      typeof candidate !== 'string' ||
      candidate.length === 0 ||
      /[^!#$%&'*+.^_`|~0-9A-Za-z-]/u.test(candidate)
    ) {
      throw new WebSocketConfigurationError(
        'protocols',
        'WebSocket protocols must be non-empty valid protocol tokens.',
      );
    }

    if (uniqueProtocols.has(candidate)) {
      throw new WebSocketConfigurationError('protocols', 'Duplicate WebSocket protocol.');
    }

    uniqueProtocols.add(candidate);
    protocols.push(candidate);
  }

  return Object.freeze(protocols);
}

function normalizeTransportFactory(value: unknown): WebSocketTransportFactory {
  if (value === undefined) {
    return createNativeWebSocketTransport;
  }

  if (!isTransportFactory(value)) {
    throw new WebSocketConfigurationError(
      'transportFactory',
      'WebSocket transport factory must be a function.',
    );
  }

  return value;
}

/**
 * Validates a timeout or uses its configured default.
 *
 * @param value - Unvalidated timeout configuration.
 * @param defaultValue - Default timeout in milliseconds.
 * @param field - Configuration field being normalized.
 * @returns A positive integer timeout representable by native timers.
 * @throws WebSocketConfigurationError if the timeout is invalid.
 */
function normalizeTimeout(
  value: unknown,
  defaultValue: number,
  field: 'connectionTimeoutMs' | 'closingTimeoutMs' | 'requestTimeoutMs',
): number {
  if (value === undefined) {
    return defaultValue;
  }

  if (!isValidTimeout(value)) {
    throw new WebSocketConfigurationError(
      field,
      'Timeout must be a positive integer no greater than 2147483647 milliseconds.',
    );
  }

  return value;
}

/**
 * Checks whether a value has the callable shape of a correlation identifier generator.
 *
 * @param value - Unvalidated configuration value.
 * @returns Whether the value is a function.
 */
function isCorrelationIdGenerator(value: unknown): value is CorrelationIdGenerator {
  return typeof value === 'function';
}

/**
 * Selects the configured generator or the secure default without invoking it.
 *
 * @param value - Optional generator configuration value.
 * @returns The selected correlation identifier generator.
 * @throws WebSocketConfigurationError if the value is not a function.
 */
function normalizeCorrelationIdGenerator(value: unknown): CorrelationIdGenerator {
  if (value === undefined) {
    return generateCorrelationId;
  }

  if (!isCorrelationIdGenerator(value)) {
    throw new WebSocketConfigurationError(
      'correlationIdGenerator',
      'WebSocket correlation identifier generator must be a function.',
    );
  }

  return value;
}

/**
 * Validates the pending request limit and applies the default when omitted.
 *
 * @param value - Optional pending request limit.
 * @returns A positive safe integer capacity.
 * @throws WebSocketConfigurationError if the supplied capacity is invalid.
 */
function normalizeMaxPendingRequests(value: unknown): number {
  if (value === undefined) {
    return DEFAULT_MAX_PENDING_REQUESTS;
  }

  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new WebSocketConfigurationError(
      'maxPendingRequests',
      'Maximum pending requests must be a positive safe integer.',
    );
  }

  return value;
}

/**
 * Validates an outgoing byte limit or applies its configured default.
 *
 * @param value - Unvalidated byte limit.
 * @param defaultValue - Default limit in bytes.
 * @param field - Configuration field being normalized.
 * @returns A positive safe integer byte limit.
 * @throws WebSocketConfigurationError if the limit is invalid.
 */
function normalizeByteLimit(
  value: unknown,
  defaultValue: number,
  field: 'maxOutgoingMessageBytes' | 'maxBufferedOutgoingBytes',
): number {
  if (value === undefined) {
    return defaultValue;
  }

  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new WebSocketConfigurationError(field, 'Byte limit must be a positive safe integer.');
  }

  return value;
}

/**
 * Registers the optional contract without invoking its validators.
 *
 * @param config - Unvalidated client configuration.
 * @returns The fixed contract registry or undefined if omitted.
 * @throws WebSocketConfigurationError if the contract cannot be registered.
 */
function normalizeContractRegistry(config: Record<string, unknown>): ContractRegistry | undefined {
  let contract: unknown;

  try {
    contract = config.contract;
  } catch {
    throw new WebSocketConfigurationError(
      'contract',
      'WebSocket client contract could not be read.',
    );
  }

  if (contract === undefined) {
    return undefined;
  }

  return new ContractRegistry(contract);
}

/**
 * Validates client configuration and applies immutable defaults.
 *
 * @param config - Unvalidated client configuration.
 * @returns The normalized and frozen configuration.
 * @throws WebSocketConfigurationError if any supported configuration value is invalid.
 */
export default function normalizeConnectionConfig(config: unknown): NormalizedConnectionConfig {
  if (!isConfigurationObject(config)) {
    throw new WebSocketConfigurationError(
      'configuration',
      'WebSocket client configuration must be an object.',
    );
  }

  const url: unknown = config.url;

  return Object.freeze({
    url: isUrlProvider(url) ? url : validateWebSocketUrl(url),

    contractRegistry: normalizeContractRegistry(config),

    protocols: normalizeProtocols(config.protocols),

    transportFactory: normalizeTransportFactory(config.transportFactory),

    connectionTimeoutMs: normalizeTimeout(
      config.connectionTimeoutMs,
      DEFAULT_CONNECTION_TIMEOUT_MS,
      'connectionTimeoutMs',
    ),

    closingTimeoutMs: normalizeTimeout(
      config.closingTimeoutMs,
      DEFAULT_CLOSING_TIMEOUT_MS,
      'closingTimeoutMs',
    ),

    requestTimeoutMs: normalizeTimeout(
      config.requestTimeoutMs,
      DEFAULT_REQUEST_TIMEOUT_MS,
      'requestTimeoutMs',
    ),

    maxPendingRequests: normalizeMaxPendingRequests(config.maxPendingRequests),

    maxOutgoingMessageBytes: normalizeByteLimit(
      config.maxOutgoingMessageBytes,
      DEFAULT_MAX_OUTGOING_MESSAGE_BYTES,
      'maxOutgoingMessageBytes',
    ),
    maxBufferedOutgoingBytes: normalizeByteLimit(
      config.maxBufferedOutgoingBytes,
      DEFAULT_MAX_BUFFERED_OUTGOING_BYTES,
      'maxBufferedOutgoingBytes',
    ),

    correlationIdGenerator: normalizeCorrelationIdGenerator(config.correlationIdGenerator),
  });
}

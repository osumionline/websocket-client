import { WebSocketConfigurationError } from '../errors/websocket-configuration-error.js';

import createNativeWebSocketTransport from '../transport/create-native-websocket-transport.js';

import type { WebSocketTransportFactory } from '../transport/websocket-transport.js';

import type {
  NormalizedConnectionConfig,
  WebSocketUrlProvider,
} from './websocket-client-config.js';

import validateWebSocketUrl from './validate-websocket-url.js';

const DEFAULT_CONNECTION_TIMEOUT_MS: number = 10000;
const DEFAULT_CLOSING_TIMEOUT_MS: number = 5000;
const MAX_TIMEOUT_MS: number = 2147483647;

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

function normalizeTimeout(
  value: unknown,
  defaultValue: number,
  field: 'connectionTimeoutMs' | 'closingTimeoutMs',
): number {
  if (value === undefined) {
    return defaultValue;
  }

  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_TIMEOUT_MS
  ) {
    throw new WebSocketConfigurationError(
      field,
      'Timeout must be a positive integer no greater than 2147483647 milliseconds.',
    );
  }

  return value;
}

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
  });
}

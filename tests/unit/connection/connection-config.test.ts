import { describe, expect, it } from 'vitest';

import {
  createNativeWebSocketTransport,
  WebSocketClientError,
  WebSocketConfigurationError,
} from '../../../src/index.js';

import type {
  WebSocketClientConfig,
  WebSocketConfigurationField,
  WebSocketUrlProvider,
} from '../../../src/index.js';

import normalizeConnectionConfig from '../../../src/connection/normalize-connection-config.js';

import type { NormalizedConnectionConfig } from '../../../src/connection/websocket-client-config.js';

import { FakeWebSocketTransportFactory } from '../../fixtures/fake-websocket-transport.js';

function getConfigurationError(config: unknown): WebSocketConfigurationError {
  try {
    normalizeConnectionConfig(config);
  } catch (error: unknown) {
    if (error instanceof WebSocketConfigurationError) {
      return error;
    }

    throw new Error('Unexpected error type.');
  }

  throw new Error('Expected a configuration error.');
}

function expectInvalidConfiguration(config: unknown, field: WebSocketConfigurationField): void {
  const error: WebSocketConfigurationError = getConfigurationError(config);

  expect(error).toBeInstanceOf(WebSocketClientError);
  expect(error).toBeInstanceOf(Error);
  expect(error.code).toBe('INVALID_CONFIGURATION');
  expect(error.field).toBe(field);
}

describe('normalizeConnectionConfig', (): void => {
  const url: string = 'wss://example.test/ws';

  it('should apply connection configuration defaults', (): void => {
    const config: NormalizedConnectionConfig = normalizeConnectionConfig({ url });

    expect(config.url).toBe(url);
    expect(config.protocols).toEqual([]);

    expect(config.transportFactory).toBe(createNativeWebSocketTransport);

    expect(config.connectionTimeoutMs).toBe(10000);
    expect(config.closingTimeoutMs).toBe(5000);

    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.protocols)).toBe(true);
  });

  it('should preserve explicitly configured values', (): void => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const input: WebSocketClientConfig = {
      url,
      protocols: ['example.v1', 'v12.stomp'],
      transportFactory: factory.create,
      connectionTimeoutMs: 20000,
      closingTimeoutMs: 3000,
    };

    const config: NormalizedConnectionConfig = normalizeConnectionConfig(input);

    expect(config.url).toBe(url);

    expect(config.protocols).toEqual(['example.v1', 'v12.stomp']);

    expect(config.transportFactory).toBe(factory.create);
    expect(config.connectionTimeoutMs).toBe(20000);
    expect(config.closingTimeoutMs).toBe(3000);

    expect(factory.transports).toHaveLength(0);
  });

  it('should not execute asynchronous URL providers', (): void => {
    let calls: number = 0;

    const provider: WebSocketUrlProvider = (): Promise<string> => {
      calls += 1;

      return Promise.resolve(url);
    };

    const config: NormalizedConnectionConfig = normalizeConnectionConfig({
      url: provider,
    });

    expect(config.url).toBe(provider);
    expect(calls).toBe(0);
  });

  it('should accept synchronous URL providers', (): void => {
    let calls: number = 0;

    const provider: WebSocketUrlProvider = (): string => {
      calls += 1;

      return url;
    };

    const config: NormalizedConnectionConfig = normalizeConnectionConfig({
      url: provider,
    });

    expect(config.url).toBe(provider);
    expect(calls).toBe(0);
  });

  it('should defensively copy mutable configuration values', (): void => {
    const protocols: string[] = ['example.v1'];

    const input: {
      url: string;
      protocols: string[];
      connectionTimeoutMs: number;
    } = {
      url,
      protocols,
      connectionTimeoutMs: 15000,
    };

    const config: NormalizedConnectionConfig = normalizeConnectionConfig(input);

    input.url = 'wss://another.example.test/ws';
    input.connectionTimeoutMs = 30000;

    protocols.push('example.v2');

    expect(config.url).toBe(url);
    expect(config.connectionTimeoutMs).toBe(15000);
    expect(config.protocols).toEqual(['example.v1']);
    expect(config.protocols).not.toBe(protocols);
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.protocols)).toBe(true);
  });

  it('should preserve valid static WebSocket URLs', (): void => {
    const urls: readonly string[] = [
      'ws://localhost:8080/ws',
      'wss://example.test/ws',
      'wss://example.test/ws?ticket=example%2Fvalue',
      'wss://example.test/ws?email=user@example.test',
      'ws://[::1]:8080/ws',
      'WSS://EXAMPLE.TEST/ws',
    ];

    urls.forEach((value: string): void => {
      const config: NormalizedConnectionConfig = normalizeConnectionConfig({
        url: value,
      });

      expect(config.url).toBe(value);
    });
  });

  it('should reject invalid configuration objects', (): void => {
    const values: readonly unknown[] = [undefined, null, [], 123, 'configuration', true];

    values.forEach((value: unknown): void => {
      expectInvalidConfiguration(value, 'configuration');
    });
  });

  it('should reject invalid static WebSocket URLs', (): void => {
    const values: readonly unknown[] = [
      undefined,
      null,
      123,
      '',
      '/ws',
      'example.test',
      'https://example.test/ws',
      'ftp://example.test/ws',
      'wss:example.test',
      'wss:///example.test/ws',
      'wss://',
      'wss://?ticket=example',
      'wss://example.test:99999/ws',
      'wss://example.test/ws#fragment',
      'wss://example.test/ws#',
      'wss://user:password@example.test/ws',
      'wss://@example.test/ws',
      'wss://example.test/ws with spaces',
      ' wss://example.test/ws',
      'wss://example.test/ws\n',
      'wss://example.test\\ws',
      'wss://example.test/ws\u0000',
    ];

    values.forEach((value: unknown): void => {
      expectInvalidConfiguration(
        {
          url: value,
        },
        'url',
      );
    });
  });

  it('should reject invalid WebSocket protocols', (): void => {
    const values: readonly unknown[] = [
      null,
      'example.v1',
      123,
      [123],
      [null],
      [''],
      ['example protocol'],
      ['example,protocol'],
      ['example/protocol'],
      ['example\n'],
      ['exampleé'],
      ['example.v1', 'example.v1'],
      new Array<unknown>(1),
    ];

    values.forEach((value: unknown): void => {
      expectInvalidConfiguration(
        {
          url,
          protocols: value,
        },
        'protocols',
      );
    });
  });

  it('should preserve protocol order and case', (): void => {
    const config: NormalizedConnectionConfig = normalizeConnectionConfig({
      url,
      protocols: ['example.v2', 'example.v1', 'Example.v1'],
    });

    expect(config.protocols).toEqual(['example.v2', 'example.v1', 'Example.v1']);
  });

  it('should reject invalid connection and closing timeouts', (): void => {
    const values: readonly unknown[] = [
      null,
      '1000',
      true,
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      2147483648,
    ];

    values.forEach((value: unknown): void => {
      expectInvalidConfiguration(
        {
          url,
          connectionTimeoutMs: value,
        },
        'connectionTimeoutMs',
      );

      expectInvalidConfiguration(
        {
          url,
          closingTimeoutMs: value,
        },
        'closingTimeoutMs',
      );
    });
  });

  it('should accept valid timeout boundaries', (): void => {
    const config: NormalizedConnectionConfig = normalizeConnectionConfig({
      url,
      connectionTimeoutMs: 1,
      closingTimeoutMs: 2147483647,
    });

    expect(config.connectionTimeoutMs).toBe(1);
    expect(config.closingTimeoutMs).toBe(2147483647);
  });

  it('should reject invalid transport factories', (): void => {
    const values: readonly unknown[] = [null, true, 123, 'factory', {}, []];

    values.forEach((value: unknown): void => {
      expectInvalidConfiguration(
        {
          url,
          transportFactory: value,
        },
        'transportFactory',
      );
    });
  });

  it('should not expose sensitive URL contents in configuration errors', (): void => {
    const sensitiveValue: string = 'private-authentication-token';

    const error: WebSocketConfigurationError = getConfigurationError({
      url: `wss://example.test/ws?ticket=${sensitiveValue}#fragment`,
    });

    expect(error.name).toBe('WebSocketConfigurationError');
    expect(error.code).toBe('INVALID_CONFIGURATION');
    expect(error.field).toBe('url');

    expect(error.message).not.toContain(sensitiveValue);
    expect(error.message).not.toContain('example.test');
    expect(error.cause).toBeUndefined();
  });
});

describe('WebSocketClientError', (): void => {
  it('should expose a stable lifecycle error code', (): void => {
    const error: WebSocketClientError = new WebSocketClientError(
      'CONNECTION_TIMEOUT',
      'Connection timed out.',
    );

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('WebSocketClientError');
    expect(error.code).toBe('CONNECTION_TIMEOUT');
    expect(error.message).toBe('Connection timed out.');
  });
});

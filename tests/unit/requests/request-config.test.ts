import { describe, expect, it, vi } from 'vitest';
import { WebSocketClient, WebSocketConfigurationError } from '../../../src/index.js';
import type { CorrelationIdGenerator, WebSocketConfigurationField } from '../../../src/index.js';
import normalizeConnectionConfig from '../../../src/connection/normalize-connection-config.js';
import type { NormalizedConnectionConfig } from '../../../src/connection/websocket-client-config.js';
import { generateCorrelationId } from '../../../src/requests/correlation-id-allocator.js';
import { FakeWebSocketTransportFactory } from '../../fixtures/fake-websocket-transport.js';
import type { FakeWebSocketTransport } from '../../fixtures/fake-websocket-transport.js';

/**
 * Verifies that an invalid configuration reports the expected field.
 *
 * @param config - Unvalidated client configuration.
 * @param field - Expected invalid configuration field.
 * @returns No value.
 */
function expectConfigurationFailure(config: unknown, field: WebSocketConfigurationField): void {
  let failure: unknown;

  try {
    normalizeConnectionConfig(config);
  } catch (error: unknown) {
    failure = error;
  }

  expect(failure).toBeInstanceOf(WebSocketConfigurationError);
  expect(failure).toMatchObject({
    code: 'INVALID_CONFIGURATION',
    field,
  });
}

/**
 * Retrieves a transport created by the controlled test factory.
 *
 * @param factory - Factory owning the created transports.
 * @param index - Index of the expected transport.
 * @returns The requested fake transport.
 * @throws If the expected transport was not created.
 */
function getTransport(
  factory: FakeWebSocketTransportFactory,
  index: number,
): FakeWebSocketTransport {
  const transport: FakeWebSocketTransport | undefined = factory.transports[index];

  if (transport === undefined) {
    throw new Error('Expected fake WebSocket transport.');
  }

  return transport;
}

describe('Request configuration', (): void => {
  const url: string = 'wss://example.test/ws';

  it('should apply defaults without requiring cryptography during construction', (): void => {
    vi.stubGlobal('crypto', undefined);

    const config: NormalizedConnectionConfig = normalizeConnectionConfig({ url });
    const client: WebSocketClient = new WebSocketClient({ url });

    expect(config.requestTimeoutMs).toBe(10000);
    expect(config.maxPendingRequests).toBe(32);
    expect(config.correlationIdGenerator).toBe(generateCorrelationId);
    expect(client.getSnapshot().pendingRequests).toBe(0);

    expect(config.maxOutgoingMessageBytes).toBe(65536);
    expect(config.maxBufferedOutgoingBytes).toBe(262144);
  });

  it('should preserve and freeze custom request configuration without generating identifiers', (): void => {
    let calls: number = 0;

    /**
     * Tracks identifier generation and returns a controlled UUID.
     *
     * @returns A deterministic UUID version 4.
     */
    const generator: CorrelationIdGenerator = (): string => {
      calls += 1;

      return '00000000-0000-4000-8000-000000000001';
    };

    const input: {
      url: string;
      maxPendingRequests: number;
      correlationIdGenerator: CorrelationIdGenerator;
    } = {
      url,
      maxPendingRequests: 12,
      correlationIdGenerator: generator,
    };

    const config: NormalizedConnectionConfig = normalizeConnectionConfig(input);

    input.maxPendingRequests = 24;
    input.correlationIdGenerator = generateCorrelationId;

    expect(config.maxPendingRequests).toBe(12);
    expect(config.correlationIdGenerator).toBe(generator);
    expect(Object.isFrozen(config)).toBe(true);
    expect(calls).toBe(0);
  });

  it('should accept independent request timeout boundaries', (): void => {
    const values: number[] = [1, 1500, 2147483647];

    for (const value of values) {
      const config: NormalizedConnectionConfig = normalizeConnectionConfig({
        url,
        connectionTimeoutMs: 2000,
        closingTimeoutMs: 3000,
        requestTimeoutMs: value,
      });

      expect(config.requestTimeoutMs).toBe(value);
      expect(config.connectionTimeoutMs).toBe(2000);
      expect(config.closingTimeoutMs).toBe(3000);
    }
  });

  it('should reject invalid request timeouts', (): void => {
    const values: readonly unknown[] = [
      null,
      true,
      '10000',
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      2147483648,
    ];

    for (const value of values) {
      expectConfigurationFailure({ url, requestTimeoutMs: value }, 'requestTimeoutMs');
    }

    expect((): void => {
      new WebSocketClient({ url, requestTimeoutMs: 0 });
    }).toThrow(WebSocketConfigurationError);
  });

  it('should accept positive safe integer capacity boundaries', (): void => {
    const values: number[] = [1, Number.MAX_SAFE_INTEGER];

    for (const value of values) {
      const config: NormalizedConnectionConfig = normalizeConnectionConfig({
        url,
        maxPendingRequests: value,
      });

      expect(config.maxPendingRequests).toBe(value);
    }
  });

  it('should reject invalid pending request capacities', (): void => {
    const values: readonly unknown[] = [
      null,
      true,
      '32',
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ];

    for (const value of values) {
      expectConfigurationFailure({ url, maxPendingRequests: value }, 'maxPendingRequests');
    }
  });

  it('should reject invalid correlation identifier generators', (): void => {
    const values: readonly unknown[] = [null, true, 123, 'generator', {}, []];

    for (const value of values) {
      expectConfigurationFailure({ url, correlationIdGenerator: value }, 'correlationIdGenerator');
    }
  });

  it('should expose invalid request configuration through the public constructor', (): void => {
    expect((): void => {
      new WebSocketClient({ url, maxPendingRequests: 0 });
    }).toThrow(WebSocketConfigurationError);
  });

  it('should keep the request generator inactive throughout the connection lifecycle', async (): Promise<void> => {
    vi.useFakeTimers();

    try {
      const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

      let calls: number = 0;

      /**
       * Detects unexpected identifier generation during lifecycle operations.
       *
       * @returns Never returns successfully.
       * @throws When invoked by a lifecycle operation.
       */
      const generator: CorrelationIdGenerator = (): string => {
        calls += 1;

        throw new Error('Unexpected identifier generation.');
      };

      const client: WebSocketClient = new WebSocketClient({
        url,
        transportFactory: factory.create,
        maxPendingRequests: 2,
        correlationIdGenerator: generator,
        requestTimeoutMs: 1500,
      });

      expect(client.getSnapshot().pendingRequests).toBe(0);

      expect(vi.getTimerCount()).toBe(0);

      const connection: Promise<void> = client.connect();

      await vi.advanceTimersByTimeAsync(0);

      const first: FakeWebSocketTransport = getTransport(factory, 0);

      first.open();

      await connection;

      const reconnection: Promise<void> = client.reconnect();

      await vi.advanceTimersByTimeAsync(0);

      first.finishClose();

      await vi.advanceTimersByTimeAsync(0);

      const second: FakeWebSocketTransport = getTransport(factory, 1);

      second.open();

      await reconnection;

      const disposal: Promise<void> = client.dispose();

      await vi.advanceTimersByTimeAsync(0);

      second.finishClose();

      await disposal;

      expect(client.getSnapshot().state).toBe('disposed');
      expect(client.getSnapshot().pendingRequests).toBe(0);
      expect(calls).toBe(0);
      expect(first.listenerCount).toBe(0);
      expect(second.listenerCount).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should preserve and freeze independent outgoing byte limits', (): void => {
    const input: {
      url: string;
      maxOutgoingMessageBytes: number;
      maxBufferedOutgoingBytes: number;
    } = {
      url,
      maxOutgoingMessageBytes: 4096,
      maxBufferedOutgoingBytes: 2048,
    };

    const config: NormalizedConnectionConfig = normalizeConnectionConfig(input);

    input.maxOutgoingMessageBytes = 8192;
    input.maxBufferedOutgoingBytes = 16384;

    expect(config.maxOutgoingMessageBytes).toBe(4096);
    expect(config.maxBufferedOutgoingBytes).toBe(2048);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('should accept outgoing byte limit boundaries', (): void => {
    const values: number[] = [1, Number.MAX_SAFE_INTEGER];

    for (const value of values) {
      const config: NormalizedConnectionConfig = normalizeConnectionConfig({
        url,
        maxOutgoingMessageBytes: value,
        maxBufferedOutgoingBytes: value,
      });

      expect(config.maxOutgoingMessageBytes).toBe(value);
      expect(config.maxBufferedOutgoingBytes).toBe(value);
    }
  });

  it('should reject invalid outgoing byte limits', (): void => {
    const values: readonly unknown[] = [
      null,
      true,
      '65536',
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ];

    for (const value of values) {
      expectConfigurationFailure(
        { url, maxOutgoingMessageBytes: value },
        'maxOutgoingMessageBytes',
      );

      expectConfigurationFailure(
        { url, maxBufferedOutgoingBytes: value },
        'maxBufferedOutgoingBytes',
      );
    }
  });

  it('should reject invalid outgoing limits through the public constructor', (): void => {
    expect((): void => {
      new WebSocketClient({
        url,
        maxOutgoingMessageBytes: 0,
      });
    }).toThrow(WebSocketConfigurationError);

    expect((): void => {
      new WebSocketClient({
        url,
        maxBufferedOutgoingBytes: 0,
      });
    }).toThrow(WebSocketConfigurationError);
  });
});

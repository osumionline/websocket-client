import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WebSocketClient } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  TransportListener,
  TransportReadyState,
  WebSocketClientConfig,
  WebSocketTransport,
  WebSocketUrlProvider,
} from '../../../src/index.js';

import {
  FakeWebSocketTransport,
  FakeWebSocketTransportFactory,
} from '../../fixtures/fake-websocket-transport.js';

function createClient(
  factory: FakeWebSocketTransportFactory,
  config: Partial<WebSocketClientConfig> = {},
): WebSocketClient {
  return new WebSocketClient({
    url: 'wss://example.test/ws',
    transportFactory: factory.create,
    ...config,
  });
}

function getTransport(
  factory: FakeWebSocketTransportFactory,
  index: number = 0,
): FakeWebSocketTransport {
  const transport: FakeWebSocketTransport | undefined = factory.transports[index];

  if (transport === undefined) {
    throw new Error('Expected fake WebSocket transport.');
  }

  return transport;
}

async function connectClient(
  client: WebSocketClient,
  factory: FakeWebSocketTransportFactory,
): Promise<FakeWebSocketTransport> {
  const pending: Promise<void> = client.connect();

  await vi.advanceTimersByTimeAsync(0);

  const transport: FakeWebSocketTransport = getTransport(factory, factory.transports.length - 1);

  transport.open();

  await pending;

  return transport;
}

describe('WebSocketClient generation isolation', (): void => {
  const url: string = 'wss://example.test/ws';

  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it.each(['unsubscribe', 'readyState'] as const)(
    'should not overwrite a newer cancelled lifecycle generation during %s',
    async (source: 'unsubscribe' | 'readyState'): Promise<void> => {
      const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

      let factoryCalls: number = 0;

      const client: WebSocketClient = new WebSocketClient({
        url,
        transportFactory: (): WebSocketTransport => {
          factoryCalls += 1;

          return transport;
        },
      });

      const reconnections: Promise<void>[] = [];

      const disconnections: Promise<void>[] = [];

      const snapshots: ConnectionSnapshot[] = [];

      const startAndCancelReconnection = (): void => {
        reconnections.push(client.reconnect());

        disconnections.push(client.disconnect());

        snapshots.push(client.getSnapshot());
      };

      if (source === 'unsubscribe') {
        const originalSubscribe: (listener: TransportListener) => () => void =
          transport.subscribe.bind(transport);

        vi.spyOn(transport, 'subscribe').mockImplementationOnce(
          (listener: TransportListener): (() => void) => {
            const unsubscribe: () => void = originalSubscribe(listener);

            return (): void => {
              unsubscribe();

              startAndCancelReconnection();
            };
          },
        );
      }

      const initial: Promise<void> = client.connect();

      await vi.advanceTimersByTimeAsync(0);

      transport.open();

      await initial;

      if (source === 'readyState') {
        vi.spyOn(transport, 'readyState', 'get').mockImplementationOnce((): TransportReadyState => {
          startAndCancelReconnection();

          return 'closed';
        });
      }

      transport.finishClose(1006, false);

      expect(reconnections).toHaveLength(1);

      expect(disconnections).toHaveLength(1);

      expect(snapshots).toHaveLength(1);

      await expect(Promise.all(reconnections)).rejects.toMatchObject({
        code: 'CONNECTION_CANCELLED',
      });

      await Promise.all(disconnections);

      expect(client.getSnapshot()).toBe(snapshots[0]);

      expect(client.getSnapshot()).toMatchObject({
        state: 'disconnected',
        ready: false,
        connectedAt: null,
        lastCloseCode: null,
      });

      expect(factoryCalls).toBe(1);

      expect(transport.listenerCount).toBe(0);

      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('should ignore obsolete transport and closing callbacks during explicit replacement', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const obsoleteCallbacks: (() => void)[] = [
      previous.captureEvent({
        type: 'open',
      }),
      previous.captureEvent({
        type: 'close',
        code: 1006,
        wasClean: false,
      }),
      previous.captureEvent({
        type: 'error',
      }),
      previous.captureEvent({
        type: 'message',
        data: 'Obsolete message.',
      }),
    ];

    const reconnecting: Promise<void> = client.reconnect();

    await vi.advanceTimersByTimeAsync(0);

    const obsoleteClosingCallback: () => void = previous.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    previous.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(2);

    const current: FakeWebSocketTransport = getTransport(factory, 1);

    const establishing: ConnectionSnapshot = client.getSnapshot();

    expect(establishing.state).toBe('reconnecting');

    obsoleteCallbacks.forEach((callback: () => void): void => {
      callback();
    });

    obsoleteClosingCallback();

    expect(client.getSnapshot()).toBe(establishing);

    current.open();

    await reconnecting;

    const connected: ConnectionSnapshot = client.getSnapshot();

    obsoleteCallbacks.forEach((callback: () => void): void => {
      callback();
    });

    obsoleteClosingCallback();

    expect(client.getSnapshot()).toBe(connected);

    expect(connected).toMatchObject({
      state: 'connected',
      ready: true,
      lastCloseCode: 1000,
    });

    expect(previous.listenerCount).toBe(0);

    expect(current.listenerCount).toBe(1);

    expect(current.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore late closure after a closing timeout and a new connection', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory, {
      closingTimeoutMs: 500,
    });

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const disconnecting: Promise<void> = client.disconnect();

    const rejection: Promise<unknown> = expect(disconnecting).rejects.toMatchObject({
      code: 'CLOSING_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(0);

    const obsoleteClosingCallback: () => void = previous.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    await vi.advanceTimersByTimeAsync(500);

    await rejection;

    expect(previous.listenerCount).toBe(0);

    expect(client.getSnapshot().state).toBe('disconnected');

    const pending: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    const current: FakeWebSocketTransport = getTransport(factory, 1);

    const connecting: ConnectionSnapshot = client.getSnapshot();

    previous.finishClose(1006, false);

    obsoleteClosingCallback();

    expect(client.getSnapshot()).toBe(connecting);

    current.open();

    await pending;

    const connected: ConnectionSnapshot = client.getSnapshot();

    obsoleteClosingCallback();

    expect(client.getSnapshot()).toBe(connected);

    expect(connected).toMatchObject({
      state: 'connected',
      ready: true,
      lastCloseCode: null,
    });

    expect(factory.transports).toHaveLength(2);

    expect(previous.listenerCount).toBe(0);

    expect(current.listenerCount).toBe(1);

    expect(current.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore a late URL provider rejection after explicit reconnection', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const rejectors: ((reason: Error) => void)[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): string | Promise<string> => {
      signals.push(signal);

      if (signals.length > 1) {
        return 'wss://example.test/replacement';
      }

      return new Promise<string>(
        (_resolve: (value: string) => void, reject: (reason: Error) => void): void => {
          rejectors.push(reject);
        },
      );
    };

    const client: WebSocketClient = createClient(factory, {
      url: provider,
    });

    const initial: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(initial).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(signals).toHaveLength(1);

    expect(rejectors).toHaveLength(1);

    expect(factory.transports).toHaveLength(0);

    const reconnecting: Promise<void> = client.reconnect();

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(signals).toHaveLength(2);

    expect(signals[0]?.aborted).toBe(true);

    expect(signals[1]?.aborted).toBe(false);

    expect(factory.transports).toHaveLength(1);

    const current: FakeWebSocketTransport = getTransport(factory);

    expect(current.url).toBe('wss://example.test/replacement');

    current.open();

    await reconnecting;

    const connected: ConnectionSnapshot = client.getSnapshot();

    rejectors[0]?.(new Error('Obsolete URL provider failure.'));

    await vi.advanceTimersByTimeAsync(0);

    expect(client.getSnapshot()).toBe(connected);

    expect(connected.state).toBe('connected');

    expect(connected.ready).toBe(true);

    expect(factory.transports).toHaveLength(1);

    expect(current.listenerCount).toBe(1);

    expect(current.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});

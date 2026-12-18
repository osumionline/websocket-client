import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketClient } from '../../../src/index.js';
import type {
  ConnectionSnapshot,
  ConnectionState,
  TransportListener,
  WebSocketClientConfig,
  WebSocketTransport,
  WebSocketUrlProvider,
} from '../../../src/index.js';
import { FakeWebSocketTransportFactory } from '../../fixtures/fake-websocket-transport.js';
import type { FakeWebSocketTransport } from '../../fixtures/fake-websocket-transport.js';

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

function createStoppingProvider(signals: AbortSignal[]): WebSocketUrlProvider {
  return (signal: AbortSignal): string => {
    signals.push(signal);

    signal.addEventListener(
      'abort',
      (event: Event): void => {
        event.stopImmediatePropagation();
      },
      {
        once: true,
      },
    );

    return 'wss://example.test/ws';
  };
}

describe('WebSocketClient lifecycle hardening', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it('should enforce the connection timeout when a provider stops abort event propagation', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const client: WebSocketClient = createClient(factory, {
      url: createStoppingProvider(signals),
      connectionTimeoutMs: 1000,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_TIMEOUT',
      message: 'WebSocket connection attempt timed out.',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(signals).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(transport.listenerCount).toBe(1);

    expect(client.getSnapshot().state).toBe('connecting');

    await vi.advanceTimersByTimeAsync(1000);

    await rejection;

    expect(signals[0]).toMatchObject({
      aborted: true,
      reason: 'CONNECTION_TIMEOUT',
    });

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['disconnect', 'dispose'] as const)(
    'should complete %s when a provider stops abort event propagation',
    async (operation: 'disconnect' | 'dispose'): Promise<void> => {
      const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

      const signals: AbortSignal[] = [];

      const client: WebSocketClient = createClient(factory, {
        url: createStoppingProvider(signals),
      });

      const initial: Promise<void> = client.connect();

      const rejection: Promise<unknown> = expect(initial).rejects.toMatchObject({
        code: 'CONNECTION_CANCELLED',
        message: 'WebSocket connection attempt was cancelled.',
      });

      await vi.advanceTimersByTimeAsync(0);

      const transport: FakeWebSocketTransport = getTransport(factory);

      const terminating: Promise<void> =
        operation === 'disconnect' ? client.disconnect() : client.dispose();

      await rejection;

      await vi.advanceTimersByTimeAsync(0);

      expect(signals[0]).toMatchObject({
        aborted: true,
        reason: 'CONNECTION_CANCELLED',
      });

      expect(client.getSnapshot()).toMatchObject({
        state: 'closing',
        ready: false,
      });

      expect(transport.listenerCount).toBe(1);

      expect(transport.closeCalls).toEqual([[1000, undefined]]);

      transport.finishClose(1000);

      await terminating;

      expect(client.getSnapshot()).toMatchObject({
        state: operation === 'dispose' ? 'disposed' : 'disconnected',
        ready: false,
        connectedAt: null,
        lastCloseCode: 1000,
      });

      expect(transport.listenerCount).toBe(0);

      expect(factory.transports).toHaveLength(1);

      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('should ignore synthetic abort events dispatched by the URL provider', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): string => {
      signals.push(signal);

      signal.dispatchEvent(new Event('abort'));

      return 'wss://example.test/ws';
    };

    const client: WebSocketClient = createClient(factory, {
      url: provider,
    });

    const pending: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    expect(signals).toHaveLength(1);

    expect(signals[0]?.aborted).toBe(false);

    expect(factory.transports).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    transport.open();

    await expect(pending).resolves.toBeUndefined();

    expect(client.getSnapshot()).toMatchObject({
      state: 'connected',
      ready: true,
    });

    expect(transport.listenerCount).toBe(1);

    expect(transport.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should isolate a cancelled provider across synchronous replacement opening and terminal disposal', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const rejectors: ((reason: Error) => void)[] = [];

    const disposals: Promise<void>[] = [];

    const states: ConnectionState[] = [];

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
      transportFactory: (
        resolvedUrl: string,
        protocols?: readonly string[],
      ): WebSocketTransport => {
        factory.create(resolvedUrl, protocols);

        const transport: FakeWebSocketTransport = getTransport(
          factory,
          factory.transports.length - 1,
        );

        const originalSubscribe: (listener: TransportListener) => () => void =
          transport.subscribe.bind(transport);

        vi.spyOn(transport, 'subscribe').mockImplementationOnce(
          (listener: TransportListener): (() => void) => {
            const unsubscribe: () => void = originalSubscribe(listener);

            transport.open();

            return unsubscribe;
          },
        );

        return transport;
      },
    });

    const unsubscribe: () => void = client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);

      if (snapshot.state === 'connected') {
        disposals.push(client.dispose());
      }
    });

    const initial: Promise<void> = client.connect();

    const initialRejection: Promise<unknown> = expect(initial).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(rejectors).toHaveLength(1);

    expect(factory.transports).toHaveLength(0);

    const reconnecting: Promise<void> = client.reconnect();

    const reconnectionRejection: Promise<unknown> = expect(reconnecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    await initialRejection;

    await reconnectionRejection;

    expect(factory.transports).toHaveLength(1);

    expect(disposals).toHaveLength(1);

    expect(signals).toHaveLength(2);

    expect(signals[0]?.aborted).toBe(true);

    expect(signals[1]?.aborted).toBe(false);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(transport.url).toBe('wss://example.test/replacement');

    expect(client.getSnapshot().state).toBe('closing');

    expect(transport.listenerCount).toBe(1);

    transport.finishClose(1000);

    await Promise.all(disposals);

    const terminal: ConnectionSnapshot = client.getSnapshot();

    rejectors[0]?.(new Error('Obsolete provider failure.'));

    await vi.advanceTimersByTimeAsync(0);

    expect(client.getSnapshot()).toBe(terminal);

    expect(terminal).toMatchObject({
      state: 'disposed',
      ready: false,
      connectedAt: null,
      lastCloseCode: 1000,
      bufferedAmount: 0,
      pendingRequests: 0,
    });

    expect(states).toEqual([
      'disconnected',
      'connecting',
      'reconnecting',
      'connected',
      'closing',
      'closing',
      'disposed',
    ]);

    unsubscribe();
    unsubscribe();

    expect(factory.transports).toHaveLength(1);

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(vi.getTimerCount()).toBe(0);

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });
  });

  it('should dispose the client during outgoing buffer inspection without publishing an obsolete connected state', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const disposals: Promise<void>[] = [];

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(factory);

    Object.defineProperty(transport, 'bufferedAmount', {
      configurable: true,
      get: (): number => {
        disposals.push(client.dispose());

        return 128;
      },
    });

    transport.open();

    await rejection;

    await vi.advanceTimersByTimeAsync(0);

    expect(disposals).toHaveLength(1);

    expect(client.getSnapshot()).toMatchObject({
      state: 'closing',
      ready: false,
      connectedAt: null,
      bufferedAmount: 0,
    });

    expect(transport.listenerCount).toBe(1);

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    transport.finishClose(1000);

    await Promise.all(disposals);

    const terminal: ConnectionSnapshot = client.getSnapshot();

    expect(states).toEqual(['disconnected', 'connecting', 'closing', 'closing', 'disposed']);

    expect(terminal).toMatchObject({
      state: 'disposed',
      ready: false,
      connectedAt: null,
      bufferedAmount: 0,
      lastCloseCode: 1000,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    expect(client.getSnapshot()).toBe(terminal);
  });
});

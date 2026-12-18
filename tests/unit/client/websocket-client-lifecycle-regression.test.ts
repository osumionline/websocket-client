import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WebSocketClient } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  TransportListener,
  TransportReadyState,
  WebSocketClientConfig,
  WebSocketTransport,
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

describe('WebSocketClient lifecycle regression', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it('should cancel reconnection when disposal is requested during replacement connection notification', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const disposals: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'connected' && factory.transports.length === 2) {
        disposals.push(client.dispose());
      }
    });

    const reconnecting: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(reconnecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
      message: 'WebSocket reconnection was cancelled.',
    });

    await vi.advanceTimersByTimeAsync(0);

    previous.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    const replacement: FakeWebSocketTransport = getTransport(factory, 1);

    replacement.open();

    expect(disposals).toHaveLength(1);

    expect(client.getSnapshot().state).toBe('closing');

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(replacement.closeCalls).toEqual([[1000, undefined]]);

    replacement.finishClose(1000);

    await Promise.all(disposals);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      ready: false,
      lastCloseCode: 1000,
    });

    expect(previous.listenerCount).toBe(0);

    expect(replacement.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve a shared closing failure when reconnection is cancelled by disconnection and disposal', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory, {
      closingTimeoutMs: 500,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const reconnecting: Promise<void> = client.reconnect();

    const closing: Promise<void> = client.disconnect();

    const disposal: Promise<void> = client.dispose();

    const outcomes: Promise<PromiseSettledResult<void>[]> = Promise.allSettled([
      reconnecting,
      closing,
      disposal,
    ]);

    expect(client.disconnect()).toBe(disposal);

    await vi.advanceTimersByTimeAsync(0);

    expect(transport.closeCalls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(500);

    const results: PromiseSettledResult<void>[] = await outcomes;

    expect(results[0]).toMatchObject({
      status: 'rejected',
      reason: {
        code: 'CONNECTION_CANCELLED',
      },
    });

    expect(results[1]).toMatchObject({
      status: 'rejected',
      reason: {
        code: 'CLOSING_TIMEOUT',
      },
    });

    expect(results[2]).toMatchObject({
      status: 'rejected',
      reason: {
        code: 'CLOSING_TIMEOUT',
      },
    });

    const closingResult: PromiseSettledResult<void> | undefined = results[1];

    const disposalResult: PromiseSettledResult<void> | undefined = results[2];

    if (closingResult?.status !== 'rejected' || disposalResult?.status !== 'rejected') {
      throw new Error('Expected shared closing failure.');
    }

    const closingError: unknown = closingResult.reason;

    const disposalError: unknown = disposalResult.reason;

    expect(disposalError).toBe(closingError);

    expect(client.getSnapshot().state).toBe('disposed');

    expect(factory.transports).toHaveLength(1);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);

    const terminal: ConnectionSnapshot = client.getSnapshot();

    transport.finishClose(1006, false);

    expect(client.getSnapshot()).toBe(terminal);
  });

  it('should not let a cancelled reconnection interfere with a newer reconnection', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const disconnections: Promise<void>[] = [];

    const replacements: Promise<void>[] = [];

    let cancelled: boolean = false;

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'reconnecting' && !cancelled) {
        cancelled = true;

        disconnections.push(client.disconnect());
      } else if (snapshot.state === 'disconnected' && cancelled && replacements.length === 0) {
        replacements.push(client.reconnect());
      }
    });

    const obsolete: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(obsolete).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    expect(disconnections).toHaveLength(1);

    expect(replacements).toHaveLength(1);

    expect(replacements[0]).not.toBe(obsolete);

    await Promise.all(disconnections);

    await rejection;

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(1);

    expect(client.reconnect()).toBe(replacements[0]);

    expect(client.getSnapshot().state).toBe('reconnecting');

    getTransport(factory).open();

    await Promise.all(replacements);

    expect(client.getSnapshot().state).toBe('connected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should release resources across repeated connection and disconnection cycles', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const obsoleteCallbacks: (() => void)[] = [];

    for (let index: number = 0; index < 5; index += 1) {
      const connecting: Promise<void> = index === 0 ? client.connect() : client.reconnect();

      await vi.advanceTimersByTimeAsync(0);

      expect(factory.transports).toHaveLength(index + 1);

      const transport: FakeWebSocketTransport = getTransport(factory, index);

      transport.open();

      await connecting;

      const connected: ConnectionSnapshot = client.getSnapshot();

      expect(connected.state).toBe('connected');

      expect(transport.listenerCount).toBe(1);

      obsoleteCallbacks.forEach((callback: () => void): void => {
        callback();
      });

      expect(client.getSnapshot()).toBe(connected);

      obsoleteCallbacks.push(
        transport.captureEvent({
          type: 'close',
          code: 1006,
          wasClean: false,
        }),
      );

      const closing: Promise<void> = client.disconnect();

      await vi.advanceTimersByTimeAsync(0);

      expect(transport.closeCalls).toEqual([[1000, undefined]]);

      transport.finishClose(1000);

      await closing;

      expect(client.getSnapshot()).toMatchObject({
        state: 'disconnected',
        ready: false,
        connectedAt: null,
        lastCloseCode: 1000,
      });

      expect(transport.listenerCount).toBe(0);

      expect(vi.getTimerCount()).toBe(0);
    }

    await client.dispose();

    const terminal: ConnectionSnapshot = client.getSnapshot();

    obsoleteCallbacks.forEach((callback: () => void): void => {
      callback();
    });

    expect(client.getSnapshot()).toBe(terminal);

    expect(terminal.state).toBe('disposed');

    factory.transports.forEach((transport: FakeWebSocketTransport): void => {
      expect(transport.listenerCount).toBe(0);

      expect(transport.closeCalls).toHaveLength(1);
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should isolate disposal and reconnection between independent client instances', async (): Promise<void> => {
    const firstFactory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const secondFactory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const firstClient: WebSocketClient = createClient(firstFactory);

    const secondClient: WebSocketClient = createClient(secondFactory);

    const firstTransport: FakeWebSocketTransport = await connectClient(firstClient, firstFactory);

    const secondTransport: FakeWebSocketTransport = await connectClient(
      secondClient,
      secondFactory,
    );

    const secondConnected: ConnectionSnapshot = secondClient.getSnapshot();

    const disposal: Promise<void> = firstClient.dispose();

    await vi.advanceTimersByTimeAsync(0);

    firstTransport.finishClose(1000);

    await disposal;

    const terminal: ConnectionSnapshot = firstClient.getSnapshot();

    expect(terminal.state).toBe('disposed');

    expect(secondClient.getSnapshot()).toBe(secondConnected);

    expect(secondTransport.listenerCount).toBe(1);

    expect(secondTransport.closeCalls).toHaveLength(0);

    const reconnecting: Promise<void> = secondClient.reconnect();

    await vi.advanceTimersByTimeAsync(0);

    secondTransport.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    const replacement: FakeWebSocketTransport = getTransport(secondFactory, 1);

    replacement.open();

    await reconnecting;

    expect(firstClient.getSnapshot()).toBe(terminal);

    expect(secondClient.getSnapshot().state).toBe('connected');

    expect(firstFactory.transports).toHaveLength(1);

    expect(secondFactory.transports).toHaveLength(2);

    expect(firstTransport.listenerCount).toBe(0);

    expect(secondTransport.listenerCount).toBe(0);

    expect(replacement.listenerCount).toBe(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should release the closing subscription when closure occurs during listener registration', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    vi.spyOn(transport, 'subscribe').mockImplementation(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        transport.finishClose(1000);

        return unsubscribe;
      },
    );

    await client.disconnect();

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      lastCloseCode: 1000,
    });

    expect(transport.closeCalls).toHaveLength(0);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should not request closure again when the transport closes during ready state inspection', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    Object.defineProperty(transport, 'readyState', {
      configurable: true,
      get: (): TransportReadyState => {
        transport.finishClose(1000);

        return 'open';
      },
    });

    await client.disconnect();

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      lastCloseCode: 1000,
    });

    expect(transport.closeCalls).toHaveLength(0);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve successful closure when the transport throws after emitting its close event', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    let closeAttempts: number = 0;

    vi.spyOn(transport, 'close').mockImplementation((): never => {
      closeAttempts += 1;

      transport.finishClose(1000);

      throw new Error('Late transport closing failure.');
    });

    await expect(client.dispose()).resolves.toBeUndefined();

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      lastCloseCode: 1000,
    });

    expect(closeAttempts).toBe(1);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should complete logical disposal when closing listener registration and fallback closure both fail', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    let closeAttempts: number = 0;

    vi.spyOn(transport, 'subscribe').mockImplementation((): never => {
      throw new Error('Sensitive registration failure.');
    });

    vi.spyOn(transport, 'close').mockImplementation((): never => {
      closeAttempts += 1;

      throw new Error('Sensitive fallback closing failure.');
    });

    await expect(client.dispose()).rejects.toMatchObject({
      code: 'TRANSPORT_CLOSE_FAILED',
      message: 'WebSocket transport closure failed.',
    });

    expect(closeAttempts).toBe(1);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      ready: false,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should isolate closing subscription cleanup failures', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    let cleanupAttempts: number = 0;

    vi.spyOn(transport, 'subscribe').mockImplementation(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        return (): void => {
          cleanupAttempts += 1;

          unsubscribe();

          throw new Error('Closing subscription cleanup failure.');
        };
      },
    );

    const disposal: Promise<void> = client.dispose();

    await vi.advanceTimersByTimeAsync(0);

    transport.finishClose(1000);

    await disposal;

    expect(cleanupAttempts).toBe(1);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      lastCloseCode: 1000,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should dispose a transport created during reentrant disposal inside the factory', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const disposals: Promise<void>[] = [];

    const client: WebSocketClient = createClient(factory, {
      transportFactory: (url: string, protocols?: readonly string[]): WebSocketTransport => {
        disposals.push(client.dispose());

        return factory.create(url, protocols);
      },
    });

    const connecting: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(connecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(disposals).toHaveLength(1);

    expect(factory.transports).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(client.getSnapshot().state).toBe('closing');

    transport.finishClose(1006, false);

    await Promise.all(disposals);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      lastCloseCode: 1006,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should not overwrite a newer closing operation during obsolete connection cleanup', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport('wss://example.test/ws');

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    const connections: Promise<void>[] = [];

    const disconnections: Promise<void>[] = [];

    let factoryCalls: number = 0;

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: (): WebSocketTransport => {
        factoryCalls += 1;

        return transport;
      },
    });

    vi.spyOn(transport, 'subscribe').mockImplementation(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        return (): void => {
          unsubscribe();

          connections.push(client.connect());

          disconnections.push(client.disconnect());
        };
      },
    );

    const initial: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    transport.open();

    await initial;

    transport.finishClose(1006, false);

    expect(connections).toHaveLength(1);

    expect(disconnections).toHaveLength(1);

    expect(client.getSnapshot().state).toBe('closing');

    const outcomes: Promise<PromiseSettledResult<void>[]> = Promise.allSettled(connections);

    await Promise.all(disconnections);

    const results: PromiseSettledResult<void>[] = await outcomes;

    expect(results[0]).toMatchObject({
      status: 'rejected',
      reason: {
        code: 'CONNECTION_CANCELLED',
      },
    });

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
    });

    expect(factoryCalls).toBe(1);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});

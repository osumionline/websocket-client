import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WebSocketClient } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  ConnectionState,
  WebSocketTransport,
  WebSocketUrlProvider,
} from '../../../src/index.js';

import { FakeWebSocketTransportFactory } from '../../fixtures/fake-websocket-transport.js';

import type { FakeWebSocketTransport } from '../../fixtures/fake-websocket-transport.js';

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

describe('WebSocketClient.disconnect', (): void => {
  const url: string = 'wss://example.test/ws';

  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it('should safely disconnect an already disconnected client', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const initial: ConnectionSnapshot = client.getSnapshot();

    await expect(client.disconnect()).resolves.toBeUndefined();

    await expect(client.disconnect()).resolves.toBeUndefined();

    expect(client.getSnapshot()).toBe(initial);

    expect(factory.transports).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should share concurrent disconnections and wait for transport closure', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const states: ConnectionState[] = [];

    const observed: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);

      if (snapshot.state === 'closing') {
        observed.push(client.disconnect());
      }
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const first: Promise<void> = client.disconnect();

    const second: Promise<void> = client.disconnect();

    expect(first).toBe(second);

    expect(observed).toHaveLength(1);

    expect(observed[0]).toBe(first);

    expect(client.getSnapshot()).toMatchObject({
      state: 'closing',
      ready: false,
      connectedAt: null,
      bufferedAmount: 0,
    });

    await expect(client.connect()).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
      message: 'WebSocket client is closing.',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(transport.listenerCount).toBe(1);

    expect(client.getSnapshot().state).toBe('closing');

    transport.finishClose(1000);

    await Promise.all([first, second]);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
      lastCloseCode: 1000,
    });

    expect(states).toEqual(['disconnected', 'connecting', 'connected', 'closing', 'disconnected']);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);

    await connectClient(client, factory);

    expect(factory.transports).toHaveLength(2);

    expect(states).toEqual([
      'disconnected',
      'connecting',
      'connected',
      'closing',
      'disconnected',
      'connecting',
      'connected',
    ]);
  });

  it('should cancel a connection before invoking its URL provider', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    let providerCalls: number = 0;

    const provider: WebSocketUrlProvider = (): string => {
      providerCalls += 1;

      return url;
    };

    const client: WebSocketClient = new WebSocketClient({
      url: provider,
      transportFactory: factory.create,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await client.disconnect();

    await rejection;

    expect(providerCalls).toBe(0);

    expect(factory.transports).toHaveLength(0);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should disconnect without waiting for an unresolved URL provider', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const resolvers: ((value: string) => void)[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): string | Promise<string> => {
      signals.push(signal);

      if (signals.length > 1) {
        return url;
      }

      return new Promise<string>((resolve: (value: string) => void): void => {
        resolvers.push(resolve);
      });
    };

    const client: WebSocketClient = new WebSocketClient({
      url: provider,
      transportFactory: factory.create,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(signals).toHaveLength(1);

    expect(resolvers).toHaveLength(1);

    expect(factory.transports).toHaveLength(0);

    await client.disconnect();

    await rejection;

    expect(signals[0]?.aborted).toBe(true);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);

    await connectClient(client, factory);

    const connected: ConnectionSnapshot = client.getSnapshot();

    resolvers[0]?.('wss://example.test/obsolete');

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(1);

    expect(client.getSnapshot()).toBe(connected);

    expect(signals[1]?.aborted).toBe(false);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should cancel an opening transport and wait for its closure', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(factory);

    const closing: Promise<void> = client.disconnect();

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(transport.readyState).toBe('closing');

    expect(client.getSnapshot().state).toBe('closing');

    transport.finishClose(1006, false);

    await closing;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      lastCloseCode: 1006,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should invalidate a transport after the closing timeout', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
      closingTimeoutMs: 500,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const pending: Promise<void> = client.disconnect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CLOSING_TIMEOUT',
      message: 'WebSocket transport closing timed out.',
    });

    await vi.advanceTimersByTimeAsync(0);

    const obsoleteClose: () => void = transport.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    await vi.advanceTimersByTimeAsync(499);

    expect(client.getSnapshot().state).toBe('closing');

    await vi.advanceTimersByTimeAsync(1);

    await rejection;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      lastCloseCode: null,
    });

    expect(transport.readyState).toBe('closing');

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);

    await connectClient(client, factory);

    const connected: ConnectionSnapshot = client.getSnapshot();

    obsoleteClose();

    transport.finishClose(1006, false);

    expect(client.getSnapshot()).toBe(connected);

    expect(factory.transports).toHaveLength(2);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should sanitize a transport closing failure', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    vi.spyOn(transport, 'close').mockImplementation((): never => {
      throw new Error('Sensitive closing failure.');
    });

    await expect(client.disconnect()).rejects.toMatchObject({
      code: 'TRANSPORT_CLOSE_FAILED',
      message: 'WebSocket transport closure failed.',
    });

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);

    await connectClient(client, factory);

    expect(factory.transports).toHaveLength(2);

    expect(client.getSnapshot().state).toBe('connected');
  });

  it('should wait for an already closing transport without requesting closure again', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    transport.close(1000);

    const pending: Promise<void> = client.disconnect();

    await vi.advanceTimersByTimeAsync(0);

    expect(transport.closeCalls).toHaveLength(1);

    transport.fail();

    expect(client.getSnapshot().state).toBe('closing');

    transport.finishClose(1006, false);

    await pending;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      lastCloseCode: 1006,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should support synchronous transport closure', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    vi.spyOn(transport, 'close').mockImplementation((): void => {
      transport.finishClose(1000);
    });

    await client.disconnect();

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      lastCloseCode: 1000,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should attempt physical closure when closing listener registration fails', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    vi.spyOn(transport, 'subscribe').mockImplementation((): never => {
      throw new Error('Sensitive subscription failure.');
    });

    await expect(client.disconnect()).rejects.toMatchObject({
      code: 'TRANSPORT_CLOSE_FAILED',
      message: 'WebSocket transport closure failed.',
    });

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(transport.listenerCount).toBe(0);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should close a transport created during reentrant disconnection', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const closingOperations: Promise<void>[] = [];

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: (
        transportUrl: string,
        protocols?: readonly string[],
      ): WebSocketTransport => {
        closingOperations.push(client.disconnect());

        return factory.create(transportUrl, protocols);
      },
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(closingOperations).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(client.getSnapshot().state).toBe('closing');

    transport.finishClose(1006, false);

    await Promise.all(closingOperations);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should complete disconnection when the transport is already closed', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const pending: Promise<void> = client.disconnect();

    transport.finishClose(1000);

    await pending;

    expect(transport.closeCalls).toHaveLength(0);

    expect(transport.listenerCount).toBe(0);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      lastCloseCode: null,
    });

    expect(vi.getTimerCount()).toBe(0);
  });
});

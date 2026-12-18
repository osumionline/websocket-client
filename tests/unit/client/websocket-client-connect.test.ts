import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WebSocketClient, WebSocketClientError } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  ConnectionState,
  WebSocketTransportFactory,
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

describe('WebSocketClient.connect', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.useRealTimers();
  });

  it('should establish a connection and publish its logical state', async (): Promise<void> => {
    vi.setSystemTime(new Date(123456));

    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    const pending: Promise<void> = client.connect();

    expect(client.getSnapshot().state).toBe('connecting');

    expect(client.getSnapshot().ready).toBe(false);

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(transport.url).toBe('wss://example.test/ws');

    expect(transport.listenerCount).toBe(1);

    transport.open();

    await expect(pending).resolves.toBeUndefined();

    expect(states).toEqual(['disconnected', 'connecting', 'connected']);

    expect(client.getSnapshot()).toMatchObject({
      state: 'connected',
      ready: true,
      connectedAt: 123456,
      bufferedAmount: 0,
    });

    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(10000);

    expect(client.getSnapshot().state).toBe('connected');

    expect(transport.listenerCount).toBe(1);
  });

  it('should reuse the same promise for concurrent and reentrant connection calls', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const observed: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'connecting') {
        observed.push(client.connect());
      }
    });

    const first: Promise<void> = client.connect();

    const second: Promise<void> = client.connect();

    expect(first).toBe(second);

    expect(observed).toHaveLength(1);

    expect(observed[0]).toBe(first);

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(1);

    getTransport(factory).open();

    await Promise.all([first, second]);

    expect(client.getSnapshot().state).toBe('connected');

    await expect(client.connect()).resolves.toBeUndefined();

    expect(factory.transports).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should resolve an asynchronous URL before creating the transport', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    let providerCalls: number = 0;

    const signals: AbortSignal[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): Promise<string> => {
      providerCalls += 1;

      signals.push(signal);

      return new Promise<string>((resolve: (value: string) => void): void => {
        setTimeout((): void => {
          resolve('wss://example.test/ws?token=example');
        }, 200);
      });
    };

    const client: WebSocketClient = new WebSocketClient({
      url: provider,
      protocols: ['example.v1', 'example.v2'],
      transportFactory: factory.create,
      connectionTimeoutMs: 1000,
    });

    const pending: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    expect(providerCalls).toBe(1);

    expect(factory.transports).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(199);

    expect(factory.transports).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);

    expect(factory.transports).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(transport.url).toBe('wss://example.test/ws?token=example');

    expect(transport.protocols).toEqual(['example.v1', 'example.v2']);

    expect(client.getSnapshot().state).toBe('connecting');

    transport.open();

    await pending;

    expect(client.getSnapshot().state).toBe('connected');

    expect(signals[0]?.aborted).toBe(false);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject URL resolution failures without creating a transport', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const provider: WebSocketUrlProvider = (): string => {
      return 'https://example.test/ws';
    };

    const client: WebSocketClient = new WebSocketClient({
      url: provider,
      transportFactory: factory.create,
    });

    await expect(client.connect()).rejects.toMatchObject({
      code: 'URL_RESOLUTION_FAILED',
      message: 'WebSocket URL resolution failed.',
    });

    expect(factory.transports).toHaveLength(0);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should sanitize transport factory failures', async (): Promise<void> => {
    const factory: WebSocketTransportFactory = (): never => {
      throw new WebSocketClientError(
        'INVALID_CONFIGURATION',
        'Sensitive factory failure: private-token',
      );
    };

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory,
    });

    await expect(client.connect()).rejects.toMatchObject({
      name: 'WebSocketClientError',
      code: 'CONNECTION_FAILED',
      message: 'WebSocket connection attempt failed.',
    });

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject and clean up after a transport error before opening', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(factory);

    transport.fail();

    await rejection;

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(transport.readyState).toBe('closing');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve the close code when a transport closes before opening', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(factory);

    transport.finishClose(1006, false);

    await rejection;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      lastCloseCode: 1006,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should apply a shared timeout to URL resolution and transport opening', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): Promise<string> => {
      signals.push(signal);

      return new Promise<string>((resolve: (value: string) => void): void => {
        setTimeout((): void => {
          resolve('wss://example.test/ws');
        }, 300);
      });
    };

    const client: WebSocketClient = new WebSocketClient({
      url: provider,
      transportFactory: factory.create,
      connectionTimeoutMs: 1000,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_TIMEOUT',
      message: 'WebSocket connection attempt timed out.',
    });

    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(300);

    expect(factory.transports).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(client.getSnapshot().state).toBe('connecting');

    await vi.advanceTimersByTimeAsync(699);

    expect(client.getSnapshot().state).toBe('connecting');

    await vi.advanceTimersByTimeAsync(1);

    await rejection;

    expect(signals[0]?.aborted).toBe(true);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should allow a new connection after an established transport closes', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    const firstConnection: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    const firstTransport: FakeWebSocketTransport = getTransport(factory);

    firstTransport.open();

    await firstConnection;

    firstTransport.finishClose(1000);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
      lastCloseCode: 1000,
    });

    expect(firstTransport.listenerCount).toBe(0);

    const secondConnection: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(2);

    const secondTransport: FakeWebSocketTransport = getTransport(factory, 1);

    expect(secondTransport).not.toBe(firstTransport);

    secondTransport.open();

    await secondConnection;

    expect(client.getSnapshot().state).toBe('connected');

    expect(states).toEqual([
      'disconnected',
      'connecting',
      'connected',
      'disconnected',
      'connecting',
      'connected',
    ]);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should invalidate an established connection after a transport error', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const pending: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(factory);

    transport.open();

    await pending;

    expect(client.getSnapshot().state).toBe('connected');

    transport.fail();

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WebSocketClient } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  ConnectionState,
  WebSocketClientConfig,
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

describe('WebSocketClient.reconnect', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it('should establish a new connection when disconnected', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    const pending: Promise<void> = client.reconnect();

    expect(client.getSnapshot()).toMatchObject({
      state: 'reconnecting',
      ready: false,
      reconnectAttempt: 0,
      nextReconnectAt: null,
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(1);

    getTransport(factory).open();

    await pending;

    expect(client.getSnapshot()).toMatchObject({
      state: 'connected',
      ready: true,
      reconnectAttempt: 0,
      nextReconnectAt: null,
    });

    expect(states).toEqual(['disconnected', 'reconnecting', 'connected']);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should replace an established connection using a fresh URL and share concurrent reconnections', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): string => {
      signals.push(signal);

      return `wss://example.test/connection/${String(signals.length)}`;
    };

    const client: WebSocketClient = createClient(factory, {
      url: provider,
    });

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const obsoleteClose: () => void = previous.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    const states: ConnectionState[] = [];

    const observed: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);

      if (snapshot.state === 'reconnecting') {
        observed.push(client.reconnect());

        observed.push(client.connect());
      }
    });

    const first: Promise<void> = client.reconnect();

    const second: Promise<void> = client.reconnect();

    expect(first).toBe(second);

    expect(client.connect()).toBe(first);

    expect(observed[0]).toBe(first);

    expect(observed[1]).toBe(first);

    expect(client.getSnapshot()).toMatchObject({
      state: 'reconnecting',
      ready: false,
      connectedAt: null,
      bufferedAmount: 0,
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(previous.closeCalls).toEqual([[1000, undefined]]);

    expect(factory.transports).toHaveLength(1);

    expect(signals).toHaveLength(1);

    previous.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    expect(previous.listenerCount).toBe(0);

    expect(factory.transports).toHaveLength(2);

    expect(signals).toHaveLength(2);

    expect(signals[0]).not.toBe(signals[1]);

    const replacement: FakeWebSocketTransport = getTransport(factory, 1);

    expect(replacement).not.toBe(previous);

    expect(replacement.url).toBe('wss://example.test/connection/2');

    expect(client.getSnapshot().state).toBe('reconnecting');

    const reconnecting: ConnectionSnapshot = client.getSnapshot();

    obsoleteClose();

    expect(client.getSnapshot()).toBe(reconnecting);

    replacement.open();

    await Promise.all([first, second]);

    expect(client.getSnapshot()).toMatchObject({
      state: 'connected',
      ready: true,
      lastCloseCode: 1000,
    });

    expect(states).not.toContain('disconnected');

    expect(states).not.toContain('closing');

    expect(states).not.toContain('connecting');

    expect(states).toContain('reconnecting');

    expect(states.at(-1)).toBe('connected');

    expect(observed.every((operation: Promise<void>): boolean => operation === first)).toBe(true);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should replace an unresolved URL provider without waiting for it', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const resolvers: ((value: string) => void)[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): string | Promise<string> => {
      signals.push(signal);

      if (signals.length > 1) {
        return 'wss://example.test/replacement';
      }

      return new Promise<string>((resolve: (value: string) => void): void => {
        resolvers.push(resolve);
      });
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

    expect(resolvers).toHaveLength(1);

    expect(factory.transports).toHaveLength(0);

    const pending: Promise<void> = client.reconnect();

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(signals[0]?.aborted).toBe(true);

    expect(signals).toHaveLength(2);

    expect(factory.transports).toHaveLength(1);

    const transport: FakeWebSocketTransport = getTransport(factory);

    expect(transport.url).toBe('wss://example.test/replacement');

    transport.open();

    await pending;

    const connected: ConnectionSnapshot = client.getSnapshot();

    resolvers[0]?.('wss://example.test/obsolete');

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(1);

    expect(client.getSnapshot()).toBe(connected);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should cancel an opening transport before creating its replacement', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const initial: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(initial).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const previous: FakeWebSocketTransport = getTransport(factory);

    const pending: Promise<void> = client.reconnect();

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(factory.transports).toHaveLength(1);

    expect(previous.closeCalls).toEqual([[1000, undefined]]);

    expect(client.getSnapshot().state).toBe('reconnecting');

    previous.finishClose(1006, false);

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(2);

    getTransport(factory, 1).open();

    await pending;

    expect(previous.listenerCount).toBe(0);

    expect(client.getSnapshot().state).toBe('connected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should fail reconnection when the previous transport closing times out', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory, {
      closingTimeoutMs: 500,
    });

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const pending: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CLOSING_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(500);

    await rejection;

    expect(factory.transports).toHaveLength(1);

    expect(previous.listenerCount).toBe(0);

    expect(previous.readyState).toBe('closing');

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);

    const retry: Promise<void> = client.reconnect();

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(2);

    getTransport(factory, 1).open();

    await retry;

    const connected: ConnectionSnapshot = client.getSnapshot();

    previous.finishClose(1006, false);

    expect(client.getSnapshot()).toBe(connected);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve a transport closing error without creating a replacement', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    vi.spyOn(previous, 'close').mockImplementation((): never => {
      throw new Error('Sensitive closing failure.');
    });

    await expect(client.reconnect()).rejects.toMatchObject({
      code: 'TRANSPORT_CLOSE_FAILED',
      message: 'WebSocket transport closure failed.',
    });

    expect(factory.transports).toHaveLength(1);

    expect(previous.listenerCount).toBe(0);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should report a replacement connection failure without retrying automatically', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const pending: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    await vi.advanceTimersByTimeAsync(0);

    previous.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    const replacement: FakeWebSocketTransport = getTransport(factory, 1);

    replacement.fail();

    await rejection;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      lastCloseCode: 1000,
    });

    expect(replacement.listenerCount).toBe(0);

    expect(replacement.closeCalls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10000);

    expect(factory.transports).toHaveLength(2);

    expect(vi.getTimerCount()).toBe(0);

    await connectClient(client, factory);

    expect(factory.transports).toHaveLength(3);

    expect(client.getSnapshot().state).toBe('connected');
  });

  it('should cancel reconnection during closure of the previous transport', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const pending: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
      message: 'WebSocket reconnection was cancelled.',
    });

    await vi.advanceTimersByTimeAsync(0);

    const closing: Promise<void> = client.disconnect();

    expect(client.disconnect()).toBe(closing);

    expect(client.getSnapshot().state).toBe('closing');

    previous.finishClose(1000);

    await closing;

    await rejection;

    expect(factory.transports).toHaveLength(1);

    expect(previous.closeCalls).toHaveLength(1);

    expect(previous.listenerCount).toBe(0);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should support reentrant cancellation before creating a replacement transport', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const disconnections: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'reconnecting') {
        disconnections.push(client.disconnect());
      }
    });

    const pending: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    expect(disconnections).toHaveLength(1);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(factory.transports).toHaveLength(0);

    const next: Promise<void> = client.connect();

    await Promise.all(disconnections);

    await rejection;

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(1);

    getTransport(factory).open();

    await next;

    expect(client.getSnapshot().state).toBe('connected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should cancel reconnection while the replacement transport is opening', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const pending: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    previous.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    const replacement: FakeWebSocketTransport = getTransport(factory, 1);

    expect(replacement.readyState).toBe('connecting');

    const closing: Promise<void> = client.disconnect();

    await vi.advanceTimersByTimeAsync(0);

    expect(replacement.closeCalls).toEqual([[1000, undefined]]);

    replacement.finishClose(1006, false);

    await closing;

    await rejection;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      lastCloseCode: 1006,
    });

    expect(previous.listenerCount).toBe(0);

    expect(replacement.listenerCount).toBe(0);

    expect(factory.transports).toHaveLength(2);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject reconnection during an independent disconnection', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const closing: Promise<void> = client.disconnect();

    await expect(client.reconnect()).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
      message: 'WebSocket client is closing.',
    });

    await vi.advanceTimersByTimeAsync(0);

    previous.finishClose(1000);

    await closing;

    expect(factory.transports).toHaveLength(1);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should apply independent closing and replacement connection deadlines', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory, {
      connectionTimeoutMs: 100,
      closingTimeoutMs: 500,
    });

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const pending: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(200);

    expect(client.getSnapshot().state).toBe('reconnecting');

    expect(factory.transports).toHaveLength(1);

    previous.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(99);

    expect(client.getSnapshot().state).toBe('reconnecting');

    await vi.advanceTimersByTimeAsync(1);

    await rejection;

    const replacement: FakeWebSocketTransport = getTransport(factory, 1);

    expect(replacement.closeCalls).toHaveLength(1);

    expect(replacement.listenerCount).toBe(0);

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(vi.getTimerCount()).toBe(0);
  });
});

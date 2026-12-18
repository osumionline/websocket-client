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

describe('WebSocketClient.dispose', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it('should permanently dispose a disconnected client', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    const first: Promise<void> = client.dispose();

    expect(client.dispose()).toBe(first);

    expect(client.disconnect()).toBe(first);

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
      message: 'WebSocket client is disposed.',
    });

    await expect(client.reconnect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    await first;

    const terminal: ConnectionSnapshot = client.getSnapshot();

    expect(terminal).toEqual({
      state: 'disposed',
      ready: false,
      connectedAt: null,
      reconnectAttempt: 0,
      pendingRequests: 0,
      bufferedAmount: 0,
      lastCloseCode: null,
      nextReconnectAt: null,
    });

    expect(Object.isFrozen(terminal)).toBe(true);

    expect(client.dispose()).toBe(first);

    await expect(client.disconnect()).resolves.toBeUndefined();

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    await expect(client.reconnect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    expect(client.getSnapshot()).toBe(terminal);

    expect(states).toEqual(['disconnected', 'disposed']);

    expect(factory.transports).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should close an established transport and share concurrent disposal operations', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const states: ConnectionState[] = [];

    const observed: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);

      if (snapshot.state === 'closing') {
        observed.push(client.dispose());
      }
    });

    const first: Promise<void> = client.dispose();

    const second: Promise<void> = client.dispose();

    expect(first).toBe(second);

    expect(observed[0]).toBe(first);

    expect(client.disconnect()).toBe(first);

    expect(client.getSnapshot()).toMatchObject({
      state: 'closing',
      ready: false,
      connectedAt: null,
      bufferedAmount: 0,
    });

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    await expect(client.reconnect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(transport.listenerCount).toBe(1);

    transport.finishClose(1000);

    await Promise.all([first, second]);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      ready: false,
      lastCloseCode: 1000,
    });

    expect(states[0]).toBe('connected');

    expect(states).toContain('closing');

    expect(states.at(-1)).toBe('disposed');

    expect(states).not.toContain('disconnected');

    expect(observed.every((operation: Promise<void>): boolean => operation === first)).toBe(true);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reuse an existing disconnection during disposal', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const closing: Promise<void> = client.disconnect();

    await vi.advanceTimersByTimeAsync(0);

    const disposal: Promise<void> = client.dispose();

    expect(client.dispose()).toBe(disposal);

    expect(client.disconnect()).toBe(disposal);

    expect(transport.closeCalls).toHaveLength(1);

    transport.finishClose(1000);

    await Promise.all([closing, disposal]);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      lastCloseCode: 1000,
    });

    expect(transport.closeCalls).toHaveLength(1);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should dispose before invoking a pending URL provider', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    let providerCalls: number = 0;

    const provider: WebSocketUrlProvider = (): string => {
      providerCalls += 1;

      return 'wss://example.test/ws';
    };

    const client: WebSocketClient = createClient(factory, {
      url: provider,
    });

    const connecting: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(connecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await client.dispose();

    await rejection;

    expect(providerCalls).toBe(0);

    expect(factory.transports).toHaveLength(0);

    expect(client.getSnapshot().state).toBe('disposed');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should dispose without waiting for an unresolved URL provider', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const signals: AbortSignal[] = [];

    const resolvers: ((value: string) => void)[] = [];

    const provider: WebSocketUrlProvider = (signal: AbortSignal): Promise<string> => {
      signals.push(signal);

      return new Promise<string>((resolve: (value: string) => void): void => {
        resolvers.push(resolve);
      });
    };

    const client: WebSocketClient = createClient(factory, {
      url: provider,
    });

    const connecting: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(connecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(signals).toHaveLength(1);

    expect(resolvers).toHaveLength(1);

    await client.dispose();

    await rejection;

    expect(signals[0]?.aborted).toBe(true);

    const terminal: ConnectionSnapshot = client.getSnapshot();

    resolvers[0]?.('wss://example.test/obsolete');

    await vi.advanceTimersByTimeAsync(0);

    expect(client.getSnapshot()).toBe(terminal);

    expect(terminal.state).toBe('disposed');

    expect(factory.transports).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should cancel an opening transport and wait for its closure', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const connecting: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(connecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(factory);

    const disposal: Promise<void> = client.dispose();

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    expect(client.getSnapshot().state).toBe('closing');

    transport.finishClose(1006, false);

    await disposal;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      lastCloseCode: 1006,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should cancel reconnection during closure of the previous transport', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const reconnecting: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(reconnecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const disposal: Promise<void> = client.dispose();

    expect(client.getSnapshot().state).toBe('closing');

    previous.finishClose(1000);

    await disposal;

    await rejection;

    expect(factory.transports).toHaveLength(1);

    expect(previous.closeCalls).toHaveLength(1);

    expect(previous.listenerCount).toBe(0);

    expect(client.getSnapshot().state).toBe('disposed');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should cancel reconnection while its replacement transport is opening', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const previous: FakeWebSocketTransport = await connectClient(client, factory);

    const reconnecting: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(reconnecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    previous.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    const replacement: FakeWebSocketTransport = getTransport(factory, 1);

    const disposal: Promise<void> = client.dispose();

    await vi.advanceTimersByTimeAsync(0);

    expect(replacement.closeCalls).toEqual([[1000, undefined]]);

    replacement.finishClose(1006, false);

    await disposal;

    await rejection;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      lastCloseCode: 1006,
    });

    expect(previous.listenerCount).toBe(0);

    expect(replacement.listenerCount).toBe(0);

    expect(factory.transports).toHaveLength(2);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should support reentrant disposal before creating a replacement transport', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const disposals: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'reconnecting') {
        disposals.push(client.dispose());
      }
    });

    const reconnecting: Promise<void> = client.reconnect();

    const rejection: Promise<unknown> = expect(reconnecting).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    expect(disposals).toHaveLength(1);

    await Promise.all(disposals);

    await rejection;

    expect(factory.transports).toHaveLength(0);

    expect(client.getSnapshot().state).toBe('disposed');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should remain permanently disposed after a closing timeout', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory, {
      closingTimeoutMs: 500,
    });

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const disposal: Promise<void> = client.dispose();

    const rejection: Promise<unknown> = expect(disposal).rejects.toMatchObject({
      code: 'CLOSING_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(0);

    const obsoleteClose: () => void = transport.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    await vi.advanceTimersByTimeAsync(500);

    await rejection;

    const terminal: ConnectionSnapshot = client.getSnapshot();

    expect(terminal.state).toBe('disposed');

    expect(terminal.ready).toBe(false);

    expect(terminal.lastCloseCode).toBeNull();

    expect(client.dispose()).toBe(disposal);

    await expect(client.dispose()).rejects.toMatchObject({
      code: 'CLOSING_TIMEOUT',
    });

    await expect(client.disconnect()).resolves.toBeUndefined();

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    await expect(client.reconnect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    obsoleteClose();

    transport.finishClose(1006, false);

    expect(client.getSnapshot()).toBe(terminal);

    expect(factory.transports).toHaveLength(1);

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should remain permanently disposed after a transport closing failure', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    vi.spyOn(transport, 'close').mockImplementation((): never => {
      throw new Error('Sensitive closing failure.');
    });

    const disposal: Promise<void> = client.dispose();

    await expect(disposal).rejects.toMatchObject({
      code: 'TRANSPORT_CLOSE_FAILED',
      message: 'WebSocket transport closure failed.',
    });

    expect(client.dispose()).toBe(disposal);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disposed',
      ready: false,
      connectedAt: null,
    });

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should deliver the final snapshot to existing and late state subscribers', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = createClient(factory);

    const transport: FakeWebSocketTransport = await connectClient(client, factory);

    const existing: ConnectionSnapshot[] = [];

    const reentrant: ConnectionSnapshot[] = [];

    const late: ConnectionSnapshot[] = [];

    const unsubscribeExisting: () => void = client.subscribeState(
      (snapshot: ConnectionSnapshot): void => {
        existing.push(snapshot);

        if (snapshot.state === 'disposed') {
          client.subscribeState((current: ConnectionSnapshot): void => {
            reentrant.push(current);
          });
        }
      },
    );

    const disposal: Promise<void> = client.dispose();

    await vi.advanceTimersByTimeAsync(0);

    const obsoleteClose: () => void = transport.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    transport.finishClose(1000);

    await disposal;

    const terminal: ConnectionSnapshot = client.getSnapshot();

    expect(existing.at(-1)).toBe(terminal);

    expect(reentrant).toEqual([terminal]);

    const unsubscribeLate: () => void = client.subscribeState(
      (snapshot: ConnectionSnapshot): void => {
        late.push(snapshot);
      },
    );

    expect(late).toEqual([terminal]);

    unsubscribeExisting();
    unsubscribeExisting();

    unsubscribeLate();
    unsubscribeLate();

    obsoleteClose();

    await client.disconnect();

    await client.dispose();

    expect(client.getSnapshot()).toBe(terminal);

    expect(terminal.state).toBe('disposed');

    expect(reentrant).toEqual([terminal]);

    expect(late).toEqual([terminal]);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});

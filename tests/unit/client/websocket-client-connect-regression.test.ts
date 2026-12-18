import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WebSocketClient, WebSocketClientError } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  ConnectionState,
  TransportListener,
  WebSocketTransport,
  WebSocketUrlProvider,
} from '../../../src/index.js';

import {
  FakeWebSocketTransport,
  FakeWebSocketTransportFactory,
} from '../../fixtures/fake-websocket-transport.js';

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

describe('WebSocketClient.connect regression', (): void => {
  const url: string = 'wss://example.test/ws';

  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.useRealTimers();
  });

  it.each(['resolve', 'reject'] as const)(
    'should ignore a late provider result after timeout (%s)',
    async (outcome: 'resolve' | 'reject'): Promise<void> => {
      const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

      const signals: AbortSignal[] = [];

      const provider: WebSocketUrlProvider = (signal: AbortSignal): string | Promise<string> => {
        signals.push(signal);

        if (signals.length > 1) {
          return 'wss://example.test/current';
        }

        return new Promise<string>(
          (resolve: (value: string) => void, reject: (reason: Error) => void): void => {
            setTimeout((): void => {
              if (outcome === 'resolve') {
                resolve('wss://example.test/obsolete');
              } else {
                reject(new Error('Late provider failure.'));
              }
            }, 1500);
          },
        );
      };

      const client: WebSocketClient = new WebSocketClient({
        url: provider,
        transportFactory: factory.create,
        connectionTimeoutMs: 1000,
      });

      const first: Promise<void> = client.connect();

      const rejection: Promise<unknown> = expect(first).rejects.toMatchObject({
        code: 'CONNECTION_TIMEOUT',
      });

      await vi.advanceTimersByTimeAsync(0);

      await vi.advanceTimersByTimeAsync(1000);

      await rejection;

      expect(signals[0]?.aborted).toBe(true);

      expect(factory.transports).toHaveLength(0);

      expect(client.getSnapshot().state).toBe('disconnected');

      const second: Promise<void> = client.connect();

      expect(second).not.toBe(first);

      await vi.advanceTimersByTimeAsync(0);

      expect(factory.transports).toHaveLength(1);

      const transport: FakeWebSocketTransport = getTransport(factory);

      expect(transport.url).toBe('wss://example.test/current');

      expect(signals).toHaveLength(2);

      expect(signals[0]).not.toBe(signals[1]);

      transport.open();

      await second;

      const connected: ConnectionSnapshot = client.getSnapshot();

      await vi.advanceTimersByTimeAsync(500);

      expect(factory.transports).toHaveLength(1);

      expect(client.getSnapshot()).toBe(connected);

      expect(client.getSnapshot().ready).toBe(true);

      expect(signals[1]?.aborted).toBe(false);

      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('should ignore events captured from a timed-out transport', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
      connectionTimeoutMs: 1000,
    });

    const first: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(first).rejects.toMatchObject({
      code: 'CONNECTION_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(0);

    const obsolete: FakeWebSocketTransport = getTransport(factory);

    const obsoleteOpen: () => void = obsolete.captureEvent({
      type: 'open',
    });

    const obsoleteClose: () => void = obsolete.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    const obsoleteError: () => void = obsolete.captureEvent({
      type: 'error',
    });

    const obsoleteMessage: () => void = obsolete.captureEvent({
      type: 'message',
      data: 'obsolete message',
    });

    await vi.advanceTimersByTimeAsync(1000);

    await rejection;

    expect(obsolete.listenerCount).toBe(0);

    expect(obsolete.closeCalls).toHaveLength(1);

    const second: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    const current: FakeWebSocketTransport = getTransport(factory, 1);

    const connecting: ConnectionSnapshot = client.getSnapshot();

    obsoleteOpen();
    obsoleteClose();
    obsoleteError();
    obsoleteMessage();

    expect(client.getSnapshot()).toBe(connecting);

    expect(client.getSnapshot().state).toBe('connecting');

    expect(current.listenerCount).toBe(1);

    current.open();

    await second;

    const connected: ConnectionSnapshot = client.getSnapshot();

    obsoleteOpen();
    obsoleteClose();
    obsoleteError();
    obsoleteMessage();

    expect(client.getSnapshot()).toBe(connected);

    expect(client.getSnapshot().state).toBe('connected');

    expect(current.closeCalls).toHaveLength(0);

    expect(current.listenerCount).toBe(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore duplicate lifecycle events and unprocessed messages', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    const pending: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(factory);

    const duplicateOpen: () => void = transport.captureEvent({
      type: 'open',
    });

    const earlyMessage: () => void = transport.captureEvent({
      type: 'message',
      data: 'early message',
    });

    const connecting: ConnectionSnapshot = client.getSnapshot();

    earlyMessage();

    expect(client.getSnapshot()).toBe(connecting);

    transport.open();

    await pending;

    const connected: ConnectionSnapshot = client.getSnapshot();

    await vi.advanceTimersByTimeAsync(100);

    duplicateOpen();

    transport.receive('unprocessed message');

    expect(client.getSnapshot()).toBe(connected);

    const duplicateClose: () => void = transport.captureEvent({
      type: 'close',
      code: 1000,
      wasClean: true,
    });

    transport.finishClose(1000);

    const disconnected: ConnectionSnapshot = client.getSnapshot();

    duplicateClose();
    duplicateOpen();

    expect(client.getSnapshot()).toBe(disconnected);

    expect(states).toEqual(['disconnected', 'connecting', 'connected', 'disconnected']);

    expect(disconnected.lastCloseCode).toBe(1000);

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should support a reentrant retry after a shared connection failure', async (): Promise<void> => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: factory.create,
    });

    let observedConnecting: boolean = false;

    const retries: Promise<void>[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'connecting') {
        observedConnecting = true;
      }

      if (snapshot.state === 'disconnected' && observedConnecting && retries.length === 0) {
        retries.push(client.connect());
      }
    });

    const first: Promise<void> = client.connect();

    const shared: Promise<void> = client.connect();

    expect(shared).toBe(first);

    const rejection: Promise<unknown> = expect(first).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    await vi.advanceTimersByTimeAsync(0);

    const failed: FakeWebSocketTransport = getTransport(factory);

    failed.fail();

    await rejection;

    expect(retries).toHaveLength(1);

    const retry: Promise<void> = client.connect();

    expect(retry).toBe(retries[0]);

    expect(retry).not.toBe(first);

    expect(failed.listenerCount).toBe(0);

    expect(failed.closeCalls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(0);

    expect(factory.transports).toHaveLength(2);

    const current: FakeWebSocketTransport = getTransport(factory, 1);

    current.open();

    await retry;

    expect(client.getSnapshot().state).toBe('connected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should sanitize failures during transport listener registration', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    vi.spyOn(transport, 'subscribe').mockImplementation((): never => {
      throw new WebSocketClientError(
        'INVALID_CONFIGURATION',
        'Sensitive listener registration failure.',
      );
    });

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: (): WebSocketTransport => transport,
    });

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
      message: 'WebSocket connection attempt failed.',
    });

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should invalidate a connection even when unsubscribe and close operations fail', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    const cleanupFunctions: (() => void)[] = [];

    let unsubscribeAttempts: number = 0;

    let closeAttempts: number = 0;

    vi.spyOn(transport, 'subscribe').mockImplementation(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        cleanupFunctions.push(unsubscribe);

        return (): void => {
          unsubscribeAttempts += 1;

          throw new Error('Transport unsubscribe failure.');
        };
      },
    );

    vi.spyOn(transport, 'close').mockImplementation((): never => {
      closeAttempts += 1;

      throw new Error('Transport close failure.');
    });

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: (): WebSocketTransport => transport,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
      message: 'WebSocket connection attempt failed.',
    });

    await vi.advanceTimersByTimeAsync(0);

    transport.fail();

    await rejection;

    expect(unsubscribeAttempts).toBe(1);

    expect(closeAttempts).toBe(1);

    expect(client.getSnapshot().state).toBe('disconnected');

    const disconnected: ConnectionSnapshot = client.getSnapshot();

    transport.finishClose(1006, false);

    expect(client.getSnapshot()).toBe(disconnected);

    expect(vi.getTimerCount()).toBe(0);

    cleanupFunctions.forEach((cleanup: () => void): void => {
      cleanup();
    });

    expect(transport.listenerCount).toBe(0);
  });

  it('should reject a connection when outgoing buffer inspection fails', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    Object.defineProperty(transport, 'bufferedAmount', {
      configurable: true,
      get: (): number => {
        throw new Error('Outgoing buffer inspection failure.');
      },
    });

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: (): WebSocketTransport => transport,
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    await vi.advanceTimersByTimeAsync(0);

    transport.open();

    await rejection;

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should release a subscription when a custom transport closes during registration', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    vi.spyOn(transport, 'subscribe').mockImplementation(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        transport.finishClose(1006, false);

        return unsubscribe;
      },
    );

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: (): WebSocketTransport => transport,
    });

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      lastCloseCode: 1006,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should not restore a connection invalidated during outgoing buffer inspection', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    Object.defineProperty(transport, 'bufferedAmount', {
      configurable: true,
      get: (): number => {
        transport.finishClose(1006, false);

        return 0;
      },
    });

    const client: WebSocketClient = new WebSocketClient({
      url,
      transportFactory: (): WebSocketTransport => transport,
    });

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    await vi.advanceTimersByTimeAsync(0);

    transport.open();

    await rejection;

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
      lastCloseCode: 1006,
    });

    expect(states).toEqual(['disconnected', 'connecting', 'disconnected']);

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});

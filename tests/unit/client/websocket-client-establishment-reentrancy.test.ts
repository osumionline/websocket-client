import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WebSocketClient } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  ConnectionState,
  TransportListener,
  WebSocketTransport,
} from '../../../src/index.js';

import { FakeWebSocketTransport } from '../../fixtures/fake-websocket-transport.js';

function createClient(transport: FakeWebSocketTransport): WebSocketClient {
  return new WebSocketClient({
    url: 'wss://example.test/ws',
    transportFactory: (): WebSocketTransport => transport,
  });
}

describe('WebSocketClient establishment reentrancy', (): void => {
  const url: string = 'wss://example.test/ws';

  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it('should defer synchronous opening until listener registration completes', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const client: WebSocketClient = createClient(transport);

    const states: ConnectionState[] = [];

    const registrationStates: ConnectionState[] = [];

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    vi.spyOn(transport, 'subscribe').mockImplementationOnce(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        transport.open();

        registrationStates.push(client.getSnapshot().state);

        return unsubscribe;
      },
    );

    await expect(client.connect()).resolves.toBeUndefined();

    expect(registrationStates).toEqual(['connecting']);

    expect(states).toEqual(['disconnected', 'connecting', 'connected']);

    expect(client.getSnapshot().ready).toBe(true);

    expect(transport.listenerCount).toBe(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject opening when listener registration subsequently fails', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const client: WebSocketClient = createClient(transport);

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    vi.spyOn(transport, 'subscribe').mockImplementationOnce(
      (listener: TransportListener): never => {
        transport.open();

        listener({
          type: 'open',
        });

        throw new Error('Sensitive listener registration failure.');
      },
    );

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
      message: 'WebSocket connection attempt failed.',
    });

    expect(states).toEqual(['disconnected', 'connecting', 'disconnected']);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject establishment when opening is followed by closure during registration', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const client: WebSocketClient = createClient(transport);

    const states: ConnectionState[] = [];

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    vi.spyOn(transport, 'subscribe').mockImplementationOnce(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        transport.open();

        transport.finishClose(1006, false);

        return unsubscribe;
      },
    );

    await expect(client.connect()).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
    });

    expect(states).toEqual(['disconnected', 'connecting', 'disconnected']);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
      lastCloseCode: 1006,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore reentrant open events during outgoing buffer inspection', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const client: WebSocketClient = createClient(transport);

    const states: ConnectionState[] = [];

    let bufferReads: number = 0;

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    Object.defineProperty(transport, 'bufferedAmount', {
      configurable: true,
      get: (): number => {
        bufferReads += 1;

        if (bufferReads === 1) {
          const duplicateOpen: () => void = transport.captureEvent({
            type: 'open',
          });

          duplicateOpen();
        }

        return 15;
      },
    });

    const pending: Promise<void> = client.connect();

    await vi.advanceTimersByTimeAsync(0);

    transport.open();

    await expect(pending).resolves.toBeUndefined();

    expect(bufferReads).toBe(1);

    expect(states).toEqual(['disconnected', 'connecting', 'connected']);

    expect(client.getSnapshot()).toMatchObject({
      state: 'connected',
      ready: true,
      bufferedAmount: 15,
    });

    expect(transport.listenerCount).toBe(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject establishment when buffer inspection fails after a reentrant open event', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const client: WebSocketClient = createClient(transport);

    const states: ConnectionState[] = [];

    let bufferReads: number = 0;

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    Object.defineProperty(transport, 'bufferedAmount', {
      configurable: true,
      get: (): number => {
        bufferReads += 1;

        if (bufferReads === 1) {
          const duplicateOpen: () => void = transport.captureEvent({
            type: 'open',
          });

          duplicateOpen();

          throw new Error('Outgoing buffer inspection failure.');
        }

        return 0;
      },
    });

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_FAILED',
      message: 'WebSocket connection attempt failed.',
    });

    await vi.advanceTimersByTimeAsync(0);

    transport.open();

    await rejection;

    expect(bufferReads).toBe(1);

    expect(states).toEqual(['disconnected', 'connecting', 'disconnected']);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
      bufferedAmount: 0,
    });

    expect(transport.listenerCount).toBe(0);

    expect(transport.closeCalls).toHaveLength(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should cancel deferred opening when disconnection is requested during registration', async (): Promise<void> => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const client: WebSocketClient = createClient(transport);

    const states: ConnectionState[] = [];

    const disconnections: Promise<void>[] = [];

    const originalSubscribe: (listener: TransportListener) => () => void =
      transport.subscribe.bind(transport);

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    vi.spyOn(transport, 'subscribe').mockImplementationOnce(
      (listener: TransportListener): (() => void) => {
        const unsubscribe: () => void = originalSubscribe(listener);

        transport.open();

        disconnections.push(client.disconnect());

        return unsubscribe;
      },
    );

    const pending: Promise<void> = client.connect();

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await vi.advanceTimersByTimeAsync(0);

    await rejection;

    expect(disconnections).toHaveLength(1);

    expect(client.getSnapshot().state).toBe('closing');

    expect(client.getSnapshot().ready).toBe(false);

    expect(transport.listenerCount).toBe(1);

    expect(transport.closeCalls).toEqual([[1000, undefined]]);

    transport.finishClose(1000);

    await Promise.all(disconnections);

    expect(states).toEqual(['disconnected', 'connecting', 'closing', 'disconnected']);

    expect(client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      connectedAt: null,
      lastCloseCode: 1000,
    });

    expect(transport.listenerCount).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });
});

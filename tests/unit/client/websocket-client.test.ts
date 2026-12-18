import { describe, expect, it } from 'vitest';

import { WebSocketClient, WebSocketConfigurationError } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  ConnectionState,
  WebSocketUrlProvider,
} from '../../../src/index.js';

import { FakeWebSocketTransportFactory } from '../../fixtures/fake-websocket-transport.js';

describe('WebSocketClient', (): void => {
  it('should initialize without creating a physical connection', (): void => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const snapshot: ConnectionSnapshot = client.getSnapshot();

    expect(snapshot.state).toBe('disconnected');

    expect(snapshot.ready).toBe(false);

    expect(factory.transports).toHaveLength(0);

    expect(client.getSnapshot()).toBe(snapshot);
  });

  it('should observe state without creating a physical connection', (): void => {
    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws',
      transportFactory: factory.create,
    });

    const snapshots: ConnectionSnapshot[] = [];

    const unsubscribe: () => void = client.subscribeState((snapshot: ConnectionSnapshot): void => {
      snapshots.push(snapshot);
    });

    expect(snapshots).toHaveLength(1);

    expect(snapshots[0]).toBe(client.getSnapshot());

    unsubscribe();
    unsubscribe();

    expect(factory.transports).toHaveLength(0);
  });

  it('should not evaluate asynchronous URL providers during construction or observation', (): void => {
    let calls: number = 0;

    const provider: WebSocketUrlProvider = (): Promise<string> => {
      calls += 1;

      return Promise.resolve('wss://example.test/ws');
    };

    const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const client: WebSocketClient = new WebSocketClient({
      url: provider,
      transportFactory: factory.create,
    });

    const states: ConnectionState[] = [];

    client.subscribeState((snapshot: ConnectionSnapshot): void => {
      states.push(snapshot.state);
    });

    expect(client.getSnapshot().state).toBe('disconnected');

    expect(states).toEqual(['disconnected']);

    expect(calls).toBe(0);

    expect(factory.transports).toHaveLength(0);
  });

  it('should reject invalid configuration during construction', (): void => {
    expect((): void => {
      new WebSocketClient({
        url: 'https://example.test/ws',
      });
    }).toThrow(WebSocketConfigurationError);
  });

  it('should not expose mutable or sensitive configuration in state snapshots', (): void => {
    const client: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/ws?token=private-token',
    });

    const snapshot: ConnectionSnapshot = client.getSnapshot();

    expect(Object.isFrozen(snapshot)).toBe(true);

    expect(Reflect.set(snapshot, 'ready', true)).toBe(false);

    expect(client.getSnapshot().ready).toBe(false);

    expect(JSON.stringify(snapshot)).not.toContain('private-token');

    expect(JSON.stringify(snapshot)).not.toContain('example.test');

    expect(JSON.stringify(client)).not.toContain('private-token');
  });

  it('should keep client instances independent', (): void => {
    const first: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/first',
    });

    const second: WebSocketClient = new WebSocketClient({
      url: 'wss://example.test/second',
    });

    expect(first.getSnapshot()).toEqual(second.getSnapshot());

    expect(first.getSnapshot()).not.toBe(second.getSnapshot());

    expect(first.getSnapshot().state).toBe('disconnected');

    expect(second.getSnapshot().state).toBe('disconnected');
  });
});

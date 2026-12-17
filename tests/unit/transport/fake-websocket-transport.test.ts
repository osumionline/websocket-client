import { describe, expect, it } from 'vitest';

import type {
  TransportEvent,
  TransportListener,
  WebSocketTransport,
  WebSocketTransportFactory,
} from '../../../src/index.js';

import {
  FakeWebSocketTransport,
  FakeWebSocketTransportFactory,
} from '../../fixtures/fake-websocket-transport.js';

describe('FakeWebSocketTransport', (): void => {
  const url: string = 'wss://example.test/ws';

  it('should create independent transports through a replaceable factory', (): void => {
    const fakeFactory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

    const factory: WebSocketTransportFactory = fakeFactory.create;

    expect(fakeFactory.transports).toHaveLength(0);

    const first: WebSocketTransport = factory(url, ['example.v1']);

    const second: WebSocketTransport = factory(url);

    expect(first).not.toBe(second);

    expect(fakeFactory.transports).toEqual([first, second]);

    expect(fakeFactory.transports[0]?.url).toBe(url);

    expect(fakeFactory.transports[0]?.protocols).toEqual(['example.v1']);

    expect(fakeFactory.transports[1]?.protocols).toEqual([]);

    expect(first.readyState).toBe('connecting');
    expect(second.readyState).toBe('connecting');
  });

  it('should allow explicit connection and incoming messages', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const events: TransportEvent[] = [];

    transport.subscribe((event: TransportEvent): void => {
      events.push(event);
    });

    expect(transport.readyState).toBe('connecting');
    expect(events).toHaveLength(0);

    transport.open();

    expect(transport.readyState).toBe('open');

    transport.receive('example');

    expect(events).toEqual([
      {
        type: 'open',
      },
      {
        type: 'message',
        data: 'example',
      },
    ]);
  });

  it('should record outgoing text messages', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    transport.open();
    transport.send('first');
    transport.send('second');

    expect(transport.sentMessages).toEqual(['first', 'second']);
  });

  it('should simulate outgoing buffer usage', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    expect(transport.bufferedAmount).toBe(0);

    transport.bufferedAmount = 65536;

    expect(transport.bufferedAmount).toBe(65536);
  });

  it('should simulate send failures', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    transport.open();

    transport.sendFailure = new Error('Simulated failure.');

    expect((): void => {
      transport.send('example');
    }).toThrow('Simulated failure.');

    expect(transport.sentMessages).toHaveLength(0);

    transport.sendFailure = undefined;

    transport.send('example');

    expect(transport.sentMessages).toEqual(['example']);
  });

  it('should reject sends before opening', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    expect((): void => {
      transport.send('example');
    }).toThrow('WebSocket transport is not open.');

    expect(transport.sentMessages).toHaveLength(0);
  });

  it('should support delayed transport closure', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const events: TransportEvent[] = [];

    transport.subscribe((event: TransportEvent): void => {
      events.push(event);
    });

    transport.open();

    transport.close(1000, 'Normal closure');

    expect(transport.readyState).toBe('closing');

    expect(transport.closeCalls).toEqual([[1000, 'Normal closure']]);

    expect(events).toEqual([
      {
        type: 'open',
      },
    ]);

    transport.finishClose(1000, true);

    expect(transport.readyState).toBe('closed');

    expect(events).toEqual([
      {
        type: 'open',
      },
      {
        type: 'close',
        code: 1000,
        wasClean: true,
      },
    ]);
  });

  it('should simulate connection errors and abnormal closure', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const events: TransportEvent[] = [];

    transport.subscribe((event: TransportEvent): void => {
      events.push(event);
    });

    transport.fail();

    expect(transport.readyState).toBe('connecting');

    transport.finishClose(1006, false);

    expect(transport.readyState).toBe('closed');

    expect(events).toEqual([
      {
        type: 'error',
      },
      {
        type: 'close',
        code: 1006,
        wasClean: false,
      },
    ]);
  });

  it('should release listeners through idempotent unsubscribe functions', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const events: TransportEvent[] = [];

    const listener: TransportListener = (event: TransportEvent): void => {
      events.push(event);
    };

    const unsubscribeFirst: () => void = transport.subscribe(listener);
    const unsubscribeSecond: () => void = transport.subscribe(listener);
    expect(transport.listenerCount).toBe(2);

    unsubscribeFirst();
    unsubscribeFirst();

    expect(transport.listenerCount).toBe(1);

    transport.open();

    expect(events).toHaveLength(1);

    unsubscribeSecond();

    expect(transport.listenerCount).toBe(0);

    transport.receive('example');

    expect(events).toHaveLength(1);
  });

  it('should allow tests to invoke obsolete captured callbacks', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    const events: TransportEvent[] = [];

    const unsubscribe: () => void = transport.subscribe((event: TransportEvent): void => {
      events.push(event);
    });

    const obsoleteCallback: () => void = transport.captureEvent({
      type: 'message',
      data: 'obsolete message',
    });

    unsubscribe();

    expect(transport.listenerCount).toBe(0);

    transport.open();

    expect(events).toHaveLength(0);

    obsoleteCallback();

    expect(events).toEqual([
      {
        type: 'message',
        data: 'obsolete message',
      },
    ]);
  });

  it('should reject invalid simulated state transitions', (): void => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url);

    expect((): void => {
      transport.receive('example');
    }).toThrow('Fake transport is not open.');

    transport.open();

    expect((): void => {
      transport.open();
    }).toThrow('Fake transport is not connecting.');
  });
});

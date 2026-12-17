import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNativeWebSocketTransport } from '../../../src/index.js';
import type { TransportEvent, TransportListener, WebSocketTransport } from '../../../src/index.js';
import type { MockInstance } from 'vitest';

class NativeWebSocketStub extends EventTarget {
  static readonly instances: NativeWebSocketStub[] = [];

  readonly url: string;

  readonly protocols: string[] | undefined;

  readonly sentMessages: string[] = [];

  readonly closeCalls: [number | undefined, string | undefined][] = [];

  readyState: number = 0;

  bufferedAmount: number = 0;

  binaryType: BinaryType = 'blob';

  constructor(url: string, protocols?: string[]) {
    super();

    this.url = url;
    this.protocols = protocols;

    NativeWebSocketStub.instances.push(this);
  }

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push([code, reason]);
    this.readyState = 2;
  }
}

function getLatestSocket(): NativeWebSocketStub {
  const socket: NativeWebSocketStub | undefined = NativeWebSocketStub.instances.at(-1);

  if (socket === undefined) {
    throw new Error('No native WebSocket stub was created.');
  }

  return socket;
}

describe('createNativeWebSocketTransport', (): void => {
  const url: string = 'wss://example.test/ws';

  beforeEach((): void => {
    NativeWebSocketStub.instances.length = 0;

    vi.stubGlobal('WebSocket', NativeWebSocketStub);
  });

  it('should create an independent socket for each call', (): void => {
    expect(NativeWebSocketStub.instances).toHaveLength(0);

    const first: WebSocketTransport = createNativeWebSocketTransport(url);

    const second: WebSocketTransport = createNativeWebSocketTransport(url);

    expect(first).not.toBe(second);
    expect(NativeWebSocketStub.instances).toHaveLength(2);
    expect(getLatestSocket().url).toBe(url);
    expect(getLatestSocket().protocols).toBeUndefined();
  });

  it('should forward and copy the requested subprotocols', (): void => {
    const protocols: string[] = ['example.v1', 'example.v2'];

    createNativeWebSocketTransport(url, protocols);

    const socket: NativeWebSocketStub = getLatestSocket();

    expect(socket.protocols).toEqual(protocols);
    expect(socket.protocols).not.toBe(protocols);

    protocols.push('example.v3');

    expect(socket.protocols).toEqual(['example.v1', 'example.v2']);
  });

  it('should configure binary messages as array buffers', (): void => {
    createNativeWebSocketTransport(url);

    expect(getLatestSocket().binaryType).toBe('arraybuffer');
  });

  it('should expose the physical transport state', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();

    expect(transport.readyState).toBe('connecting');

    socket.readyState = 1;
    expect(transport.readyState).toBe('open');

    socket.readyState = 2;
    expect(transport.readyState).toBe('closing');

    socket.readyState = 3;
    expect(transport.readyState).toBe('closed');
  });

  it('should reject an unknown native transport state', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    getLatestSocket().readyState = 9;

    expect((): string => transport.readyState).toThrow('Unknown WebSocket transport state.');
  });

  it('should expose buffered outgoing bytes', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    expect(transport.bufferedAmount).toBe(0);

    getLatestSocket().bufferedAmount = 4096;

    expect(transport.bufferedAmount).toBe(4096);
  });

  it('should forward text messages without modification', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();

    socket.readyState = 1;

    transport.send('{"action":"example"}');

    expect(socket.sentMessages).toEqual(['{"action":"example"}']);
  });

  it('should reject sends when the transport is not open', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();

    const send = (): void => {
      transport.send('example');
    };

    expect(send).toThrow('WebSocket transport is not open.');

    socket.readyState = 2;

    expect(send).toThrow('WebSocket transport is not open.');

    socket.readyState = 3;

    expect(send).toThrow('WebSocket transport is not open.');

    expect(socket.sentMessages).toHaveLength(0);
  });

  it('should propagate native send failures', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();
    const failure: Error = new Error('Simulated send failure.');

    socket.readyState = 1;

    vi.spyOn(socket, 'send').mockImplementation((): void => {
      throw failure;
    });

    expect((): void => {
      transport.send('example');
    }).toThrow(failure);
  });

  it('should forward close arguments without reporting immediate closure', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();
    const events: TransportEvent[] = [];

    transport.subscribe((event: TransportEvent): void => {
      events.push(event);
    });

    transport.close(1000, 'Normal closure');

    expect(socket.closeCalls).toEqual([[1000, 'Normal closure']]);

    expect(transport.readyState).toBe('closing');
    expect(events).toHaveLength(0);
  });

  it('should normalize native transport events', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();
    const events: TransportEvent[] = [];
    const binaryData: ArrayBuffer = new ArrayBuffer(8);

    transport.subscribe((event: TransportEvent): void => {
      events.push(event);
    });

    socket.readyState = 1;

    socket.dispatchEvent(new Event('open'));

    socket.dispatchEvent(
      new MessageEvent('message', {
        data: '{"type":"example"}',
      }),
    );

    socket.dispatchEvent(
      new MessageEvent('message', {
        data: binaryData,
      }),
    );

    socket.dispatchEvent(new Event('error'));

    socket.readyState = 3;

    socket.dispatchEvent(
      Object.assign(new Event('close'), {
        code: 1006,
        wasClean: false,
        reason: 'Potentially sensitive information',
      }),
    );

    expect(events).toEqual([
      {
        type: 'open',
      },
      {
        type: 'message',
        data: '{"type":"example"}',
      },
      {
        type: 'message',
        data: binaryData,
      },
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

  it('should remove all native listeners when unsubscribing', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();
    const events: TransportEvent[] = [];

    const unsubscribe: () => void = transport.subscribe((event: TransportEvent): void => {
      events.push(event);
    });

    const removeListener: MockInstance<NativeWebSocketStub['removeEventListener']> = vi.spyOn(
      socket,
      'removeEventListener',
    );

    unsubscribe();

    expect(removeListener).toHaveBeenCalledTimes(4);

    unsubscribe();

    socket.dispatchEvent(new Event('open'));
    socket.dispatchEvent(new Event('error'));

    socket.dispatchEvent(
      new MessageEvent('message', {
        data: 'example',
      }),
    );

    socket.dispatchEvent(
      Object.assign(new Event('close'), {
        code: 1000,
        wasClean: true,
      }),
    );

    expect(events).toHaveLength(0);
    expect(socket.closeCalls).toHaveLength(0);
  });

  it('should support independent subscriptions of the same listener', (): void => {
    const transport: WebSocketTransport = createNativeWebSocketTransport(url);

    const socket: NativeWebSocketStub = getLatestSocket();
    const events: TransportEvent[] = [];

    const listener: TransportListener = (event: TransportEvent): void => {
      events.push(event);
    };

    const unsubscribeFirst: () => void = transport.subscribe(listener);
    const unsubscribeSecond: () => void = transport.subscribe(listener);

    socket.dispatchEvent(new Event('open'));

    expect(events).toHaveLength(2);

    unsubscribeFirst();

    socket.dispatchEvent(new Event('error'));

    expect(events).toHaveLength(3);

    unsubscribeSecond();

    socket.dispatchEvent(new Event('error'));

    expect(events).toHaveLength(3);
  });
});

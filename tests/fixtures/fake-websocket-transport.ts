import type {
  TransportEvent,
  TransportListener,
  TransportReadyState,
  WebSocketTransport,
  WebSocketTransportFactory,
} from '../../src/transport/websocket-transport.js';

export class FakeWebSocketTransport implements WebSocketTransport {
  private state: TransportReadyState = 'connecting';

  private readonly listeners: Set<TransportListener> = new Set<TransportListener>();

  readonly url: string;

  readonly protocols: readonly string[];

  readonly sentMessages: string[] = [];

  readonly closeCalls: [number | undefined, string | undefined][] = [];

  bufferedAmount: number = 0;

  sendFailure: Error | undefined = undefined;

  constructor(url: string, protocols: readonly string[] = []) {
    this.url = url;
    this.protocols = [...protocols];
  }

  get readyState(): TransportReadyState {
    return this.state;
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  send(data: string): void {
    if (this.state !== 'open') {
      throw new Error('WebSocket transport is not open.');
    }

    if (this.sendFailure !== undefined) {
      throw this.sendFailure;
    }

    this.sentMessages.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push([code, reason]);

    if (this.state === 'connecting' || this.state === 'open') {
      this.state = 'closing';
    }
  }

  subscribe(listener: TransportListener): () => void {
    const subscription: TransportListener = (event: TransportEvent): void => {
      listener(event);
    };

    this.listeners.add(subscription);

    return (): void => {
      this.listeners.delete(subscription);
    };
  }

  open(): void {
    if (this.state !== 'connecting') {
      throw new Error('Fake transport is not connecting.');
    }

    this.state = 'open';

    this.emit({
      type: 'open',
    });
  }

  receive(data: unknown): void {
    if (this.state !== 'open') {
      throw new Error('Fake transport is not open.');
    }

    this.emit({
      type: 'message',
      data,
    });
  }

  fail(): void {
    this.emit({
      type: 'error',
    });
  }

  finishClose(code: number = 1000, wasClean: boolean = true): void {
    this.state = 'closed';

    this.emit({
      type: 'close',
      code,
      wasClean,
    });
  }

  /**
   * Capture currently registered callbacks so that a test can
   * invoke them later, even after they have been unsubscribed.
   *
   * This intentionally simulates obsolete transport callbacks.
   */
  captureEvent(event: TransportEvent): () => void {
    const listeners: TransportListener[] = [...this.listeners];

    return (): void => {
      listeners.forEach((listener: TransportListener): void => {
        listener(event);
      });
    };
  }

  private emit(event: TransportEvent): void {
    const listeners: TransportListener[] = [...this.listeners];

    listeners.forEach((listener: TransportListener): void => {
      if (this.listeners.has(listener)) {
        listener(event);
      }
    });
  }
}

export class FakeWebSocketTransportFactory {
  readonly transports: FakeWebSocketTransport[] = [];

  readonly create: WebSocketTransportFactory = (
    url: string,
    protocols?: readonly string[],
  ): WebSocketTransport => {
    const transport: FakeWebSocketTransport = new FakeWebSocketTransport(url, protocols);

    this.transports.push(transport);

    return transport;
  };
}

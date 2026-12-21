import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { WebSocketClient, WebSocketRequestError } from '../../../src/index.js';

import type {
  ConnectionSnapshot,
  CorrelationIdGenerator,
  RequestDeliveryState,
  RequestOptions,
  WebSocketClientConfig,
  WebSocketClientErrorCode,
} from '../../../src/index.js';

import { FakeWebSocketTransportFactory } from '../../fixtures/fake-websocket-transport.js';

import type { FakeWebSocketTransport } from '../../fixtures/fake-websocket-transport.js';

import { REQUEST_DESCRIPTOR } from '../../fixtures/registered-request.js';

const FIRST_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

const SECOND_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd42';

interface ClientFixture {
  readonly client: WebSocketClient;

  readonly factory: FakeWebSocketTransportFactory;

  readonly generator: Mock<CorrelationIdGenerator>;
}

/**
 * Creates an independent client with a registered request contract.
 *
 * @param config - Optional client configuration overrides.
 * @returns Client, transport factory and deterministic identifier generator.
 */
function createFixture(config: Partial<WebSocketClientConfig> = {}): ClientFixture {
  const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

  const generator: Mock<CorrelationIdGenerator> = vi
    .fn<CorrelationIdGenerator>()
    .mockReturnValueOnce(FIRST_ID)
    .mockReturnValue(SECOND_ID);

  const client: WebSocketClient = new WebSocketClient({
    url: 'wss://example.test/ws',
    transportFactory: factory.create,
    correlationIdGenerator: generator,
    contract: {
      id: 'example',
      version: '1.0.0',
      profile: 'osumi-json',
      requests: [REQUEST_DESCRIPTOR],
    },
    ...config,
  });

  return {
    client,
    factory,
    generator,
  };
}

/**
 * Retrieves a transport created by the fixture factory.
 *
 * @param fixture - Client fixture.
 * @param index - Expected transport index.
 * @returns The requested transport.
 * @throws Error if the transport does not exist.
 */
function getTransport(fixture: ClientFixture, index: number = 0): FakeWebSocketTransport {
  const transport: FakeWebSocketTransport | undefined = fixture.factory.transports[index];

  if (transport === undefined) {
    throw new Error('Expected fake WebSocket transport.');
  }

  return transport;
}

/**
 * Establishes the fixture client connection.
 *
 * @param fixture - Client fixture.
 * @returns The established fake transport.
 */
async function connectFixture(fixture: ClientFixture): Promise<FakeWebSocketTransport> {
  const connecting: Promise<void> = fixture.client.connect();

  await vi.advanceTimersByTimeAsync(0);

  const transport: FakeWebSocketTransport = getTransport(fixture);

  transport.open();

  await connecting;

  return transport;
}

/**
 * Completes an outstanding physical transport closure.
 *
 * @param transport - Transport being closed.
 * @param operation - Outstanding lifecycle operation.
 */
async function completeClosure(
  transport: FakeWebSocketTransport,
  operation: Promise<void>,
): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);

  transport.finishClose(1000);

  await operation;
}

/**
 * Verifies the public error type and delivery classification.
 *
 * @param outcome - Request outcome to inspect.
 * @param code - Expected request error code.
 * @param deliveryState - Expected delivery classification.
 * @param correlationId - Expected correlation identifier, if allocated.
 */
async function expectRequestFailure(
  outcome: Promise<unknown>,
  code: WebSocketClientErrorCode,
  deliveryState: RequestDeliveryState = 'not-sent',
  correlationId?: string,
): Promise<void> {
  await expect(outcome).rejects.toBeInstanceOf(WebSocketRequestError);

  await expect(outcome).rejects.toMatchObject({
    code,
    deliveryState,
    correlationId,
  });
}

describe('WebSocketClient request API', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach((): void => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('should reject requests while disconnected without preparing them', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    let optionReads: number = 0;

    const options: RequestOptions = {
      /**
       * Records access to the request timeout.
       *
       * @returns Fixture timeout in milliseconds.
       */
      get timeoutMs(): number {
        optionReads += 1;

        return 100;
      },
    };

    const outcome: Promise<unknown> = fixture.client.request(
      REQUEST_DESCRIPTOR,
      { id: '123' },
      options,
    );

    await expectRequestFailure(outcome, 'NOT_CONNECTED');

    expect(optionReads).toBe(0);
    expect(fixture.generator).not.toHaveBeenCalled();
    expect(fixture.factory.transports).toHaveLength(0);
    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
  });

  it('should reject requests while establishing a connection', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const connecting: Promise<void> = fixture.client.connect();

    await vi.advanceTimersByTimeAsync(0);

    const transport: FakeWebSocketTransport = getTransport(fixture);

    await expectRequestFailure(fixture.client.request(REQUEST_DESCRIPTOR, {}), 'NOT_CONNECTED');

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(transport.sentMessages).toHaveLength(0);

    transport.open();

    await connecting;
  });

  it('should reject requests during and after disposal', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const disposal: Promise<void> = fixture.client.dispose();

    await expectRequestFailure(fixture.client.request(REQUEST_DESCRIPTOR, {}), 'CLIENT_DISPOSED');

    await disposal;

    await expectRequestFailure(fixture.client.request(REQUEST_DESCRIPTOR, {}), 'CLIENT_DISPOSED');

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(fixture.factory.transports).toHaveLength(0);
  });

  it('should reject new requests while closing', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    const closing: Promise<void> = fixture.client.disconnect();

    await expectRequestFailure(fixture.client.request(REQUEST_DESCRIPTOR, {}), 'NOT_CONNECTED');

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(transport.sentMessages).toHaveLength(0);

    await completeClosure(transport, closing);
  });

  it('should reject new requests while reconnecting', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    const reconnecting: Promise<void> = fixture.client.reconnect();

    await expectRequestFailure(fixture.client.request(REQUEST_DESCRIPTOR, {}), 'NOT_CONNECTED');

    await vi.advanceTimersByTimeAsync(0);

    transport.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    const replacement: FakeWebSocketTransport = getTransport(fixture, 1);

    await expectRequestFailure(fixture.client.request(REQUEST_DESCRIPTOR, {}), 'NOT_CONNECTED');

    replacement.open();

    await reconnecting;

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(transport.sentMessages).toHaveLength(0);
    expect(replacement.sentMessages).toHaveLength(0);
  });

  it('should allow requests from an established connection notification', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const controller: AbortController = new AbortController();

    const outcomes: Promise<unknown>[] = [];

    fixture.client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.ready && snapshot.pendingRequests === 0 && outcomes.length === 0) {
        outcomes.push(
          fixture.client.request(REQUEST_DESCRIPTOR, { id: '123' }, { signal: controller.signal }),
        );
      }
    });

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    expect(outcomes).toHaveLength(1);
    expect(transport.sentMessages).toHaveLength(1);
    expect(fixture.client.getSnapshot().pendingRequests).toBe(1);

    const outcome: Promise<unknown> | undefined = outcomes[0];

    if (outcome === undefined) {
      throw new Error('Expected request outcome.');
    }

    const rejection: Promise<void> = expectRequestFailure(
      outcome,
      'REQUEST_CANCELLED',
      'possibly-sent',
      FIRST_ID,
    );

    controller.abort();

    await rejection;

    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should submit the encoded request and keep it pending until interruption', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    const controller: AbortController = new AbortController();

    const outcome: Promise<unknown> = fixture.client.request(
      REQUEST_DESCRIPTOR,
      { id: '123' },
      { signal: controller.signal },
    );

    const rejection: Promise<void> = expectRequestFailure(
      outcome,
      'REQUEST_CANCELLED',
      'possibly-sent',
      FIRST_ID,
    );

    expect(transport.sentMessages).toEqual([
      JSON.stringify({
        action: 'example.read',
        data: {
          protocolVersion: 1,
          requestId: FIRST_ID,
          id: '123',
        },
      }),
    ]);

    expect(fixture.client.getSnapshot().pendingRequests).toBe(1);

    controller.abort();

    await rejection;

    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should apply the individual request timeout', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture({
      requestTimeoutMs: 10000,
    });

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    const rejection: Promise<void> = expectRequestFailure(
      fixture.client.request(REQUEST_DESCRIPTOR, { id: '123' }, { timeoutMs: 10 }),
      'REQUEST_TIMEOUT',
      'possibly-sent',
      FIRST_ID,
    );

    expect(transport.sentMessages).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(9);

    expect(fixture.client.getSnapshot().pendingRequests).toBe(1);

    await vi.advanceTimersByTimeAsync(1);

    await rejection;

    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject equivalent but unregistered descriptors', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    await expectRequestFailure(
      fixture.client.request({ ...REQUEST_DESCRIPTOR }, { id: '123' }),
      'UNREGISTERED_REQUEST_DESCRIPTOR',
    );

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(transport.sentMessages).toHaveLength(0);
    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
  });

  it('should reject invalid options and reserved parameters before allocation', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    await expectRequestFailure(
      fixture.client.request(REQUEST_DESCRIPTOR, { id: '123' }, { timeoutMs: 0 }),
      'INVALID_REQUEST_OPTIONS',
    );

    await expectRequestFailure(
      fixture.client.request(REQUEST_DESCRIPTOR, {
        requestId: FIRST_ID,
      }),
      'INVALID_REQUEST_PARAMETERS',
    );

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(transport.sentMessages).toHaveLength(0);
    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should prevent sending when preparation invalidates the connection', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    const operations: Promise<void>[] = [];

    const options: RequestOptions = {
      /**
       * Invalidates the connection while reading request options.
       *
       * @returns Fixture timeout in milliseconds.
       */
      get timeoutMs(): number {
        operations.push(fixture.client.disconnect());

        return 100;
      },
    };

    await expectRequestFailure(
      fixture.client.request(REQUEST_DESCRIPTOR, { id: '123' }, options),
      'CONNECTION_LOST',
    );

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(transport.sentMessages).toHaveLength(0);
    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
    expect(operations).toHaveLength(1);

    const closing: Promise<void> | undefined = operations[0];

    if (closing === undefined) {
      throw new Error('Expected disconnection operation.');
    }

    await completeClosure(transport, closing);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve conservative delivery state after a send failure', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture();

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    transport.sendFailure = new Error('Fixture send failure.');

    await expectRequestFailure(
      fixture.client.request(REQUEST_DESCRIPTOR, { id: '123' }),
      'TRANSPORT_SEND_FAILED',
      'possibly-sent',
      FIRST_ID,
    );

    expect(transport.sentMessages).toHaveLength(0);
    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should enforce pending capacity and release it after cancellation', async (): Promise<void> => {
    const fixture: ClientFixture = createFixture({
      maxPendingRequests: 1,
    });

    const transport: FakeWebSocketTransport = await connectFixture(fixture);

    const firstController: AbortController = new AbortController();

    const firstRejection: Promise<void> = expectRequestFailure(
      fixture.client.request(REQUEST_DESCRIPTOR, { id: '123' }, { signal: firstController.signal }),
      'REQUEST_CANCELLED',
      'possibly-sent',
      FIRST_ID,
    );

    await expectRequestFailure(
      fixture.client.request(REQUEST_DESCRIPTOR, { id: '456' }),
      'MAX_PENDING_REQUESTS',
    );

    expect(fixture.generator).toHaveBeenCalledTimes(1);
    expect(transport.sentMessages).toHaveLength(1);

    firstController.abort();

    await firstRejection;

    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);

    const secondController: AbortController = new AbortController();

    const secondRejection: Promise<void> = expectRequestFailure(
      fixture.client.request(
        REQUEST_DESCRIPTOR,
        { id: '456' },
        { signal: secondController.signal },
      ),
      'REQUEST_CANCELLED',
      'possibly-sent',
      SECOND_ID,
    );

    expect(fixture.generator).toHaveBeenCalledTimes(2);
    expect(transport.sentMessages).toHaveLength(2);
    expect(fixture.client.getSnapshot().pendingRequests).toBe(1);

    secondController.abort();

    await secondRejection;

    expect(fixture.client.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

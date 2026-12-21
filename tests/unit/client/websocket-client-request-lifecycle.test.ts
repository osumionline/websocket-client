import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WebSocketClient from '../../../src/client/websocket-client.js';
import * as clientContextModule from '../../../src/client/client-context.js';
import type { ClientConnection, ClientContext } from '../../../src/client/client-context.js';
import type { ConnectionSnapshot } from '../../../src/connection/connection-state.js';
import type { WebSocketClientConfig } from '../../../src/connection/websocket-client-config.js';
import type { RegisteredRequestDescriptor } from '../../../src/contracts/registered-contract.js';
import type { PendingRequest } from '../../../src/requests/pending-request-manager.js';
import { prepareOutgoingRequest } from '../../../src/requests/prepare-outgoing-request.js';
import type {
  PreparedOutgoingRequest,
  RequestConnectionFailure,
} from '../../../src/requests/prepare-outgoing-request.js';
import { RequestLifetime } from '../../../src/requests/request-lifetime.js';
import { sendPreparedRequest } from '../../../src/requests/send-prepared-request.js';
import type { TransportReadyState } from '../../../src/transport/websocket-transport.js';

import { FakeWebSocketTransportFactory } from '../../fixtures/fake-websocket-transport.js';
import type { FakeWebSocketTransport } from '../../fixtures/fake-websocket-transport.js';
import { REQUEST_DESCRIPTOR } from '../../fixtures/registered-request.js';

const FIRST_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

const SECOND_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd42';

interface LifecycleFixture {
  readonly client: WebSocketClient;

  readonly context: ClientContext;

  readonly factory: FakeWebSocketTransportFactory;

  readonly transport: FakeWebSocketTransport;
}

interface RequestFixture {
  readonly request: PendingRequest;

  readonly lifetime: RequestLifetime;
}

/**
 * Generates the deterministic fixture request identifier.
 *
 * @returns Valid UUID version 4 identifier.
 */
function generateIdentifier(): string {
  return FIRST_ID;
}

/**
 * Retrieves a transport created by the fake factory.
 *
 * @param factory - Fake transport factory.
 * @param index - Expected transport index.
 * @returns The requested transport.
 * @throws Error if the transport does not exist.
 */
function getTransport(
  factory: FakeWebSocketTransportFactory,
  index: number,
): FakeWebSocketTransport {
  const transport: FakeWebSocketTransport | undefined = factory.transports[index];

  if (transport === undefined) {
    throw new Error('Expected fake WebSocket transport.');
  }

  return transport;
}

/**
 * Creates an established client and observes its actual internal context.
 *
 * @returns Independent connected client fixture.
 * @throws Error if the client context cannot be observed.
 */
async function createFixture(): Promise<LifecycleFixture> {
  const factory: FakeWebSocketTransportFactory = new FakeWebSocketTransportFactory();

  const contexts: ClientContext[] = [];

  const original: typeof clientContextModule.createClientContext =
    clientContextModule.createClientContext;

  vi.spyOn(clientContextModule, 'createClientContext').mockImplementation(
    (config: WebSocketClientConfig): ClientContext => {
      const context: ClientContext = original(config);

      contexts.push(context);

      return context;
    },
  );

  const client: WebSocketClient = new WebSocketClient({
    url: 'wss://example.test/ws',
    transportFactory: factory.create,
    correlationIdGenerator: generateIdentifier,
    contract: {
      id: 'example',
      version: '1.0.0',
      profile: 'osumi-json',
      requests: [REQUEST_DESCRIPTOR],
    },
  });

  const context: ClientContext | undefined = contexts[0];

  if (context === undefined) {
    throw new Error('Expected client context.');
  }

  const connecting: Promise<void> = client.connect();

  await vi.advanceTimersByTimeAsync(0);

  const transport: FakeWebSocketTransport = getTransport(factory, 0);

  transport.open();

  await connecting;

  return {
    client,
    context,
    factory,
    transport,
  };
}

/**
 * Registers an internal request for the current connection generation.
 *
 * @param fixture - Established client fixture.
 * @param correlationId - Request identifier.
 * @param possiblySent - Whether to simulate a completed send boundary.
 * @param clock - Optional monotonic fixture clock.
 * @returns Registered request and its lifetime.
 * @throws Error if the connection or descriptor is unavailable.
 */
function registerRequest(
  fixture: LifecycleFixture,
  correlationId: string,
  possiblySent: boolean,
  clock?: () => number,
): RequestFixture {
  const connection: ClientConnection | undefined = fixture.context.connection;

  const descriptor: RegisteredRequestDescriptor | undefined =
    fixture.context.config.contractRegistry?.getRequest(REQUEST_DESCRIPTOR);

  if (connection === undefined || descriptor === undefined) {
    throw new Error('Expected current connection and descriptor.');
  }

  const lifetime: RequestLifetime = new RequestLifetime(10000, undefined, clock);

  const request: PendingRequest = fixture.context.pendingRequests.register(
    descriptor,
    correlationId,
    connection.generation,
    lifetime,
  );

  if (possiblySent) {
    expect(fixture.context.pendingRequests.markSendAttempt(request)).toBe(true);
  }

  return {
    request,
    lifetime,
  };
}

/**
 * Exercises the internal preparation and send pipeline on the actual client context.
 *
 * @param fixture - Established client fixture.
 * @returns The pending request outcome.
 * @throws Error if the connection is unavailable.
 */
function sendFixtureRequest(fixture: LifecycleFixture): Promise<unknown> {
  const connection: ClientConnection | undefined = fixture.context.connection;

  if (connection === undefined) {
    throw new Error('Expected current connection.');
  }

  /**
   * Checks the captured fixture connection.
   *
   * @returns Failure code when the connection is invalidated.
   */
  const getConnectionFailure: () => RequestConnectionFailure | undefined = ():
    RequestConnectionFailure | undefined => {
    if (fixture.context.disposal !== undefined) {
      return 'CLIENT_DISPOSED';
    }

    if (fixture.context.connection !== connection) {
      return 'CONNECTION_LOST';
    }

    return undefined;
  };

  const prepared: PreparedOutgoingRequest = prepareOutgoingRequest(
    {
      generation: connection.generation,
      config: fixture.context.config,
      correlationIdAllocator: fixture.context.correlationIdAllocator,
      pendingRequests: fixture.context.pendingRequests,
      getConnectionFailure,
    },
    REQUEST_DESCRIPTOR,
    { id: '123' },
  );

  return sendPreparedRequest(
    {
      generation: connection.generation,
      transport: fixture.transport,
      pendingRequests: fixture.context.pendingRequests,
      maxBufferedOutgoingBytes: fixture.context.config.maxBufferedOutgoingBytes,
      getConnectionFailure,
    },
    prepared,
  );
}

/**
 * Completes an asynchronous physical transport closure.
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

describe('WebSocketClient pending request lifecycle', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach((): void => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('should reject all generation requests before publishing disconnection', async (): Promise<void> => {
    const fixture: LifecycleFixture = await createFixture();

    const first: RequestFixture = registerRequest(fixture, FIRST_ID, false);

    const second: RequestFixture = registerRequest(fixture, SECOND_ID, true);

    const firstRejection: Promise<unknown> = expect(first.request.promise).rejects.toMatchObject({
      code: 'CONNECTION_LOST',
      deliveryState: 'not-sent',
      correlationId: FIRST_ID,
    });

    const secondRejection: Promise<unknown> = expect(second.request.promise).rejects.toMatchObject({
      code: 'CONNECTION_LOST',
      deliveryState: 'possibly-sent',
      correlationId: SECOND_ID,
    });

    const snapshots: ConnectionSnapshot[] = [];

    const timerCounts: number[] = [];

    const lifetimeStates: boolean[][] = [];

    fixture.client.subscribeState((snapshot: ConnectionSnapshot): void => {
      if (snapshot.state === 'closing') {
        snapshots.push(snapshot);

        timerCounts.push(vi.getTimerCount());

        lifetimeStates.push([first.lifetime.canStart, second.lifetime.canStart]);
      }
    });

    const disconnecting: Promise<void> = fixture.client.disconnect();

    expect(fixture.context.pendingRequests.size).toBe(0);

    expect(fixture.client.getSnapshot()).toMatchObject({
      state: 'closing',
      ready: false,
      pendingRequests: 0,
    });

    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.pendingRequests).toBe(0);
    expect(timerCounts).toEqual([0]);
    expect(lifetimeStates).toEqual([[false, false]]);

    await Promise.all([firstRejection, secondRejection]);

    await completeClosure(fixture.transport, disconnecting);

    expect(fixture.client.getSnapshot().state).toBe('disconnected');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['close', 'error'] as const)(
    'should reject sent requests on unexpected transport %s',
    async (event: 'close' | 'error'): Promise<void> => {
      const fixture: LifecycleFixture = await createFixture();

      const outcome: Promise<unknown> = sendFixtureRequest(fixture);

      const rejection: Promise<unknown> = expect(outcome).rejects.toMatchObject({
        code: 'CONNECTION_LOST',
        deliveryState: 'possibly-sent',
        correlationId: FIRST_ID,
      });

      expect(fixture.transport.sentMessages).toHaveLength(1);

      const snapshots: ConnectionSnapshot[] = [];

      fixture.client.subscribeState((snapshot: ConnectionSnapshot): void => {
        snapshots.push(snapshot);
      });

      if (event === 'close') {
        fixture.transport.finishClose(1006, false);
      } else {
        fixture.transport.fail();
      }

      await rejection;

      expect(snapshots).toHaveLength(2);

      expect(snapshots[0]).toMatchObject({
        state: 'connected',
        pendingRequests: 1,
      });

      expect(snapshots[1]).toMatchObject({
        state: 'disconnected',
        ready: false,
        pendingRequests: 0,
      });

      expect(fixture.context.pendingRequests.size).toBe(0);
      expect(fixture.transport.listenerCount).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('should isolate replacement requests from obsolete transport callbacks', async (): Promise<void> => {
    const fixture: LifecycleFixture = await createFixture();

    const previous: RequestFixture = registerRequest(fixture, FIRST_ID, true);

    const rejection: Promise<unknown> = expect(previous.request.promise).rejects.toMatchObject({
      code: 'CONNECTION_LOST',
      deliveryState: 'possibly-sent',
    });

    const obsoleteClose: () => void = fixture.transport.captureEvent({
      type: 'close',
      code: 1006,
      wasClean: false,
    });

    const obsoleteError: () => void = fixture.transport.captureEvent({
      type: 'error',
    });

    const reconnecting: Promise<void> = fixture.client.reconnect();

    await rejection;

    expect(fixture.client.getSnapshot()).toMatchObject({
      state: 'reconnecting',
      pendingRequests: 0,
    });

    await vi.advanceTimersByTimeAsync(0);

    fixture.transport.finishClose(1000);

    await vi.advanceTimersByTimeAsync(0);

    const replacement: FakeWebSocketTransport = getTransport(fixture.factory, 1);

    replacement.open();

    await reconnecting;

    const current: RequestFixture = registerRequest(fixture, SECOND_ID, true);

    expect(current.request.generation).not.toBe(previous.request.generation);

    const snapshot: ConnectionSnapshot = fixture.client.getSnapshot();

    obsoleteClose();
    obsoleteError();

    expect(fixture.client.getSnapshot()).toBe(snapshot);

    expect(fixture.context.pendingRequests.size).toBe(1);

    expect(fixture.context.pendingRequests.resolve(current.request, 'response')).toBe(true);

    await expect(current.request.promise).resolves.toBe('response');

    expect(fixture.context.pendingRequests.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject pending requests immediately during disposal', async (): Promise<void> => {
    const fixture: LifecycleFixture = await createFixture();

    const pending: RequestFixture = registerRequest(fixture, FIRST_ID, true);

    const rejection: Promise<unknown> = expect(pending.request.promise).rejects.toMatchObject({
      code: 'CLIENT_DISPOSED',
      deliveryState: 'possibly-sent',
      correlationId: FIRST_ID,
    });

    const disposing: Promise<void> = fixture.client.dispose();

    expect(fixture.context.pendingRequests.size).toBe(0);

    expect(fixture.client.getSnapshot()).toMatchObject({
      state: 'closing',
      pendingRequests: 0,
    });

    await rejection;

    await completeClosure(fixture.transport, disposing);

    expect(fixture.client.getSnapshot()).toMatchObject({
      state: 'disposed',
      ready: false,
      pendingRequests: 0,
    });

    expect(pending.lifetime.canStart).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['disconnect', 'dispose'] as const)(
    'should prevent sending when %s is called during registration',
    async (operation: 'disconnect' | 'dispose'): Promise<void> => {
      const fixture: LifecycleFixture = await createFixture();

      const operations: Promise<void>[] = [];

      fixture.client.subscribeState((snapshot: ConnectionSnapshot): void => {
        if (snapshot.pendingRequests === 1) {
          operations.push(
            operation === 'disconnect' ? fixture.client.disconnect() : fixture.client.dispose(),
          );
        }
      });

      const outcome: Promise<unknown> = sendFixtureRequest(fixture);

      await expect(outcome).rejects.toMatchObject({
        code: operation === 'disconnect' ? 'CONNECTION_LOST' : 'CLIENT_DISPOSED',
        deliveryState: 'not-sent',
        correlationId: FIRST_ID,
      });

      expect(fixture.transport.sentMessages).toHaveLength(0);

      expect(fixture.context.pendingRequests.size).toBe(0);

      expect(operations).toHaveLength(1);

      const closing: Promise<void> | undefined = operations[0];

      if (closing === undefined) {
        throw new Error('Expected lifecycle operation.');
      }

      await completeClosure(fixture.transport, closing);

      expect(fixture.client.getSnapshot().state).toBe(
        operation === 'disconnect' ? 'disconnected' : 'disposed',
      );

      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('should preserve deadline precedence during connection invalidation', async (): Promise<void> => {
    const fixture: LifecycleFixture = await createFixture();

    let now: number = 0;

    const pending: RequestFixture = registerRequest(fixture, FIRST_ID, true, (): number => now);

    const rejection: Promise<unknown> = expect(pending.request.promise).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
      deliveryState: 'possibly-sent',
      correlationId: FIRST_ID,
    });

    now = 10000;

    const disconnecting: Promise<void> = fixture.client.disconnect();

    await rejection;

    expect(fixture.context.pendingRequests.size).toBe(0);

    await completeClosure(fixture.transport, disconnecting);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should expose clean request state during reentrant transport cleanup', async (): Promise<void> => {
    const fixture: LifecycleFixture = await createFixture();

    const outcome: Promise<unknown> = sendFixtureRequest(fixture);

    const rejection: Promise<unknown> = expect(outcome).rejects.toMatchObject({
      code: 'CONNECTION_LOST',
      deliveryState: 'possibly-sent',
    });

    const reconnections: Promise<void>[] = [];

    const disconnections: Promise<void>[] = [];

    const snapshots: ConnectionSnapshot[] = [];

    vi.spyOn(fixture.transport, 'readyState', 'get').mockImplementationOnce(
      (): TransportReadyState => {
        snapshots.push(fixture.client.getSnapshot());

        reconnections.push(fixture.client.reconnect());

        disconnections.push(fixture.client.disconnect());

        return 'closed';
      },
    );

    fixture.transport.finishClose(1006, false);

    const reconnectionRejection: Promise<unknown> = expect(
      Promise.all(reconnections),
    ).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await Promise.all([rejection, reconnectionRejection, Promise.all(disconnections)]);

    expect(snapshots).toHaveLength(1);

    expect(snapshots[0]).toMatchObject({
      state: 'disconnected',
      ready: false,
      pendingRequests: 0,
    });

    expect(fixture.client.getSnapshot()).toMatchObject({
      state: 'disconnected',
      ready: false,
      pendingRequests: 0,
      lastCloseCode: null,
    });

    expect(fixture.context.pendingRequests.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

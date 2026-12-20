import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import ConnectionStateStore from '../../../src/connection/connection-state-store.js';
import type { ConnectionSnapshot } from '../../../src/connection/connection-state.js';
import type { WebSocketClientErrorCode } from '../../../src/errors/websocket-client-error.js';
import type { RequestDeliveryState } from '../../../src/errors/websocket-request-error.js';
import { CorrelationIdAllocator } from '../../../src/requests/correlation-id-allocator.js';
import { PendingRequestManager } from '../../../src/requests/pending-request-manager.js';
import type { PendingRequest } from '../../../src/requests/pending-request-manager.js';
import { prepareOutgoingRequest } from '../../../src/requests/prepare-outgoing-request.js';
import type {
  PreparedOutgoingRequest,
  RequestConnectionFailure,
} from '../../../src/requests/prepare-outgoing-request.js';
import { sendPreparedRequest } from '../../../src/requests/send-prepared-request.js';
import type { RequestSendContext } from '../../../src/requests/send-prepared-request.js';
import type { TransportReadyState } from '../../../src/transport/websocket-transport.js';

import { FakeWebSocketTransport } from '../../fixtures/fake-websocket-transport.js';
import {
  CONTRACT_REGISTRY,
  REGISTERED_REQUEST_DESCRIPTOR,
  REQUEST_DESCRIPTOR,
} from '../../fixtures/registered-request.js';

const CORRELATION_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

interface FixtureControl {
  failure: RequestConnectionFailure | undefined;

  now: number;

  onClockRead: (() => void) | undefined;
}

interface SendFixture {
  readonly store: ConnectionStateStore;

  readonly manager: PendingRequestManager;

  readonly transport: FakeWebSocketTransport;

  readonly controller: AbortController;

  readonly control: FixtureControl;

  readonly context: RequestSendContext;

  readonly prepared: PreparedOutgoingRequest;
}

/**
 * Returns a deterministic fixture correlation identifier.
 *
 * @returns Valid UUID version 4 identifier.
 */
function generateIdentifier(): string {
  return CORRELATION_ID;
}

/**
 * Creates an independent prepared request and send context.
 *
 * @returns Fixture with controlled connection, transport and monotonic time.
 */
function createFixture(): SendFixture {
  const store: ConnectionStateStore = new ConnectionStateStore();

  const manager: PendingRequestManager = new PendingRequestManager(3, store);

  const transport: FakeWebSocketTransport = new FakeWebSocketTransport('wss://example.test/ws');

  transport.open();

  const controller: AbortController = new AbortController();

  const control: FixtureControl = {
    failure: undefined,
    now: 0,
    onClockRead: undefined,
  };

  /**
   * Returns the current logical connection failure.
   *
   * @returns Failure code when the connection is unavailable.
   */
  const getConnectionFailure: () => RequestConnectionFailure | undefined = ():
    RequestConnectionFailure | undefined => control.failure;

  /**
   * Reads controlled monotonic time.
   *
   * @returns Current fixture timestamp.
   */
  const clock: () => number = (): number => {
    control.onClockRead?.();

    return control.now;
  };

  const generation: symbol = Symbol();

  const context: RequestSendContext = {
    generation,
    transport,
    pendingRequests: manager,
    maxBufferedOutgoingBytes: 262144,
    getConnectionFailure,
  };

  const prepared: PreparedOutgoingRequest = prepareOutgoingRequest(
    {
      generation,
      config: {
        contractRegistry: CONTRACT_REGISTRY,
        requestTimeoutMs: 100,
        maxOutgoingMessageBytes: 65536,
      },
      correlationIdAllocator: new CorrelationIdAllocator(generateIdentifier),
      pendingRequests: manager,
      getConnectionFailure,
    },
    REQUEST_DESCRIPTOR,
    { id: '123' },
    { signal: controller.signal },
    clock,
  );

  return {
    store,
    manager,
    transport,
    controller,
    control,
    context,
    prepared,
  };
}

/**
 * Submits the prepared fixture request.
 *
 * @param fixture - Independent request fixture.
 * @returns Pending request outcome.
 */
function submit(fixture: SendFixture): Promise<unknown> {
  return sendPreparedRequest(fixture.context, fixture.prepared);
}

/**
 * Retrieves the exact active fixture request.
 *
 * @param fixture - Independent request fixture.
 * @returns Registered pending request handle.
 * @throws Error if the expected request is not active.
 */
function getPendingRequest(fixture: SendFixture): PendingRequest {
  const request: PendingRequest | undefined = fixture.manager.get(
    fixture.prepared.correlationId,
    fixture.prepared.generation,
  );

  if (request === undefined) {
    throw new Error('Expected an active pending request.');
  }

  return request;
}

/**
 * Verifies request rejection and complete resource cleanup.
 *
 * @param fixture - Independent request fixture.
 * @param outcome - Promise expected to reject.
 * @param code - Expected runtime error code.
 * @param deliveryState - Expected conservative delivery classification.
 */
async function expectFailure(
  fixture: SendFixture,
  outcome: Promise<unknown>,
  code: WebSocketClientErrorCode,
  deliveryState: RequestDeliveryState = 'not-sent',
): Promise<void> {
  await expect(outcome).rejects.toMatchObject({
    code,
    deliveryState,
    correlationId: CORRELATION_ID,
  });

  expect(fixture.manager.size).toBe(0);
  expect(fixture.store.getSnapshot().pendingRequests).toBe(0);
  expect(fixture.prepared.lifetime.canStart).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
}

describe('sendPreparedRequest', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach((): void => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('should register and send the prepared message exactly once', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    const outcome: Promise<unknown> = submit(fixture);

    const request: PendingRequest = getPendingRequest(fixture);

    expect(fixture.transport.sentMessages).toEqual([fixture.prepared.message.text]);

    expect(request.promise).toBe(outcome);

    expect(request.descriptor).toBe(REGISTERED_REQUEST_DESCRIPTOR);

    expect(request.generation).toBe(fixture.context.generation);
    expect(Object.isFrozen(request)).toBe(true);
    expect(fixture.manager.size).toBe(1);
    expect(fixture.store.getSnapshot().pendingRequests).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    expect((): void => {
      void submit(fixture);
    }).toThrow('Prepared request lifetime has already been consumed.');

    expect(fixture.transport.sentMessages).toHaveLength(1);

    expect(fixture.manager.resolve(request, 'response')).toBe(true);

    await expect(outcome).resolves.toBe('response');

    expect(fixture.manager.size).toBe(0);
    expect(fixture.store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject a prepared request from another generation', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    const outcome: Promise<unknown> = sendPreparedRequest(
      {
        ...fixture.context,
        generation: Symbol(),
      },
      fixture.prepared,
    );

    await expectFailure(fixture, outcome, 'CONNECTION_LOST');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should reject an expired request before sending', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    fixture.control.now = 100;

    await expectFailure(fixture, submit(fixture), 'REQUEST_TIMEOUT');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should prevent sending after synchronous cancellation during registration', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    const unsubscribe: () => void = fixture.store.subscribe(
      (snapshot: ConnectionSnapshot): void => {
        if (snapshot.pendingRequests === 1) {
          fixture.controller.abort();
        }
      },
    );

    await expectFailure(fixture, submit(fixture), 'REQUEST_CANCELLED');

    expect(fixture.transport.sentMessages).toHaveLength(0);

    unsubscribe();
  });

  it('should prevent sending after connection invalidation during registration', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    const unsubscribe: () => void = fixture.store.subscribe(
      (snapshot: ConnectionSnapshot): void => {
        if (snapshot.pendingRequests === 1) {
          fixture.control.failure = 'CONNECTION_LOST';
        }
      },
    );

    await expectFailure(fixture, submit(fixture), 'CONNECTION_LOST');

    expect(fixture.transport.sentMessages).toHaveLength(0);

    unsubscribe();
  });

  it('should reject a transport that is no longer open', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    fixture.transport.finishClose();

    await expectFailure(fixture, submit(fixture), 'CONNECTION_LOST');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should recheck cancellation after reading the transport state', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    vi.spyOn(fixture.transport, 'readyState', 'get').mockImplementation((): TransportReadyState => {
      fixture.controller.abort();

      return 'open';
    });

    await expectFailure(fixture, submit(fixture), 'REQUEST_CANCELLED');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should recheck cancellation after retrieving the send method', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    const send: Mock<(data: string) => void> = vi.fn<(data: string) => void>();

    Object.defineProperty(fixture.transport, 'send', {
      /**
       * Cancels the request while returning a callable send method.
       *
       * @returns Mock transport send method.
       */
      get(): Mock<(data: string) => void> {
        fixture.controller.abort();

        return send;
      },
    });

    await expectFailure(fixture, submit(fixture), 'REQUEST_CANCELLED');

    expect(send).not.toHaveBeenCalled();
  });

  it('should reject a buffer limit violation before sending', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    fixture.transport.bufferedAmount = fixture.context.maxBufferedOutgoingBytes;

    await expectFailure(fixture, submit(fixture), 'OUTGOING_BUFFER_LIMIT');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should reject invalid transport buffer readings', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    fixture.transport.bufferedAmount = -1;

    await expectFailure(fixture, submit(fixture), 'TRANSPORT_SEND_FAILED');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should sanitize exceptions when reading the outgoing buffer', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    Object.defineProperty(fixture.transport, 'bufferedAmount', {
      /**
       * Simulates an exceptional transport buffer accessor.
       *
       * @throws Error containing private transport information.
       */
      get(): number {
        throw new Error('Private buffer failure.');
      },
    });

    const outcome: Promise<unknown> = submit(fixture);

    await expectFailure(fixture, outcome, 'TRANSPORT_SEND_FAILED');

    await expect(outcome).rejects.toMatchObject({
      message: 'WebSocket transport send failed.',
    });

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should detect expiry while reading the outgoing buffer', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    Object.defineProperty(fixture.transport, 'bufferedAmount', {
      /**
       * Advances monotonic time without executing request timers.
       *
       * @returns Available buffered byte count.
       */
      get(): number {
        fixture.control.now = 100;

        return 0;
      },
    });

    await expectFailure(fixture, submit(fixture), 'REQUEST_TIMEOUT');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should recheck connection validity at the final send boundary', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    let reads: number = 0;

    Object.defineProperty(fixture.transport, 'bufferedAmount', {
      /**
       * Installs a reentrant clock operation before the send boundary.
       *
       * @returns Available buffered byte count.
       */
      get(): number {
        /**
         * Invalidates the connection during the final interruption check.
         */
        fixture.control.onClockRead = (): void => {
          reads += 1;

          if (reads === 2) {
            fixture.control.failure = 'CONNECTION_LOST';
          }
        };

        return 0;
      },
    });

    await expectFailure(fixture, submit(fixture), 'CONNECTION_LOST');

    expect(fixture.transport.sentMessages).toHaveLength(0);
  });

  it('should classify invocation failures as possibly sent', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    fixture.transport.sendFailure = new Error('Private send failure.');

    const outcome: Promise<unknown> = submit(fixture);

    await expectFailure(fixture, outcome, 'TRANSPORT_SEND_FAILED', 'possibly-sent');

    await expect(outcome).rejects.toMatchObject({
      message: 'WebSocket transport send failed.',
    });
  });

  it('should preserve possible delivery after synchronous cancellation during send', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    vi.spyOn(fixture.transport, 'send').mockImplementation((): void => {
      fixture.controller.abort();
    });

    await expectFailure(fixture, submit(fixture), 'REQUEST_CANCELLED', 'possibly-sent');
  });

  it('should detect expiry even when send returns before the timeout callback', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    vi.spyOn(fixture.transport, 'send').mockImplementation((): void => {
      fixture.control.now = 100;
    });

    await expectFailure(fixture, submit(fixture), 'REQUEST_TIMEOUT', 'possibly-sent');
  });

  it('should preserve synchronous settlement when send subsequently throws', async (): Promise<void> => {
    const fixture: SendFixture = createFixture();

    vi.spyOn(fixture.transport, 'send').mockImplementation((): void => {
      expect(fixture.manager.resolve(getPendingRequest(fixture), 'response')).toBe(true);

      throw new Error('Subsequent transport failure.');
    });

    await expect(submit(fixture)).resolves.toBe('response');

    expect(fixture.manager.size).toBe(0);
    expect(fixture.store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

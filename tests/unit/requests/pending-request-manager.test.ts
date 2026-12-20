import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConnectionStateStore from '../../../src/connection/connection-state-store.js';
import type { ConnectionSnapshot } from '../../../src/connection/connection-state.js';
import { PendingRequestManager } from '../../../src/requests/pending-request-manager.js';
import type { PendingRequest } from '../../../src/requests/pending-request-manager.js';
import { RequestLifetime } from '../../../src/requests/request-lifetime.js';
import { WebSocketRequestError } from '../../../src/errors/websocket-request-error.js';
import { REGISTERED_REQUEST_DESCRIPTOR } from '../../fixtures/registered-request.js';

describe('PendingRequestManager', (): void => {
  let store: ConnectionStateStore;
  let manager: PendingRequestManager;
  let generation: symbol;

  beforeEach((): void => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });

    store = new ConnectionStateStore();
    manager = new PendingRequestManager(3, store);
    generation = Symbol();
  });

  afterEach((): void => {
    vi.useRealTimers();
  });

  it('should register and resolve a request exactly once after a send attempt', async (): Promise<void> => {
    const controller: AbortController = new AbortController();
    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal);

    const request: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      lifetime,
    );

    expect(Object.isFrozen(request)).toBe(true);
    expect(manager.size).toBe(1);
    expect(manager.has('first')).toBe(true);
    expect(manager.get('first', generation)).toBe(request);
    expect(manager.get('first', Symbol())).toBeUndefined();
    expect(store.getSnapshot().pendingRequests).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    expect(manager.resolve(request, 'premature')).toBe(false);

    expect(manager.markSendAttempt(request)).toBe(true);
    expect(manager.markSendAttempt(request)).toBe(false);

    expect(manager.resolve(request, 'response')).toBe(true);

    expect(manager.size).toBe(0);
    expect(manager.has('first')).toBe(false);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(lifetime.canStart).toBe(false);

    expect(manager.resolve(request, 'duplicate')).toBe(false);
    expect(manager.reject(request, 'CONNECTION_LOST', 'Connection lost.')).toBe(false);

    controller.abort();
    vi.advanceTimersByTime(200);

    await expect(request.promise).resolves.toBe('response');
  });

  it('should classify failures before and after a send attempt', async (): Promise<void> => {
    const first: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100),
    );

    const second: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'second',
      generation,
      new RequestLifetime(100),
    );

    expect(manager.markSendAttempt(second)).toBe(true);

    expect(manager.reject(first, 'NOT_CONNECTED', 'Connection unavailable.')).toBe(true);

    expect(manager.reject(second, 'TRANSPORT_SEND_FAILED', 'Transport send failed.')).toBe(true);

    await Promise.all([
      expect(first.promise).rejects.toMatchObject({
        code: 'NOT_CONNECTED',
        deliveryState: 'not-sent',
        correlationId: 'first',
      }),
      expect(second.promise).rejects.toMatchObject({
        code: 'TRANSPORT_SEND_FAILED',
        deliveryState: 'possibly-sent',
        correlationId: 'second',
      }),
    ]);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should prevent sending when the deadline has already expired', async (): Promise<void> => {
    let now: number = 0;

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, (): number => now);

    const request: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      lifetime,
    );

    now = 100;

    expect(vi.getTimerCount()).toBe(1);
    expect(manager.markSendAttempt(request)).toBe(false);

    await expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
      deliveryState: 'not-sent',
      correlationId: 'first',
    });

    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject a late response before the timeout callback executes', async (): Promise<void> => {
    let now: number = 0;

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, (): number => now);

    const request: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      lifetime,
    );

    expect(manager.markSendAttempt(request)).toBe(true);

    now = 100;

    expect(vi.getTimerCount()).toBe(1);
    expect(manager.resolve(request, 'late response')).toBe(false);

    await expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
      deliveryState: 'possibly-sent',
      correlationId: 'first',
    });

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should settle and release a request when its timeout callback executes', async (): Promise<void> => {
    const request: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100),
    );

    expect(manager.markSendAttempt(request)).toBe(true);

    const rejection: Promise<void> = expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
      deliveryState: 'possibly-sent',
      correlationId: 'first',
    });

    vi.advanceTimersByTime(100);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(manager.resolve(request, 'late response')).toBe(false);

    await rejection;
  });

  it('should settle synchronously expired and already cancelled lifetimes', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const expired: RequestLifetime = new RequestLifetime(100);

    const cancelled: RequestLifetime = new RequestLifetime(100, controller.signal);

    vi.advanceTimersByTime(100);
    controller.abort('Private cancellation reason');

    const first: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      expired,
    );

    const second: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'second',
      generation,
      cancelled,
    );

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    expect(manager.markSendAttempt(first)).toBe(false);
    expect(manager.markSendAttempt(second)).toBe(false);

    await Promise.all([
      expect(first.promise).rejects.toMatchObject({
        code: 'REQUEST_TIMEOUT',
        deliveryState: 'not-sent',
      }),
      expect(second.promise).rejects.toMatchObject({
        code: 'REQUEST_CANCELLED',
        deliveryState: 'not-sent',
        message: 'WebSocket request was cancelled.',
      }),
    ]);
  });

  it('should preserve possible delivery when cancelling after a send attempt', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const request: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100, controller.signal),
    );

    expect(manager.markSendAttempt(request)).toBe(true);

    controller.signal.dispatchEvent(new Event('abort'));

    expect(manager.size).toBe(1);

    controller.abort('Private cancellation reason');

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(manager.resolve(request, 'late response')).toBe(false);

    await expect(request.promise).rejects.toBeInstanceOf(WebSocketRequestError);

    await expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_CANCELLED',
      deliveryState: 'possibly-sent',
      correlationId: 'first',
      message: 'WebSocket request was cancelled.',
    });
  });

  it('should prevent sending after reentrant cancellation during registration notification', async (): Promise<void> => {
    const controller: AbortController = new AbortController();
    const counts: number[] = [];

    const unsubscribe: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      counts.push(snapshot.pendingRequests);

      if (snapshot.pendingRequests === 1) {
        controller.abort();
      }
    });

    const request: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100, controller.signal),
    );

    expect(counts).toEqual([0, 1, 0]);
    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(manager.markSendAttempt(request)).toBe(false);

    await expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_CANCELLED',
      deliveryState: 'not-sent',
    });

    unsubscribe();
  });

  it('should reject registration failures without disturbing existing requests', async (): Promise<void> => {
    manager = new PendingRequestManager(1, store);

    const first: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100),
    );

    const duplicateLifetime: RequestLifetime = new RequestLifetime(100);

    const duplicate: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      Symbol(),
      duplicateLifetime,
    );

    const excessLifetime: RequestLifetime = new RequestLifetime(100);

    const excess: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'second',
      generation,
      excessLifetime,
    );

    await Promise.all([
      expect(duplicate.promise).rejects.toMatchObject({
        code: 'CORRELATION_ID_COLLISION',
        deliveryState: 'not-sent',
      }),
      expect(excess.promise).rejects.toMatchObject({
        code: 'MAX_PENDING_REQUESTS',
        deliveryState: 'not-sent',
      }),
    ]);

    expect(manager.size).toBe(1);
    expect(manager.full).toBe(true);
    expect(manager.get('first', generation)).toBe(first);
    expect(duplicateLifetime.canStart).toBe(false);
    expect(excessLifetime.canStart).toBe(false);
    expect(vi.getTimerCount()).toBe(1);

    expect(manager.markSendAttempt(first)).toBe(true);
    expect(manager.resolve(first, 'response')).toBe(true);

    await expect(first.promise).resolves.toBe('response');

    expect(manager.full).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should isolate obsolete and forged request handles from replacement entries', async (): Promise<void> => {
    const previous: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100),
    );

    const forged: PendingRequest = {
      ...previous,
    };

    expect(manager.markSendAttempt(forged)).toBe(false);
    expect(manager.resolve(forged, 'forged response')).toBe(false);

    expect(manager.reject(forged, 'CONNECTION_LOST', 'Connection lost.')).toBe(false);

    expect(manager.markSendAttempt(previous)).toBe(true);
    expect(manager.resolve(previous, 'previous response')).toBe(true);

    await expect(previous.promise).resolves.toBe('previous response');

    const current: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100),
    );

    expect(manager.markSendAttempt(previous)).toBe(false);
    expect(manager.resolve(previous, 'obsolete response')).toBe(false);

    expect(manager.reject(previous, 'CONNECTION_LOST', 'Connection lost.')).toBe(false);

    expect(manager.get('first', generation)).toBe(current);
    expect(manager.size).toBe(1);

    expect(manager.markSendAttempt(current)).toBe(true);
    expect(manager.resolve(current, 'current response')).toBe(true);

    await expect(current.promise).resolves.toBe('current response');

    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should release an obsolete generation before reentrant count notification', async (): Promise<void> => {
    const replacementGeneration: symbol = Symbol();

    const first: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100),
    );

    const second: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'second',
      generation,
      new RequestLifetime(100),
    );

    const independent: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'independent',
      replacementGeneration,
      new RequestLifetime(100),
    );

    expect(manager.markSendAttempt(second)).toBe(true);

    let armed: boolean = true;
    let observedTimers: number = -1;
    let observedSize: number = -1;
    let obsoleteEntriesRemoved: boolean = false;

    const unsubscribe: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      if (armed && snapshot.pendingRequests === 1) {
        armed = false;
        observedTimers = vi.getTimerCount();
        observedSize = manager.size;

        obsoleteEntriesRemoved =
          manager.get('first', generation) === undefined &&
          manager.get('second', generation) === undefined;

        manager.register(
          REGISTERED_REQUEST_DESCRIPTOR,
          'first',
          replacementGeneration,
          new RequestLifetime(100),
        );
      }
    });

    expect(manager.rejectGeneration(generation, 'CONNECTION_LOST', 'Connection lost.')).toBe(2);

    await Promise.all([
      expect(first.promise).rejects.toMatchObject({
        code: 'CONNECTION_LOST',
        deliveryState: 'not-sent',
      }),
      expect(second.promise).rejects.toMatchObject({
        code: 'CONNECTION_LOST',
        deliveryState: 'possibly-sent',
      }),
    ]);

    expect(obsoleteEntriesRemoved).toBe(true);
    expect(observedTimers).toBe(1);
    expect(observedSize).toBe(1);

    expect(manager.size).toBe(2);
    expect(store.getSnapshot().pendingRequests).toBe(2);

    const replacement: PendingRequest | undefined = manager.get('first', replacementGeneration);

    if (replacement === undefined) {
      throw new Error('Expected reentrant replacement request.');
    }

    expect(manager.resolve(first, 'obsolete response')).toBe(false);

    expect(manager.rejectGeneration(generation, 'CONNECTION_LOST', 'Connection lost.')).toBe(0);

    expect(manager.markSendAttempt(replacement)).toBe(true);
    expect(manager.resolve(replacement, 'replacement response')).toBe(true);

    expect(manager.markSendAttempt(independent)).toBe(true);
    expect(manager.resolve(independent, 'independent response')).toBe(true);

    await Promise.all([
      expect(replacement.promise).resolves.toBe('replacement response'),
      expect(independent.promise).resolves.toBe('independent response'),
    ]);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    unsubscribe();
  });

  it('should reject all detached requests and preserve detected interruptions', async (): Promise<void> => {
    let now: number = 0;

    const first: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100, undefined, (): number => now),
    );

    const second: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'second',
      Symbol(),
      new RequestLifetime(100),
    );

    expect(manager.markSendAttempt(first)).toBe(true);

    now = 100;

    expect(manager.rejectAll('CLIENT_DISPOSED', 'Client disposed.')).toBe(2);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    await Promise.all([
      expect(first.promise).rejects.toMatchObject({
        code: 'REQUEST_TIMEOUT',
        deliveryState: 'possibly-sent',
      }),
      expect(second.promise).rejects.toMatchObject({
        code: 'CLIENT_DISPOSED',
        deliveryState: 'not-sent',
      }),
    ]);

    expect(manager.rejectAll('CLIENT_DISPOSED', 'Client disposed.')).toBe(0);
  });

  it('should reject attempts to reuse an active or finished lifetime', async (): Promise<void> => {
    const lifetime: RequestLifetime = new RequestLifetime(100);

    expect(lifetime.canStart).toBe(true);

    const first: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      lifetime,
    );

    expect(lifetime.canStart).toBe(false);

    expect((): void => {
      manager.register(REGISTERED_REQUEST_DESCRIPTOR, 'second', generation, lifetime);
    }).toThrow('Request lifetime is already in use or finished.');

    expect(manager.size).toBe(1);
    expect(manager.get('first', generation)).toBe(first);
    expect(vi.getTimerCount()).toBe(1);

    expect(manager.markSendAttempt(first)).toBe(true);
    expect(manager.resolve(first, 'response')).toBe(true);

    await expect(first.promise).resolves.toBe('response');

    expect((): void => {
      manager.register(REGISTERED_REQUEST_DESCRIPTOR, 'third', generation, lifetime);
    }).toThrow('Request lifetime is already in use or finished.');

    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should remove the entry when lifetime observation fails unexpectedly', (): void => {
    let reads: number = 0;

    /**
     * Simulates an unexpected internal clock failure during observation.
     *
     * @returns Initial monotonic timestamp.
     * @throws If the clock is read more than once.
     */
    const clock = (): number => {
      reads += 1;

      if (reads > 1) {
        throw new Error('Unexpected internal clock failure.');
      }

      return 0;
    };

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, clock);

    expect((): void => {
      manager.register(REGISTERED_REQUEST_DESCRIPTOR, 'first', generation, lifetime);
    }).toThrow('Unexpected internal clock failure.');

    expect(manager.size).toBe(0);
    expect(manager.has('first')).toBe(false);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(lifetime.canStart).toBe(false);
  });
});

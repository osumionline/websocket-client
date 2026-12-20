import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConnectionStateStore from '../../../src/connection/connection-state-store.js';
import type { ConnectionSnapshot } from '../../../src/connection/connection-state.js';
import { CorrelationIdAllocator } from '../../../src/requests/correlation-id-allocator.js';
import type { CorrelationIdGenerator } from '../../../src/requests/correlation-id-allocator.js';
import { PendingRequestManager } from '../../../src/requests/pending-request-manager.js';
import type { PendingRequest } from '../../../src/requests/pending-request-manager.js';
import { RequestLifetime } from '../../../src/requests/request-lifetime.js';
import { REGISTERED_REQUEST_DESCRIPTOR } from '../../fixtures/registered-request.js';

describe('Pending request regression scenarios', (): void => {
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

  it('should prevent reentrant sending and response resolution during caller cancellation', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const first: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100, controller.signal),
    );

    const second: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'second',
      generation,
      new RequestLifetime(100, controller.signal),
    );

    expect(manager.markSendAttempt(second)).toBe(true);

    let sendAllowed: boolean = true;
    let responseAccepted: boolean = true;

    controller.signal.addEventListener(
      'abort',
      (event: Event): void => {
        sendAllowed = manager.markSendAttempt(first);
        responseAccepted = manager.resolve(second, 'reentrant response');

        event.stopImmediatePropagation();
      },
      { once: true },
    );

    const firstRejection: Promise<void> = expect(first.promise).rejects.toMatchObject({
      code: 'REQUEST_CANCELLED',
      deliveryState: 'not-sent',
      correlationId: 'first',
    });

    const secondRejection: Promise<void> = expect(second.promise).rejects.toMatchObject({
      code: 'REQUEST_CANCELLED',
      deliveryState: 'possibly-sent',
      correlationId: 'second',
    });

    controller.abort('Private cancellation reason');

    expect(sendAllowed).toBe(false);
    expect(responseAccepted).toBe(false);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    await Promise.all([firstRejection, secondRejection]);
  });

  it('should preserve a synchronous response against a subsequent send failure', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const request: PendingRequest = manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      'first',
      generation,
      new RequestLifetime(100, controller.signal),
    );

    expect(manager.markSendAttempt(request)).toBe(true);

    expect(manager.resolve(request, 'synchronous response')).toBe(true);

    expect(manager.reject(request, 'TRANSPORT_SEND_FAILED', 'Transport send failed.')).toBe(false);

    controller.abort();

    vi.advanceTimersByTime(200);

    await expect(request.promise).resolves.toBe('synchronous response');

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve unique settlement during reentrant single request cleanup', async (): Promise<void> => {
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

    expect(manager.markSendAttempt(first)).toBe(true);

    let armed: boolean = true;
    let observedTimers: number = -1;
    let obsoleteEntryPresent: boolean = true;
    let obsoleteSendAllowed: boolean = true;
    let obsoleteRejectionAccepted: boolean = true;
    let secondRejected: boolean = false;

    const unsubscribe: () => void = store.subscribe((snapshot: ConnectionSnapshot): void => {
      if (!armed || snapshot.pendingRequests !== 1) {
        return;
      }

      armed = false;

      observedTimers = vi.getTimerCount();

      obsoleteEntryPresent = manager.get('first', generation) !== undefined;

      obsoleteSendAllowed = manager.markSendAttempt(first);

      obsoleteRejectionAccepted = manager.reject(first, 'CONNECTION_LOST', 'Connection lost.');

      secondRejected = manager.reject(second, 'CONNECTION_LOST', 'Connection lost.');

      manager.register(
        REGISTERED_REQUEST_DESCRIPTOR,
        'first',
        generation,
        new RequestLifetime(100),
      );
    });

    const secondRejection: Promise<void> = expect(second.promise).rejects.toMatchObject({
      code: 'CONNECTION_LOST',
      deliveryState: 'not-sent',
      correlationId: 'second',
    });

    expect(manager.resolve(first, 'first response')).toBe(true);

    expect(observedTimers).toBe(1);
    expect(obsoleteEntryPresent).toBe(false);
    expect(obsoleteSendAllowed).toBe(false);
    expect(obsoleteRejectionAccepted).toBe(false);
    expect(secondRejected).toBe(true);

    expect(manager.size).toBe(1);
    expect(store.getSnapshot().pendingRequests).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    const replacement: PendingRequest | undefined = manager.get('first', generation);

    if (replacement === undefined) {
      throw new Error('Expected reentrant replacement request.');
    }

    expect(replacement).not.toBe(first);

    expect(manager.resolve(first, 'obsolete response')).toBe(false);

    expect(manager.markSendAttempt(replacement)).toBe(true);
    expect(manager.resolve(replacement, 'replacement response')).toBe(true);

    await Promise.all([
      expect(first.promise).resolves.toBe('first response'),
      secondRejection,
      expect(replacement.promise).resolves.toBe('replacement response'),
    ]);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    unsubscribe();
  });

  it('should release all resources across repeated mixed request settlement cycles', async (): Promise<void> => {
    let generated: number = 0;

    /**
     * Generates deterministic unique UUID version 4 identifiers.
     *
     * @returns A fresh deterministic UUID version 4.
     */
    const generator: CorrelationIdGenerator = (): string => {
      generated += 1;

      return `00000000-0000-4000-8000-${generated.toString(16).padStart(12, '0')}`;
    };

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator(generator);

    const cycles: number = 32;

    for (let cycle: number = 0; cycle < cycles; cycle += 1) {
      const currentGeneration: symbol = Symbol();
      const controller: AbortController = new AbortController();

      const successful: PendingRequest = manager.register(
        REGISTERED_REQUEST_DESCRIPTOR,
        allocator.allocate(manager),
        currentGeneration,
        new RequestLifetime(100),
      );

      const cancelled: PendingRequest = manager.register(
        REGISTERED_REQUEST_DESCRIPTOR,
        allocator.allocate(manager),
        currentGeneration,
        new RequestLifetime(100, controller.signal),
      );

      const expired: PendingRequest = manager.register(
        REGISTERED_REQUEST_DESCRIPTOR,
        allocator.allocate(manager),
        currentGeneration,
        new RequestLifetime(100),
      );

      expect(manager.size).toBe(3);
      expect(manager.full).toBe(true);
      expect(store.getSnapshot().pendingRequests).toBe(3);
      expect(vi.getTimerCount()).toBe(3);

      expect(manager.markSendAttempt(cancelled)).toBe(true);
      expect(manager.markSendAttempt(successful)).toBe(true);

      const expiredSendAttempted: boolean = cycle % 2 === 0;

      if (expiredSendAttempted) {
        expect(manager.markSendAttempt(expired)).toBe(true);
      }

      const cancellation: Promise<void> = expect(cancelled.promise).rejects.toMatchObject({
        code: 'REQUEST_CANCELLED',
        deliveryState: 'possibly-sent',
        correlationId: cancelled.correlationId,
      });

      const timeout: Promise<void> = expect(expired.promise).rejects.toMatchObject({
        code: 'REQUEST_TIMEOUT',
        deliveryState: expiredSendAttempted ? 'possibly-sent' : 'not-sent',
        correlationId: expired.correlationId,
      });

      expect(manager.resolve(successful, cycle)).toBe(true);

      controller.abort();

      expect(manager.size).toBe(1);
      expect(store.getSnapshot().pendingRequests).toBe(1);
      expect(vi.getTimerCount()).toBe(1);

      vi.advanceTimersByTime(100);

      await Promise.all([expect(successful.promise).resolves.toBe(cycle), cancellation, timeout]);

      expect(manager.size).toBe(0);
      expect(manager.full).toBe(false);
      expect(store.getSnapshot().pendingRequests).toBe(0);
      expect(vi.getTimerCount()).toBe(0);

      expect(manager.markSendAttempt(expired)).toBe(false);
      expect(manager.resolve(cancelled, 'late response')).toBe(false);
      expect(manager.resolve(successful, 'duplicate response')).toBe(false);
    }

    expect(generated).toBe(cycles * 3);
    expect(allocator.recentCount).toBe(cycles * 3);
  });
});

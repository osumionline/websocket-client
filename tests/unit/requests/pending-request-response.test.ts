import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ConnectionStateStore from '../../../src/connection/connection-state-store.js';

import { PendingRequestManager } from '../../../src/requests/pending-request-manager.js';

import type { PendingRequest } from '../../../src/requests/pending-request-manager.js';

import { RequestLifetime } from '../../../src/requests/request-lifetime.js';

import { WebSocketRequestError } from '../../../src/errors/websocket-request-error.js';

import { REGISTERED_REQUEST_DESCRIPTOR } from '../../fixtures/registered-request.js';

const VALIDATION_MESSAGE: string = 'Response validation failed.';

describe('PendingRequestManager response processing', (): void => {
  let store: ConnectionStateStore;

  let manager: PendingRequestManager;

  let generation: symbol;

  /**
   * Registers a fixture request in the current manager.
   *
   * @param correlationId - Request identifier.
   * @param lifetime - Request lifetime.
   * @param owningGeneration - Connection generation owning the request.
   * @returns Registered request handle.
   */
  function registerRequest(
    correlationId: string = 'first',
    lifetime: RequestLifetime = new RequestLifetime(100),
    owningGeneration: symbol = generation,
  ): PendingRequest {
    return manager.register(
      REGISTERED_REQUEST_DESCRIPTOR,
      correlationId,
      owningGeneration,
      lifetime,
    );
  }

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

  it('should ignore responses until the send attempt has started', async (): Promise<void> => {
    const request: PendingRequest = registerRequest();

    const process: () => boolean = vi.fn<() => boolean>().mockReturnValue(true);

    expect(manager.checkResponseEligible(request)).toBe(false);

    expect(manager.tryProcessResponse(request, process)).toBe(false);

    expect(manager.resolve(request, 'premature response')).toBe(false);

    expect(manager.rejectResponse(request, 'SCHEMA_VALIDATION_FAILED', VALIDATION_MESSAGE)).toBe(
      false,
    );

    expect(process).not.toHaveBeenCalled();

    expect(manager.size).toBe(1);

    expect(store.getSnapshot().pendingRequests).toBe(1);

    expect(manager.markSendAttempt(request)).toBe(true);

    expect(manager.checkResponseEligible(request)).toBe(true);

    expect(
      manager.tryProcessResponse(request, (): boolean => manager.resolve(request, 'response')),
    ).toBe(true);

    await expect(request.promise).resolves.toBe('response');

    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject eligible responses with conservative delivery classification', async (): Promise<void> => {
    const lifetime: RequestLifetime = new RequestLifetime(100);

    const request: PendingRequest = registerRequest('first', lifetime);

    expect(manager.markSendAttempt(request)).toBe(true);

    const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
      code: 'SCHEMA_VALIDATION_FAILED',
      deliveryState: 'possibly-sent',
      correlationId: 'first',
      message: VALIDATION_MESSAGE,
    });

    expect(
      manager.tryProcessResponse(request, (): boolean =>
        manager.rejectResponse(request, 'SCHEMA_VALIDATION_FAILED', VALIDATION_MESSAGE),
      ),
    ).toBe(true);

    await rejection;

    await expect(request.promise).rejects.toBeInstanceOf(WebSocketRequestError);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(lifetime.canStart).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    expect(manager.rejectResponse(request, 'SCHEMA_VALIDATION_FAILED', VALIDATION_MESSAGE)).toBe(
      false,
    );

    expect(manager.checkResponseEligible(request)).toBe(false);
  });

  it('should ignore obsolete and forged response handles', async (): Promise<void> => {
    const obsolete: PendingRequest = registerRequest();

    expect(manager.markSendAttempt(obsolete)).toBe(true);

    expect(manager.resolve(obsolete, 'original')).toBe(true);

    await obsolete.promise;

    const replacement: PendingRequest = registerRequest();

    expect(manager.markSendAttempt(replacement)).toBe(true);

    const handles: readonly PendingRequest[] = [
      obsolete,
      {
        ...replacement,
      },
      {
        ...replacement,
        generation: Symbol(),
      },
    ];

    const process: () => boolean = vi.fn<() => boolean>().mockReturnValue(true);

    for (const handle of handles) {
      expect(manager.checkResponseEligible(handle)).toBe(false);

      expect(manager.tryProcessResponse(handle, process)).toBe(false);

      expect(manager.rejectResponse(handle, 'SCHEMA_VALIDATION_FAILED', VALIDATION_MESSAGE)).toBe(
        false,
      );
    }

    expect(process).not.toHaveBeenCalled();

    expect(manager.size).toBe(1);

    expect(manager.get('first', generation)).toBe(replacement);

    expect(manager.resolve(replacement, 'replacement')).toBe(true);

    await expect(replacement.promise).resolves.toBe('replacement');

    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should suppress reentrant processing of the same handle without blocking other requests', async (): Promise<void> => {
    const first: PendingRequest = registerRequest();

    const second: PendingRequest = registerRequest('second');

    expect(manager.markSendAttempt(first)).toBe(true);

    expect(manager.markSendAttempt(second)).toBe(true);

    const duplicate: () => boolean = vi.fn<() => boolean>().mockReturnValue(true);

    const accepted: boolean = manager.tryProcessResponse(first, (): boolean => {
      expect(manager.tryProcessResponse(first, duplicate)).toBe(false);

      expect(
        manager.tryProcessResponse(second, (): boolean =>
          manager.resolve(second, 'second response'),
        ),
      ).toBe(true);

      expect(manager.checkResponseEligible(first)).toBe(true);

      return manager.resolve(first, 'first response');
    });

    expect(accepted).toBe(true);

    expect(duplicate).not.toHaveBeenCalled();

    await expect(Promise.all([first.promise, second.promise])).resolves.toEqual([
      'first response',
      'second response',
    ]);

    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should release response processing ownership after unsuccessful or exceptional processing', async (): Promise<void> => {
    const request: PendingRequest = registerRequest();

    expect(manager.markSendAttempt(request)).toBe(true);

    expect(manager.tryProcessResponse(request, (): boolean => false)).toBe(false);

    expect(manager.size).toBe(1);

    expect((): boolean =>
      manager.tryProcessResponse(request, (): never => {
        throw new Error('Unexpected response processing failure.');
      }),
    ).toThrow('Unexpected response processing failure.');

    expect(manager.size).toBe(1);

    expect(
      manager.tryProcessResponse(request, (): boolean =>
        manager.resolve(request, 'valid response'),
      ),
    ).toBe(true);

    await expect(request.promise).resolves.toBe('valid response');

    expect(manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should detect expired requests before invoking response processing', async (): Promise<void> => {
    let now: number = 0;

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, (): number => now);

    const request: PendingRequest = registerRequest('first', lifetime);

    expect(manager.markSendAttempt(request)).toBe(true);

    const process: () => boolean = vi.fn<() => boolean>().mockReturnValue(true);

    const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
      deliveryState: 'possibly-sent',
      correlationId: 'first',
    });

    now = 100;

    expect(vi.getTimerCount()).toBe(1);

    expect(manager.tryProcessResponse(request, process)).toBe(false);

    expect(process).not.toHaveBeenCalled();

    await rejection;

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should prioritize deadline expiration over response rejection', async (): Promise<void> => {
    let now: number = 0;

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, (): number => now);

    const request: PendingRequest = registerRequest('first', lifetime);

    expect(manager.markSendAttempt(request)).toBe(true);

    const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
      deliveryState: 'possibly-sent',
      correlationId: 'first',
    });

    const accepted: boolean = manager.tryProcessResponse(request, (): boolean => {
      now = 100;

      return manager.rejectResponse(request, 'SCHEMA_VALIDATION_FAILED', VALIDATION_MESSAGE);
    });

    expect(accepted).toBe(false);

    await rejection;

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve cancellation during response processing', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const request: PendingRequest = registerRequest(
      'first',
      new RequestLifetime(100, controller.signal),
    );

    expect(manager.markSendAttempt(request)).toBe(true);

    const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_CANCELLED',
      deliveryState: 'possibly-sent',
      correlationId: 'first',
    });

    const accepted: boolean = manager.tryProcessResponse(request, (): boolean => {
      controller.abort();

      expect(manager.checkResponseEligible(request)).toBe(false);

      expect(manager.resolve(request, 'obsolete response')).toBe(false);

      return manager.rejectResponse(request, 'SCHEMA_VALIDATION_FAILED', VALIDATION_MESSAGE);
    });

    expect(accepted).toBe(false);

    await rejection;

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should isolate response processing ownership between replacement handles', async (): Promise<void> => {
    const original: PendingRequest = registerRequest();

    expect(manager.markSendAttempt(original)).toBe(true);

    const replacements: Promise<unknown>[] = [];

    const accepted: boolean = manager.tryProcessResponse(original, (): boolean => {
      expect(manager.resolve(original, 'original')).toBe(true);

      const replacement: PendingRequest = registerRequest();

      replacements.push(replacement.promise);

      expect(manager.markSendAttempt(replacement)).toBe(true);

      return manager.tryProcessResponse(replacement, (): boolean =>
        manager.resolve(replacement, 'replacement'),
      );
    });

    expect(accepted).toBe(true);

    expect(replacements).toHaveLength(1);

    await expect(Promise.all([original.promise, ...replacements])).resolves.toEqual([
      'original',
      'replacement',
    ]);

    expect(manager.size).toBe(0);
    expect(store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

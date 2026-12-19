import { describe, expect, it, vi } from 'vitest';
import { WebSocketRequestError } from '../../../src/index.js';
import type { RequestOptions } from '../../../src/index.js';
import normalizeRequestOptions from '../../../src/requests/normalize-request-options.js';
import type { NormalizedRequestOptions } from '../../../src/requests/request-options.js';

/**
 * Verifies that invalid options produce a sanitized request error.
 *
 * @param options - Unvalidated request options.
 * @returns The captured request error.
 * @throws If normalization does not produce a WebSocketRequestError.
 */
function expectOptionsFailure(options: unknown): WebSocketRequestError {
  let failure: unknown;

  try {
    normalizeRequestOptions(options, 10000);
  } catch (error: unknown) {
    failure = error;
  }

  if (!(failure instanceof WebSocketRequestError)) {
    throw new Error('Expected WebSocketRequestError.');
  }

  expect(failure).toMatchObject({
    code: 'INVALID_REQUEST_OPTIONS',
    deliveryState: 'not-sent',
    correlationId: undefined,
  });

  return failure;
}

describe('Request options', (): void => {
  it('should apply the configured timeout when options are omitted', (): void => {
    const options: NormalizedRequestOptions = normalizeRequestOptions(undefined, 2500);

    expect(options.timeoutMs).toBe(2500);
    expect(options.signal).toBeUndefined();
    expect(Object.isFrozen(options)).toBe(true);
  });

  it('should apply the configured timeout to empty options', (): void => {
    const input: RequestOptions = {};

    const options: NormalizedRequestOptions = normalizeRequestOptions(input, 1500);

    expect(options.timeoutMs).toBe(1500);
    expect(options.signal).toBeUndefined();
  });

  it('should accept valid independent timeout overrides', (): void => {
    const values: number[] = [1, 1500, 10000, 2147483647];

    for (const timeoutMs of values) {
      const options: NormalizedRequestOptions = normalizeRequestOptions({ timeoutMs }, 5000);

      expect(options.timeoutMs).toBe(timeoutMs);
    }
  });

  it('should reject invalid request timeout overrides', (): void => {
    const values: readonly unknown[] = [
      null,
      true,
      '10000',
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      2147483648,
    ];

    for (const timeoutMs of values) {
      expectOptionsFailure({ timeoutMs });
    }
  });

  it('should reject invalid request option objects', (): void => {
    const values: readonly unknown[] = [null, true, 123, 'options', []];

    for (const value of values) {
      expectOptionsFailure(value);
    }
  });

  it('should reject invalid cancellation signals', (): void => {
    const fakeSignal: unknown = Object.create(AbortSignal.prototype);

    const revocableSignal: {
      proxy: AbortSignal;
      revoke: () => void;
    } = Proxy.revocable(new AbortController().signal, {});

    revocableSignal.revoke();

    const values: readonly unknown[] = [
      null,
      true,
      123,
      'signal',
      {},
      { aborted: false },
      fakeSignal,
      revocableSignal.proxy,
    ];

    for (const signal of values) {
      expectOptionsFailure({ signal });
    }
  });

  it('should preserve cancellation through an isolated signal', (): void => {
    const controller: AbortController = new AbortController();

    const options: NormalizedRequestOptions = normalizeRequestOptions(
      { signal: controller.signal },
      10000,
    );

    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options.signal).not.toBe(controller.signal);
    expect(options.signal?.aborted).toBe(false);

    controller.signal.dispatchEvent(new Event('abort'));

    expect(options.signal?.aborted).toBe(false);

    controller.signal.addEventListener('abort', (event: Event): void => {
      event.stopImmediatePropagation();
    });

    controller.abort();

    expect(options.signal?.aborted).toBe(true);
  });

  it('should accept an already aborted signal', (): void => {
    const controller: AbortController = new AbortController();

    controller.abort();

    const options: NormalizedRequestOptions = normalizeRequestOptions(
      { signal: controller.signal },
      10000,
    );

    expect(options.signal?.aborted).toBe(true);
    expect(options.signal).not.toBe(controller.signal);
  });

  it('should capture option values independently of subsequent mutations', (): void => {
    const first: AbortController = new AbortController();
    const second: AbortController = new AbortController();

    const input: {
      timeoutMs: number;
      signal: AbortSignal;
    } = {
      timeoutMs: 2000,
      signal: first.signal,
    };

    const options: NormalizedRequestOptions = normalizeRequestOptions(input, 10000);

    input.timeoutMs = 3000;
    input.signal = second.signal;

    expect(options.timeoutMs).toBe(2000);

    second.abort();

    expect(options.signal?.aborted).toBe(false);

    first.abort();

    expect(options.signal?.aborted).toBe(true);
    expect(Object.isFrozen(options)).toBe(true);
  });

  it('should read each supported option only once', (): void => {
    const controller: AbortController = new AbortController();

    let timeoutReads: number = 0;
    let signalReads: number = 0;

    const input: RequestOptions = {
      /**
       * Returns the controlled timeout and records each read.
       *
       * @returns Request timeout in milliseconds.
       */
      get timeoutMs(): number {
        timeoutReads += 1;

        return 2000;
      },

      /**
       * Returns the controlled signal and records each read.
       *
       * @returns Caller-owned cancellation signal.
       */
      get signal(): AbortSignal {
        signalReads += 1;

        return controller.signal;
      },
    };

    const options: NormalizedRequestOptions = normalizeRequestOptions(input, 10000);

    expect(timeoutReads).toBe(1);
    expect(signalReads).toBe(1);
    expect(options.timeoutMs).toBe(2000);
    expect(options.signal?.aborted).toBe(false);
  });

  it('should sanitize exceptions from option accessors', (): void => {
    const input: RequestOptions = {
      /**
       * Simulates an accessor failure containing private information.
       *
       * @returns Never returns successfully.
       * @throws Always throws a consumer-owned error.
       */
      get timeoutMs(): number {
        throw new Error('Private consumer information.');
      },
    };

    const failure: WebSocketRequestError = expectOptionsFailure(input);

    expect(failure.message).not.toContain('Private consumer information.');
    expect(failure.message).toBe('WebSocket request options must be a readable object.');
  });

  it('should not schedule timers during normalization', (): void => {
    vi.useFakeTimers();

    try {
      const controller: AbortController = new AbortController();

      normalizeRequestOptions(
        {
          timeoutMs: 1000,
          signal: controller.signal,
        },
        10000,
      );

      expect(vi.getTimerCount()).toBe(0);

      controller.abort();

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

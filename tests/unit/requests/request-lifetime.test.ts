import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestLifetime } from '../../../src/requests/request-lifetime.js';
import type {
  RequestInterruptionCode,
  RequestInterruptionListener,
} from '../../../src/requests/request-lifetime.js';

/**
 * Creates an interruption listener that records its invocations.
 *
 * @param interruptions - Collection receiving interruption codes.
 * @returns Listener that records each interruption.
 */
function recordInterruptions(
  interruptions: RequestInterruptionCode[],
): RequestInterruptionListener {
  return (code: RequestInterruptionCode): void => {
    interruptions.push(code);
  };
}

describe('RequestLifetime', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach((): void => {
    vi.useRealTimers();
  });

  it('should capture a deadline without scheduling a timer', (): void => {
    const lifetime: RequestLifetime = new RequestLifetime(100);

    expect(lifetime.getInterruption()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);

    lifetime.finish();
  });

  it('should notify exactly once at the monotonic deadline', (): void => {
    const interruptions: RequestInterruptionCode[] = [];
    const lifetime: RequestLifetime = new RequestLifetime(100);

    lifetime.start(recordInterruptions(interruptions));

    vi.advanceTimersByTime(99);

    expect(interruptions).toEqual([]);
    expect(lifetime.getInterruption()).toBeUndefined();

    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(500);

    expect(interruptions).toEqual(['REQUEST_TIMEOUT']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should detect expiry before a delayed timer callback executes', (): void => {
    let now: number = 0;
    const interruptions: RequestInterruptionCode[] = [];

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, (): number => now);

    lifetime.start(recordInterruptions(interruptions));

    now = 100;

    expect(lifetime.getInterruption()).toBe('REQUEST_TIMEOUT');
    expect(interruptions).toEqual([]);

    lifetime.finish();
    vi.advanceTimersByTime(100);

    expect(interruptions).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reschedule a timer that executes before the monotonic deadline', (): void => {
    let now: number = 0;
    const interruptions: RequestInterruptionCode[] = [];

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, (): number => now);

    lifetime.start(recordInterruptions(interruptions));

    now = 50;
    vi.advanceTimersByTime(100);

    expect(interruptions).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);

    now = 100;
    vi.advanceTimersByTime(50);

    expect(interruptions).toEqual(['REQUEST_TIMEOUT']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should notify synchronously when the deadline has already expired', (): void => {
    const interruptions: RequestInterruptionCode[] = [];
    const lifetime: RequestLifetime = new RequestLifetime(100);

    vi.advanceTimersByTime(100);

    lifetime.start(recordInterruptions(interruptions));

    expect(interruptions).toEqual(['REQUEST_TIMEOUT']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should detect an already aborted signal without scheduling a timer', (): void => {
    const controller: AbortController = new AbortController();
    controller.abort('Private cancellation reason');

    const interruptions: RequestInterruptionCode[] = [];
    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal);

    expect(lifetime.getInterruption()).toBe('REQUEST_CANCELLED');

    lifetime.start(recordInterruptions(interruptions));

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should isolate cancellation from listeners on the caller signal', (): void => {
    const controller: AbortController = new AbortController();

    controller.signal.addEventListener('abort', (event: Event): void => {
      event.stopImmediatePropagation();
    });

    const interruptions: RequestInterruptionCode[] = [];
    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal);

    lifetime.start(recordInterruptions(interruptions));

    controller.abort();

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(100);

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
  });

  it('should ignore synthetic abort events on the caller signal', (): void => {
    const controller: AbortController = new AbortController();
    const interruptions: RequestInterruptionCode[] = [];

    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal);

    lifetime.start(recordInterruptions(interruptions));

    controller.signal.dispatchEvent(new Event('abort'));

    expect(interruptions).toEqual([]);
    expect(lifetime.getInterruption()).toBeUndefined();

    controller.abort();

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should release resources before invoking the interruption listener', (): void => {
    const controller: AbortController = new AbortController();
    const interruptions: RequestInterruptionCode[] = [];

    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal);

    lifetime.start((code: RequestInterruptionCode): void => {
      expect(vi.getTimerCount()).toBe(0);
      expect(lifetime.getInterruption()).toBeUndefined();

      interruptions.push(code);
      lifetime.finish();
    });

    controller.abort();

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should stop observing cancellation and deadlines after finishing', (): void => {
    const controller: AbortController = new AbortController();
    const interruptions: RequestInterruptionCode[] = [];

    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal);

    lifetime.start(recordInterruptions(interruptions));
    lifetime.finish();
    lifetime.finish();

    controller.abort();
    vi.advanceTimersByTime(100);

    expect(interruptions).toEqual([]);
    expect(lifetime.getInterruption()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject attempts to start observation more than once', (): void => {
    const interruptions: RequestInterruptionCode[] = [];
    const listener: RequestInterruptionListener = recordInterruptions(interruptions);

    const lifetime: RequestLifetime = new RequestLifetime(100);

    lifetime.start(listener);

    expect((): void => {
      lifetime.start(listener);
    }).toThrow('Request lifetime cannot be started again.');

    expect(vi.getTimerCount()).toBe(1);

    lifetime.finish();

    expect((): void => {
      lifetime.start(listener);
    }).toThrow('Request lifetime cannot be started again.');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should not schedule a timer after reentrant cancellation during a clock reading', (): void => {
    const controller: AbortController = new AbortController();
    const interruptions: RequestInterruptionCode[] = [];

    let reads: number = 0;

    /**
     * Simulates cancellation during the first observation clock reading.
     *
     * @returns A controlled monotonic timestamp.
     */
    const clock: () => number = (): number => {
      reads += 1;

      if (reads === 2) {
        controller.abort();
      }

      return 0;
    };

    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal, clock);

    lifetime.start(recordInterruptions(interruptions));

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
    expect(lifetime.canStart).toBe(false);
    expect(lifetime.getInterruption()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(500);

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should prioritize cancellation detected during deadline evaluation', (): void => {
    const controller: AbortController = new AbortController();

    let reads: number = 0;

    /**
     * Simulates cancellation while evaluating an expired deadline.
     *
     * @returns A controlled monotonic timestamp.
     */
    const clock: () => number = (): number => {
      reads += 1;

      if (reads === 1) {
        return 0;
      }

      controller.abort();

      return 100;
    };

    const lifetime: RequestLifetime = new RequestLifetime(100, controller.signal, clock);

    expect(lifetime.getInterruption()).toBe('REQUEST_CANCELLED');

    const interruptions: RequestInterruptionCode[] = [];

    lifetime.start(recordInterruptions(interruptions));

    expect(interruptions).toEqual(['REQUEST_CANCELLED']);
    expect(lifetime.canStart).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

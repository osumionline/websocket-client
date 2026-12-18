import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConnectionAttempt,
  createConnectionAbortError,
} from '../../../src/connection/connection-attempt.js';

describe('ConnectionAttempt', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.useRealTimers();
  });

  it('should abort when the connection timeout expires', (): void => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    expect(attempt.signal.aborted).toBe(false);

    vi.advanceTimersByTime(999);

    expect(attempt.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);

    expect(attempt.signal.aborted).toBe(true);

    expect(createConnectionAbortError(attempt.signal)).toMatchObject({
      code: 'CONNECTION_TIMEOUT',
      message: 'WebSocket connection attempt timed out.',
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should support explicit and idempotent cancellation', (): void => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    attempt.cancel();
    attempt.cancel();
    attempt.finish();

    expect(attempt.signal.aborted).toBe(true);

    expect(createConnectionAbortError(attempt.signal)).toMatchObject({
      code: 'CONNECTION_CANCELLED',
      message: 'WebSocket connection attempt was cancelled.',
    });

    vi.advanceTimersByTime(1000);

    expect(createConnectionAbortError(attempt.signal)).toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should release its timeout without aborting a finished attempt', (): void => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    attempt.finish();
    attempt.finish();
    attempt.cancel();

    vi.advanceTimersByTime(1000);

    expect(attempt.signal.aborted).toBe(false);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should maintain independent deadlines and abort signals', (): void => {
    const first: ConnectionAttempt = new ConnectionAttempt(1000);

    const second: ConnectionAttempt = new ConnectionAttempt(2000);

    expect(first.signal).not.toBe(second.signal);

    vi.advanceTimersByTime(1000);

    expect(first.signal.aborted).toBe(true);

    expect(second.signal.aborted).toBe(false);

    vi.advanceTimersByTime(999);

    expect(second.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);

    expect(second.signal.aborted).toBe(true);

    expect(vi.getTimerCount()).toBe(0);
  });
});

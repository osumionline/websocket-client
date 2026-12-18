import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectionAttempt,
  createConnectionAbortError,
} from '../../../src/connection/connection-attempt.js';
import resolveConnectionUrl from '../../../src/connection/resolve-connection-url.js';
import type { WebSocketUrlProvider } from '../../../src/index.js';
import type { MockInstance } from 'vitest';

describe('resolveConnectionUrl', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers();
  });

  afterEach((): void => {
    vi.restoreAllMocks();

    vi.useRealTimers();
  });

  it('should preserve a valid static URL', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const url: string = 'wss://example.test/ws?token=example';

    await expect(resolveConnectionUrl(url, controller.signal)).resolves.toBe(url);
  });

  it('should evaluate a synchronous provider with the attempt signal', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    let calls: number = 0;

    const provider: WebSocketUrlProvider = (signal: AbortSignal): string => {
      calls += 1;

      expect(signal).toBe(controller.signal);

      return 'wss://example.test/ws';
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, controller.signal);

    expect(calls).toBe(0);

    await expect(pending).resolves.toBe('wss://example.test/ws');

    expect(calls).toBe(1);
  });

  it('should preserve the original deadline after asynchronous URL resolution', async (): Promise<void> => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    const provider: WebSocketUrlProvider = (signal: AbortSignal): Promise<string> => {
      expect(signal).toBe(attempt.signal);

      return new Promise<string>((resolve: (value: string) => void): void => {
        setTimeout((): void => {
          resolve('wss://example.test/ws');
        }, 300);
      });
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

    await Promise.resolve();

    await vi.advanceTimersByTimeAsync(300);

    await expect(pending).resolves.toBe('wss://example.test/ws');

    expect(attempt.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(699);

    expect(attempt.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    expect(attempt.signal.aborted).toBe(true);

    expect(createConnectionAbortError(attempt.signal)).toMatchObject({
      code: 'CONNECTION_TIMEOUT',
    });
  });

  it('should sanitize synchronous provider failures', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const provider: WebSocketUrlProvider = (): string => {
      throw new Error('Sensitive provider failure: private-token');
    };

    await expect(resolveConnectionUrl(provider, controller.signal)).rejects.toMatchObject({
      name: 'WebSocketClientError',
      code: 'URL_RESOLUTION_FAILED',
      message: 'WebSocket URL resolution failed.',
    });
  });

  it('should sanitize asynchronous provider failures', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const provider: WebSocketUrlProvider = (): Promise<string> => {
      return Promise.reject(new Error('Sensitive authentication failure.'));
    };

    await expect(resolveConnectionUrl(provider, controller.signal)).rejects.toMatchObject({
      code: 'URL_RESOLUTION_FAILED',
      message: 'WebSocket URL resolution failed.',
    });
  });

  it('should reject an invalid URL returned by a provider', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const provider: WebSocketUrlProvider = (): string => {
      return 'https://example.test/ws?token=private-token';
    };

    await expect(resolveConnectionUrl(provider, controller.signal)).rejects.toMatchObject({
      code: 'URL_RESOLUTION_FAILED',
      message: 'WebSocket URL resolution failed.',
    });
  });

  it('should reject an already aborted attempt without evaluating its provider', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    let calls: number = 0;

    const provider: WebSocketUrlProvider = (): string => {
      calls += 1;

      return 'wss://example.test/ws';
    };

    controller.abort(new Error('Sensitive cancellation reason.'));

    await expect(resolveConnectionUrl(provider, controller.signal)).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
      message: 'WebSocket connection attempt was cancelled.',
    });

    expect(calls).toBe(0);
  });

  it('should not evaluate a provider cancelled before its execution', async (): Promise<void> => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    let calls: number = 0;

    const provider: WebSocketUrlProvider = (): string => {
      calls += 1;

      return 'wss://example.test/ws';
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    attempt.cancel();

    await rejection;

    expect(calls).toBe(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore late provider results after cancellation', async (): Promise<void> => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    let providerCompleted: boolean = false;

    const provider: WebSocketUrlProvider = (): Promise<string> => {
      return new Promise<string>((resolve: (value: string) => void): void => {
        setTimeout((): void => {
          providerCompleted = true;

          resolve('wss://example.test/ws');
        }, 500);
      });
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await Promise.resolve();

    attempt.cancel();

    await rejection;

    expect(providerCompleted).toBe(false);

    await vi.advanceTimersByTimeAsync(500);

    expect(providerCompleted).toBe(true);

    await expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should time out a provider that never settles', async (): Promise<void> => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    const provider: WebSocketUrlProvider = (): Promise<string> => {
      return new Promise<string>((): void => {
        // Intentionally never settled.
      });
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(1000);

    await rejection;

    expect(attempt.signal.aborted).toBe(true);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should consume late provider rejections after cancellation', async (): Promise<void> => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    let providerCompleted: boolean = false;

    const provider: WebSocketUrlProvider = async (): Promise<string> => {
      await new Promise<void>((resolve: () => void): void => {
        setTimeout(resolve, 500);
      });

      providerCompleted = true;

      throw new Error('Late provider failure.');
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    await Promise.resolve();

    attempt.cancel();

    await rejection;

    await vi.advanceTimersByTimeAsync(500);

    expect(providerCompleted).toBe(true);

    await expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should remove the abort listener after successful URL resolution', async (): Promise<void> => {
    const controller: AbortController = new AbortController();

    const addListener: MockInstance<AbortSignal['addEventListener']> = vi.spyOn(
      controller.signal,
      'addEventListener',
    );

    const removeListener: MockInstance<AbortSignal['removeEventListener']> = vi.spyOn(
      controller.signal,
      'removeEventListener',
    );

    await expect(resolveConnectionUrl('wss://example.test/ws', controller.signal)).resolves.toBe(
      'wss://example.test/ws',
    );

    expect(addListener).toHaveBeenCalledTimes(1);

    expect(removeListener).toHaveBeenCalledTimes(1);

    expect(removeListener).toHaveBeenCalledWith('abort', addListener.mock.calls[0]?.[1]);

    controller.abort();

    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it.each(['resolve', 'reject'] as const)(
    'should detach provider callbacks after cancellation (%s)',
    async (outcome: 'resolve' | 'reject'): Promise<void> => {
      const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

      const removeListener: MockInstance<AbortSignal['removeEventListener']> = vi.spyOn(
        attempt.signal,
        'removeEventListener',
      );

      let providerCompleted: boolean = false;

      const provider: WebSocketUrlProvider = (): Promise<string> => {
        return new Promise<string>(
          (resolve: (value: string) => void, reject: (reason: Error) => void): void => {
            setTimeout((): void => {
              providerCompleted = true;

              if (outcome === 'resolve') {
                resolve('wss://example.test/obsolete');
              } else {
                reject(new Error('Obsolete provider failure.'));
              }
            }, 500);
          },
        );
      };

      const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

      const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
        code: 'CONNECTION_CANCELLED',
      });

      await Promise.resolve();

      attempt.cancel();

      await rejection;

      expect(providerCompleted).toBe(false);

      expect(removeListener).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(500);

      expect(providerCompleted).toBe(true);

      expect(removeListener).toHaveBeenCalledTimes(1);

      await expect(pending).rejects.toMatchObject({
        code: 'CONNECTION_CANCELLED',
      });

      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('should detach the abort listener when a provider never settles', async (): Promise<void> => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    const removeListener: MockInstance<AbortSignal['removeEventListener']> = vi.spyOn(
      attempt.signal,
      'removeEventListener',
    );

    const provider: WebSocketUrlProvider = (): Promise<string> => {
      return new Promise<string>((): void => {
        // Intentionally never settled.
      });
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

    const rejection: Promise<unknown> = expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(1000);

    await rejection;

    expect(attempt.signal.aborted).toBe(true);

    expect(removeListener).toHaveBeenCalledTimes(1);

    attempt.cancel();

    expect(removeListener).toHaveBeenCalledTimes(1);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should detach provider callbacks when cancellation occurs during provider execution', async (): Promise<void> => {
    const attempt: ConnectionAttempt = new ConnectionAttempt(1000);

    const removeListener: MockInstance<AbortSignal['removeEventListener']> = vi.spyOn(
      attempt.signal,
      'removeEventListener',
    );

    const provider: WebSocketUrlProvider = (): Promise<string> => {
      attempt.cancel();

      return Promise.reject(new Error('Provider failed after cancellation.'));
    };

    const pending: Promise<string> = resolveConnectionUrl(provider, attempt.signal);

    await expect(pending).rejects.toMatchObject({
      code: 'CONNECTION_CANCELLED',
      message: 'WebSocket connection attempt was cancelled.',
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(removeListener).toHaveBeenCalledTimes(1);

    expect(attempt.signal.aborted).toBe(true);

    expect(vi.getTimerCount()).toBe(0);
  });
});

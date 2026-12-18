import { WebSocketClientError } from '../errors/websocket-client-error.js';

type ConnectionAbortCode = 'CONNECTION_TIMEOUT' | 'CONNECTION_CANCELLED';

export function createConnectionAbortError(signal: AbortSignal): WebSocketClientError {
  const reason: unknown = signal.reason;

  if (reason === 'CONNECTION_TIMEOUT') {
    return new WebSocketClientError(
      'CONNECTION_TIMEOUT',
      'WebSocket connection attempt timed out.',
    );
  }

  return new WebSocketClientError(
    'CONNECTION_CANCELLED',
    'WebSocket connection attempt was cancelled.',
  );
}

export class ConnectionAttempt {
  private readonly abortController: AbortController = new AbortController();

  private readonly providerAbortController: AbortController = new AbortController();

  private timeoutId: ReturnType<typeof setTimeout> | undefined;

  constructor(timeoutMs: number) {
    this.timeoutId = setTimeout((): void => {
      this.abort('CONNECTION_TIMEOUT');
    }, timeoutMs);
  }

  get signal(): AbortSignal {
    return this.abortController.signal;
  }

  get providerSignal(): AbortSignal {
    return this.providerAbortController.signal;
  }

  /**
   * Release the attempt deadline without cancelling its signal.
   *
   * This operation is idempotent.
   */
  finish(): void {
    if (this.timeoutId === undefined) {
      return;
    }

    clearTimeout(this.timeoutId);

    this.timeoutId = undefined;
  }

  /**
   * Cancel an active connection attempt.
   *
   * An already finished or cancelled attempt is not affected.
   */
  cancel(): void {
    this.abort('CONNECTION_CANCELLED');
  }

  private abort(code: ConnectionAbortCode): void {
    if (this.timeoutId === undefined) {
      return;
    }

    this.finish();

    this.abortController.abort(code);
    this.providerAbortController.abort(code);
  }
}

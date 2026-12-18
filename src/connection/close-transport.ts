import { WebSocketClientError } from '../errors/websocket-client-error.js';
import safelyUnsubscribe from '../transport/safely-unsubscribe.js';
import type {
  TransportEvent,
  TransportReadyState,
  WebSocketTransport,
} from '../transport/websocket-transport.js';

export default function closeTransport(
  transport: WebSocketTransport,
  timeoutMs: number,
): Promise<number | null> {
  return new Promise<number | null>(
    (resolve: (code: number | null) => void, reject: (reason: Error) => void): void => {
      let settled: boolean = false;
      let unsubscribe: (() => void) | undefined;
      let closeRequested: boolean = false;
      const isSettled = (): boolean => settled;

      const finish = (code: number | null, error: WebSocketClientError | null = null): void => {
        if (isSettled()) {
          return;
        }

        settled = true;

        clearTimeout(timeoutId);

        const removeListener: (() => void) | undefined = unsubscribe;

        unsubscribe = undefined;

        safelyUnsubscribe(removeListener);

        if (error === null) {
          resolve(code);
        } else {
          reject(error);
        }
      };

      const timeoutId: ReturnType<typeof setTimeout> = setTimeout((): void => {
        finish(
          null,
          new WebSocketClientError('CLOSING_TIMEOUT', 'WebSocket transport closing timed out.'),
        );
      }, timeoutMs);

      try {
        const removeListener: () => void = transport.subscribe((event: TransportEvent): void => {
          if (event.type === 'close') {
            finish(event.code);
          }
        });

        if (isSettled()) {
          safelyUnsubscribe(removeListener);

          return;
        }

        unsubscribe = removeListener;

        const readyState: TransportReadyState = transport.readyState;

        if (isSettled()) {
          return;
        }

        if (readyState === 'closed') {
          finish(null);
        } else if (readyState !== 'closing') {
          closeRequested = true;

          transport.close(1000);
        }
      } catch {
        if (isSettled()) {
          return;
        }

        finish(
          null,
          new WebSocketClientError('TRANSPORT_CLOSE_FAILED', 'WebSocket transport closure failed.'),
        );

        if (!closeRequested) {
          try {
            transport.close(1000);
          } catch {
            // The original closing failure is already reported.
          }
        }
      }
    },
  );
}

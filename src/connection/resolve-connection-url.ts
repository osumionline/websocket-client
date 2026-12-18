import { WebSocketClientError } from '../errors/websocket-client-error.js';

import { createConnectionAbortError } from './connection-attempt.js';

import validateWebSocketUrl from './validate-websocket-url.js';

import type { WebSocketUrlProvider } from './websocket-client-config.js';

function createResolutionError(): WebSocketClientError {
  return new WebSocketClientError('URL_RESOLUTION_FAILED', 'WebSocket URL resolution failed.');
}

export default function resolveConnectionUrl(
  source: string | WebSocketUrlProvider,
  signal: AbortSignal,
): Promise<string> {
  if (signal.aborted) {
    return Promise.reject(createConnectionAbortError(signal));
  }

  return new Promise<string>(
    (resolve: (value: string) => void, reject: (reason: Error) => void): void => {
      const handleAbort = (): void => {
        signal.removeEventListener('abort', handleAbort);

        reject(createConnectionAbortError(signal));
      };

      signal.addEventListener('abort', handleAbort, {
        once: true,
      });

      void Promise.resolve()
        .then((): string | Promise<string> => {
          if (signal.aborted) {
            throw createConnectionAbortError(signal);
          }

          return typeof source === 'string' ? source : source(signal);
        })
        .then(
          (value: string): void => {
            signal.removeEventListener('abort', handleAbort);

            if (signal.aborted) {
              return;
            }

            try {
              resolve(validateWebSocketUrl(value));
            } catch {
              reject(createResolutionError());
            }
          },
          (): void => {
            signal.removeEventListener('abort', handleAbort);

            if (!signal.aborted) {
              reject(createResolutionError());
            }
          },
        );
    },
  );
}

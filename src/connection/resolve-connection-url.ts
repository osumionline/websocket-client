import { WebSocketClientError } from '../errors/websocket-client-error.js';
import { createConnectionAbortError } from './connection-attempt.js';
import validateWebSocketUrl from './validate-websocket-url.js';
import type { WebSocketUrlProvider } from './websocket-client-config.js';

interface UrlResolutionObserver {
  onResolved: ((value: string) => void) | undefined;

  onRejected: (() => void) | undefined;
}

function createResolutionError(): WebSocketClientError {
  return new WebSocketClientError('URL_RESOLUTION_FAILED', 'WebSocket URL resolution failed.');
}

function observeProviderResult(result: Promise<string>, observer: UrlResolutionObserver): void {
  void result.then(
    (value: string): void => {
      observer.onResolved?.(value);
    },
    (): void => {
      observer.onRejected?.();
    },
  );
}

export default function resolveConnectionUrl(
  source: string | WebSocketUrlProvider,
  signal: AbortSignal,
  providerSignal: AbortSignal = signal,
): Promise<string> {
  if (signal.aborted) {
    return Promise.reject(createConnectionAbortError(signal));
  }

  return new Promise<string>(
    (resolve: (value: string) => void, reject: (reason: Error) => void): void => {
      const observer: UrlResolutionObserver = {
        onResolved: undefined,
        onRejected: undefined,
      };

      const detach = (): void => {
        observer.onResolved = undefined;
        observer.onRejected = undefined;

        signal.removeEventListener('abort', handleAbort);
      };

      const handleAbort = (): void => {
        detach();

        reject(createConnectionAbortError(signal));
      };

      observer.onResolved = (value: string): void => {
        detach();

        if (signal.aborted) {
          reject(createConnectionAbortError(signal));

          return;
        }

        try {
          resolve(validateWebSocketUrl(value));
        } catch {
          reject(createResolutionError());
        }
      };

      observer.onRejected = (): void => {
        detach();

        reject(signal.aborted ? createConnectionAbortError(signal) : createResolutionError());
      };

      signal.addEventListener('abort', handleAbort, {
        once: true,
      });

      const result: Promise<string> = Promise.resolve().then((): string | Promise<string> => {
        if (signal.aborted) {
          throw createConnectionAbortError(signal);
        }

        return typeof source === 'string' ? source : source(providerSignal);
      });

      observeProviderResult(result, observer);
    },
  );
}

import isValidTimeout from '../core/is-valid-timeout.js';
import { WebSocketRequestError } from '../errors/websocket-request-error.js';
import type { NormalizedRequestOptions } from './request-options.js';

interface RawRequestOptions {
  readonly timeoutMs: unknown;

  readonly signal: unknown;
}

/**
 * Checks whether options have a non-array object shape.
 *
 * @param value - Unvalidated request options.
 * @returns Whether the value can contain request option fields.
 */
function isOptionsObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads each supported option once without exposing accessor exceptions.
 *
 * @param options - Optional unvalidated request options.
 * @returns Captured timeout and cancellation signal values.
 * @throws WebSocketRequestError if the options cannot be read.
 */
function readOptions(options: unknown): RawRequestOptions {
  if (options === undefined) {
    return {
      timeoutMs: undefined,
      signal: undefined,
    };
  }

  try {
    if (isOptionsObject(options)) {
      return {
        timeoutMs: options.timeoutMs,
        signal: options.signal,
      };
    }
  } catch {
    // Do not expose arbitrary exceptions from consumer-owned accessors.
  }

  throw new WebSocketRequestError(
    'INVALID_REQUEST_OPTIONS',
    'WebSocket request options must be a readable object.',
    'not-sent',
  );
}

/**
 * Checks the native AbortSignal brand without reading caller-owned properties.
 *
 * @param value - Unvalidated cancellation signal.
 * @returns Whether the value is accepted by the native aborted getter.
 */
function isAbortSignal(value: unknown): value is AbortSignal {
  try {
    return typeof Reflect.get(AbortSignal.prototype, 'aborted', value) === 'boolean';
  } catch {
    return false;
  }
}

/**
 * Validates the supplied cancellation signal and isolates it from caller listeners.
 *
 * @param value - Unvalidated cancellation signal.
 * @returns A private derived signal, or undefined when cancellation is not configured.
 * @throws WebSocketRequestError if the value is not accepted by AbortSignal.any().
 */
function normalizeSignal(value: unknown): AbortSignal | undefined {
  if (value === undefined) {
    return undefined;
  }

  try {
    if (isAbortSignal(value)) {
      return AbortSignal.any([value]);
    }
  } catch {
    // The native operation also rejects incompatible proxies and signal-like objects.
  }

  throw new WebSocketRequestError(
    'INVALID_REQUEST_OPTIONS',
    'Request signal must be an AbortSignal.',
    'not-sent',
  );
}

/**
 * Validates individual request options and applies the configured default.
 *
 * @param options - Optional unvalidated request options.
 * @param defaultTimeoutMs - Previously validated client request timeout.
 * @returns Frozen request options without starting lifetime observation.
 * @throws WebSocketRequestError if an option is invalid.
 */
export default function normalizeRequestOptions(
  options: unknown,
  defaultTimeoutMs: number,
): NormalizedRequestOptions {
  const values: RawRequestOptions = readOptions(options);
  const timeoutMs: unknown = values.timeoutMs === undefined ? defaultTimeoutMs : values.timeoutMs;

  if (!isValidTimeout(timeoutMs)) {
    throw new WebSocketRequestError(
      'INVALID_REQUEST_OPTIONS',
      'Request timeout must be a positive integer no greater than 2147483647 milliseconds.',
      'not-sent',
    );
  }

  return Object.freeze({
    timeoutMs,
    signal: normalizeSignal(values.signal),
  });
}

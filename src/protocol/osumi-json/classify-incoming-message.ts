import normalizeCorrelationId from '../../requests/normalize-correlation-id.js';
import type { JsonObject, JsonValue } from '../json-value.js';

/**
 * Native dispatcher error codes supported by Osumi Framework plugin-websocket 2.1.0.
 */
export type NativeDispatcherErrorCode =
  | 'invalid_json'
  | 'bad_request'
  | 'unknown_action'
  | 'unauthorized'
  | 'invalid_response'
  | 'server_error';

/**
 * One structurally valid application response awaiting contract validation.
 */
export interface ApplicationResponse {
  readonly kind: 'response';

  readonly replyKind: 'success' | 'error';

  readonly correlationId: string;

  readonly action: string;

  readonly protocolVersion: number;

  readonly envelope: JsonObject;

  readonly payload: JsonValue;
}

/**
 * Classification of an already verified JSON message.
 */
export type ClassifiedIncomingMessage =
  | ApplicationResponse
  | {
      readonly kind: 'native-error';
      readonly code: NativeDispatcherErrorCode;
      readonly correlationId: string | undefined;
    }
  | {
      readonly kind: 'invalid-response';
      readonly correlationId: string | undefined;
    }
  | {
      readonly kind: 'invalid-native-error';
    }
  | {
      readonly kind: 'invalid-envelope';
    }
  | {
      readonly kind: 'unhandled';
    };

/**
 * Checks the object branch of a decoded JSON value.
 *
 * @param value - Decoded value or absent property.
 * @returns Whether the value is a non-array JSON object.
 */
function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads an explicitly present property of a verified JSON object.
 *
 * @param object - Verified JSON object.
 * @param key - Property name.
 * @returns The own property value or undefined if absent.
 */
function readOwn(object: JsonObject, key: string): JsonValue | undefined {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

/**
 * Extracts a canonical identifier from the supported reply correlation path.
 *
 * @param envelope - Verified JSON object.
 * @returns The canonical identifier or undefined if absent or invalid.
 */
function readCorrelationId(envelope: JsonObject): string | undefined {
  const meta: JsonValue | undefined = readOwn(envelope, 'meta');

  return isJsonObject(meta) ? normalizeCorrelationId(readOwn(meta, 'requestId')) : undefined;
}

/**
 * Classifies the common application response envelope without invoking validators.
 *
 * @param envelope - Verified JSON response object.
 * @returns A response candidate or an invalid-response classification.
 */
function classifyResponse(envelope: JsonObject): ClassifiedIncomingMessage {
  const correlationId: string | undefined = readCorrelationId(envelope);

  const action: JsonValue | undefined = readOwn(envelope, 'action');

  const protocolVersion: JsonValue | undefined = readOwn(envelope, 'protocolVersion');

  const data: JsonValue | undefined = readOwn(envelope, 'data');

  const error: JsonValue | undefined = readOwn(envelope, 'error');

  if (
    correlationId === undefined ||
    typeof action !== 'string' ||
    action.length === 0 ||
    action.trim() !== action ||
    typeof protocolVersion !== 'number' ||
    !Number.isSafeInteger(protocolVersion) ||
    protocolVersion <= 0
  ) {
    return {
      kind: 'invalid-response',
      correlationId,
    };
  }

  if (data !== undefined && error === undefined) {
    return {
      kind: 'response',
      replyKind: 'success',
      correlationId,
      action,
      protocolVersion,
      envelope,
      payload: data,
    };
  }

  if (error !== undefined && data === undefined) {
    return {
      kind: 'response',
      replyKind: 'error',
      correlationId,
      action,
      protocolVersion,
      envelope,
      payload: error,
    };
  }

  return {
    kind: 'invalid-response',
    correlationId,
  };
}

/**
 * Checks whether a value is a supported native dispatcher error code.
 *
 * @param value - Decoded error code.
 * @returns Whether the code belongs to the supported native error contract.
 */
function isNativeErrorCode(value: JsonValue | undefined): value is NativeDispatcherErrorCode {
  return (
    value === 'invalid_json' ||
    value === 'bad_request' ||
    value === 'unknown_action' ||
    value === 'unauthorized' ||
    value === 'invalid_response' ||
    value === 'server_error'
  );
}

/**
 * Classifies the exact native dispatcher error envelope.
 *
 * @param envelope - Verified JSON object with native error status.
 * @returns A recognized native error or an invalid-native-error classification.
 */
function classifyNativeError(envelope: JsonObject): ClassifiedIncomingMessage {
  const code: JsonValue | undefined = readOwn(envelope, 'error');

  const meta: JsonValue | undefined = readOwn(envelope, 'meta');

  if (!isNativeErrorCode(code)) {
    return { kind: 'invalid-native-error' };
  }

  if (meta === undefined) {
    return Object.keys(envelope).length === 2
      ? {
          kind: 'native-error',
          code,
          correlationId: undefined,
        }
      : { kind: 'invalid-native-error' };
  }

  if (
    code === 'invalid_json' ||
    Object.keys(envelope).length !== 3 ||
    !isJsonObject(meta) ||
    Object.keys(meta).length !== 1
  ) {
    return { kind: 'invalid-native-error' };
  }

  const correlationId: string | undefined = normalizeCorrelationId(readOwn(meta, 'requestId'));

  return correlationId === undefined
    ? { kind: 'invalid-native-error' }
    : {
        kind: 'native-error',
        code,
        correlationId,
      };
}

/**
 * Classifies a verified JSON message for the Osumi JSON communication profile.
 *
 * Only call this function with a bounded JSON tree that has already passed
 * strict decoding. It does not parse raw text or accept arbitrary JS objects.
 *
 * @param message - Verified decoded JSON value.
 * @returns Application response, native error or non-settling classification.
 */
export function classifyIncomingMessage(message: JsonValue): ClassifiedIncomingMessage {
  if (!isJsonObject(message)) {
    return { kind: 'invalid-envelope' };
  }

  const type: JsonValue | undefined = readOwn(message, 'type');

  if (type === 'response') {
    return classifyResponse(message);
  }

  if (type === undefined && readOwn(message, 'status') === 'error') {
    return classifyNativeError(message);
  }

  return { kind: 'unhandled' };
}

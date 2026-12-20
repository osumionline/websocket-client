import { WebSocketRequestError } from '../errors/websocket-request-error.js';
import { validateOutgoingMessageSize } from '../transport/outgoing-limits.js';
import { MAX_JSON_DEPTH, MAX_JSON_NODES } from './json-limits.js';
import type { JsonObject, JsonValue } from './json-value.js';

/**
 * Encoded outgoing JSON text and its exact UTF-8 byte length.
 */
export interface EncodedJsonMessage {
  readonly text: string;
  readonly byteLength: number;
}

interface EncodingBudget {
  remainingBytes: number;
  remainingNodes: number;
  readonly fragments: string[];
  readonly correlationId: string | undefined;
}

/**
 * Creates a sanitized request encoding error.
 *
 * @param message - Safe error description.
 * @param correlationId - Allocated request identifier, when available.
 * @returns The encoding error.
 */
function createEncodingError(
  message: string,
  correlationId: string | undefined,
): WebSocketRequestError {
  return new WebSocketRequestError('MESSAGE_ENCODING_FAILED', message, 'not-sent', correlationId);
}

/**
 * Checks the readonly JSON array branch of a prepared value.
 *
 * @param value - Prepared JSON value.
 * @returns Whether the value is an array.
 */
function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

/**
 * Encodes a primitive JSON value without serializing an object or array.
 *
 * @param value - Prepared JSON primitive.
 * @param correlationId - Allocated request identifier, when available.
 * @returns The encoded JSON token.
 * @throws WebSocketRequestError if primitive encoding fails.
 */
function encodePrimitive(
  value: null | boolean | number | string,
  correlationId: string | undefined,
): string {
  let encoded: unknown;

  try {
    encoded = JSON.stringify(value);
  } catch {
    throw createEncodingError('Outgoing JSON primitive could not be encoded.', correlationId);
  }

  if (typeof encoded !== 'string') {
    throw createEncodingError('Outgoing JSON primitive could not be encoded.', correlationId);
  }

  return encoded;
}

/**
 * Appends a complete JSON token or separator within the byte budget.
 *
 * @param budget - Remaining encoding resources.
 * @param fragment - Complete encoded token or separator.
 * @throws WebSocketRequestError if the outgoing byte limit is exceeded.
 */
function appendFragment(budget: EncodingBudget, fragment: string): void {
  const byteLength: number = validateOutgoingMessageSize(
    fragment,
    budget.remainingBytes,
    budget.correlationId,
  );

  budget.remainingBytes -= byteLength;
  budget.fragments.push(fragment);
}

/**
 * Encodes one prepared JSON value without invoking container serialization hooks.
 *
 * @param value - Prepared JSON value.
 * @param budget - Remaining encoding resources.
 * @param depth - Depth of the current value, starting at one.
 * @throws WebSocketRequestError if encoding or a resource check fails.
 */
function encodeValue(value: JsonValue, budget: EncodingBudget, depth: number): void {
  if (depth > MAX_JSON_DEPTH || budget.remainingNodes === 0) {
    throw createEncodingError(
      'Outgoing JSON message exceeds the supported structure limits.',
      budget.correlationId,
    );
  }

  budget.remainingNodes -= 1;

  if (value === null || typeof value !== 'object') {
    appendFragment(budget, encodePrimitive(value, budget.correlationId));

    return;
  }

  let first: boolean = true;

  if (isJsonArray(value)) {
    appendFragment(budget, '[');

    for (const child of value) {
      if (!first) {
        appendFragment(budget, ',');
      }

      first = false;

      encodeValue(child, budget, depth + 1);
    }

    appendFragment(budget, ']');

    return;
  }

  appendFragment(budget, '{');

  const properties: [string, JsonValue][] = Object.entries(value);

  for (const [key, child] of properties) {
    if (!first) {
      appendFragment(budget, ',');
    }

    first = false;

    appendFragment(budget, encodePrimitive(key, budget.correlationId));

    appendFragment(budget, ':');

    encodeValue(child, budget, depth + 1);
  }

  appendFragment(budget, '}');
}

/**
 * Encodes a prepared JSON object using bounded compact text encoding.
 *
 * The input must already contain only trusted, prepared JSON values.
 *
 * @param message - Complete prepared JSON object.
 * @param maxOutgoingMessageBytes - Validated message byte limit.
 * @param correlationId - Allocated request identifier, when available.
 * @returns The immutable encoded message and its exact UTF-8 byte length.
 * @throws WebSocketRequestError if encoding or a resource check fails.
 */
export function encodeJsonMessage(
  message: JsonObject,
  maxOutgoingMessageBytes: number,
  correlationId?: string,
): EncodedJsonMessage {
  const budget: EncodingBudget = {
    remainingBytes: maxOutgoingMessageBytes,
    remainingNodes: MAX_JSON_NODES,
    fragments: [],
    correlationId,
  };

  encodeValue(message, budget, 1);

  return Object.freeze({
    text: budget.fragments.join(''),
    byteLength: maxOutgoingMessageBytes - budget.remainingBytes,
  });
}

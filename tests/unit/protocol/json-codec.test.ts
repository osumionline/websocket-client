import { describe, expect, it, vi } from 'vitest';
import { encodeJsonMessage } from '../../../src/protocol/json-codec.js';
import type { EncodedJsonMessage } from '../../../src/protocol/json-codec.js';
import type { JsonObject } from '../../../src/protocol/json-value.js';
import type { WebSocketClientErrorCode } from '../../../src/errors/websocket-client-error.js';
import { WebSocketRequestError } from '../../../src/errors/websocket-request-error.js';

const CORRELATION_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

/**
 * Verifies an expected outgoing encoding failure.
 *
 * @param message - Prepared JSON message.
 * @param maxBytes - Configured outgoing byte limit.
 * @param code - Expected request error code.
 * @param correlationId - Expected allocated request identifier.
 * @returns The verified request error.
 * @throws Error if the expected request error is not produced.
 */
function expectEncodingFailure(
  message: JsonObject,
  maxBytes: number,
  code: WebSocketClientErrorCode,
  correlationId?: string,
): WebSocketRequestError {
  try {
    encodeJsonMessage(message, maxBytes, correlationId);
  } catch (error: unknown) {
    if (!(error instanceof WebSocketRequestError)) {
      throw new Error('Expected a WebSocketRequestError.');
    }

    expect(error.code).toBe(code);
    expect(error.deliveryState).toBe('not-sent');
    expect(error.correlationId).toBe(correlationId);

    return error;
  }

  throw new Error('JSON encoding unexpectedly succeeded.');
}

describe('encodeJsonMessage', (): void => {
  it('should encode compact JSON and report its exact UTF-8 byte length', (): void => {
    const message: JsonObject = {
      text: 'Example é 😀',
      escaped: '\n\t"\\\u0000',
      surrogate: '\ud800',
      number: 1.25,
      enabled: true,
      empty: null,
      nested: {
        values: [false, 123, null, {}, []],
      },
    };

    const expected: string = JSON.stringify(message);

    const encoded: EncodedJsonMessage = encodeJsonMessage(message, 65536);

    expect(encoded.text).toBe(expected);

    expect(encoded.byteLength).toBe(new TextEncoder().encode(expected).byteLength);

    expect(Object.isFrozen(encoded)).toBe(true);
  });

  it('should preserve empty containers and ordinary data property names', (): void => {
    const message: JsonObject = {
      object: {},
      array: [],
      toJSON: 'ordinary-data',
      constructor: 'another-value',
    };

    const encoded: EncodedJsonMessage = encodeJsonMessage(message, 65536);

    expect(encoded.text).toBe(
      '{"object":{},"array":[],"toJSON":"ordinary-data","constructor":"another-value"}',
    );

    expect(encodeJsonMessage({}, 2).text).toBe('{}');
  });

  it('should enforce the exact outgoing UTF-8 byte limit inclusively', (): void => {
    const message: JsonObject = {
      value: 'é😀\n',
    };

    const expected: string = JSON.stringify(message);

    const bytes: number = new TextEncoder().encode(expected).byteLength;

    const encoded: EncodedJsonMessage = encodeJsonMessage(message, bytes, CORRELATION_ID);

    expect(encoded.byteLength).toBe(bytes);
    expect(encoded.text).toBe(expected);

    expectEncodingFailure(message, bytes - 1, 'MESSAGE_SIZE_LIMIT', CORRELATION_ID);

    expectEncodingFailure({}, 1, 'MESSAGE_SIZE_LIMIT');
  });

  it('should not execute inherited array serialization hooks', (): void => {
    const message: JsonObject = {
      values: [1, 2, 3],
    };

    const expected: string = JSON.stringify(message);

    const original: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
      Array.prototype,
      'toJSON',
    );

    const hook: () => null = vi.fn<() => null>().mockReturnValue(null);

    let encoded: EncodedJsonMessage;

    try {
      Object.defineProperty(Array.prototype, 'toJSON', {
        value: hook,
        configurable: true,
      });

      encoded = encodeJsonMessage(message, 65536);
    } finally {
      if (original === undefined) {
        Reflect.deleteProperty(Array.prototype, 'toJSON');
      } else {
        Object.defineProperty(Array.prototype, 'toJSON', original);
      }
    }

    expect(encoded.text).toBe(expected);
    expect(hook).not.toHaveBeenCalled();
  });

  it('should enforce the complete JSON message depth limit', (): void => {
    let message: JsonObject = {};

    for (let index: number = 0; index < 63; index += 1) {
      message = {
        nested: message,
      };
    }

    expect(encodeJsonMessage(message, 65536).text).toBe(JSON.stringify(message));

    expectEncodingFailure({ nested: message }, 65536, 'MESSAGE_ENCODING_FAILED', CORRELATION_ID);
  });

  it('should enforce the complete JSON message node limit', (): void => {
    const values: null[] = new Array<null>(32766).fill(null);

    const message: JsonObject = {
      values,
    };

    expect(encodeJsonMessage(message, 1000000).text).toBe(JSON.stringify(message));

    values.push(null);

    expectEncodingFailure(message, 1000000, 'MESSAGE_ENCODING_FAILED', CORRELATION_ID);
  });
});

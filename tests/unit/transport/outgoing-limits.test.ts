import { describe, expect, it } from 'vitest';
import { WebSocketRequestError } from '../../../src/index.js';
import type { WebSocketClientErrorCode } from '../../../src/index.js';
import {
  validateOutgoingBufferCapacity,
  validateOutgoingMessageSize,
} from '../../../src/transport/outgoing-limits.js';

/**
 * Verifies that an outgoing limit failure occurs before sending.
 *
 * @param operation - Validation operation expected to fail.
 * @param code - Expected request error code.
 * @param correlationId - Expected allocated request identifier, when available.
 * @returns The captured request error.
 * @throws If the operation does not produce a WebSocketRequestError.
 */
function expectPreSendFailure(
  operation: () => unknown,
  code: WebSocketClientErrorCode,
  correlationId?: string,
): WebSocketRequestError {
  let failure: unknown;

  try {
    operation();
  } catch (error: unknown) {
    failure = error;
  }

  if (!(failure instanceof WebSocketRequestError)) {
    throw new Error('Expected WebSocketRequestError.');
  }

  expect(failure).toMatchObject({
    code,
    deliveryState: 'not-sent',
    correlationId,
  });

  return failure;
}

describe('Outgoing message size', (): void => {
  it('should measure empty and ASCII messages', (): void => {
    expect(validateOutgoingMessageSize('', 1)).toBe(0);
    expect(validateOutgoingMessageSize('hello', 5)).toBe(5);
    expect(validateOutgoingMessageSize('hello', 10)).toBe(5);
  });

  it('should measure UTF-8 bytes instead of UTF-16 code units', (): void => {
    const encoder: TextEncoder = new TextEncoder();

    const messages: string[] = ['a', 'é', '漢', '😀', 'aé漢😀', '\u007f\u0080\u07ff\u0800'];

    for (const message of messages) {
      const expectedBytes: number = encoder.encode(message).byteLength;

      expect(validateOutgoingMessageSize(message, expectedBytes)).toBe(expectedBytes);
    }

    expect(validateOutgoingMessageSize('aé漢😀', 10)).toBe(10);
  });

  it('should measure unpaired UTF-16 surrogates as replacement characters', (): void => {
    const encoder: TextEncoder = new TextEncoder();

    const messages: string[] = [
      '\ud800',
      '\udc00',
      'a\ud800b',
      '\ud800\ud800\udc00',
      '\udc00\ud800',
    ];

    for (const message of messages) {
      const expectedBytes: number = encoder.encode(message).byteLength;

      expect(validateOutgoingMessageSize(message, expectedBytes)).toBe(expectedBytes);
    }
  });

  it('should accept exactly the default outgoing message byte limit', (): void => {
    const message: string = 'é'.repeat(32768);

    expect(validateOutgoingMessageSize(message, 65536)).toBe(65536);
  });

  it('should reject oversized ASCII messages without exposing their content', (): void => {
    const message: string = 'Private outgoing payload.';

    const failure: WebSocketRequestError = expectPreSendFailure(
      (): number => validateOutgoingMessageSize(message, 10),
      'MESSAGE_SIZE_LIMIT',
    );

    expect(failure.message).not.toContain(message);
  });

  it('should reject multibyte messages exceeding the limit and preserve correlation', (): void => {
    const correlationId: string = '00000000-0000-4000-8000-000000000001';

    expectPreSendFailure(
      (): number => validateOutgoingMessageSize('😀', 3, correlationId),
      'MESSAGE_SIZE_LIMIT',
      correlationId,
    );

    const message: string = 'é'.repeat(32769);

    expectPreSendFailure(
      (): number => validateOutgoingMessageSize(message, 65536, correlationId),
      'MESSAGE_SIZE_LIMIT',
      correlationId,
    );
  });
});

describe('Outgoing buffer capacity', (): void => {
  it('should accept messages reaching exactly the outgoing buffer limit', (): void => {
    expect((): void => {
      validateOutgoingBufferCapacity(10, 0, 10);
      validateOutgoingBufferCapacity(2, 8, 10);
      validateOutgoingBufferCapacity(0, 10, 10);
    }).not.toThrow();
  });

  it('should reject messages exceeding the remaining buffer capacity', (): void => {
    const correlationId: string = '00000000-0000-4000-8000-000000000002';

    expectPreSendFailure(
      (): void => {
        validateOutgoingBufferCapacity(5, 6, 10, correlationId);
      },
      'OUTGOING_BUFFER_LIMIT',
      correlationId,
    );
  });

  it('should reject a buffer already exceeding its configured limit', (): void => {
    expectPreSendFailure((): void => {
      validateOutgoingBufferCapacity(0, 11, 10);
    }, 'OUTGOING_BUFFER_LIMIT');
  });

  it('should reject invalid transport buffer counters', (): void => {
    const values: readonly unknown[] = [
      undefined,
      null,
      true,
      '10',
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ];

    for (const value of values) {
      expectPreSendFailure((): void => {
        validateOutgoingBufferCapacity(1, value, 100);
      }, 'TRANSPORT_SEND_FAILED');
    }
  });

  it('should check capacity without exceeding safe integer precision', (): void => {
    const limit: number = Number.MAX_SAFE_INTEGER;

    expect((): void => {
      validateOutgoingBufferCapacity(1, limit - 1, limit);
    }).not.toThrow();

    expectPreSendFailure((): void => {
      validateOutgoingBufferCapacity(2, limit - 1, limit);
    }, 'OUTGOING_BUFFER_LIMIT');
  });
});

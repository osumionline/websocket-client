import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import ContractRegistry from '../../../../src/contracts/contract-registry.js';
import type { RequestDescriptor } from '../../../../src/contracts/request-descriptor.js';
import type { RegisteredRequestDescriptor } from '../../../../src/contracts/registered-contract.js';
import type {
  MessageValidator,
  ValidationResult,
} from '../../../../src/validation/validation-result.js';
import type { WebSocketClientErrorCode } from '../../../../src/errors/websocket-client-error.js';
import { WebSocketRequestError } from '../../../../src/errors/websocket-request-error.js';
import type { EncodedJsonMessage } from '../../../../src/protocol/json-codec.js';
import type { JsonObject } from '../../../../src/protocol/json-value.js';
import prepareRequestMessage from '../../../../src/protocol/osumi-json/prepare-request-message.js';
import {
  prepareRequestParameters,
  resolveRequestDescriptor,
} from '../../../../src/requests/request-preflight.js';

const CORRELATION_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

const MAX_BYTES: number = 65536;

/**
 * Accepts and preserves any fixture value.
 *
 * @param value - Unvalidated fixture value.
 * @returns A successful validation result.
 */
function acceptValue(value: unknown): ValidationResult<unknown> {
  return {
    valid: true,
    value,
  };
}

/**
 * Accepts and preserves an object fixture.
 *
 * @param value - Unvalidated fixture value.
 * @returns The corresponding validation result.
 */
function acceptObject(value: unknown): ValidationResult<object> {
  if (typeof value !== 'object' || value === null) {
    return {
      valid: false,
      issues: [],
    };
  }

  return {
    valid: true,
    value,
  };
}

/**
 * Simulates an envelope validator throwing an unexpected exception.
 *
 * @throws Error whenever the validator is invoked.
 */
function throwValidationError(): never {
  throw new Error('Sensitive consumer information.');
}

/**
 * Simulates an envelope validator attempting to modify metadata.
 *
 * @param value - Unvalidated fixture value.
 * @returns A successful result if the mutation is possible.
 * @throws Error if the input is invalid or immutable.
 */
function mutateEnvelope(value: unknown): ValidationResult<unknown> {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Expected an object.');
  }

  Object.assign(value, {
    action: 'modified.action',
  });

  return {
    valid: true,
    value,
  };
}

/**
 * Creates and registers a valid request operation fixture.
 *
 * @param validator - Complete outgoing envelope validator.
 * @returns The immutable registered request operation.
 */
function createRegisteredRequest(
  validator: MessageValidator<unknown> = acceptValue,
): RegisteredRequestDescriptor {
  const descriptor: RequestDescriptor<object, unknown> = {
    operationId: 'example.read',

    request: {
      messageId: 'example.read.request',
      action: 'example.read',
      protocolVersion: 2,
      correlationPointer: '/data/requestId',
      validateEnvelope: validator,
      validateParameters: acceptObject,
    },

    successReplies: [
      {
        messageId: 'example.read.response',
        action: 'example.read',
        protocolVersion: 2,
        correlationPointer: '/meta/requestId',
        validateEnvelope: acceptValue,
        validatePayload: acceptValue,
      },
    ],

    errorReplies: [],
  };

  const registry: ContractRegistry = new ContractRegistry({
    id: 'example',
    version: '1.0.0',
    profile: 'osumi-json',
    requests: [descriptor],
  });

  return resolveRequestDescriptor(registry, descriptor);
}

/**
 * Verifies an expected failure during outgoing message preparation.
 *
 * @param request - Registered request operation.
 * @param parameters - Prepared application parameters.
 * @param code - Expected request error code.
 * @param maxBytes - Configured outgoing byte limit.
 * @returns The verified request error.
 * @throws Error if the expected error is not produced.
 */
function expectMessageFailure(
  request: RegisteredRequestDescriptor,
  parameters: JsonObject,
  code: WebSocketClientErrorCode,
  maxBytes: number = MAX_BYTES,
): WebSocketRequestError {
  try {
    prepareRequestMessage(request, parameters, CORRELATION_ID, maxBytes);
  } catch (error: unknown) {
    if (!(error instanceof WebSocketRequestError)) {
      throw new Error('Expected a WebSocketRequestError.');
    }

    expect(error.code).toBe(code);
    expect(error.deliveryState).toBe('not-sent');
    expect(error.correlationId).toBe(CORRELATION_ID);

    return error;
  }

  throw new Error('Message preparation unexpectedly succeeded.');
}

describe('prepareRequestMessage', (): void => {
  it('should construct and validate a complete immutable Osumi JSON envelope', (): void => {
    const validator: Mock<MessageValidator<unknown>> = vi
      .fn<MessageValidator<unknown>>()
      .mockImplementation(acceptValue);

    const request: RegisteredRequestDescriptor = createRegisteredRequest(validator);

    const parameters: object = {
      id: '123',
      nested: {
        active: true,
      },
    };

    const snapshot: JsonObject = prepareRequestParameters(request, parameters, MAX_BYTES);

    const encoded: EncodedJsonMessage = prepareRequestMessage(
      request,
      snapshot,
      CORRELATION_ID,
      MAX_BYTES,
    );

    const expected: JsonObject = {
      action: 'example.read',
      data: {
        protocolVersion: 2,
        requestId: CORRELATION_ID,
        id: '123',
        nested: {
          active: true,
        },
      },
    };

    expect(encoded.text).toBe(JSON.stringify(expected));

    expect(encoded.byteLength).toBe(new TextEncoder().encode(encoded.text).byteLength);

    expect(validator).toHaveBeenCalledTimes(1);
    expect(validator).toHaveBeenCalledWith(expected);

    const observed: unknown = validator.mock.calls[0]?.[0];

    if (typeof observed !== 'object' || observed === null || !('data' in observed)) {
      throw new Error('Expected a complete request envelope.');
    }

    const data: unknown = observed.data;

    expect(Object.isFrozen(observed)).toBe(true);
    expect(Object.getPrototypeOf(observed)).toBeNull();

    if (typeof data !== 'object' || data === null) {
      throw new Error('Expected request envelope data.');
    }

    expect(Object.isFrozen(data)).toBe(true);
    expect(Object.getPrototypeOf(data)).toBeNull();

    expect(Object.isFrozen(snapshot.nested)).toBe(true);
    expect(Object.isFrozen(parameters)).toBe(false);

    expect(Object.hasOwn(parameters, 'requestId')).toBe(false);

    expect(Object.hasOwn(parameters, 'protocolVersion')).toBe(false);
  });

  it('should preserve object data when no application parameters are required', (): void => {
    const request: RegisteredRequestDescriptor = createRegisteredRequest();

    const parameters: JsonObject = prepareRequestParameters(request, {}, MAX_BYTES);

    const encoded: EncodedJsonMessage = prepareRequestMessage(
      request,
      parameters,
      CORRELATION_ID,
      MAX_BYTES,
    );

    expect(encoded.text).toBe(
      JSON.stringify({
        action: 'example.read',
        data: {
          protocolVersion: 2,
          requestId: CORRELATION_ID,
        },
      }),
    );
  });

  it('should reject unexpected reserved metadata before envelope validation', (): void => {
    const validator: MessageValidator<unknown> = vi.fn<MessageValidator<unknown>>();

    const request: RegisteredRequestDescriptor = createRegisteredRequest(validator);

    const candidates: JsonObject[] = [
      {
        requestId: 'unexpected',
      },
      {
        protocolVersion: 99,
      },
    ];

    for (const candidate of candidates) {
      expectMessageFailure(request, candidate, 'INVALID_REQUEST_PARAMETERS');
    }

    expect(validator).not.toHaveBeenCalled();
  });

  it('should reject unsuccessful and replacement envelope validation results', (): void => {
    const validators: MessageValidator<unknown>[] = [
      vi.fn<MessageValidator<unknown>>().mockReturnValue({
        valid: false,
        issues: [
          {
            path: '/data',
            code: 'invalid_data',
            message: 'Sensitive validation information.',
          },
        ],
      }),

      vi.fn<MessageValidator<unknown>>().mockReturnValue({
        valid: true,
        value: {},
      }),

      throwValidationError,
    ];

    for (const validator of validators) {
      const request: RegisteredRequestDescriptor = createRegisteredRequest(validator);

      const parameters: JsonObject = prepareRequestParameters(request, {}, MAX_BYTES);

      const error: WebSocketRequestError = expectMessageFailure(
        request,
        parameters,
        'SCHEMA_VALIDATION_FAILED',
      );

      expect(error.message).toBe('Outgoing request envelope failed contract validation.');

      expect(error.cause).toBeUndefined();
    }
  });

  it('should prevent the envelope validator from modifying registered metadata', (): void => {
    const request: RegisteredRequestDescriptor = createRegisteredRequest(mutateEnvelope);

    const parameters: JsonObject = prepareRequestParameters(
      request,
      {
        id: '123',
      },
      MAX_BYTES,
    );

    expectMessageFailure(request, parameters, 'SCHEMA_VALIDATION_FAILED');

    expect(request.request.action).toBe('example.read');
    expect(parameters.id).toBe('123');
  });

  it('should include envelope metadata in the exact outgoing byte limit', (): void => {
    const request: RegisteredRequestDescriptor = createRegisteredRequest();

    const parameters: JsonObject = prepareRequestParameters(
      request,
      {
        id: 'é😀\n',
      },
      MAX_BYTES,
    );

    const encoded: EncodedJsonMessage = prepareRequestMessage(
      request,
      parameters,
      CORRELATION_ID,
      MAX_BYTES,
    );

    expect(prepareRequestMessage(request, parameters, CORRELATION_ID, encoded.byteLength)).toEqual(
      encoded,
    );

    expectMessageFailure(request, parameters, 'MESSAGE_SIZE_LIMIT', encoded.byteLength - 1);
  });

  it('should include envelope depth in the complete message structure limit', (): void => {
    const request: RegisteredRequestDescriptor = createRegisteredRequest();

    let source: JsonObject = {};

    for (let index: number = 0; index < 63; index += 1) {
      source = {
        nested: source,
      };
    }

    // The parameter tree itself is within the depth limit.
    const parameters: JsonObject = prepareRequestParameters(request, source, MAX_BYTES);

    // Adding the outer request envelope increases its depth.
    expectMessageFailure(request, parameters, 'MESSAGE_ENCODING_FAILED');
  });
});

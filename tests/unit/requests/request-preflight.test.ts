import { describe, expect, it, vi } from 'vitest';
import ContractRegistry from '../../../src/contracts/contract-registry.js';
import type { RequestDescriptor } from '../../../src/contracts/request-descriptor.js';
import type { RegisteredRequestDescriptor } from '../../../src/contracts/registered-contract.js';
import type {
  MessageValidator,
  ValidationResult,
} from '../../../src/validation/validation-result.js';
import type { WebSocketClientErrorCode } from '../../../src/errors/websocket-client-error.js';
import { WebSocketRequestError } from '../../../src/errors/websocket-request-error.js';
import {
  prepareRequestParameters,
  resolveRequestDescriptor,
  validateRequestParameters,
} from '../../../src/requests/request-preflight.js';
import type { JsonObject } from '../../../src/protocol/json-value.js';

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
 * Creates a request descriptor with a controlled parameter validator.
 *
 * @param validator - Parameter validator used by the operation.
 * @returns A valid request descriptor fixture.
 */
function createDescriptor(validator: MessageValidator<object>): RequestDescriptor<object, unknown> {
  return {
    operationId: 'example.read',

    request: {
      messageId: 'example.read.request',
      action: 'example.read',
      protocolVersion: 1,
      correlationPointer: '/data/requestId',
      validateEnvelope: acceptValue,
      validateParameters: validator,
    },

    successReplies: [
      {
        messageId: 'example.read.response',
        action: 'example.read',
        protocolVersion: 1,
        correlationPointer: '/meta/requestId',
        validateEnvelope: acceptValue,
        validatePayload: acceptValue,
      },
    ],

    errorReplies: [],
  };
}

/**
 * Registers a fixture operation in an independent contract.
 *
 * @param descriptor - Request descriptor to register.
 * @returns The corresponding contract registry.
 */
function createRegistry(descriptor: RequestDescriptor<object, unknown>): ContractRegistry {
  return new ContractRegistry({
    id: 'example',
    version: '1.0.0',
    profile: 'osumi-json',
    requests: [descriptor],
  });
}

/**
 * Verifies an expected failure before any transport send attempt.
 *
 * @param operation - Operation expected to fail.
 * @param code - Expected request error code.
 * @returns The verified request error.
 * @throws Error if the expected request error is not produced.
 */
function expectRequestFailure(
  operation: () => unknown,
  code: WebSocketClientErrorCode,
): WebSocketRequestError {
  try {
    operation();
  } catch (error: unknown) {
    if (!(error instanceof WebSocketRequestError)) {
      throw new Error('Expected a WebSocketRequestError.');
    }

    expect(error.code).toBe(code);
    expect(error.deliveryState).toBe('not-sent');
    expect(error.correlationId).toBeUndefined();

    return error;
  }

  throw new Error('Invalid request was unexpectedly accepted.');
}

describe('resolveRequestDescriptor', (): void => {
  it('should resolve the immutable registered operation without validation', (): void => {
    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>();

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registry: ContractRegistry = createRegistry(descriptor);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(registry, descriptor);

    expect(registered).toBe(registry.getRequest(descriptor));
    expect(registered.operationId).toBe('example.read');
    expect(Object.isFrozen(registered)).toBe(true);
    expect(validator).not.toHaveBeenCalled();
  });

  it('should reject requests when no contract is registered', (): void => {
    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>();

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    expectRequestFailure(
      (): RegisteredRequestDescriptor => resolveRequestDescriptor(undefined, descriptor),
      'UNREGISTERED_REQUEST_DESCRIPTOR',
    );

    expect(validator).not.toHaveBeenCalled();
  });

  it('should reject equivalent and foreign request descriptors', (): void => {
    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>();

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const foreign: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registry: ContractRegistry = createRegistry(descriptor);

    const candidates: unknown[] = [
      { ...descriptor },
      foreign,
      descriptor.operationId,
      null,
      undefined,
    ];

    for (const candidate of candidates) {
      expectRequestFailure(
        (): RegisteredRequestDescriptor => resolveRequestDescriptor(registry, candidate),
        'UNREGISTERED_REQUEST_DESCRIPTOR',
      );
    }

    expect(validator).not.toHaveBeenCalled();
  });

  it('should not inspect properties of an unregistered descriptor', (): void => {
    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>();

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registry: ContractRegistry = createRegistry(descriptor);

    let calls: number = 0;

    const unregistered: object = {
      /**
       * Records unexpected inspection of an unregistered operation.
       *
       * @returns A registered operation identity.
       */
      get operationId(): string {
        calls += 1;

        return 'example.read';
      },
    };

    expectRequestFailure(
      (): RegisteredRequestDescriptor => resolveRequestDescriptor(registry, unregistered),
      'UNREGISTERED_REQUEST_DESCRIPTOR',
    );

    expect(calls).toBe(0);
    expect(validator).not.toHaveBeenCalled();
  });
});

describe('validateRequestParameters', (): void => {
  it('should accept parameters validated by the registered operation', (): void => {
    const parameters: object = {
      id: '123',
    };

    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>().mockReturnValue({
      valid: true,
      value: parameters,
    });

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    validateRequestParameters(registered, parameters);

    expect(validator).toHaveBeenCalledTimes(1);
    expect(validator).toHaveBeenCalledWith(parameters);
    expect(Object.isFrozen(parameters)).toBe(false);
  });

  it('should reject invalid parameter shapes without invoking the validator', (): void => {
    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>();

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    const revoked: {
      proxy: object;
      revoke: () => void;
    } = Proxy.revocable({}, {});

    revoked.revoke();

    const candidates: unknown[] = [undefined, null, false, 123, 'parameters', [], revoked.proxy];

    for (const candidate of candidates) {
      expectRequestFailure((): void => {
        validateRequestParameters(registered, candidate);
      }, 'SCHEMA_VALIDATION_FAILED');
    }

    expect(validator).not.toHaveBeenCalled();
  });

  it('should reject unsuccessful parameter validation', (): void => {
    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>().mockReturnValue({
      valid: false,
      issues: [
        {
          path: '/id',
          code: 'invalid_id',
          message: 'Unexpected fixture identifier.',
        },
      ],
    });

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    const error: WebSocketRequestError = expectRequestFailure((): void => {
      validateRequestParameters(registered, {});
    }, 'SCHEMA_VALIDATION_FAILED');

    expect(error.message).toBe('Request parameters failed contract validation.');
  });

  it('should reject a validator returning replacement parameters', (): void => {
    const parameters: object = {
      id: '123',
    };

    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>().mockReturnValue({
      valid: true,
      value: { ...parameters },
    });

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    expectRequestFailure((): void => {
      validateRequestParameters(registered, parameters);
    }, 'SCHEMA_VALIDATION_FAILED');
  });

  it('should retain the original registered validator after descriptor mutation', (): void => {
    const parameters: object = {
      id: '123',
    };

    const original: MessageValidator<object> = vi.fn<MessageValidator<object>>().mockReturnValue({
      valid: true,
      value: parameters,
    });

    const replacement: MessageValidator<object> = vi.fn<MessageValidator<object>>();

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(original);

    const registry: ContractRegistry = createRegistry(descriptor);

    Object.assign(descriptor.request, {
      validateParameters: replacement,
    });

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(registry, descriptor);

    validateRequestParameters(registered, parameters);

    expect(original).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
  });

  it('should sanitize exceptions thrown by parameter validators', (): void => {
    const validator: MessageValidator<object> = vi
      .fn<MessageValidator<object>>()
      .mockImplementation((): never => {
        throw new Error('Sensitive consumer information.');
      });

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    const error: WebSocketRequestError = expectRequestFailure((): void => {
      validateRequestParameters(registered, {});
    }, 'SCHEMA_VALIDATION_FAILED');

    expect(error.message).toBe('Request parameters failed contract validation.');

    expect(error.cause).toBeUndefined();
  });
});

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
 * Simulates a validator attempting to modify its input.
 *
 * @param value - Unvalidated fixture value.
 * @returns A successful result if the mutation is possible.
 * @throws Error if the value is invalid or immutable.
 */
function mutateParameters(value: unknown): ValidationResult<object> {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Expected an object.');
  }

  Object.assign(value, {
    id: 'modified',
  });

  return {
    valid: true,
    value,
  };
}

describe('prepareRequestParameters', (): void => {
  it('should validate the immutable snapshot instead of caller-owned parameters', (): void => {
    const parameters: object = {
      id: '123',
    };

    const validator: MessageValidator<object> = vi
      .fn<MessageValidator<object>>()
      .mockImplementation(acceptObject);

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    const snapshot: JsonObject = prepareRequestParameters(registered, parameters, 65536);

    expect(snapshot).toEqual(parameters);
    expect(snapshot).not.toBe(parameters);

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(parameters)).toBe(false);

    expect(validator).toHaveBeenCalledTimes(1);
    expect(validator).toHaveBeenCalledWith(snapshot);
  });

  it('should prevent a validator from modifying the prepared parameters', (): void => {
    const parameters: object = {
      id: '123',
    };

    const validator: MessageValidator<object> = vi
      .fn<MessageValidator<object>>()
      .mockImplementation(mutateParameters);

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    expectRequestFailure(
      (): JsonObject => prepareRequestParameters(registered, parameters, 65536),
      'SCHEMA_VALIDATION_FAILED',
    );

    expect(parameters).toEqual({
      id: '123',
    });

    expect(validator).toHaveBeenCalledTimes(1);
  });

  it('should not execute validators for invalid or oversized parameters', (): void => {
    const validator: MessageValidator<object> = vi.fn<MessageValidator<object>>();

    const descriptor: RequestDescriptor<object, unknown> = createDescriptor(validator);

    const registered: RegisteredRequestDescriptor = resolveRequestDescriptor(
      createRegistry(descriptor),
      descriptor,
    );

    expectRequestFailure(
      (): JsonObject =>
        prepareRequestParameters(
          registered,
          {
            requestId: 'unexpected',
          },
          65536,
        ),
      'INVALID_REQUEST_PARAMETERS',
    );

    expectRequestFailure(
      (): JsonObject =>
        prepareRequestParameters(
          registered,
          {
            id: 'x'.repeat(100),
          },
          32,
        ),
      'MESSAGE_SIZE_LIMIT',
    );

    expect(validator).not.toHaveBeenCalled();
  });
});

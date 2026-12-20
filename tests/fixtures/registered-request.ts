import ContractRegistry from '../../src/contracts/contract-registry.js';
import type { RegisteredRequestDescriptor } from '../../src/contracts/registered-contract.js';
import type { RequestDescriptor } from '../../src/contracts/request-descriptor.js';
import type { ValidationResult } from '../../src/validation/validation-result.js';

/**
 * Accepts and preserves a fixture payload.
 *
 * @param value - Value to validate.
 * @returns Successful validation result.
 */
function acceptValue(value: unknown): ValidationResult<unknown> {
  return { valid: true, value };
}

/**
 * Accepts and preserves an object fixture.
 *
 * @param value - Value to validate.
 * @returns Validation result for the fixture object.
 */
function acceptObject(value: unknown): ValidationResult<object> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { valid: false, issues: [] };
  }

  return { valid: true, value };
}

export const REQUEST_DESCRIPTOR: RequestDescriptor<object, unknown> = {
  operationId: 'example.read',

  request: {
    messageId: 'example.read.request',
    action: 'example.read',
    protocolVersion: 1,
    correlationPointer: '/data/requestId',
    validateParameters: acceptObject,
    validateEnvelope: acceptValue,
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

export const CONTRACT_REGISTRY: ContractRegistry = new ContractRegistry({
  id: 'example',
  version: '1.0.0',
  profile: 'osumi-json',
  requests: [REQUEST_DESCRIPTOR],
});

/**
 * Resolves the normalized descriptor required by registration tests.
 *
 * @returns The normalized fixture descriptor.
 * @throws Error if the fixture registration is missing.
 */
function resolveFixture(): RegisteredRequestDescriptor {
  const descriptor: RegisteredRequestDescriptor | undefined =
    CONTRACT_REGISTRY.getRequest(REQUEST_DESCRIPTOR);

  if (descriptor === undefined) {
    throw new Error('Expected registered fixture descriptor.');
  }

  return descriptor;
}

export const REGISTERED_REQUEST_DESCRIPTOR: RegisteredRequestDescriptor = resolveFixture();

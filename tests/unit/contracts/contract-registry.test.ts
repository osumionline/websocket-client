import { describe, expect, it } from 'vitest';
import ContractRegistry from '../../../src/contracts/contract-registry.js';
import normalizeConnectionConfig from '../../../src/connection/normalize-connection-config.js';
import type ContractDescriptor from '../../../src/contracts/contract-descriptor.js';
import type {
  ReplyMessageDescriptor,
  RequestDescriptor,
} from '../../../src/contracts/request-descriptor.js';
import type { RegisteredRequestDescriptor } from '../../../src/contracts/registered-contract.js';
import type { NormalizedConnectionConfig } from '../../../src/connection/websocket-client-config.js';
import type { ValidationResult } from '../../../src/validation/validation-result.js';
import { WebSocketConfigurationError } from '../../../src/errors/websocket-configuration-error.js';

/**
 * Rejects unexpected validator execution during contract registration.
 *
 * @throws Error whenever the validator is invoked.
 */
function fixtureValidator(): ValidationResult<never> {
  throw new Error('Validators must not run during contract registration.');
}

/**
 * Provides an alternative validator for mutation tests.
 *
 * @throws Error whenever the validator is invoked.
 */
function replacementValidator(): ValidationResult<never> {
  throw new Error('Replacement validator must not be invoked.');
}

/**
 * Creates a valid reply descriptor fixture.
 *
 * @param messageId - Reply message identity.
 * @param action - Reply action.
 * @param protocolVersion - Reply protocol version.
 * @returns The reply descriptor.
 */
function createReply(
  messageId: string,
  action: string = 'example.read',
  protocolVersion: number = 1,
): ReplyMessageDescriptor<unknown> {
  return {
    messageId,
    action,
    protocolVersion,
    correlationPointer: '/meta/requestId',
    validateEnvelope: fixtureValidator,
    validatePayload: fixtureValidator,
  };
}

/**
 * Creates a valid request descriptor fixture.
 *
 * @param operationId - Request operation identity.
 * @param action - Request action.
 * @param protocolVersion - Request protocol version.
 * @returns The request descriptor.
 */
function createRequest(
  operationId: string = 'example.read',
  action: string = 'example.read',
  protocolVersion: number = 1,
): RequestDescriptor<object, unknown> {
  return {
    operationId,
    request: {
      messageId: `${operationId}.request`,
      action,
      protocolVersion,
      correlationPointer: '/data/requestId',
      validateEnvelope: fixtureValidator,
      validateParameters: fixtureValidator,
    },
    successReplies: [createReply(`${operationId}.response`, action, protocolVersion)],
    errorReplies: [],
  };
}

/**
 * Creates a valid contract descriptor fixture.
 *
 * @param requests - Request descriptors included in the contract.
 * @returns The contract descriptor.
 */
function createContract(
  requests: readonly RequestDescriptor<object, unknown>[] = [createRequest()],
): ContractDescriptor {
  return {
    id: 'example',
    version: '1.0.0',
    profile: 'osumi-json',
    requests,
  };
}

/**
 * Verifies that an invalid contract produces a configuration error.
 *
 * @param contract - Invalid contract candidate.
 * @throws Error if the invalid contract is unexpectedly accepted.
 */
function expectContractFailure(contract: unknown): void {
  try {
    new ContractRegistry(contract);
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(WebSocketConfigurationError);

    expect(error).toMatchObject({
      code: 'INVALID_CONFIGURATION',
      field: 'contract',
    });

    return;
  }

  throw new Error('Invalid contract was unexpectedly accepted.');
}

describe('ContractRegistry', (): void => {
  it('should register an empty contract', (): void => {
    const registry: ContractRegistry = new ContractRegistry(createContract([]));

    expect(registry.snapshot.id).toBe('example');
    expect(registry.snapshot.version).toBe('1.0.0');
    expect(registry.snapshot.profile).toBe('osumi-json');
    expect(registry.snapshot.requests).toEqual([]);

    expect(Object.isFrozen(registry.snapshot)).toBe(true);
    expect(Object.isFrozen(registry.snapshot.requests)).toBe(true);
  });

  it('should resolve requests by exact descriptor identity', (): void => {
    const first: RequestDescriptor<object, unknown> = createRequest('example.read.v1');

    const second: RequestDescriptor<object, unknown> = createRequest(
      'example.read.v2',
      'example.read',
      2,
    );

    const registry: ContractRegistry = new ContractRegistry(createContract([first, second]));

    expect(registry.getRequest(first)).toBe(registry.snapshot.requests[0]);

    expect(registry.getRequest(second)).toBe(registry.snapshot.requests[1]);

    expect(registry.getRequest({ ...first })).toBeUndefined();
    expect(registry.getRequest(first.operationId)).toBeUndefined();
    expect(registry.getRequest(null)).toBeUndefined();
    expect(registry.getRequest(undefined)).toBeUndefined();
  });

  it('should isolate registrations between clients', (): void => {
    const first: RequestDescriptor<object, unknown> = createRequest();
    const second: RequestDescriptor<object, unknown> = createRequest();

    const firstRegistry: ContractRegistry = new ContractRegistry(createContract([first]));

    const secondRegistry: ContractRegistry = new ContractRegistry(createContract([second]));

    expect(firstRegistry.getRequest(first)).toBeDefined();
    expect(secondRegistry.getRequest(second)).toBeDefined();

    expect(firstRegistry.getRequest(second)).toBeUndefined();
    expect(secondRegistry.getRequest(first)).toBeUndefined();
  });

  it('should preserve immutable metadata without freezing source descriptors', (): void => {
    const request: RequestDescriptor<object, unknown> = createRequest();

    const requests: RequestDescriptor<object, unknown>[] = [request];

    const contract: ContractDescriptor = createContract(requests);

    const registry: ContractRegistry = new ContractRegistry(contract);

    const registered: RegisteredRequestDescriptor | undefined = registry.getRequest(request);

    if (registered === undefined) {
      throw new Error('Expected a registered request.');
    }

    Object.assign(contract, {
      id: 'modified',
    });

    Object.assign(request, {
      operationId: 'modified.operation',
    });

    Object.assign(request.request, {
      action: 'modified.action',
      protocolVersion: 9,
      validateParameters: replacementValidator,
    });

    Object.assign(request.successReplies[0], {
      messageId: 'modified.reply',
      validatePayload: replacementValidator,
    });

    Object.assign(request.successReplies, {
      0: createReply('replacement.reply'),
    });

    requests.length = 0;

    expect(Object.isFrozen(contract)).toBe(false);
    expect(Object.isFrozen(request)).toBe(false);
    expect(Object.isFrozen(request.request)).toBe(false);

    expect(registry.snapshot.id).toBe('example');
    expect(registry.snapshot.requests).toHaveLength(1);
    expect(registry.getRequest(request)).toBe(registered);

    expect(registered.operationId).toBe('example.read');
    expect(registered.request.action).toBe('example.read');
    expect(registered.request.protocolVersion).toBe(1);

    expect(registered.request.validateParameters).toBe(fixtureValidator);

    expect(registered.successReplies[0]?.messageId).toBe('example.read.response');

    expect(registered.successReplies[0]?.validatePayload).toBe(fixtureValidator);

    expect(Object.isFrozen(registered)).toBe(true);
    expect(Object.isFrozen(registered.request)).toBe(true);
    expect(Object.isFrozen(registered.successReplies)).toBe(true);
    expect(Object.isFrozen(registered.errorReplies)).toBe(true);
    expect(Object.isFrozen(registered.successReplies[0])).toBe(true);
  });

  it('should reject duplicate descriptor registrations', (): void => {
    const request: RequestDescriptor<object, unknown> = createRequest();

    expectContractFailure(createContract([request, request]));
  });

  it('should reject duplicate operation identities', (): void => {
    expectContractFailure(
      createContract([createRequest('duplicate', 'first'), createRequest('duplicate', 'second')]),
    );
  });

  it('should reject ambiguous request discriminators', (): void => {
    expectContractFailure(
      createContract([createRequest('first', 'shared'), createRequest('second', 'shared')]),
    );
  });

  it('should reject invalid contract structures and metadata', (): void => {
    const contract: ContractDescriptor = createContract();

    const candidates: unknown[] = [
      undefined,
      null,
      true,
      [],
      {},
      { ...contract, id: '' },
      { ...contract, id: ' example' },
      { ...contract, id: 'x'.repeat(1025) },
      { ...contract, version: 1 },
      { ...contract, profile: 'stomp' },
      { ...contract, requests: {} },
      { ...contract, requests: [null] },
    ];

    for (const candidate of candidates) {
      expectContractFailure(candidate);
    }
  });

  it('should reject invalid request metadata and validators', (): void => {
    const contract: ContractDescriptor = createContract();
    const source: RequestDescriptor<object, unknown> = createRequest();

    const candidates: unknown[] = [
      { ...source, operationId: '' },
      { ...source, request: null },
      {
        ...source,
        request: { ...source.request, action: '' },
      },
      {
        ...source,
        request: { ...source.request, messageId: 123 },
      },
      {
        ...source,
        request: { ...source.request, protocolVersion: 0 },
      },
      {
        ...source,
        request: { ...source.request, protocolVersion: 1.5 },
      },
      {
        ...source,
        request: { ...source.request, protocolVersion: '1' },
      },
      {
        ...source,
        request: {
          ...source.request,
          protocolVersion: Number.MAX_SAFE_INTEGER + 1,
        },
      },
      {
        ...source,
        request: {
          ...source.request,
          correlationPointer: '/meta/requestId',
        },
      },
      {
        ...source,
        request: { ...source.request, validateEnvelope: null },
      },
      {
        ...source,
        request: { ...source.request, validateParameters: {} },
      },
    ];

    for (const candidate of candidates) {
      expectContractFailure({
        ...contract,
        requests: [candidate],
      });
    }
  });

  it('should reject invalid reply definitions', (): void => {
    const request: RequestDescriptor<object, unknown> = createRequest();

    const contract: ContractDescriptor = createContract();

    const reply: ReplyMessageDescriptor<unknown> = request.successReplies[0];

    const candidates: unknown[] = [
      { ...request, successReplies: [] },
      { ...request, successReplies: null },
      { ...request, errorReplies: undefined },
      { ...request, successReplies: [null] },
      {
        ...request,
        successReplies: [{ ...reply, correlationPointer: '/data/requestId' }],
      },
      {
        ...request,
        successReplies: [{ ...reply, validatePayload: null }],
      },
      {
        ...request,
        errorReplies: [{ ...reply }],
      },
      {
        ...request,
        successReplies: [reply, { ...reply, messageId: 'another.response' }],
      },
      {
        ...request,
        successReplies: [{ ...reply, messageId: request.request.messageId }],
      },
    ];

    for (const candidate of candidates) {
      expectContractFailure({
        ...contract,
        requests: [candidate],
      });
    }
  });

  it('should allow separate success and error reply discriminators', (): void => {
    const request: RequestDescriptor<object, unknown> = createRequest();

    const operation: RequestDescriptor<object, unknown> = {
      ...request,
      errorReplies: [createReply('example.read.error')],
    };

    const registry: ContractRegistry = new ContractRegistry(createContract([operation]));

    const registered: RegisteredRequestDescriptor | undefined = registry.getRequest(operation);

    expect(registered?.successReplies).toHaveLength(1);
    expect(registered?.errorReplies).toHaveLength(1);
    expect(Object.isFrozen(registered?.errorReplies[0])).toBe(true);
  });

  it('should reject sparse and oversized contract arrays', (): void => {
    const sparseRequests: unknown[] = new Array<unknown>(1);

    const oversizedRequests: unknown[] = new Array<unknown>(1025);

    expectContractFailure({
      ...createContract(),
      requests: sparseRequests,
    });

    expectContractFailure({
      ...createContract(),
      requests: oversizedRequests,
    });

    const request: RequestDescriptor<object, unknown> = createRequest();

    expectContractFailure({
      ...createContract(),
      requests: [
        {
          ...request,
          errorReplies: new Array<unknown>(33),
        },
      ],
    });

    const replies: ReplyMessageDescriptor<unknown>[] = [];

    for (let index: number = 0; index < 32; index += 1) {
      const id: string = `error.${String(index)}`;

      replies.push(createReply(id, id));
    }

    expectContractFailure(
      createContract([
        {
          ...request,
          errorReplies: replies,
        },
      ]),
    );
  });

  it('should reject descriptor accessors without invoking them', (): void => {
    const contract: ContractDescriptor = createContract();

    let calls: number = 0;

    Object.defineProperty(contract, 'id', {
      /**
       * Records unexpected execution of a descriptor accessor.
       *
       * @returns A contract identity.
       */
      get(): string {
        calls += 1;

        return 'example';
      },
    });

    expectContractFailure(contract);
    expect(calls).toBe(0);
  });

  it('should normalize errors caused by unreadable descriptors', (): void => {
    const revoked: {
      proxy: ContractDescriptor;
      revoke: () => void;
    } = Proxy.revocable(createContract(), {});

    revoked.revoke();

    expectContractFailure(revoked.proxy);

    const unreadable: ContractDescriptor = new Proxy(createContract(), {
      /**
       * Simulates failure while inspecting a descriptor property.
       *
       * @throws Error whenever a property is inspected.
       */
      getOwnPropertyDescriptor(): never {
        throw new Error('Unexpected consumer error.');
      },
    });

    expectContractFailure(unreadable);
  });
});

describe('Contract configuration', (): void => {
  it('should preserve compatibility when no contract is configured', (): void => {
    const config: NormalizedConnectionConfig = normalizeConnectionConfig({
      url: 'ws://example.invalid/socket',
    });

    expect(config.contractRegistry).toBeUndefined();
  });

  it('should register the configured contract during normalization', (): void => {
    const request: RequestDescriptor<object, unknown> = createRequest();

    const contract: ContractDescriptor = createContract([request]);

    const config: NormalizedConnectionConfig = normalizeConnectionConfig({
      url: 'ws://example.invalid/socket',
      contract,
    });

    expect(config.contractRegistry?.snapshot.id).toBe('example');

    expect(config.contractRegistry?.getRequest(request)?.operationId).toBe('example.read');
  });

  it('should reject invalid configured contracts', (): void => {
    expect((): NormalizedConnectionConfig => {
      return normalizeConnectionConfig({
        url: 'ws://example.invalid/socket',
        contract: null,
      });
    }).toThrow(WebSocketConfigurationError);
  });

  it('should normalize errors while reading the configured contract', (): void => {
    expect((): NormalizedConnectionConfig => {
      return normalizeConnectionConfig({
        url: 'ws://example.invalid/socket',

        /**
         * Simulates an unreadable contract configuration property.
         *
         * @throws Error whenever the contract is accessed.
         */
        get contract(): never {
          throw new Error('Unexpected consumer error.');
        },
      });
    }).toThrow(WebSocketConfigurationError);
  });
});

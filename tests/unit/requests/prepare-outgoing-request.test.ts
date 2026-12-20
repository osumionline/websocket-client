import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import ContractRegistry from '../../../src/contracts/contract-registry.js';
import type { RequestDescriptor } from '../../../src/contracts/request-descriptor.js';
import type { WebSocketClientErrorCode } from '../../../src/errors/websocket-client-error.js';
import { WebSocketRequestError } from '../../../src/errors/websocket-request-error.js';
import { CorrelationIdAllocator } from '../../../src/requests/correlation-id-allocator.js';
import type { CorrelationIdGenerator } from '../../../src/requests/correlation-id-allocator.js';
import { prepareOutgoingRequest } from '../../../src/requests/prepare-outgoing-request.js';
import type {
  PreparedOutgoingRequest,
  RequestConnectionFailure,
  RequestPreparationContext,
} from '../../../src/requests/prepare-outgoing-request.js';
import type {
  MessageValidator,
  ValidationResult,
} from '../../../src/validation/validation-result.js';

const CORRELATION_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

interface PendingCapacityFixture {
  full: boolean;
  readonly has: (correlationId: string) => boolean;
}

interface PreparationFixture {
  readonly descriptor: RequestDescriptor<object, unknown>;
  readonly context: RequestPreparationContext;
  readonly pending: PendingCapacityFixture;

  readonly generator: Mock<CorrelationIdGenerator>;

  readonly parameterValidator: Mock<MessageValidator<object>>;

  readonly envelopeValidator: Mock<MessageValidator<unknown>>;

  readonly connectionFailure: Mock<() => RequestConnectionFailure | undefined>;
}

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
 * Creates an independent registered operation and preparation context.
 *
 * @returns A fixture with controllable validators, allocation and connection checks.
 */
function createFixture(): PreparationFixture {
  const parameterValidator: Mock<MessageValidator<object>> = vi
    .fn<MessageValidator<object>>()
    .mockImplementation(acceptObject);

  const envelopeValidator: Mock<MessageValidator<unknown>> = vi
    .fn<MessageValidator<unknown>>()
    .mockImplementation(acceptValue);

  const generator: Mock<CorrelationIdGenerator> = vi
    .fn<CorrelationIdGenerator>()
    .mockReturnValue(CORRELATION_ID);

  const connectionFailure: Mock<() => RequestConnectionFailure | undefined> = vi
    .fn<() => RequestConnectionFailure | undefined>()
    .mockReturnValue(undefined);

  const descriptor: RequestDescriptor<object, unknown> = {
    operationId: 'example.read',

    request: {
      messageId: 'example.read.request',
      action: 'example.read',
      protocolVersion: 1,
      correlationPointer: '/data/requestId',
      validateParameters: parameterValidator,
      validateEnvelope: envelopeValidator,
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

  const registry: ContractRegistry = new ContractRegistry({
    id: 'example',
    version: '1.0.0',
    profile: 'osumi-json',
    requests: [descriptor],
  });

  const pending: PendingCapacityFixture = {
    full: false,
    has: vi.fn<(correlationId: string) => boolean>().mockReturnValue(false),
  };

  const context: RequestPreparationContext = {
    generation: Symbol(),

    config: {
      contractRegistry: registry,
      requestTimeoutMs: 10000,
      maxOutgoingMessageBytes: 65536,
    },

    correlationIdAllocator: new CorrelationIdAllocator(generator),

    pendingRequests: pending,
    getConnectionFailure: connectionFailure,
  };

  return {
    descriptor,
    context,
    pending,
    generator,
    parameterValidator,
    envelopeValidator,
    connectionFailure,
  };
}

/**
 * Prepares a request using a controlled fixture.
 *
 * @param fixture - Independent preparation fixture.
 * @param parameters - Unvalidated request parameters.
 * @param options - Optional request options.
 * @param clock - Optional trusted monotonic test clock.
 * @returns The prepared outgoing request.
 */
function prepare(
  fixture: PreparationFixture,
  parameters: unknown = { id: '123' },
  options?: unknown,
  clock?: () => number,
): PreparedOutgoingRequest {
  return prepareOutgoingRequest(fixture.context, fixture.descriptor, parameters, options, clock);
}

/**
 * Verifies an expected failure during request preparation.
 *
 * @param operation - Preparation operation expected to fail.
 * @param code - Expected request error code.
 * @param correlationId - Expected allocated identifier, when available.
 * @returns The verified request error.
 * @throws Error if the expected request error is not produced.
 */
function expectPreparationFailure(
  operation: () => PreparedOutgoingRequest,
  code: WebSocketClientErrorCode,
  correlationId?: string,
): WebSocketRequestError {
  try {
    const prepared: PreparedOutgoingRequest = operation();

    prepared.lifetime.finish();
  } catch (error: unknown) {
    if (!(error instanceof WebSocketRequestError)) {
      throw new Error('Expected a WebSocketRequestError.');
    }

    expect(error.code).toBe(code);
    expect(error.deliveryState).toBe('not-sent');
    expect(error.correlationId).toBe(correlationId);

    return error;
  }

  throw new Error('Request preparation unexpectedly succeeded.');
}

describe('prepareOutgoingRequest', (): void => {
  it('should prepare a complete request with an unstarted lifetime', (): void => {
    const fixture: PreparationFixture = createFixture();

    const prepared: PreparedOutgoingRequest = prepare(fixture);

    try {
      expect(prepared.generation).toBe(fixture.context.generation);

      expect(prepared.descriptor).toBe(
        fixture.context.config.contractRegistry?.getRequest(fixture.descriptor),
      );

      expect(prepared.correlationId).toBe(CORRELATION_ID);

      expect(prepared.lifetime.canStart).toBe(true);
      expect(prepared.lifetime.getInterruption()).toBeUndefined();

      expect(prepared.message.text).toBe(
        JSON.stringify({
          action: 'example.read',
          data: {
            protocolVersion: 1,
            requestId: CORRELATION_ID,
            id: '123',
          },
        }),
      );

      expect(prepared.message.byteLength).toBe(
        new TextEncoder().encode(prepared.message.text).byteLength,
      );

      expect(Object.isFrozen(prepared)).toBe(true);

      expect(fixture.parameterValidator).toHaveBeenCalledTimes(1);
      expect(fixture.generator).toHaveBeenCalledTimes(1);
      expect(fixture.envelopeValidator).toHaveBeenCalledTimes(1);
    } finally {
      prepared.lifetime.finish();
    }
  });

  it('should reject unavailable connections before reading request options', (): void => {
    const fixture: PreparationFixture = createFixture();

    fixture.connectionFailure.mockReturnValue('NOT_CONNECTED');

    let reads: number = 0;

    const options: object = {
      /**
       * Records unexpected execution of an option accessor.
       *
       * @returns A fixture timeout.
       */
      get timeoutMs(): number {
        reads += 1;

        return 1000;
      },
    };

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture, {}, options),
      'NOT_CONNECTED',
    );

    expect(reads).toBe(0);
    expect(fixture.parameterValidator).not.toHaveBeenCalled();
    expect(fixture.generator).not.toHaveBeenCalled();

    fixture.connectionFailure.mockReturnValue('CLIENT_DISPOSED');

    expectPreparationFailure((): PreparedOutgoingRequest => prepare(fixture), 'CLIENT_DISPOSED');
  });

  it('should reject invalid options and already cancelled requests', (): void => {
    const fixture: PreparationFixture = createFixture();

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture, {}, { timeoutMs: 0 }),
      'INVALID_REQUEST_OPTIONS',
    );

    const controller: AbortController = new AbortController();

    controller.abort();

    expectPreparationFailure(
      (): PreparedOutgoingRequest =>
        prepare(
          fixture,
          {},
          {
            signal: controller.signal,
          },
        ),
      'REQUEST_CANCELLED',
    );

    expect(fixture.parameterValidator).not.toHaveBeenCalled();
    expect(fixture.generator).not.toHaveBeenCalled();
  });

  it('should reject unregistered descriptors without allocating identifiers', (): void => {
    const fixture: PreparationFixture = createFixture();

    expectPreparationFailure(
      (): PreparedOutgoingRequest =>
        prepareOutgoingRequest(fixture.context, { ...fixture.descriptor }, {}),
      'UNREGISTERED_REQUEST_DESCRIPTOR',
    );

    expect(fixture.parameterValidator).not.toHaveBeenCalled();
    expect(fixture.generator).not.toHaveBeenCalled();
  });

  it('should reject exhausted pending request capacity', (): void => {
    const fixture: PreparationFixture = createFixture();

    fixture.pending.full = true;

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture),
      'MAX_PENDING_REQUESTS',
    );

    expect(fixture.parameterValidator).not.toHaveBeenCalled();
    expect(fixture.generator).not.toHaveBeenCalled();
  });

  it('should stop before parameter validation if snapshot inspection cancels the request', (): void => {
    const fixture: PreparationFixture = createFixture();

    const controller: AbortController = new AbortController();

    const parameters: object = new Proxy(
      { id: '123' },
      {
        /**
         * Cancels the request during source property inspection.
         *
         * @param target - Source parameter object.
         * @param property - Requested property name.
         * @returns The original property descriptor.
         */
        getOwnPropertyDescriptor(
          target: object,
          property: string | symbol,
        ): PropertyDescriptor | undefined {
          controller.abort();

          return Reflect.getOwnPropertyDescriptor(target, property);
        },
      },
    );

    expectPreparationFailure(
      (): PreparedOutgoingRequest =>
        prepare(fixture, parameters, {
          signal: controller.signal,
        }),
      'REQUEST_CANCELLED',
    );

    expect(fixture.parameterValidator).not.toHaveBeenCalled();
    expect(fixture.generator).not.toHaveBeenCalled();
  });

  it('should give cancellation precedence over parameter validation failure', (): void => {
    const fixture: PreparationFixture = createFixture();

    const controller: AbortController = new AbortController();

    fixture.parameterValidator.mockImplementation((): ValidationResult<object> => {
      controller.abort();

      return {
        valid: false,
        issues: [],
      };
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest =>
        prepare(
          fixture,
          {},
          {
            signal: controller.signal,
          },
        ),
      'REQUEST_CANCELLED',
    );

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(fixture.envelopeValidator).not.toHaveBeenCalled();
  });

  it('should detect deadline expiry during synchronous validation', (): void => {
    const fixture: PreparationFixture = createFixture();

    const clock: Mock<() => number> = vi.fn<() => number>().mockReturnValue(0);

    fixture.parameterValidator.mockImplementation((value: unknown): ValidationResult<object> => {
      clock.mockReturnValue(10);

      return acceptObject(value);
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture, {}, { timeoutMs: 10 }, clock),
      'REQUEST_TIMEOUT',
    );

    expect(fixture.generator).not.toHaveBeenCalled();
    expect(fixture.envelopeValidator).not.toHaveBeenCalled();
  });

  it('should recheck capacity after reentrant parameter validation', (): void => {
    const fixture: PreparationFixture = createFixture();

    fixture.parameterValidator.mockImplementation((value: unknown): ValidationResult<object> => {
      fixture.pending.full = true;

      return acceptObject(value);
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture),
      'MAX_PENDING_REQUESTS',
    );

    expect(fixture.generator).not.toHaveBeenCalled();
  });

  it('should preserve allocated identifiers when the generator cancels the request', (): void => {
    const fixture: PreparationFixture = createFixture();

    const controller: AbortController = new AbortController();

    fixture.generator.mockImplementation((): string => {
      controller.abort();

      return CORRELATION_ID;
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest =>
        prepare(
          fixture,
          {},
          {
            signal: controller.signal,
          },
        ),
      'REQUEST_CANCELLED',
      CORRELATION_ID,
    );

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();
  });

  it('should stop identifier collision retries after cancellation', (): void => {
    const fixture: PreparationFixture = createFixture();

    const controller: AbortController = new AbortController();

    // Reserve the identifier in the allocator's recent history.
    fixture.context.correlationIdAllocator.allocate(fixture.pending);

    fixture.generator.mockClear();

    fixture.generator.mockImplementation((): string => {
      controller.abort();

      return CORRELATION_ID;
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest =>
        prepare(
          fixture,
          {},
          {
            signal: controller.signal,
          },
        ),
      'REQUEST_CANCELLED',
    );

    expect(fixture.generator).toHaveBeenCalledTimes(1);
    expect(fixture.envelopeValidator).not.toHaveBeenCalled();
  });

  it('should convert identifier generation failures into sanitized request errors', (): void => {
    const fixture: PreparationFixture = createFixture();

    fixture.generator.mockImplementation((): never => {
      throw new Error('Sensitive generator information.');
    });

    const error: WebSocketRequestError = expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture),
      'CORRELATION_ID_GENERATION_FAILED',
    );

    expect(error.message).toBe('WebSocket request correlation identifier generation failed.');

    expect(error.cause).toBeUndefined();
    expect(fixture.envelopeValidator).not.toHaveBeenCalled();
  });

  it('should detect connection invalidation during option normalization', (): void => {
    const fixture: PreparationFixture = createFixture();

    const options: object = {
      /**
       * Invalidates the captured connection during option normalization.
       *
       * @returns A valid fixture timeout.
       */
      get timeoutMs(): number {
        fixture.connectionFailure.mockReturnValue('CONNECTION_LOST');

        return 1000;
      },
    };

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture, {}, options),
      'CONNECTION_LOST',
    );

    expect(fixture.parameterValidator).not.toHaveBeenCalled();
    expect(fixture.generator).not.toHaveBeenCalled();
  });

  it('should reject invalidated connections after envelope validation', (): void => {
    const fixture: PreparationFixture = createFixture();

    fixture.envelopeValidator.mockImplementation((value: unknown): ValidationResult<unknown> => {
      fixture.connectionFailure.mockReturnValue('CONNECTION_LOST');

      return acceptValue(value);
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture),
      'CONNECTION_LOST',
      CORRELATION_ID,
    );
  });

  it('should recheck pending capacity after envelope validation', (): void => {
    const fixture: PreparationFixture = createFixture();

    fixture.envelopeValidator.mockImplementation((value: unknown): ValidationResult<unknown> => {
      fixture.pending.full = true;

      return acceptValue(value);
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest => prepare(fixture),
      'MAX_PENDING_REQUESTS',
      CORRELATION_ID,
    );
  });

  it('should detect cancellation during envelope validation', (): void => {
    const fixture: PreparationFixture = createFixture();

    const controller: AbortController = new AbortController();

    fixture.envelopeValidator.mockImplementation((value: unknown): ValidationResult<unknown> => {
      controller.abort();

      return acceptValue(value);
    });

    expectPreparationFailure(
      (): PreparedOutgoingRequest =>
        prepare(
          fixture,
          {},
          {
            signal: controller.signal,
          },
        ),
      'REQUEST_CANCELLED',
      CORRELATION_ID,
    );
  });
});

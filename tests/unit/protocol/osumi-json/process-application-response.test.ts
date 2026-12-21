import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import ConnectionStateStore from '../../../../src/connection/connection-state-store.js';

import ContractRegistry from '../../../../src/contracts/contract-registry.js';

import type { RegisteredRequestDescriptor } from '../../../../src/contracts/registered-contract.js';

import type { RequestDescriptor } from '../../../../src/contracts/request-descriptor.js';

import type { JsonObject, JsonValue } from '../../../../src/protocol/json-value.js';

import { classifyIncomingMessage } from '../../../../src/protocol/osumi-json/classify-incoming-message.js';

import type { ClassifiedIncomingMessage } from '../../../../src/protocol/osumi-json/classify-incoming-message.js';

import { processApplicationResponse } from '../../../../src/protocol/osumi-json/process-application-response.js';

import type { ResponseProcessingContext } from '../../../../src/protocol/osumi-json/process-application-response.js';

import { PendingRequestManager } from '../../../../src/requests/pending-request-manager.js';

import type { PendingRequest } from '../../../../src/requests/pending-request-manager.js';

import { RequestLifetime } from '../../../../src/requests/request-lifetime.js';

import { WebSocketRequestError } from '../../../../src/errors/websocket-request-error.js';

import type {
  MessageValidator,
  ValidationResult,
} from '../../../../src/validation/validation-result.js';

import { REQUEST_DESCRIPTOR } from '../../../fixtures/registered-request.js';

const FIRST_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

const SECOND_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd42';

const ACTION: string = 'example.read';

interface ResponseFixture {
  readonly store: ConnectionStateStore;

  readonly manager: PendingRequestManager;

  readonly context: ResponseProcessingContext;

  readonly descriptor: RegisteredRequestDescriptor;

  readonly currentCheck: Mock<() => boolean>;

  readonly envelopeValidator: Mock<MessageValidator<unknown>>;

  readonly payloadValidator: Mock<MessageValidator<unknown>>;

  readonly errorEnvelopeValidator: Mock<MessageValidator<unknown>>;

  readonly errorPayloadValidator: Mock<MessageValidator<unknown>>;
}

/**
 * Accepts and preserves the original message value.
 *
 * @param value - Value to validate.
 * @returns Successful validation result.
 */
function acceptValue(value: unknown): ValidationResult<unknown> {
  return {
    valid: true,
    value,
  };
}

/**
 * Produces an unsuccessful validation result.
 *
 * @returns Failed validation result.
 */
function rejectValue(): ValidationResult<never> {
  return {
    valid: false,
    issues: [],
  };
}

/**
 * Creates an independent registered contract and response processing context.
 *
 * @returns Fixture with the real manager and observable reply validators.
 * @throws Error if the fixture descriptor cannot be registered.
 */
function createFixture(): ResponseFixture {
  const store: ConnectionStateStore = new ConnectionStateStore();

  const manager: PendingRequestManager = new PendingRequestManager(3, store);

  const currentCheck: Mock<() => boolean> = vi.fn<() => boolean>().mockReturnValue(true);

  const envelopeValidator: Mock<MessageValidator<unknown>> =
    vi.fn<MessageValidator<unknown>>(acceptValue);

  const payloadValidator: Mock<MessageValidator<unknown>> =
    vi.fn<MessageValidator<unknown>>(acceptValue);

  const errorEnvelopeValidator: Mock<MessageValidator<unknown>> =
    vi.fn<MessageValidator<unknown>>(acceptValue);

  const errorPayloadValidator: Mock<MessageValidator<unknown>> =
    vi.fn<MessageValidator<unknown>>(acceptValue);

  const source: RequestDescriptor<object, unknown> = {
    ...REQUEST_DESCRIPTOR,
    successReplies: [
      {
        ...REQUEST_DESCRIPTOR.successReplies[0],
        validateEnvelope: envelopeValidator,
        validatePayload: payloadValidator,
      },
    ],
    errorReplies: [
      {
        ...REQUEST_DESCRIPTOR.successReplies[0],
        messageId: 'example.read.error',
        validateEnvelope: errorEnvelopeValidator,
        validatePayload: errorPayloadValidator,
      },
    ],
  };

  const registry: ContractRegistry = new ContractRegistry({
    id: 'example',
    version: '1.0.0',
    profile: 'osumi-json',
    requests: [source],
  });

  const descriptor: RegisteredRequestDescriptor | undefined = registry.getRequest(source);

  if (descriptor === undefined) {
    throw new Error('Expected registered request descriptor.');
  }

  const context: ResponseProcessingContext = {
    generation: Symbol(),
    pendingRequests: manager,
    isConnectionCurrent: currentCheck,
  };

  return {
    store,
    manager,
    context,
    descriptor,
    currentCheck,
    envelopeValidator,
    payloadValidator,
    errorEnvelopeValidator,
    errorPayloadValidator,
  };
}

/**
 * Registers a fixture request and optionally starts its send attempt.
 *
 * @param fixture - Response processing fixture.
 * @param correlationId - Request correlation identifier.
 * @param sent - Whether a send attempt has started.
 * @param lifetime - Request lifetime.
 * @param generation - Owning connection generation.
 * @returns Registered pending request handle.
 */
function registerRequest(
  fixture: ResponseFixture,
  correlationId: string = FIRST_ID,
  sent: boolean = true,
  lifetime: RequestLifetime = new RequestLifetime(100),
  generation: symbol = fixture.context.generation,
): PendingRequest {
  const request: PendingRequest = fixture.manager.register(
    fixture.descriptor,
    correlationId,
    generation,
    lifetime,
  );

  if (sent) {
    expect(fixture.manager.markSendAttempt(request)).toBe(true);
  }

  return request;
}

/**
 * Creates and classifies an immutable application response.
 *
 * @param correlationId - Response correlation identifier.
 * @param payload - Immutable response payload.
 * @param replyKind - Successful or error response kind.
 * @param action - Response action.
 * @param protocolVersion - Response protocol version.
 * @returns Classified response fixture.
 */
function createResponse(
  correlationId: string = FIRST_ID,
  payload: JsonValue = Object.freeze({ name: 'Example' }),
  replyKind: 'success' | 'error' = 'success',
  action: string = ACTION,
  protocolVersion: number = 1,
): ClassifiedIncomingMessage {
  const envelope: JsonObject = Object.freeze({
    type: 'response',
    protocolVersion,
    action,
    meta: Object.freeze({
      requestId: correlationId,
    }),
    [replyKind === 'success' ? 'data' : 'error']: payload,
  });

  return classifyIncomingMessage(envelope);
}

describe('Osumi JSON application response processing', (): void => {
  beforeEach((): void => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach((): void => {
    vi.useRealTimers();
  });

  it('should resolve a validated correlated response exactly once', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const lifetime: RequestLifetime = new RequestLifetime(100);

    const request: PendingRequest = registerRequest(fixture, FIRST_ID, true, lifetime);

    const payload: JsonObject = Object.freeze({
      name: 'Exact response',
    });

    const response: ClassifiedIncomingMessage = createResponse(FIRST_ID, payload);

    expect(processApplicationResponse(fixture.context, response)).toBe(true);

    expect(fixture.manager.size).toBe(0);
    expect(fixture.store.getSnapshot().pendingRequests).toBe(0);
    expect(lifetime.canStart).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    await expect(request.promise).resolves.toBe(payload);

    expect(processApplicationResponse(fixture.context, response)).toBe(false);

    expect(fixture.envelopeValidator).toHaveBeenCalledTimes(1);

    expect(fixture.payloadValidator).toHaveBeenCalledTimes(1);
  });

  it('should correlate concurrent requests independently of response arrival order', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const first: PendingRequest = registerRequest(fixture, FIRST_ID);

    const second: PendingRequest = registerRequest(fixture, SECOND_ID);

    expect(processApplicationResponse(fixture.context, createResponse(SECOND_ID, 'second'))).toBe(
      true,
    );

    expect(fixture.manager.size).toBe(1);

    expect(fixture.manager.get(FIRST_ID, fixture.context.generation)).toBe(first);

    await expect(second.promise).resolves.toBe('second');

    expect(processApplicationResponse(fixture.context, createResponse(FIRST_ID, 'first'))).toBe(
      true,
    );

    await expect(first.promise).resolves.toBe('first');

    expect(fixture.manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore unknown identifiers and obsolete connection contexts', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const request: PendingRequest = registerRequest(fixture);

    expect(processApplicationResponse(fixture.context, createResponse(SECOND_ID))).toBe(false);

    const obsolete: ResponseProcessingContext = {
      ...fixture.context,
      generation: Symbol(),
    };

    expect(processApplicationResponse(obsolete, createResponse())).toBe(false);

    fixture.currentCheck.mockReturnValue(false);

    expect(processApplicationResponse(fixture.context, createResponse())).toBe(false);

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();

    expect(fixture.payloadValidator).not.toHaveBeenCalled();

    expect(fixture.manager.size).toBe(1);

    fixture.currentCheck.mockReturnValue(true);

    expect(processApplicationResponse(fixture.context, createResponse(FIRST_ID, null))).toBe(true);

    await expect(request.promise).resolves.toBeNull();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore successful and malformed responses before the send attempt', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const request: PendingRequest = registerRequest(fixture, FIRST_ID, false);

    expect(processApplicationResponse(fixture.context, createResponse())).toBe(false);

    expect(
      processApplicationResponse(
        fixture.context,
        classifyIncomingMessage({
          type: 'response',
          meta: {
            requestId: FIRST_ID,
          },
        }),
      ),
    ).toBe(false);

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();

    expect(fixture.manager.size).toBe(1);

    expect(fixture.manager.markSendAttempt(request)).toBe(true);

    expect(processApplicationResponse(fixture.context, createResponse(FIRST_ID, 'valid'))).toBe(
      true,
    );

    await expect(request.promise).resolves.toBe('valid');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject only the matching request for a malformed correlated response', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const first: PendingRequest = registerRequest(fixture, FIRST_ID);

    const second: PendingRequest = registerRequest(fixture, SECOND_ID);

    const rejection: Promise<unknown> = expect(first.promise).rejects.toMatchObject({
      code: 'UNEXPECTED_RESPONSE',
      deliveryState: 'possibly-sent',
      correlationId: FIRST_ID,
    });

    expect(
      processApplicationResponse(
        fixture.context,
        classifyIncomingMessage({
          type: 'response',
          protocolVersion: 1,
          action: ACTION,
          meta: {
            requestId: FIRST_ID,
          },
        }),
      ),
    ).toBe(true);

    await rejection;

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();

    expect(fixture.manager.size).toBe(1);

    expect(
      processApplicationResponse(fixture.context, createResponse(SECOND_ID, 'unaffected')),
    ).toBe(true);

    await expect(second.promise).resolves.toBe('unaffected');

    expect(fixture.manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject correlated responses with unexpected actions or versions', async (): Promise<void> => {
    const responses: readonly ClassifiedIncomingMessage[] = [
      createResponse(FIRST_ID, null, 'success', 'example.other'),
      createResponse(FIRST_ID, null, 'success', ACTION, 2),
    ];

    for (const response of responses) {
      const fixture: ResponseFixture = createFixture();

      const request: PendingRequest = registerRequest(fixture);

      const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
        code: 'UNEXPECTED_RESPONSE',
        deliveryState: 'possibly-sent',
        correlationId: FIRST_ID,
      });

      expect(processApplicationResponse(fixture.context, response)).toBe(true);

      await rejection;

      expect(fixture.envelopeValidator).not.toHaveBeenCalled();

      expect(fixture.payloadValidator).not.toHaveBeenCalled();

      expect(fixture.manager.size).toBe(0);
    }

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should leave uncorrelated messages and native errors unhandled', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const request: PendingRequest = registerRequest(fixture);

    const messages: readonly JsonValue[] = [
      null,
      {
        type: 'response',
      },
      {
        type: 'response',
        meta: {
          requestId: 'invalid',
        },
      },
      {
        type: 'event',
        meta: {
          requestId: FIRST_ID,
        },
      },
      {
        status: 'error',
        error: 'server_error',
        meta: {
          requestId: FIRST_ID,
        },
      },
      {
        status: 'error',
        error: 'invalid_json',
      },
    ];

    for (const message of messages) {
      expect(processApplicationResponse(fixture.context, classifyIncomingMessage(message))).toBe(
        false,
      );
    }

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();

    expect(fixture.manager.size).toBe(1);

    expect(
      processApplicationResponse(fixture.context, createResponse(FIRST_ID, 'unaffected')),
    ).toBe(true);

    await expect(request.promise).resolves.toBe('unaffected');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject envelope and payload contract validation failures', async (): Promise<void> => {
    for (const stage of ['envelope', 'payload'] as const) {
      const fixture: ResponseFixture = createFixture();

      const request: PendingRequest = registerRequest(fixture);

      const validator: Mock<MessageValidator<unknown>> =
        stage === 'envelope' ? fixture.envelopeValidator : fixture.payloadValidator;

      validator.mockReturnValueOnce(rejectValue());

      const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
        code: 'SCHEMA_VALIDATION_FAILED',
        deliveryState: 'possibly-sent',
        correlationId: FIRST_ID,
        message:
          stage === 'envelope'
            ? 'Incoming response envelope failed contract validation.'
            : 'Incoming response payload failed contract validation.',
      });

      expect(processApplicationResponse(fixture.context, createResponse())).toBe(true);

      await rejection;

      expect(fixture.envelopeValidator).toHaveBeenCalledTimes(1);

      expect(fixture.payloadValidator).toHaveBeenCalledTimes(stage === 'envelope' ? 0 : 1);

      expect(fixture.manager.size).toBe(0);
    }

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should reject validated application errors with sanitized request errors', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const request: PendingRequest = registerRequest(fixture);

    const payload: JsonObject = Object.freeze({
      code: 'example.failure',
      message: 'Sensitive remote error message.',
    });

    const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
      code: 'REMOTE_ERROR',
      deliveryState: 'possibly-sent',
      correlationId: FIRST_ID,
      message: 'Remote application returned a validated error response.',
    });

    expect(
      processApplicationResponse(fixture.context, createResponse(FIRST_ID, payload, 'error')),
    ).toBe(true);

    await rejection;

    await expect(request.promise).rejects.toBeInstanceOf(WebSocketRequestError);

    expect(fixture.errorEnvelopeValidator).toHaveBeenCalledTimes(1);

    expect(fixture.errorPayloadValidator).toHaveBeenCalledWith(payload);

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();

    expect(fixture.payloadValidator).not.toHaveBeenCalled();

    expect(fixture.manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should preserve cancellation triggered during envelope validation', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const controller: AbortController = new AbortController();

    const request: PendingRequest = registerRequest(
      fixture,
      FIRST_ID,
      true,
      new RequestLifetime(100, controller.signal),
    );

    fixture.envelopeValidator.mockImplementationOnce(
      (value: unknown): ValidationResult<unknown> => {
        controller.abort();

        return acceptValue(value);
      },
    );

    const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_CANCELLED',
      deliveryState: 'possibly-sent',
      correlationId: FIRST_ID,
    });

    expect(processApplicationResponse(fixture.context, createResponse())).toBe(false);

    await rejection;

    expect(fixture.payloadValidator).not.toHaveBeenCalled();

    expect(fixture.manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should detect deadline expiration during payload validation', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    let now: number = 0;

    const lifetime: RequestLifetime = new RequestLifetime(100, undefined, (): number => now);

    const request: PendingRequest = registerRequest(fixture, FIRST_ID, true, lifetime);

    fixture.payloadValidator.mockImplementationOnce((value: unknown): ValidationResult<unknown> => {
      now = 100;

      return acceptValue(value);
    });

    const rejection: Promise<unknown> = expect(request.promise).rejects.toMatchObject({
      code: 'REQUEST_TIMEOUT',
      deliveryState: 'possibly-sent',
      correlationId: FIRST_ID,
    });

    expect(processApplicationResponse(fixture.context, createResponse())).toBe(false);

    await rejection;

    expect(fixture.manager.size).toBe(0);
    expect(fixture.store.getSnapshot().pendingRequests).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should isolate replacement connections after reentrant generation invalidation', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const original: PendingRequest = registerRequest(fixture);

    const replacementGeneration: symbol = Symbol();

    const replacements: PendingRequest[] = [];

    fixture.envelopeValidator.mockImplementationOnce(
      (value: unknown): ValidationResult<unknown> => {
        fixture.currentCheck.mockReturnValue(false);

        fixture.manager.rejectGeneration(
          fixture.context.generation,
          'CONNECTION_LOST',
          'Connection lost.',
        );

        replacements.push(
          registerRequest(fixture, FIRST_ID, true, new RequestLifetime(100), replacementGeneration),
        );

        return acceptValue(value);
      },
    );

    const rejection: Promise<unknown> = expect(original.promise).rejects.toMatchObject({
      code: 'CONNECTION_LOST',
      deliveryState: 'possibly-sent',
      correlationId: FIRST_ID,
    });

    expect(processApplicationResponse(fixture.context, createResponse())).toBe(false);

    await rejection;

    expect(fixture.payloadValidator).not.toHaveBeenCalled();

    expect(fixture.manager.size).toBe(1);

    const replacement: PendingRequest | undefined = replacements[0];

    if (replacement === undefined) {
      throw new Error('Expected replacement request.');
    }

    const replacementContext: ResponseProcessingContext = {
      ...fixture.context,
      generation: replacementGeneration,
      isConnectionCurrent: (): boolean => true,
    };

    expect(
      processApplicationResponse(
        replacementContext,
        createResponse(FIRST_ID, 'replacement response'),
      ),
    ).toBe(true);

    await expect(replacement.promise).resolves.toBe('replacement response');

    expect(fixture.manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should ignore reentrant duplicate responses during validation', async (): Promise<void> => {
    const fixture: ResponseFixture = createFixture();

    const request: PendingRequest = registerRequest(fixture);

    fixture.envelopeValidator.mockImplementationOnce(
      (value: unknown): ValidationResult<unknown> => {
        expect(
          processApplicationResponse(
            fixture.context,
            createResponse(FIRST_ID, 'duplicate response'),
          ),
        ).toBe(false);

        return acceptValue(value);
      },
    );

    expect(
      processApplicationResponse(fixture.context, createResponse(FIRST_ID, 'original response')),
    ).toBe(true);

    await expect(request.promise).resolves.toBe('original response');

    expect(fixture.envelopeValidator).toHaveBeenCalledTimes(1);

    expect(fixture.payloadValidator).toHaveBeenCalledTimes(1);

    expect(fixture.manager.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

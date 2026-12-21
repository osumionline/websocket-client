import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import type {
  RegisteredReplyMessage,
  RegisteredRequestDescriptor,
  RegisteredValidator,
} from '../../../../src/contracts/registered-contract.js';

import type { JsonObject, JsonValue } from '../../../../src/protocol/json-value.js';

import { classifyIncomingMessage } from '../../../../src/protocol/osumi-json/classify-incoming-message.js';

import type {
  ApplicationResponse,
  ClassifiedIncomingMessage,
} from '../../../../src/protocol/osumi-json/classify-incoming-message.js';

import { validateApplicationResponse } from '../../../../src/protocol/osumi-json/validate-application-response.js';

import type { ApplicationResponseValidationResult } from '../../../../src/protocol/osumi-json/validate-application-response.js';

import type { ValidationResult } from '../../../../src/validation/validation-result.js';

import { REGISTERED_REQUEST_DESCRIPTOR } from '../../../fixtures/registered-request.js';

const FIRST_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

const ACTION: string = 'example.read';

interface ReplyFixture {
  readonly reply: RegisteredReplyMessage;

  readonly envelopeValidator: Mock<RegisteredValidator>;

  readonly payloadValidator: Mock<RegisteredValidator>;
}

/**
 * Accepts and preserves the original fixture value.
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
 * Rejects a fixture value.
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
 * Represents an uninterrupted pending request.
 *
 * @returns Whether validation may continue.
 */
function alwaysCurrent(): boolean {
  return true;
}

/**
 * Creates an immutable reply descriptor with observable validators.
 *
 * @param messageId - Unique message identifier.
 * @param action - Expected response action.
 * @param protocolVersion - Expected protocol version.
 * @returns Registered reply and its validator mocks.
 */
function createReply(
  messageId: string,
  action: string = ACTION,
  protocolVersion: number = 1,
): ReplyFixture {
  const envelopeValidator: Mock<RegisteredValidator> = vi.fn<RegisteredValidator>(acceptValue);

  const payloadValidator: Mock<RegisteredValidator> = vi.fn<RegisteredValidator>(acceptValue);

  const reply: RegisteredReplyMessage = Object.freeze({
    messageId,
    action,
    protocolVersion,
    correlationPointer: '/meta/requestId',
    validateEnvelope: envelopeValidator,
    validatePayload: payloadValidator,
  });

  return {
    reply,
    envelopeValidator,
    payloadValidator,
  };
}

/**
 * Creates an immutable request descriptor with the expected reply variants.
 *
 * @param successReplies - Registered successful reply descriptors.
 * @param errorReplies - Registered application error descriptors.
 * @returns Normalized request fixture.
 */
function createRequest(
  successReplies: readonly RegisteredReplyMessage[],
  errorReplies: readonly RegisteredReplyMessage[] = [],
): RegisteredRequestDescriptor {
  return Object.freeze({
    ...REGISTERED_REQUEST_DESCRIPTOR,
    successReplies: Object.freeze([...successReplies]),
    errorReplies: Object.freeze([...errorReplies]),
  });
}

/**
 * Creates and classifies an immutable application response fixture.
 *
 * @param replyKind - Successful or error response kind.
 * @param action - Response action.
 * @param protocolVersion - Response protocol version.
 * @param payload - Immutable response payload.
 * @returns Classified application response.
 * @throws Error if the fixture cannot be classified.
 */
function createResponse(
  replyKind: 'success' | 'error' = 'success',
  action: string = ACTION,
  protocolVersion: number = 1,
  payload: JsonValue = Object.freeze({ name: 'Example' }),
): ApplicationResponse {
  const envelope: JsonObject = Object.freeze({
    type: 'response',
    action,
    protocolVersion,
    meta: Object.freeze({
      requestId: FIRST_ID,
    }),
    [replyKind === 'success' ? 'data' : 'error']: payload,
  });

  const message: ClassifiedIncomingMessage = classifyIncomingMessage(envelope);

  if (message.kind !== 'response') {
    throw new Error('Expected classified application response.');
  }

  return message;
}

describe('Osumi JSON application response validation', (): void => {
  it('should select a successful reply by its action and protocol version', (): void => {
    const wrongAction: ReplyFixture = createReply('example.other.response', 'example.other', 2);

    const wrongVersion: ReplyFixture = createReply(
      'example.alternative.response.v1',
      'example.alternative',
      1,
    );

    const selected: ReplyFixture = createReply(
      'example.alternative.response.v2',
      'example.alternative',
      2,
    );

    const request: RegisteredRequestDescriptor = createRequest([
      wrongAction.reply,
      wrongVersion.reply,
      selected.reply,
    ]);

    const response: ApplicationResponse = createResponse('success', 'example.alternative', 2);

    const result: ApplicationResponseValidationResult = validateApplicationResponse(
      request,
      response,
      alwaysCurrent,
    );

    expect(result).toEqual({
      kind: 'validated',
      replyKind: 'success',
      payload: response.payload,
    });

    if (result.kind !== 'validated') {
      throw new Error('Expected validated response.');
    }

    expect(result.payload).toBe(response.payload);

    expect(selected.envelopeValidator).toHaveBeenCalledTimes(1);

    expect(selected.envelopeValidator).toHaveBeenCalledWith(response.envelope);

    expect(selected.payloadValidator).toHaveBeenCalledTimes(1);

    expect(selected.payloadValidator).toHaveBeenCalledWith(response.payload);

    expect(wrongAction.envelopeValidator).not.toHaveBeenCalled();
    expect(wrongAction.payloadValidator).not.toHaveBeenCalled();

    expect(wrongVersion.envelopeValidator).not.toHaveBeenCalled();
    expect(wrongVersion.payloadValidator).not.toHaveBeenCalled();
  });

  it('should select an application error reply independently of successful replies', (): void => {
    const success: ReplyFixture = createReply('example.read.response');

    const failure: ReplyFixture = createReply('example.read.error');

    const request: RegisteredRequestDescriptor = createRequest([success.reply], [failure.reply]);

    const payload: JsonObject = Object.freeze({
      code: 'example.failure',
    });

    const response: ApplicationResponse = createResponse('error', ACTION, 1, payload);

    expect(validateApplicationResponse(request, response, alwaysCurrent)).toEqual({
      kind: 'validated',
      replyKind: 'error',
      payload,
    });

    expect(success.envelopeValidator).not.toHaveBeenCalled();
    expect(success.payloadValidator).not.toHaveBeenCalled();

    expect(failure.envelopeValidator).toHaveBeenCalledTimes(1);
    expect(failure.payloadValidator).toHaveBeenCalledWith(payload);
  });

  it('should reject unexpected actions and protocol versions without validation', (): void => {
    const fixture: ReplyFixture = createReply('example.read.response');

    const request: RegisteredRequestDescriptor = createRequest([fixture.reply]);

    const responses: readonly ApplicationResponse[] = [
      createResponse('success', 'example.other', 1),
      createResponse('success', ACTION, 2),
    ];

    for (const response of responses) {
      expect(validateApplicationResponse(request, response, alwaysCurrent)).toEqual({
        kind: 'unexpected-response',
      });
    }

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();
    expect(fixture.payloadValidator).not.toHaveBeenCalled();
  });

  it('should never match a response against the opposite reply kind', (): void => {
    const success: ReplyFixture = createReply('example.read.response');

    const failure: ReplyFixture = createReply('example.other.error', 'example.other');

    const request: RegisteredRequestDescriptor = createRequest([success.reply], [failure.reply]);

    const responses: readonly ApplicationResponse[] = [
      createResponse('error', ACTION),
      createResponse('success', 'example.other'),
    ];

    for (const response of responses) {
      expect(validateApplicationResponse(request, response, alwaysCurrent)).toEqual({
        kind: 'unexpected-response',
      });
    }

    expect(success.envelopeValidator).not.toHaveBeenCalled();
    expect(success.payloadValidator).not.toHaveBeenCalled();

    expect(failure.envelopeValidator).not.toHaveBeenCalled();
    expect(failure.payloadValidator).not.toHaveBeenCalled();
  });

  it('should stop after failed envelope validation without trying other replies', (): void => {
    const selected: ReplyFixture = createReply('example.read.response');

    const alternative: ReplyFixture = createReply('example.other.response', 'example.other');

    const failure: ReplyFixture = createReply('example.read.error');

    selected.envelopeValidator.mockReturnValueOnce(rejectValue());

    const request: RegisteredRequestDescriptor = createRequest(
      [selected.reply, alternative.reply],
      [failure.reply],
    );

    const response: ApplicationResponse = createResponse();

    expect(validateApplicationResponse(request, response, alwaysCurrent)).toEqual({
      kind: 'validation-failed',
      stage: 'envelope',
    });

    expect(selected.envelopeValidator).toHaveBeenCalledTimes(1);
    expect(selected.payloadValidator).not.toHaveBeenCalled();

    expect(alternative.envelopeValidator).not.toHaveBeenCalled();
    expect(alternative.payloadValidator).not.toHaveBeenCalled();

    expect(failure.envelopeValidator).not.toHaveBeenCalled();
    expect(failure.payloadValidator).not.toHaveBeenCalled();
  });

  it('should report failed payload validation', (): void => {
    const fixture: ReplyFixture = createReply('example.read.response');

    fixture.payloadValidator.mockReturnValueOnce(rejectValue());

    const request: RegisteredRequestDescriptor = createRequest([fixture.reply]);

    const response: ApplicationResponse = createResponse();

    expect(validateApplicationResponse(request, response, alwaysCurrent)).toEqual({
      kind: 'validation-failed',
      stage: 'payload',
    });

    expect(fixture.envelopeValidator).toHaveBeenCalledTimes(1);
    expect(fixture.payloadValidator).toHaveBeenCalledTimes(1);
  });

  it('should reject transformed envelope and payload values', (): void => {
    const envelopeFixture: ReplyFixture = createReply('example.read.response');

    const payloadFixture: ReplyFixture = createReply('example.read.response');

    const response: ApplicationResponse = createResponse();

    envelopeFixture.envelopeValidator.mockReturnValueOnce({
      valid: true,
      value: {
        ...response.envelope,
      },
    });

    expect(
      validateApplicationResponse(createRequest([envelopeFixture.reply]), response, alwaysCurrent),
    ).toEqual({
      kind: 'validation-failed',
      stage: 'envelope',
    });

    expect(envelopeFixture.payloadValidator).not.toHaveBeenCalled();

    payloadFixture.payloadValidator.mockReturnValueOnce({
      valid: true,
      value: {
        name: 'Example',
      },
    });

    expect(
      validateApplicationResponse(createRequest([payloadFixture.reply]), response, alwaysCurrent),
    ).toEqual({
      kind: 'validation-failed',
      stage: 'payload',
    });
  });

  it('should sanitize validator exceptions and reject asynchronous results', async (): Promise<void> => {
    const throwing: ReplyFixture = createReply('example.read.response');

    const asynchronous: ReplyFixture = createReply('example.read.response');

    const response: ApplicationResponse = createResponse();

    throwing.envelopeValidator.mockImplementationOnce((): never => {
      throw new Error('Sensitive fixture validation exception.');
    });

    expect(
      validateApplicationResponse(createRequest([throwing.reply]), response, alwaysCurrent),
    ).toEqual({
      kind: 'validation-failed',
      stage: 'envelope',
    });

    expect(throwing.payloadValidator).not.toHaveBeenCalled();

    asynchronous.payloadValidator.mockReturnValueOnce(
      Promise.resolve(acceptValue(response.payload)),
    );

    expect(
      validateApplicationResponse(createRequest([asynchronous.reply]), response, alwaysCurrent),
    ).toEqual({
      kind: 'validation-failed',
      stage: 'payload',
    });

    asynchronous.payloadValidator.mockReturnValueOnce(
      Promise.reject(new Error('Sensitive asynchronous validation exception.')),
    );

    expect(
      validateApplicationResponse(createRequest([asynchronous.reply]), response, alwaysCurrent),
    ).toEqual({
      kind: 'validation-failed',
      stage: 'payload',
    });

    await Promise.resolve();
  });

  it('should preserve valid primitive response payloads', (): void => {
    const fixture: ReplyFixture = createReply('example.read.response');

    const request: RegisteredRequestDescriptor = createRequest([fixture.reply]);

    const payloads: readonly JsonValue[] = [null, false, 0, ''];

    for (const payload of payloads) {
      const response: ApplicationResponse = createResponse('success', ACTION, 1, payload);

      expect(validateApplicationResponse(request, response, alwaysCurrent)).toEqual({
        kind: 'validated',
        replyKind: 'success',
        payload,
      });
    }
  });

  it('should stop before invoking validators when the request is no longer current', (): void => {
    const fixture: ReplyFixture = createReply('example.read.response');

    const checkCurrent: Mock<() => boolean> = vi.fn<() => boolean>().mockReturnValue(false);

    expect(
      validateApplicationResponse(createRequest([fixture.reply]), createResponse(), checkCurrent),
    ).toEqual({
      kind: 'interrupted',
    });

    expect(checkCurrent).toHaveBeenCalledTimes(1);

    expect(fixture.envelopeValidator).not.toHaveBeenCalled();
    expect(fixture.payloadValidator).not.toHaveBeenCalled();
  });

  it('should prioritize interruption after envelope validation', (): void => {
    for (const valid of [true, false]) {
      const fixture: ReplyFixture = createReply('example.read.response');

      const response: ApplicationResponse = createResponse();

      const checkCurrent: Mock<() => boolean> = vi
        .fn<() => boolean>()
        .mockReturnValueOnce(true)
        .mockReturnValue(false);

      fixture.envelopeValidator.mockReturnValueOnce(
        valid ? acceptValue(response.envelope) : rejectValue(),
      );

      expect(
        validateApplicationResponse(createRequest([fixture.reply]), response, checkCurrent),
      ).toEqual({
        kind: 'interrupted',
      });

      expect(checkCurrent).toHaveBeenCalledTimes(2);

      expect(fixture.envelopeValidator).toHaveBeenCalledTimes(1);
      expect(fixture.payloadValidator).not.toHaveBeenCalled();
    }
  });

  it('should prioritize interruption after payload validation', (): void => {
    for (const valid of [true, false]) {
      const fixture: ReplyFixture = createReply('example.read.response');

      const response: ApplicationResponse = createResponse();

      const checkCurrent: Mock<() => boolean> = vi
        .fn<() => boolean>()
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(true)
        .mockReturnValue(false);

      fixture.payloadValidator.mockReturnValueOnce(
        valid ? acceptValue(response.payload) : rejectValue(),
      );

      expect(
        validateApplicationResponse(createRequest([fixture.reply]), response, checkCurrent),
      ).toEqual({
        kind: 'interrupted',
      });

      expect(checkCurrent).toHaveBeenCalledTimes(3);

      expect(fixture.envelopeValidator).toHaveBeenCalledTimes(1);
      expect(fixture.payloadValidator).toHaveBeenCalledTimes(1);
    }
  });
});

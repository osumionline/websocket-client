import type {
  RegisteredReplyMessage,
  RegisteredRequestDescriptor,
} from '../../contracts/registered-contract.js';
import isMessageValid from '../../validation/is-message-valid.js';
import type { JsonValue } from '../json-value.js';
import type { ApplicationResponse } from './classify-incoming-message.js';

/**
 * Result of matching and validating a classified application response.
 */
export type ApplicationResponseValidationResult =
  | {
      readonly kind: 'validated';
      readonly replyKind: 'success' | 'error';
      readonly payload: JsonValue;
    }
  | {
      readonly kind: 'unexpected-response';
    }
  | {
      readonly kind: 'validation-failed';
      readonly stage: 'envelope' | 'payload';
    }
  | {
      readonly kind: 'interrupted';
    };

/**
 * Selects the expected reply by its kind, action and protocol version.
 *
 * The registered contract guarantees unique discriminators
 * within each reply kind.
 *
 * @param request - Immutable registered request descriptor.
 * @param response - Classified application response.
 * @returns The matching registered reply or undefined.
 */
function selectReply(
  request: RegisteredRequestDescriptor,
  response: ApplicationResponse,
): RegisteredReplyMessage | undefined {
  const replies: readonly RegisteredReplyMessage[] =
    response.replyKind === 'success' ? request.successReplies : request.errorReplies;

  for (const reply of replies) {
    if (reply.action === response.action && reply.protocolVersion === response.protocolVersion) {
      return reply;
    }
  }

  return undefined;
}

/**
 * Matches and validates a response without settling its pending request.
 *
 * The response must originate from a strictly decoded, deeply immutable
 * JSON tree. The trusted checkpoint must verify the exact pending request
 * and its connection generation, including cancellation and deadline detection.
 *
 * @param request - Registered descriptor retained by the pending request.
 * @param response - Structurally classified application response.
 * @param checkCurrent - Trusted checkpoint evaluated before and after validators.
 * @returns The validated original payload or a non-successful validation result.
 * @throws If the internal checkpoint fails unexpectedly.
 */
export function validateApplicationResponse(
  request: RegisteredRequestDescriptor,
  response: ApplicationResponse,
  checkCurrent: () => boolean,
): ApplicationResponseValidationResult {
  if (!checkCurrent()) {
    return { kind: 'interrupted' };
  }

  const reply: RegisteredReplyMessage | undefined = selectReply(request, response);

  if (reply === undefined) {
    return { kind: 'unexpected-response' };
  }

  const envelopeValid: boolean = isMessageValid(reply.validateEnvelope, response.envelope);

  if (!checkCurrent()) {
    return { kind: 'interrupted' };
  }

  if (!envelopeValid) {
    return {
      kind: 'validation-failed',
      stage: 'envelope',
    };
  }

  const payloadValid: boolean = isMessageValid(reply.validatePayload, response.payload);

  if (!checkCurrent()) {
    return { kind: 'interrupted' };
  }

  if (!payloadValid) {
    return {
      kind: 'validation-failed',
      stage: 'payload',
    };
  }

  return {
    kind: 'validated',
    replyKind: response.replyKind,
    payload: response.payload,
  };
}

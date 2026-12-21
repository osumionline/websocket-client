import type {
  PendingRequest,
  PendingRequestManager,
} from '../../requests/pending-request-manager.js';

import type { ClassifiedIncomingMessage } from './classify-incoming-message.js';

import { validateApplicationResponse } from './validate-application-response.js';

import type { ApplicationResponseValidationResult } from './validate-application-response.js';

/**
 * Trusted dependencies bound to the generation that received a message.
 */
export interface ResponseProcessingContext {
  readonly generation: symbol;

  readonly pendingRequests: PendingRequestManager;

  /**
   * Checks the captured logical connection without invoking consumer code.
   */
  readonly isConnectionCurrent: () => boolean;
}

type ApplicationResponseCandidate = Extract<
  ClassifiedIncomingMessage,
  { readonly kind: 'response' | 'invalid-response' }
>;

/**
 * Processes a correlated response while exclusively holding its request claim.
 *
 * @param context - Dependencies bound to the receiving connection.
 * @param request - Exact pending handle selected by correlation.
 * @param message - Classified application response candidate.
 * @returns Whether the response was accepted for settlement.
 */
function processMatchedResponse(
  context: ResponseProcessingContext,
  request: PendingRequest,
  message: ApplicationResponseCandidate,
): boolean {
  const manager: PendingRequestManager = context.pendingRequests;

  /**
   * Checks the logical connection and exact response-eligible request.
   *
   * @returns Whether response processing can continue.
   */
  const checkCurrent: () => boolean = (): boolean =>
    context.isConnectionCurrent() &&
    manager.checkResponseEligible(request) &&
    context.isConnectionCurrent();

  if (message.kind === 'invalid-response') {
    return (
      checkCurrent() &&
      manager.rejectResponse(
        request,
        'UNEXPECTED_RESPONSE',
        'Incoming application response has an invalid envelope.',
      )
    );
  }

  const result: ApplicationResponseValidationResult = validateApplicationResponse(
    request.descriptor,
    message,
    checkCurrent,
  );

  if (result.kind === 'interrupted' || !checkCurrent()) {
    return false;
  }

  switch (result.kind) {
    case 'unexpected-response':
      return manager.rejectResponse(
        request,
        'UNEXPECTED_RESPONSE',
        'Application response does not match the registered reply descriptors.',
      );

    case 'validation-failed':
      return manager.rejectResponse(
        request,
        'SCHEMA_VALIDATION_FAILED',
        result.stage === 'envelope'
          ? 'Incoming response envelope failed contract validation.'
          : 'Incoming response payload failed contract validation.',
      );

    case 'validated':
      if (result.replyKind === 'success') {
        return manager.resolve(request, result.payload);
      }

      return manager.rejectResponse(
        request,
        'REMOTE_ERROR',
        'Remote application returned a validated error response.',
      );
  }
}

/**
 * Correlates and settles one strictly decoded application response.
 *
 * Native dispatcher errors and unrelated messages are left to their own
 * processing paths. Correlation must be explicit, valid and generation-bound.
 *
 * @param context - Dependencies bound to the receiving connection.
 * @param message - Classification of a verified immutable JSON message.
 * @returns Whether an application response was accepted for settlement.
 * @throws If an internal response processing operation fails unexpectedly.
 */
export function processApplicationResponse(
  context: ResponseProcessingContext,
  message: ClassifiedIncomingMessage,
): boolean {
  if (
    (message.kind !== 'response' && message.kind !== 'invalid-response') ||
    message.correlationId === undefined ||
    !context.isConnectionCurrent()
  ) {
    return false;
  }

  const request: PendingRequest | undefined = context.pendingRequests.get(
    message.correlationId,
    context.generation,
  );

  if (request === undefined) {
    return false;
  }

  return context.pendingRequests.tryProcessResponse(request, (): boolean =>
    processMatchedResponse(context, request, message),
  );
}

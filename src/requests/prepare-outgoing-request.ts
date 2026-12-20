import type { NormalizedConnectionConfig } from '../connection/websocket-client-config.js';
import type { RegisteredRequestDescriptor } from '../contracts/registered-contract.js';
import { WebSocketClientError } from '../errors/websocket-client-error.js';
import { WebSocketRequestError } from '../errors/websocket-request-error.js';
import type { EncodedJsonMessage } from '../protocol/json-codec.js';
import type { JsonObject } from '../protocol/json-value.js';
import prepareRequestMessage from '../protocol/osumi-json/prepare-request-message.js';
import type { CorrelationIdAllocator } from './correlation-id-allocator.js';
import normalizeRequestOptions from './normalize-request-options.js';
import type { PendingRequestManager } from './pending-request-manager.js';
import type { NormalizedRequestOptions } from './request-options.js';
import { prepareRequestParameters, resolveRequestDescriptor } from './request-preflight.js';
import { RequestLifetime } from './request-lifetime.js';
import type { RequestInterruptionCode } from './request-lifetime.js';

export type RequestConnectionFailure = 'CLIENT_DISPOSED' | 'NOT_CONNECTED' | 'CONNECTION_LOST';

/**
 * Internal dependencies tied to one captured logical connection generation.
 */
export interface RequestPreparationContext {
  readonly generation: symbol;

  readonly config: Pick<
    NormalizedConnectionConfig,
    'contractRegistry' | 'requestTimeoutMs' | 'maxOutgoingMessageBytes'
  >;

  readonly correlationIdAllocator: CorrelationIdAllocator;

  readonly pendingRequests: Pick<PendingRequestManager, 'full' | 'has'>;

  /**
   * Checks the captured logical connection without calling consumer code.
   */
  readonly getConnectionFailure: () => RequestConnectionFailure | undefined;
}

/**
 * A prepared request whose fresh lifetime has not started observation.
 */
export interface PreparedOutgoingRequest {
  readonly generation: symbol;
  readonly descriptor: RegisteredRequestDescriptor;
  readonly correlationId: string;
  readonly lifetime: RequestLifetime;
  readonly message: EncodedJsonMessage;
}

export const CONNECTION_FAILURE_MESSAGES: Readonly<Record<RequestConnectionFailure, string>> =
  Object.freeze({
    CLIENT_DISPOSED: 'WebSocket client is disposed.',
    NOT_CONNECTED: 'WebSocket client is not connected.',
    CONNECTION_LOST: 'WebSocket request connection is no longer current.',
  });

/**
 * Checks interruption and the captured logical connection.
 *
 * @param context - Internal preparation dependencies.
 * @param lifetime - Request lifetime, when created.
 * @param correlationId - Allocated request identifier, when available.
 * @throws WebSocketRequestError if preparation cannot continue.
 */
function assertCurrent(
  context: RequestPreparationContext,
  lifetime: RequestLifetime | undefined,
  correlationId: string | undefined,
): void {
  const interruption: RequestInterruptionCode | undefined = lifetime?.getInterruption();

  if (interruption !== undefined) {
    throw new WebSocketRequestError(
      interruption,
      interruption === 'REQUEST_TIMEOUT'
        ? 'WebSocket request timed out.'
        : 'WebSocket request was cancelled.',
      'not-sent',
      correlationId,
    );
  }

  const failure: RequestConnectionFailure | undefined = context.getConnectionFailure();

  if (failure !== undefined) {
    throw new WebSocketRequestError(
      failure,
      CONNECTION_FAILURE_MESSAGES[failure],
      'not-sent',
      correlationId,
    );
  }
}

/**
 * Checks capacity without reserving or registering a pending request.
 *
 * @param context - Internal preparation dependencies.
 * @param correlationId - Allocated request identifier, when available.
 * @throws WebSocketRequestError if the pending registry is full.
 */
function assertCapacity(
  context: RequestPreparationContext,
  correlationId: string | undefined,
): void {
  if (context.pendingRequests.full) {
    throw new WebSocketRequestError(
      'MAX_PENDING_REQUESTS',
      'Maximum number of pending WebSocket requests reached.',
      'not-sent',
      correlationId,
    );
  }
}

/**
 * Allocates one request identifier and converts allocator failures.
 *
 * @param context - Internal preparation dependencies.
 * @param beforeAttempt - Active preparation checkpoint.
 * @returns The allocated canonical correlation identifier.
 * @throws WebSocketRequestError if allocation fails or is interrupted.
 */
function allocateIdentifier(context: RequestPreparationContext, beforeAttempt: () => void): string {
  try {
    return context.correlationIdAllocator.allocate(context.pendingRequests, beforeAttempt);
  } catch (error: unknown) {
    if (error instanceof WebSocketClientError) {
      throw new WebSocketRequestError(error.code, error.message, 'not-sent');
    }

    throw error;
  }
}

/**
 * Prepares one outgoing request without registering it or accessing the transport.
 *
 * On success, the caller owns the fresh lifetime and must transfer it to
 * the pending request manager or finish it.
 *
 * @param context - Dependencies bound to the captured connection generation.
 * @param descriptor - Candidate public request descriptor.
 * @param parameters - Unvalidated application parameters.
 * @param options - Optional unvalidated request options.
 * @param clock - Trusted monotonic clock, replaceable for testing.
 * @returns The prepared request and its unstarted lifetime.
 * @throws WebSocketRequestError if preparation fails or is interrupted.
 */
export function prepareOutgoingRequest(
  context: RequestPreparationContext,
  descriptor: unknown,
  parameters: unknown,
  options?: unknown,
  clock?: () => number,
): PreparedOutgoingRequest {
  assertCurrent(context, undefined, undefined);

  const normalized: NormalizedRequestOptions = normalizeRequestOptions(
    options,
    context.config.requestTimeoutMs,
  );

  const lifetime: RequestLifetime = new RequestLifetime(
    normalized.timeoutMs,
    normalized.signal,
    clock,
  );

  let correlationId: string | undefined;

  /**
   * Checks interruption, connection identity and current pending capacity.
   */
  const assertReady: () => void = (): void => {
    assertCurrent(context, lifetime, correlationId);
    assertCapacity(context, correlationId);
  };

  try {
    assertReady();

    const request: RegisteredRequestDescriptor = resolveRequestDescriptor(
      context.config.contractRegistry,
      descriptor,
    );

    const snapshot: JsonObject = prepareRequestParameters(
      request,
      parameters,
      context.config.maxOutgoingMessageBytes,
      assertReady,
    );

    assertReady();

    correlationId = allocateIdentifier(context, assertReady);

    assertReady();

    const message: EncodedJsonMessage = prepareRequestMessage(
      request,
      snapshot,
      correlationId,
      context.config.maxOutgoingMessageBytes,
      assertReady,
    );

    assertReady();

    return Object.freeze({
      generation: context.generation,
      descriptor: request,
      correlationId,
      lifetime,
      message,
    });
  } catch (error: unknown) {
    try {
      // Detected interruption or connection invalidation takes precedence.
      assertCurrent(context, lifetime, correlationId);
    } finally {
      lifetime.finish();
    }

    throw error;
  }
}

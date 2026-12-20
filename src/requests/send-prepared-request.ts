import { WebSocketRequestError } from '../errors/websocket-request-error.js';
import type { EncodedJsonMessage } from '../protocol/json-codec.js';
import { validateOutgoingBufferCapacity } from '../transport/outgoing-limits.js';
import type { TransportReadyState, WebSocketTransport } from '../transport/websocket-transport.js';
import type { PendingRequest, PendingRequestManager } from './pending-request-manager.js';
import { CONNECTION_FAILURE_MESSAGES } from './prepare-outgoing-request.js';
import type {
  PreparedOutgoingRequest,
  RequestConnectionFailure,
} from './prepare-outgoing-request.js';
import type { RequestInterruptionCode } from './request-lifetime.js';

/**
 * Internal send dependencies captured from one logical connection.
 */
export interface RequestSendContext {
  readonly generation: symbol;

  readonly transport: WebSocketTransport;

  readonly pendingRequests: PendingRequestManager;

  readonly maxBufferedOutgoingBytes: number;

  /**
   * Checks the captured connection without calling consumer code.
   */
  readonly getConnectionFailure: () => RequestConnectionFailure | undefined;
}

/**
 * Rejects an active request when its logical connection is no longer current.
 *
 * @param context - Dependencies bound to the captured connection.
 * @param request - Exact registered request handle.
 * @returns Whether the captured connection remains valid.
 */
function confirmConnection(context: RequestSendContext, request: PendingRequest): boolean {
  const failure: RequestConnectionFailure | undefined = context.getConnectionFailure();

  if (failure === undefined) {
    return true;
  }

  context.pendingRequests.reject(request, failure, CONNECTION_FAILURE_MESSAGES[failure]);

  return false;
}

/**
 * Checks both the active request and its logical connection.
 *
 * @param context - Dependencies bound to the captured connection.
 * @param request - Exact registered request handle.
 * @returns Whether execution may continue.
 */
function checkCurrent(context: RequestSendContext, request: PendingRequest): boolean {
  return context.pendingRequests.checkActive(request) && confirmConnection(context, request);
}

/**
 * Rejects an active request after a transport access or invocation failure.
 *
 * @param context - Dependencies bound to the captured connection.
 * @param request - Exact registered request handle.
 */
function rejectTransportFailure(context: RequestSendContext, request: PendingRequest): void {
  context.pendingRequests.reject(
    request,
    'TRANSPORT_SEND_FAILED',
    'WebSocket transport send failed.',
  );
}

/**
 * Submits a registered request with no external callback between marking and sending.
 *
 * @param context - Dependencies bound to the captured connection.
 * @param request - Exact registered request handle.
 * @param message - Previously encoded and size-checked message.
 */
function submitRequest(
  context: RequestSendContext,
  request: PendingRequest,
  message: EncodedJsonMessage,
): void {
  if (!checkCurrent(context, request)) {
    return;
  }

  let send: unknown;
  let bufferedAmount: unknown;

  try {
    const readyState: TransportReadyState = context.transport.readyState;

    if (!checkCurrent(context, request)) {
      return;
    }

    if (readyState !== 'open') {
      context.pendingRequests.reject(
        request,
        'CONNECTION_LOST',
        'WebSocket transport is not open.',
      );

      return;
    }

    // Capture the callable before changing the delivery classification.
    send = Reflect.get(context.transport, 'send');

    if (!checkCurrent(context, request)) {
      return;
    }

    if (typeof send !== 'function') {
      rejectTransportFailure(context, request);

      return;
    }

    // Read the buffered amount as the final external pre-send operation.
    bufferedAmount = context.transport.bufferedAmount;
  } catch {
    if (checkCurrent(context, request)) {
      rejectTransportFailure(context, request);
    }

    return;
  }

  if (!checkCurrent(context, request)) {
    return;
  }

  try {
    validateOutgoingBufferCapacity(
      message.byteLength,
      bufferedAmount,
      context.maxBufferedOutgoingBytes,
      request.correlationId,
    );
  } catch (error: unknown) {
    if (!(error instanceof WebSocketRequestError)) {
      throw error;
    }

    context.pendingRequests.reject(request, error.code, error.message);

    return;
  }

  /**
   * Performs the final logical check after the manager checks interruption.
   *
   * @returns Whether the original connection remains current.
   */
  const confirmCurrent: () => boolean = (): boolean => confirmConnection(context, request);

  if (!context.pendingRequests.markSendAttempt(request, confirmCurrent)) {
    return;
  }

  try {
    // Preserve the transport receiver without reading the send property again.
    Reflect.apply(send, context.transport, [message.text]);
  } catch {
    rejectTransportFailure(context, request);

    return;
  }

  // A synchronous transport may have settled or interrupted the request.
  checkCurrent(context, request);
}

/**
 * Transfers a prepared lifetime to the pending manager and attempts one send.
 *
 * Expected failures reject the returned promise. A prepared request must
 * never be submitted more than once.
 *
 * @param context - Dependencies bound to the original connection.
 * @param prepared - Prepared request with a fresh lifetime.
 * @returns The promise for the eventual request outcome.
 * @throws Error if the lifetime has already been consumed or an internal invariant fails.
 */
export function sendPreparedRequest(
  context: RequestSendContext,
  prepared: PreparedOutgoingRequest,
): Promise<unknown> {
  if (!prepared.lifetime.canStart) {
    throw new Error('Prepared request lifetime has already been consumed.');
  }

  let request: PendingRequest | undefined;

  try {
    const interruption: RequestInterruptionCode | undefined = prepared.lifetime.getInterruption();

    if (interruption !== undefined) {
      return Promise.reject(
        new WebSocketRequestError(
          interruption,
          interruption === 'REQUEST_TIMEOUT'
            ? 'WebSocket request timed out.'
            : 'WebSocket request was cancelled.',
          'not-sent',
          prepared.correlationId,
        ),
      );
    }

    const failure: RequestConnectionFailure | undefined =
      prepared.generation === context.generation
        ? context.getConnectionFailure()
        : 'CONNECTION_LOST';

    if (failure !== undefined) {
      return Promise.reject(
        new WebSocketRequestError(
          failure,
          CONNECTION_FAILURE_MESSAGES[failure],
          'not-sent',
          prepared.correlationId,
        ),
      );
    }

    request = context.pendingRequests.register(
      prepared.descriptor,
      prepared.correlationId,
      prepared.generation,
      prepared.lifetime,
    );
  } finally {
    if (request === undefined) {
      prepared.lifetime.finish();
    }
  }

  submitRequest(context, request, prepared.message);

  return request.promise;
}

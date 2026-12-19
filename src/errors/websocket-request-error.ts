import { WebSocketClientError } from './websocket-client-error.js';
import type { WebSocketClientErrorCode } from './websocket-client-error.js';

/**
 * Conservative delivery classification for a failed request.
 */
export type RequestDeliveryState = 'not-sent' | 'possibly-sent';

/**
 * A request failure with information about its possible delivery.
 */
export class WebSocketRequestError extends WebSocketClientError {
  /**
   * Indicates whether the operation may have reached the remote system.
   */
  readonly deliveryState: RequestDeliveryState;

  /**
   * Locally allocated correlation identifier, if available.
   */
  readonly correlationId: string | undefined;

  /**
   * Initializes a request failure without inferring delivery or correlation.
   *
   * @param code - Runtime error code describing the failure.
   * @param message - Human-readable error description.
   * @param deliveryState - Conservative delivery classification.
   * @param correlationId - Allocated request identifier, when available.
   */
  constructor(
    code: WebSocketClientErrorCode,
    message: string,
    deliveryState: RequestDeliveryState,
    correlationId?: string,
  ) {
    super(code, message);

    this.name = 'WebSocketRequestError';
    this.deliveryState = deliveryState;
    this.correlationId = correlationId;
  }
}

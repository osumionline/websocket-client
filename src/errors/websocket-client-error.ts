export type WebSocketClientErrorCode =
  | 'INVALID_CONFIGURATION'
  | 'INVALID_REQUEST_OPTIONS'
  | 'INVALID_REQUEST_PARAMETERS'
  | 'UNREGISTERED_REQUEST_DESCRIPTOR'
  | 'SCHEMA_VALIDATION_FAILED'
  | 'UNEXPECTED_RESPONSE'
  | 'REMOTE_ERROR'
  | 'CLIENT_DISPOSED'
  | 'NOT_CONNECTED'
  | 'URL_RESOLUTION_FAILED'
  | 'CONNECTION_FAILED'
  | 'CONNECTION_TIMEOUT'
  | 'CONNECTION_CANCELLED'
  | 'CONNECTION_LOST'
  | 'CLOSING_TIMEOUT'
  | 'TRANSPORT_CLOSE_FAILED'
  | 'CORRELATION_ID_GENERATION_FAILED'
  | 'CORRELATION_ID_COLLISION'
  | 'MAX_PENDING_REQUESTS'
  | 'MESSAGE_SIZE_LIMIT'
  | 'MESSAGE_ENCODING_FAILED'
  | 'OUTGOING_BUFFER_LIMIT'
  | 'TRANSPORT_SEND_FAILED'
  | 'REQUEST_TIMEOUT'
  | 'REQUEST_CANCELLED';

/**
 * Base error for failures reported by the WebSocket client.
 */
export class WebSocketClientError extends Error {
  readonly code: WebSocketClientErrorCode;

  /**
   * Initializes a client error with a stable machine-readable code.
   *
   * @param code - Runtime error code.
   * @param message - Human-readable error description.
   */
  constructor(code: WebSocketClientErrorCode, message: string) {
    super(message);

    this.name = 'WebSocketClientError';
    this.code = code;
  }
}

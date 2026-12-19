export type WebSocketClientErrorCode =
  | 'INVALID_CONFIGURATION'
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
  | 'MAX_PENDING_REQUESTS';

export class WebSocketClientError extends Error {
  readonly code: WebSocketClientErrorCode;

  constructor(code: WebSocketClientErrorCode, message: string) {
    super(message);

    this.name = 'WebSocketClientError';
    this.code = code;
  }
}

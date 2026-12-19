import { WebSocketClientError } from './websocket-client-error.js';

export type WebSocketConfigurationField =
  | 'configuration'
  | 'url'
  | 'protocols'
  | 'transportFactory'
  | 'connectionTimeoutMs'
  | 'closingTimeoutMs'
  | 'requestTimeoutMs'
  | 'maxPendingRequests'
  | 'maxOutgoingMessageBytes'
  | 'maxBufferedOutgoingBytes'
  | 'correlationIdGenerator'
  | 'contract';

export class WebSocketConfigurationError extends WebSocketClientError {
  readonly field: WebSocketConfigurationField;

  constructor(field: WebSocketConfigurationField, message: string) {
    super('INVALID_CONFIGURATION', message);

    this.name = 'WebSocketConfigurationError';
    this.field = field;
  }
}

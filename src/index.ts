export { default as createNativeWebSocketTransport } from './transport/create-native-websocket-transport.js';

export type {
  TransportEvent,
  TransportListener,
  TransportReadyState,
  WebSocketTransport,
  WebSocketTransportFactory,
} from './transport/websocket-transport.js';

export { WebSocketClientError } from './errors/websocket-client-error.js';

export type { WebSocketClientErrorCode } from './errors/websocket-client-error.js';

export { WebSocketConfigurationError } from './errors/websocket-configuration-error.js';

export type { WebSocketConfigurationField } from './errors/websocket-configuration-error.js';

export { WebSocketRequestError } from './errors/websocket-request-error.js';

export type { RequestDeliveryState } from './errors/websocket-request-error.js';

export type { RequestOptions } from './requests/request-options.js';

export type {
  MessageValidator,
  ValidationIssue,
  ValidationResult,
} from './validation/validation-result.js';

export type {
  ReplyMessageDescriptor,
  RequestDescriptor,
  RequestMessageDescriptor,
} from './contracts/request-descriptor.js';

export type { default as ContractDescriptor } from './contracts/contract-descriptor.js';

export type {
  WebSocketClientConfig,
  WebSocketUrlProvider,
} from './connection/websocket-client-config.js';

export type { CorrelationIdGenerator } from './requests/correlation-id-allocator.js';

export { default as WebSocketClient } from './client/websocket-client.js';

export type {
  ConnectionSnapshot,
  ConnectionState,
  ConnectionStateListener,
} from './connection/connection-state.js';

export const VERSION: string = '0.1.0';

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

export type {
  WebSocketClientConfig,
  WebSocketUrlProvider,
} from './connection/websocket-client-config.js';

export const VERSION: string = '0.1.0';

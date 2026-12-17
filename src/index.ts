export { default as createNativeWebSocketTransport } from './transport/create-native-websocket-transport.js';

export type {
  TransportEvent,
  TransportListener,
  TransportReadyState,
  WebSocketTransport,
  WebSocketTransportFactory,
} from './transport/websocket-transport.js';

export const VERSION: string = '0.1.0';

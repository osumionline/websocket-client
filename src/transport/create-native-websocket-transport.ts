import type {
  TransportListener,
  TransportReadyState,
  WebSocketTransport,
} from './websocket-transport.js';

function getReadyState(state: number): TransportReadyState {
  switch (state) {
    case 0:
      return 'connecting';

    case 1:
      return 'open';

    case 2:
      return 'closing';

    case 3:
      return 'closed';

    default:
      throw new Error('Unknown WebSocket transport state.');
  }
}

export default function createNativeWebSocketTransport(
  url: string,
  protocols?: readonly string[],
): WebSocketTransport {
  const socket: WebSocket = new WebSocket(
    url,
    protocols === undefined ? undefined : [...protocols],
  );

  socket.binaryType = 'arraybuffer';

  return {
    get readyState(): TransportReadyState {
      return getReadyState(socket.readyState);
    },

    get bufferedAmount(): number {
      return socket.bufferedAmount;
    },

    send(data: string): void {
      if (socket.readyState !== 1) {
        throw new Error('WebSocket transport is not open.');
      }

      socket.send(data);
    },

    close(code?: number, reason?: string): void {
      socket.close(code, reason);
    },

    subscribe(listener: TransportListener): () => void {
      const onOpen = (): void => {
        listener({
          type: 'open',
        });
      };

      const onMessage = (event: MessageEvent<unknown>): void => {
        listener({
          type: 'message',
          data: event.data,
        });
      };

      const onError = (): void => {
        listener({
          type: 'error',
        });
      };

      const onClose = (event: CloseEvent): void => {
        listener({
          type: 'close',
          code: event.code,
          wasClean: event.wasClean,
        });
      };

      socket.addEventListener('open', onOpen);
      socket.addEventListener('message', onMessage);
      socket.addEventListener('error', onError);
      socket.addEventListener('close', onClose);

      return (): void => {
        socket.removeEventListener('open', onOpen);
        socket.removeEventListener('message', onMessage);
        socket.removeEventListener('error', onError);
        socket.removeEventListener('close', onClose);
      };
    },
  };
}

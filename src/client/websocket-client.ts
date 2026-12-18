import ConnectionStateStore from '../connection/connection-state-store.js';

import normalizeConnectionConfig from '../connection/normalize-connection-config.js';

import type {
  ConnectionSnapshot,
  ConnectionStateListener,
} from '../connection/connection-state.js';

import type {
  NormalizedConnectionConfig,
  WebSocketClientConfig,
} from '../connection/websocket-client-config.js';

interface ClientContext {
  readonly config: NormalizedConnectionConfig;

  readonly stateStore: ConnectionStateStore;
}

export default class WebSocketClient {
  readonly #context: ClientContext;

  constructor(config: WebSocketClientConfig) {
    this.#context = {
      config: normalizeConnectionConfig(config),
      stateStore: new ConnectionStateStore(),
    };
  }

  getSnapshot(): ConnectionSnapshot {
    return this.#context.stateStore.getSnapshot();
  }

  subscribeState(listener: ConnectionStateListener): () => void {
    return this.#context.stateStore.subscribe(listener);
  }
}

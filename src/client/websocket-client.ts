import { ConnectionAttempt, createConnectionAbortError } from '../connection/connection-attempt.js';
import closeTransport from '../connection/close-transport.js';
import resolveConnectionUrl from '../connection/resolve-connection-url.js';
import type {
  ConnectionSnapshot,
  ConnectionStateListener,
} from '../connection/connection-state.js';
import type { WebSocketClientConfig } from '../connection/websocket-client-config.js';
import { WebSocketClientError } from '../errors/websocket-client-error.js';
import { CONNECTION_FAILURE_MESSAGES } from '../requests/prepare-outgoing-request.js';
import type { RequestConnectionFailure } from '../requests/prepare-outgoing-request.js';
import safelyUnsubscribe from '../transport/safely-unsubscribe.js';
import type { TransportEvent, WebSocketTransport } from '../transport/websocket-transport.js';
import { createClientContext } from './client-context.js';
import type { ClientConnection, ClientContext } from './client-context.js';

function createConnectionError(): WebSocketClientError {
  return new WebSocketClientError('CONNECTION_FAILED', 'WebSocket connection attempt failed.');
}

function createReconnectionCancellationError(): WebSocketClientError {
  return new WebSocketClientError('CONNECTION_CANCELLED', 'WebSocket reconnection was cancelled.');
}

function createDisposedError(): WebSocketClientError {
  return new WebSocketClientError('CLIENT_DISPOSED', 'WebSocket client is disposed.');
}

/**
 * Framework-independent WebSocket client with an isolated connection lifecycle.
 */
export default class WebSocketClient {
  readonly #context: ClientContext;

  /**
   * Initializes the client without opening a connection or generating request identifiers.
   *
   * @param config - Client connection and request configuration.
   * @throws WebSocketConfigurationError if the configuration is invalid.
   */
  constructor(config: WebSocketClientConfig) {
    this.#context = createClientContext(config);
  }

  getSnapshot(): ConnectionSnapshot {
    return this.#context.stateStore.getSnapshot();
  }

  subscribeState(listener: ConnectionStateListener): () => void {
    return this.#context.stateStore.subscribe(listener);
  }

  connect(): Promise<void> {
    if (this.#context.disposal !== undefined) {
      return Promise.reject(createDisposedError());
    }
    const reconnection: Promise<void> | undefined = this.#context.reconnection;

    if (reconnection !== undefined) {
      return reconnection;
    }

    if (this.#context.closing !== undefined) {
      return Promise.reject(
        new WebSocketClientError('NOT_CONNECTED', 'WebSocket client is closing.'),
      );
    }

    return this.#startConnection('connecting');
  }

  /**
   * Starts or reuses a connection attempt with its own stable generation identifier.
   *
   * @param state - Logical state to publish for a newly started attempt.
   * @returns A promise that settles when connection establishment completes.
   */
  #startConnection(state: 'connecting' | 'reconnecting'): Promise<void> {
    const current: ClientConnection | undefined = this.#context.connection;

    if (current !== undefined) {
      return current.pending ?? Promise.resolve();
    }

    const connection: ClientConnection = {
      generation: Symbol(),
      attempt: new ConnectionAttempt(this.#context.config.connectionTimeoutMs),
      pending: undefined,
      transport: undefined,
      unsubscribe: undefined,
    };

    const pending: Promise<void> = Promise.resolve().then((): Promise<void> =>
      this.#establishConnection(connection),
    );

    connection.pending = pending;

    this.#context.lifecycleGeneration = connection.generation;
    this.#context.connection = connection;

    this.#context.stateStore.update({
      state,
      connectedAt: null,
      bufferedAmount: 0,
    });

    return pending;
  }

  disconnect(): Promise<void> {
    const disposal: Promise<void> | undefined = this.#context.disposal;

    if (disposal !== undefined) {
      return this.getSnapshot().state === 'disposed' ? Promise.resolve() : disposal;
    }

    void this.#cancelReconnection();

    return this.#startDisconnection('closing');
  }

  #cancelReconnection(): Promise<void> {
    const reconnection: Promise<void> | undefined = this.#context.reconnection;

    if (reconnection === undefined) {
      return Promise.resolve();
    }

    this.#context.reconnection = undefined;

    return reconnection.catch((): void => {
      // The original reconnect() promise retains its rejection.
    });
  }

  /**
   * Invalidates the active connection and rejects its pending requests
   * before starting asynchronous physical transport closure.
   *
   * @param state - Logical state during closure.
   * @returns Shared promise for physical disconnection.
   */
  #startDisconnection(state: 'closing' | 'reconnecting'): Promise<void> {
    const closing: Promise<void> | undefined = this.#context.closing;

    if (closing !== undefined) {
      this.#context.stateStore.update({ state });

      return closing;
    }

    const connection: ClientConnection | undefined = this.#context.connection;

    if (connection === undefined) {
      if (this.#context.disposal !== undefined) {
        if (this.getSnapshot().state !== 'disconnected') {
          this.#context.stateStore.update({
            state: 'closing',
            connectedAt: null,
            bufferedAmount: 0,
          });
        }
      } else if (state === 'reconnecting' || this.getSnapshot().state === 'reconnecting') {
        this.#context.stateStore.update({
          state: state === 'reconnecting' ? 'reconnecting' : 'disconnected',
          connectedAt: null,
          bufferedAmount: 0,
        });
      }

      return Promise.resolve();
    }

    const establishment: Promise<void> =
      connection.pending?.catch((): void => {
        // The original connect() promise retains its rejection.
      }) ?? Promise.resolve();

    const pending: Promise<void> = Promise.resolve().then((): Promise<void> =>
      this.#completeDisconnection(connection, establishment),
    );

    this.#context.closing = pending;

    this.#context.connection = undefined;

    const failure: RequestConnectionFailure =
      this.#context.disposal === undefined ? 'CONNECTION_LOST' : 'CLIENT_DISPOSED';

    this.#context.stateStore.batch((): void => {
      this.#context.stateStore.update({
        state,
        connectedAt: null,
        bufferedAmount: 0,
      });

      this.#context.pendingRequests.rejectGeneration(
        connection.generation,
        failure,
        CONNECTION_FAILURE_MESSAGES[failure],
      );
    });

    connection.attempt.cancel();

    return pending;
  }

  async #completeDisconnection(
    connection: ClientConnection,
    establishment: Promise<void>,
  ): Promise<void> {
    await establishment;

    const unsubscribe: (() => void) | undefined = connection.unsubscribe;

    const transport: WebSocketTransport | undefined = connection.transport;

    connection.pending = undefined;
    connection.unsubscribe = undefined;
    connection.transport = undefined;

    safelyUnsubscribe(unsubscribe);

    let closeCode: number | null = null;

    try {
      if (transport !== undefined) {
        closeCode = await closeTransport(transport, this.#context.config.closingTimeoutMs);
      }
    } finally {
      this.#context.closing = undefined;

      this.#context.stateStore.update({
        state:
          this.#context.disposal !== undefined
            ? 'closing'
            : this.#context.reconnection === undefined
              ? 'disconnected'
              : 'reconnecting',
        connectedAt: null,
        bufferedAmount: 0,
        lastCloseCode: closeCode ?? this.getSnapshot().lastCloseCode,
      });
    }
  }

  reconnect(): Promise<void> {
    if (this.#context.disposal !== undefined) {
      return Promise.reject(createDisposedError());
    }
    const current: Promise<void> | undefined = this.#context.reconnection;

    if (current !== undefined) {
      return current;
    }

    if (this.#context.closing !== undefined) {
      return Promise.reject(
        new WebSocketClientError('NOT_CONNECTED', 'WebSocket client is closing.'),
      );
    }

    let closing: Promise<void> = Promise.resolve();

    const pending: Promise<void> = Promise.resolve().then((): Promise<void> =>
      this.#completeReconnection(pending, closing),
    );

    this.#context.lifecycleGeneration = Symbol();
    this.#context.reconnection = pending;

    closing = this.#startDisconnection('reconnecting');

    return pending;
  }

  async #completeReconnection(reconnection: Promise<void>, closing: Promise<void>): Promise<void> {
    try {
      await closing;

      if (!this.#isCurrentReconnection(reconnection)) {
        throw createReconnectionCancellationError();
      }

      await this.#startConnection('reconnecting');

      if (!this.#isCurrentReconnection(reconnection)) {
        throw createReconnectionCancellationError();
      }
    } catch (error: unknown) {
      if (!this.#isCurrentReconnection(reconnection)) {
        throw createReconnectionCancellationError();
      }

      throw error;
    } finally {
      if (this.#isCurrentReconnection(reconnection)) {
        this.#context.reconnection = undefined;

        if (this.#context.connection === undefined && this.#context.closing === undefined) {
          this.#context.stateStore.update({
            state: 'disconnected',
            connectedAt: null,
            bufferedAmount: 0,
          });
        }
      }
    }
  }

  #isCurrentReconnection(reconnection: Promise<void>): boolean {
    return this.#context.reconnection === reconnection;
  }

  dispose(): Promise<void> {
    const current: Promise<void> | undefined = this.#context.disposal;

    if (current !== undefined) {
      return current;
    }

    let closing: Promise<void> = Promise.resolve();
    let reconnection: Promise<void> = Promise.resolve();

    const pending: Promise<void> = Promise.resolve().then((): Promise<void> =>
      this.#completeDisposal(closing, reconnection),
    );

    this.#context.disposal = pending;

    reconnection = this.#cancelReconnection();

    closing = this.#startDisconnection('closing');

    return pending;
  }

  /**
   * Completes terminal disposal and releases any remaining request resources.
   *
   * @param closing - Outstanding physical closure.
   * @param reconnection - Cancelled reconnection operation.
   * @returns No value when terminal disposal completes.
   */
  async #completeDisposal(closing: Promise<void>, reconnection: Promise<void>): Promise<void> {
    try {
      await closing;
    } finally {
      await reconnection;

      this.#context.stateStore.batch((): void => {
        this.#context.pendingRequests.rejectAll(
          'CLIENT_DISPOSED',
          CONNECTION_FAILURE_MESSAGES.CLIENT_DISPOSED,
        );

        this.#context.stateStore.update({
          state: 'disposed',
          connectedAt: null,
          reconnectAttempt: 0,
          bufferedAmount: 0,
          nextReconnectAt: null,
        });
      });
    }
  }

  async #establishConnection(connection: ClientConnection): Promise<void> {
    try {
      const url: string = await resolveConnectionUrl(
        this.#context.config.url,
        connection.attempt.signal,
        connection.attempt.providerSignal,
      );

      if (connection.attempt.signal.aborted) {
        throw createConnectionAbortError(connection.attempt.signal);
      }

      let transport: WebSocketTransport;

      try {
        transport = this.#context.config.transportFactory(url, this.#context.config.protocols);
      } catch {
        throw createConnectionError();
      }

      connection.transport = transport;

      await this.#waitForTransport(connection, transport);
    } catch (error: unknown) {
      const failure: WebSocketClientError = connection.attempt.signal.aborted
        ? createConnectionAbortError(connection.attempt.signal)
        : error instanceof WebSocketClientError
          ? error
          : createConnectionError();

      this.#releaseConnection(connection);

      throw failure;
    }
  }

  #waitForTransport(connection: ClientConnection, transport: WebSocketTransport): Promise<void> {
    return new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
      const signal: AbortSignal = connection.attempt.signal;

      let deferredOpen: boolean = false;
      let handlingOpen: boolean = false;

      const hasDeferredOpen = (): boolean => deferredOpen;

      const fail = (error: WebSocketClientError, closeCode: number | null = null): void => {
        signal.removeEventListener('abort', handleAbort);

        this.#releaseConnection(connection, closeCode);

        reject(error);
      };

      const handleAbort = (): void => {
        fail(createConnectionAbortError(signal));
      };

      const handleOpen = (): void => {
        if (
          handlingOpen ||
          connection.pending === undefined ||
          !this.#isCurrentConnection(connection)
        ) {
          return;
        }

        if (connection.unsubscribe === undefined) {
          deferredOpen = true;

          return;
        }

        handlingOpen = true;

        if (signal.aborted) {
          handleAbort();

          return;
        }

        let bufferedAmount: number;

        try {
          bufferedAmount = transport.bufferedAmount;
        } catch {
          fail(createConnectionError());

          return;
        }

        if (!this.#isCurrentConnection(connection)) {
          return;
        }

        signal.removeEventListener('abort', handleAbort);

        connection.attempt.finish();

        connection.pending = undefined;

        this.#context.stateStore.update({
          state: 'connected',
          connectedAt: Date.now(),
          bufferedAmount,
        });

        resolve();
      };

      if (signal.aborted) {
        handleAbort();

        return;
      }

      signal.addEventListener('abort', handleAbort, {
        once: true,
      });

      try {
        const unsubscribe: () => void = transport.subscribe((event: TransportEvent): void => {
          if (!this.#isCurrentConnection(connection)) {
            return;
          }

          if (connection.pending === undefined) {
            if (event.type === 'close') {
              this.#releaseConnection(connection, event.code);
            } else if (event.type === 'error') {
              this.#releaseConnection(connection);
            }

            return;
          }

          switch (event.type) {
            case 'open':
              handleOpen();

              return;

            case 'error':
              fail(createConnectionError());

              return;

            case 'close':
              fail(createConnectionError(), event.code);

              return;

            case 'message':
              return;
          }
        });

        if (!this.#isCurrentConnection(connection)) {
          safelyUnsubscribe(unsubscribe);

          return;
        }

        connection.unsubscribe = unsubscribe;

        if (hasDeferredOpen()) {
          handleOpen();
        }
      } catch {
        fail(createConnectionError());
      }
    });
  }

  #isCurrentConnection(connection: ClientConnection | undefined): boolean {
    return this.#context.connection === connection;
  }

  /**
   * Invalidates one current connection and releases its requests and transport.
   *
   * @param connection - Connection being released.
   * @param closeCode - Reported close code when available.
   */
  #releaseConnection(connection: ClientConnection, closeCode: number | null = null): void {
    if (!this.#isCurrentConnection(connection)) {
      return;
    }

    const generation: symbol = this.#context.lifecycleGeneration;

    const reconnection: Promise<void> | undefined = this.#context.reconnection;

    this.#context.connection = undefined;

    connection.attempt.finish();

    connection.pending = undefined;

    const unsubscribe: (() => void) | undefined = connection.unsubscribe;

    const transport: WebSocketTransport | undefined = connection.transport;

    connection.unsubscribe = undefined;

    connection.transport = undefined;

    this.#context.stateStore.batch((): void => {
      // Make the logical invalidation visible to synchronous snapshot reads.
      // Delay observer notification until request and transport cleanup completes.
      this.#context.stateStore.update({
        state: reconnection === undefined ? 'disconnected' : 'reconnecting',
        connectedAt: null,
        bufferedAmount: 0,
      });

      this.#context.pendingRequests.rejectGeneration(
        connection.generation,
        'CONNECTION_LOST',
        CONNECTION_FAILURE_MESSAGES.CONNECTION_LOST,
      );

      safelyUnsubscribe(unsubscribe);

      if (transport !== undefined) {
        try {
          if (transport.readyState === 'connecting' || transport.readyState === 'open') {
            transport.close();
          }
        } catch {
          // A physical transport failure must not retain
          // an invalid logical connection.
        }
      }

      if (
        this.#context.lifecycleGeneration === generation &&
        this.#isCurrentConnection(undefined) &&
        this.#context.reconnection === reconnection &&
        this.#context.closing === undefined &&
        this.#context.disposal === undefined
      ) {
        this.#context.stateStore.update({
          state: reconnection === undefined ? 'disconnected' : 'reconnecting',
          connectedAt: null,
          bufferedAmount: 0,
          lastCloseCode: closeCode ?? this.getSnapshot().lastCloseCode,
        });
      }
    });
  }
}

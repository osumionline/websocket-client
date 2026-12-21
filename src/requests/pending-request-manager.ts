import type ConnectionStateStore from '../connection/connection-state-store.js';
import { WebSocketClientError } from '../errors/websocket-client-error.js';
import type { WebSocketClientErrorCode } from '../errors/websocket-client-error.js';
import { WebSocketRequestError } from '../errors/websocket-request-error.js';
import type { RequestDeliveryState } from '../errors/websocket-request-error.js';
import { PendingRequestRegistry } from './pending-request-registry.js';
import type { PendingRequestIdentity } from './pending-request-registry.js';
import type { RequestInterruptionCode, RequestLifetime } from './request-lifetime.js';
import type { RegisteredRequestDescriptor } from '../contracts/registered-contract.js';

/**
 * Read-only handle identifying one request and its eventual outcome.
 */
export interface PendingRequest extends PendingRequestIdentity {
  readonly descriptor: RegisteredRequestDescriptor;

  readonly promise: Promise<unknown>;
}

interface RegisteredRequest extends PendingRequestIdentity {
  readonly handle: PendingRequest;
  readonly lifetime: RequestLifetime;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: WebSocketRequestError) => void;
  deliveryState: RequestDeliveryState;
}

type RequestOutcome =
  | { readonly type: 'resolved'; readonly value: unknown }
  | { readonly type: 'rejected'; readonly error: WebSocketRequestError };

interface RequestSettlement {
  readonly entry: RegisteredRequest;
  readonly outcome: RequestOutcome;
}

/**
 * Coordinates pending request registration, delivery classification
 * and unique settlement.
 */
export class PendingRequestManager {
  readonly #registry: PendingRequestRegistry<RegisteredRequest>;
  readonly #stateStore: ConnectionStateStore;
  readonly #responsesInProgress: WeakSet<PendingRequest> = new WeakSet<PendingRequest>();

  /**
   * Initializes an empty request manager.
   *
   * @param capacity - Maximum number of pending requests.
   * @param stateStore - Store receiving pending request count changes.
   * @throws RangeError if the capacity is invalid.
   */
  constructor(capacity: number, stateStore: ConnectionStateStore) {
    this.#registry = new PendingRequestRegistry<RegisteredRequest>(capacity);
    this.#stateStore = stateStore;
  }

  /**
   * Returns the current number of registered requests.
   *
   * @returns Current number of registered requests.
   */
  get size(): number {
    return this.#registry.size;
  }

  /**
   * Checks whether the registry has reached its capacity.
   *
   * @returns Whether the pending request capacity has been reached.
   */
  get full(): boolean {
    return this.#registry.full;
  }

  /**
   * Checks whether an identifier is already registered.
   *
   * @param correlationId - Correlation identifier.
   * @returns Whether the identifier is in use.
   */
  has(correlationId: string): boolean {
    return this.#registry.has(correlationId);
  }

  /**
   * Retrieves the handle associated with an identifier and generation.
   *
   * @param correlationId - Correlation identifier.
   * @param generation - Connection generation.
   * @returns Matching request handle, if present.
   */
  get(correlationId: string, generation: symbol): PendingRequest | undefined {
    return this.#registry.get(correlationId, generation)?.handle;
  }

  /**
   * Registers a request before observing its deadline and cancellation.
   *
   * Registration failures and synchronous interruptions reject the returned promise.
   *
   * @param descriptor - Normalized descriptor for the expected replies.
   * @param correlationId - Previously allocated correlation identifier.
   * @param generation - Owning connection generation.
   * @param lifetime - Fresh request lifetime transferred exclusively to this manager.
   * @returns A handle whose promise represents the eventual request outcome.
   * @throws If the lifetime is already in use, has finished or observation fails unexpectedly.
   */
  register(
    descriptor: RegisteredRequestDescriptor,
    correlationId: string,
    generation: symbol,
    lifetime: RequestLifetime,
  ): PendingRequest {
    if (!lifetime.canStart) {
      throw new Error('Request lifetime is already in use or finished.');
    }

    let resolve!: (value: unknown) => void;
    let reject!: (error: WebSocketRequestError) => void;

    const promise: Promise<unknown> = new Promise<unknown>(
      (fulfill: (value: unknown) => void, fail: (error: WebSocketRequestError) => void): void => {
        resolve = fulfill;
        reject = fail;
      },
    );

    const handle: PendingRequest = Object.freeze({
      descriptor,
      correlationId,
      generation,
      promise,
    });

    const entry: RegisteredRequest = {
      correlationId,
      generation,
      handle,
      lifetime,
      resolve,
      reject,
      deliveryState: 'not-sent',
    };

    try {
      this.#registry.register(entry);
    } catch (error: unknown) {
      if (!(error instanceof WebSocketClientError)) {
        lifetime.finish();

        throw error;
      }

      this.#complete([
        {
          entry,
          outcome: {
            type: 'rejected',
            error: this.#failure(entry, error.code, error.message),
          },
        },
      ]);

      return handle;
    }

    try {
      lifetime.start((code: RequestInterruptionCode): void => {
        this.#settle(entry, {
          type: 'rejected',
          error: this.#interruptionError(entry, code),
        });
      });
    } catch (error: unknown) {
      // Unexpected internal observation failure must not retain an entry.
      if (this.#registry.remove(entry)) {
        lifetime.finish();
        this.#publishCount();
      }

      throw error;
    }

    this.#publishCount();

    return handle;
  }

  /**
   * Checks exact pending identity and settles any detected interruption.
   *
   * @param request - Exact handle returned by registration.
   * @returns Whether the request remains active after the interruption check.
   */
  checkActive(request: PendingRequest): boolean {
    const entry: RegisteredRequest | undefined = this.#find(request);

    if (entry === undefined || this.#settleInterruption(entry)) {
      return false;
    }

    return this.#find(request) === entry;
  }

  /**
   * Marks the request immediately before entering the transport send call.
   *
   * @param request - Exact handle returned by registration.
   * @param confirmCurrent - Optional internal connection check, evaluated after interruption.
   * @returns Whether a first send attempt may begin.
   */
  markSendAttempt(request: PendingRequest, confirmCurrent?: () => boolean): boolean {
    const entry: RegisteredRequest | undefined = this.#find(request);

    if (entry === undefined || this.#settleInterruption(entry)) {
      return false;
    }

    if (this.#find(request) !== entry || entry.deliveryState !== 'not-sent') {
      return false;
    }

    if (confirmCurrent !== undefined && !confirmCurrent()) {
      return false;
    }

    const current: RegisteredRequest | undefined = this.#find(request);

    if (current?.deliveryState !== 'not-sent' || current !== entry) {
      return false;
    }

    current.deliveryState = 'possibly-sent';

    return true;
  }

  /**
   * Checks whether a pending request can accept a response.
   *
   * @param request - Exact registered request handle.
   * @returns Whether the request is current, uninterrupted and possibly sent.
   */
  checkResponseEligible(request: PendingRequest): boolean {
    return this.#findResponseEligible(request) !== undefined;
  }

  /**
   * Runs synchronous response processing exclusively for one exact request handle.
   *
   * Nested response processing for the same handle is ignored. The claim is
   * released even when the trusted operation fails unexpectedly.
   *
   * @param request - Exact registered request handle.
   * @param process - Trusted synchronous response processing operation.
   * @returns Whether the operation accepted the response.
   * @throws If the trusted operation fails unexpectedly.
   */
  tryProcessResponse(request: PendingRequest, process: () => boolean): boolean {
    if (this.#responsesInProgress.has(request)) {
      return false;
    }

    this.#responsesInProgress.add(request);

    try {
      return this.checkResponseEligible(request) && process();
    } finally {
      this.#responsesInProgress.delete(request);
    }
  }

  /**
   * Completes an eligible request with an already validated response.
   *
   * @param request - Exact handle selected by response processing.
   * @param value - Validated response value.
   * @returns Whether the response was accepted.
   */
  resolve(request: PendingRequest, value: unknown): boolean {
    const entry: RegisteredRequest | undefined = this.#findResponseEligible(request);

    if (entry === undefined) {
      return false;
    }

    return this.#settle(entry, {
      type: 'resolved',
      value,
    });
  }

  /**
   * Rejects one response-eligible request with a sanitized response failure.
   *
   * Unlike general rejection, response rejection requires an attempted send.
   *
   * @param request - Exact handle selected by response processing.
   * @param code - Runtime response failure code.
   * @param message - Sanitized response failure description.
   * @returns Whether the response failure was accepted.
   */
  rejectResponse(
    request: PendingRequest,
    code: WebSocketClientErrorCode,
    message: string,
  ): boolean {
    const entry: RegisteredRequest | undefined = this.#findResponseEligible(request);

    if (entry === undefined) {
      return false;
    }

    return this.#settle(entry, {
      type: 'rejected',
      error: new WebSocketRequestError(code, message, entry.deliveryState, entry.correlationId),
    });
  }

  /**
   * Rejects one pending request, preserving its delivery classification.
   *
   * @param request - Exact registered request handle.
   * @param code - Runtime failure code.
   * @param message - Sanitized failure description.
   * @returns Whether this invocation settled the request.
   */
  reject(request: PendingRequest, code: WebSocketClientErrorCode, message: string): boolean {
    const entry: RegisteredRequest | undefined = this.#find(request);

    if (entry === undefined) {
      return false;
    }

    return this.#settle(entry, {
      type: 'rejected',
      error: this.#failure(entry, code, message),
    });
  }

  /**
   * Rejects all requests belonging to an invalidated connection.
   *
   * @param generation - Obsolete connection generation.
   * @param code - Runtime failure code.
   * @param message - Sanitized failure description.
   * @returns Number of requests detached and rejected.
   */
  rejectGeneration(generation: symbol, code: WebSocketClientErrorCode, message: string): number {
    return this.#rejectDetached(this.#registry.takeGeneration(generation), code, message);
  }

  /**
   * Rejects all currently registered requests.
   *
   * @param code - Runtime failure code.
   * @param message - Sanitized failure description.
   * @returns Number of requests detached and rejected.
   */
  rejectAll(code: WebSocketClientErrorCode, message: string): number {
    return this.#rejectDetached(this.#registry.takeAll(), code, message);
  }

  /**
   * Finds the entry only when its generation and immutable handle both match.
   *
   * @param request - Candidate request handle.
   * @returns The exact active entry, if present.
   */
  #find(request: PendingRequest): RegisteredRequest | undefined {
    const entry: RegisteredRequest | undefined = this.#registry.get(
      request.correlationId,
      request.generation,
    );

    return entry?.handle === request ? entry : undefined;
  }

  /**
   * Finds an exact request eligible for response settlement.
   *
   * Interruption takes precedence over response handling.
   *
   * @param request - Candidate request handle.
   * @returns The exact possibly-sent and uninterrupted entry, if present.
   */
  #findResponseEligible(request: PendingRequest): RegisteredRequest | undefined {
    const entry: RegisteredRequest | undefined = this.#find(request);

    if (entry === undefined || this.#settleInterruption(entry)) {
      return undefined;
    }

    if (entry.deliveryState !== 'possibly-sent' || this.#find(request) !== entry) {
      return undefined;
    }

    return entry;
  }

  /**
   * Builds a sanitized interruption error for the specified request.
   *
   * @param entry - Affected request entry.
   * @param code - Detected interruption code.
   * @returns Delivery-aware interruption error.
   */
  #interruptionError(
    entry: RegisteredRequest,
    code: RequestInterruptionCode,
  ): WebSocketRequestError {
    return new WebSocketRequestError(
      code,
      code === 'REQUEST_TIMEOUT'
        ? 'WebSocket request timed out.'
        : 'WebSocket request was cancelled.',
      entry.deliveryState,
      entry.correlationId,
    );
  }

  /**
   * Creates a failure, giving an already detected interruption precedence.
   *
   * @param entry - Affected request entry.
   * @param code - Proposed runtime error code.
   * @param message - Sanitized failure description.
   * @returns Delivery-aware request error.
   */
  #failure(
    entry: RegisteredRequest,
    code: WebSocketClientErrorCode,
    message: string,
  ): WebSocketRequestError {
    const interruption: RequestInterruptionCode | undefined = entry.lifetime.getInterruption();

    return interruption === undefined
      ? new WebSocketRequestError(code, message, entry.deliveryState, entry.correlationId)
      : this.#interruptionError(entry, interruption);
  }

  /**
   * Settles a request if its deadline or cancellation has already interrupted it.
   *
   * @param entry - Candidate active entry.
   * @returns Whether interruption was detected.
   */
  #settleInterruption(entry: RegisteredRequest): boolean {
    const interruption: RequestInterruptionCode | undefined = entry.lifetime.getInterruption();

    if (interruption === undefined) {
      return false;
    }

    this.#settle(entry, {
      type: 'rejected',
      error: this.#interruptionError(entry, interruption),
    });

    return true;
  }

  /**
   * Removes the exact entry and completes it at most once.
   *
   * @param entry - Candidate active entry.
   * @param outcome - Intended completion outcome.
   * @returns Whether this invocation removed and settled the entry.
   */
  #settle(entry: RegisteredRequest, outcome: RequestOutcome): boolean {
    if (!this.#registry.remove(entry)) {
      return false;
    }

    this.#complete([{ entry, outcome }]);

    return true;
  }

  /**
   * Prepares rejection of a batch already detached from the registry.
   *
   * @param entries - Detached entries.
   * @param code - Runtime failure code.
   * @param message - Sanitized failure description.
   * @returns Number of rejected entries.
   */
  #rejectDetached(
    entries: RegisteredRequest[],
    code: WebSocketClientErrorCode,
    message: string,
  ): number {
    const settlements: RequestSettlement[] = entries.map(
      (entry: RegisteredRequest): RequestSettlement => ({
        entry,
        outcome: {
          type: 'rejected',
          error: this.#failure(entry, code, message),
        },
      }),
    );

    this.#complete(settlements);

    return entries.length;
  }

  /**
   * Releases all detached lifetimes, publishes the count and settles promises.
   *
   * @param settlements - Entries exclusively owned by this completion operation.
   * @returns No value.
   */
  #complete(settlements: RequestSettlement[]): void {
    for (const { entry } of settlements) {
      entry.lifetime.finish();
    }

    try {
      this.#publishCount();
    } finally {
      for (const { entry, outcome } of settlements) {
        if (outcome.type === 'resolved') {
          entry.resolve(outcome.value);
        } else {
          entry.reject(outcome.error);
        }
      }
    }
  }

  /**
   * Publishes the live registry count rather than a previously captured count.
   *
   * @returns No value.
   */
  #publishCount(): void {
    this.#stateStore.update({
      pendingRequests: this.#registry.size,
    });
  }
}

import { WebSocketClientError } from '../errors/websocket-client-error.js';

export interface PendingRequestIdentity {
  readonly correlationId: string;
  readonly generation: symbol;
}

export class PendingRequestRegistry<TRequest extends PendingRequestIdentity> {
  readonly #capacity: number;
  readonly #requests: Map<string, TRequest> = new Map<string, TRequest>();

  constructor(capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new RangeError('Pending request capacity must be a positive safe integer.');
    }

    this.#capacity = capacity;
  }

  get size(): number {
    return this.#requests.size;
  }

  get full(): boolean {
    return this.size >= this.#capacity;
  }

  has(correlationId: string): boolean {
    return this.#requests.has(correlationId);
  }

  register(request: TRequest): void {
    if (this.has(request.correlationId)) {
      throw new WebSocketClientError(
        'CORRELATION_ID_COLLISION',
        'WebSocket request correlation identifier is already registered.',
      );
    }

    if (this.full) {
      throw new WebSocketClientError(
        'MAX_PENDING_REQUESTS',
        'Maximum number of pending WebSocket requests reached.',
      );
    }

    this.#requests.set(request.correlationId, request);
  }

  get(correlationId: string, generation: symbol): TRequest | undefined {
    const request: TRequest | undefined = this.#requests.get(correlationId);

    if (request === undefined || request.generation !== generation) {
      return undefined;
    }

    return request;
  }

  remove(request: TRequest): boolean {
    if (this.#requests.get(request.correlationId) !== request) {
      return false;
    }

    return this.#requests.delete(request.correlationId);
  }

  takeGeneration(generation: symbol): TRequest[] {
    const removed: TRequest[] = [];

    for (const [correlationId, request] of this.#requests) {
      if (request.generation === generation) {
        this.#requests.delete(correlationId);
        removed.push(request);
      }
    }

    return removed;
  }

  takeAll(): TRequest[] {
    const removed: TRequest[] = [...this.#requests.values()];

    this.#requests.clear();

    return removed;
  }
}

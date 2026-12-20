import { WebSocketClientError } from '../errors/websocket-client-error.js';

/**
 * Synchronous generator of fresh UUID version 4 correlation identifiers.
 *
 * @returns A UUID version 4 that has not deliberately been reused.
 */
export type CorrelationIdGenerator = () => string;

const MAX_GENERATION_ATTEMPTS: number = 8;
const MAX_RECENT_IDS: number = 1024;
const UUID_V4_PATTERN: RegExp =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/**
 * Generates a cryptographically secure UUID version 4.
 *
 * @returns A newly generated UUID version 4.
 * @throws If secure UUID generation is unavailable or fails.
 */
export function generateCorrelationId(): string {
  return globalThis.crypto.randomUUID();
}

function createGenerationError(): WebSocketClientError {
  return new WebSocketClientError(
    'CORRELATION_ID_GENERATION_FAILED',
    'WebSocket request correlation identifier generation failed.',
  );
}

export class CorrelationIdAllocator {
  readonly #generator: CorrelationIdGenerator;
  readonly #recent: Set<string> = new Set<string>();

  constructor(generator: CorrelationIdGenerator = generateCorrelationId) {
    this.#generator = generator;
  }

  get recentCount(): number {
    return this.#recent.size;
  }

  /**
   * Allocates an unused canonical UUID version 4 identifier.
   *
   * @param pending - Registry used to detect active identifier collisions.
   * @param beforeAttempt - Optional internal checkpoint before generation attempts.
   * @returns The allocated correlation identifier.
   * @throws WebSocketClientError if generation fails or collisions are exhausted.
   * @throws If the preparation checkpoint interrupts allocation.
   */
  allocate(pending: Pick<ReadonlyMap<string, unknown>, 'has'>, beforeAttempt?: () => void): string {
    for (let attempt: number = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
      beforeAttempt?.();

      const identifier: string = this.#generateCandidate();

      if (pending.has(identifier) || this.#recent.has(identifier)) {
        continue;
      }

      this.#remember(identifier);

      return identifier;
    }

    throw new WebSocketClientError(
      'CORRELATION_ID_COLLISION',
      'Unable to allocate an unused WebSocket request correlation identifier.',
    );
  }

  #generateCandidate(): string {
    let candidate: unknown;

    try {
      candidate = this.#generator();
    } catch {
      throw createGenerationError();
    }

    if (
      typeof candidate !== 'string' ||
      candidate.length !== 36 ||
      !UUID_V4_PATTERN.test(candidate)
    ) {
      throw createGenerationError();
    }

    return candidate.toLowerCase();
  }

  #remember(identifier: string): void {
    this.#recent.add(identifier);

    if (this.#recent.size <= MAX_RECENT_IDS) {
      return;
    }

    const oldest: string | undefined = this.#recent.values().next().value;

    if (oldest !== undefined) {
      this.#recent.delete(oldest);
    }
  }
}

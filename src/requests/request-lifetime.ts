/**
 * Internal reasons that can interrupt a pending request.
 */
export type RequestInterruptionCode = 'REQUEST_TIMEOUT' | 'REQUEST_CANCELLED';

/**
 * Receives the first detected request interruption.
 *
 * @param code - Interruption reason.
 * @returns No value.
 */
export type RequestInterruptionListener = (code: RequestInterruptionCode) => void;

type MonotonicClock = () => number;

/**
 * Reads the current monotonic time.
 *
 * @returns Monotonic timestamp in milliseconds.
 */
function monotonicNow(): number {
  return performance.now();
}

/**
 * Tracks a request deadline and local cancellation before final settlement.
 */
export class RequestLifetime {
  readonly #deadline: number;
  readonly #clock: MonotonicClock;

  #signal: AbortSignal | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #listener: RequestInterruptionListener | undefined;
  #finished: boolean = false;

  /**
   * Reacts to genuine cancellation of the isolated signal.
   *
   * @returns No value.
   */
  readonly #handleAbort: () => void = (): void => {
    if (this.#signal?.aborted === true) {
      this.#notify('REQUEST_CANCELLED');
    }
  };

  /**
   * Captures a deadline without scheduling a timer or invoking a callback.
   *
   * @param timeoutMs - Previously validated positive integer timeout in milliseconds.
   * @param signal - Optional caller-owned cancellation signal.
   * @param clock - Internal monotonic clock, replaceable for testing.
   */
  constructor(timeoutMs: number, signal?: AbortSignal, clock: MonotonicClock = monotonicNow) {
    this.#clock = clock;
    this.#deadline = clock() + timeoutMs;
    this.#signal = signal === undefined ? undefined : AbortSignal.any([signal]);
  }

  /**
   * Reports whether this lifetime can begin observation.
   *
   * @returns Whether observation has not started and the lifetime has not finished.
   */
  get canStart(): boolean {
    return !this.#finished && this.#listener === undefined;
  }

  /**
   * Checks for interruption independently of timer callback execution.
   *
   * @returns The current interruption reason, or undefined if active or finished.
   * @throws If the internal monotonic clock fails.
   */
  getInterruption(): RequestInterruptionCode | undefined {
    if (this.#finished) {
      return undefined;
    }

    if (this.#signal?.aborted === true) {
      return 'REQUEST_CANCELLED';
    }

    return this.#getInterruptionAt(this.#clock());
  }

  /**
   * Evaluates interruption after a monotonic clock reading.
   *
   * @param now - Monotonic timestamp in milliseconds.
   * @returns Detected interruption, or undefined if active or finished.
   */
  #getInterruptionAt(now: number): RequestInterruptionCode | undefined {
    if (this.#finished) {
      return undefined;
    }

    if (this.#signal?.aborted === true) {
      return 'REQUEST_CANCELLED';
    }

    return now >= this.#deadline ? 'REQUEST_TIMEOUT' : undefined;
  }

  /**
   * Starts interruption observation after the request has been registered.
   *
   * The listener may be invoked synchronously if interruption has already occurred.
   *
   * @param listener - Internal callback responsible for settling the request.
   * @returns No value.
   * @throws If observation has already started, the lifetime has finished
   * or the internal monotonic clock fails.
   */
  start(listener: RequestInterruptionListener): void {
    if (!this.canStart) {
      throw new Error('Request lifetime cannot be started again.');
    }

    this.#listener = listener;
    this.#signal?.addEventListener('abort', this.#handleAbort);

    this.#schedule();
  }

  /**
   * Stops interruption observation and releases associated resources.
   *
   * @returns No value.
   */
  finish(): void {
    this.#finished = true;
    this.#listener = undefined;

    if (this.#timer !== undefined) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    }

    this.#signal?.removeEventListener('abort', this.#handleAbort);
    this.#signal = undefined;
  }

  /**
   * Checks for interruption and schedules the remaining deadline interval
   * using a single monotonic clock reading.
   *
   * @returns No value.
   * @throws If the internal monotonic clock fails.
   */
  #schedule(): void {
    if (this.#listener === undefined) {
      return;
    }

    if (this.#signal?.aborted === true) {
      this.#notify('REQUEST_CANCELLED');
      return;
    }

    const now: number = this.#clock();

    if (this.#finished) {
      return;
    }

    const interruption: RequestInterruptionCode | undefined = this.#getInterruptionAt(now);

    if (interruption !== undefined) {
      this.#notify(interruption);
      return;
    }

    const remainingMs: number = Math.max(1, Math.ceil(this.#deadline - now));

    this.#timer = setTimeout((): void => {
      this.#timer = undefined;
      this.#schedule();
    }, remainingMs);
  }

  /**
   * Releases resources before invoking the interruption callback exactly once.
   *
   * @param code - Detected interruption reason.
   * @returns No value.
   */
  #notify(code: RequestInterruptionCode): void {
    const listener: RequestInterruptionListener | undefined = this.#listener;

    if (listener === undefined) {
      return;
    }

    this.finish();
    listener(code);
  }
}

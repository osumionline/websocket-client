/**
 * Optional controls applying to one request execution.
 */
export interface RequestOptions {
  /**
   * Overrides the default request timeout in milliseconds for this request.
   */
  readonly timeoutMs?: number;

  /**
   * Cancels local request execution without implying remote cancellation.
   */
  readonly signal?: AbortSignal;
}

/**
 * Validated request options with the configured timeout default applied.
 */
export interface NormalizedRequestOptions {
  readonly timeoutMs: number;

  readonly signal: AbortSignal | undefined;
}

const MAX_TIMEOUT_MS: number = 2147483647;

/**
 * Checks whether a timeout can be represented by native timers.
 *
 * @param value - Unvalidated timeout in milliseconds.
 * @returns Whether the timeout is a positive integer within the supported range.
 */
export default function isValidTimeout(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_TIMEOUT_MS
  );
}

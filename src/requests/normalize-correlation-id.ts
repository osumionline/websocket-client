const UUID_V4_PATTERN: RegExp =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/**
 * Validates and canonicalizes a UUID version 4 correlation identifier.
 *
 * @param value - Unvalidated identifier.
 * @returns Lowercase UUID version 4, or undefined if invalid.
 */
export default function normalizeCorrelationId(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length !== 36 || !UUID_V4_PATTERN.test(value)) {
    return undefined;
  }

  return value.toLowerCase();
}

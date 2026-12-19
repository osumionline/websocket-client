/**
 * Sanitized information about a contract validation failure.
 */
export interface ValidationIssue {
  /**
   * JSON Pointer locating the invalid value.
   *
   * An empty string identifies the root value.
   */
  readonly path: string;

  /**
   * Machine-readable validation issue identifier.
   */
  readonly code: string;

  /**
   * Sanitized human-readable description.
   */
  readonly message: string;
}

/**
 * Discriminated result of validating an unknown value.
 */
export type ValidationResult<T> =
  | {
      readonly valid: true;
      readonly value: T;
    }
  | {
      readonly valid: false;
      readonly issues: readonly ValidationIssue[];
    };

/**
 * Validates an unknown value without coercion or mutation.
 *
 * @param value - Unvalidated input.
 * @returns The original typed value or sanitized validation issues.
 */
export type MessageValidator<T> = (value: unknown) => ValidationResult<T>;

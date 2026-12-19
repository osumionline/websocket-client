import type { RegisteredValidator } from '../contracts/registered-contract.js';

/**
 * Checks the own data properties of a successful synchronous result.
 *
 * @param result - Unvalidated validator result.
 * @param input - Original value passed to the validator.
 * @returns Whether the validator accepted the original value.
 */
function isSuccessfulResult(result: unknown, input: unknown): boolean {
  if (
    typeof result !== 'object' ||
    result === null ||
    Array.isArray(result) ||
    result instanceof Promise
  ) {
    return false;
  }

  const validProperty: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
    result,
    'valid',
  );

  if (
    validProperty === undefined ||
    !Object.hasOwn(validProperty, 'value') ||
    validProperty.value !== true
  ) {
    return false;
  }

  const valueProperty: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
    result,
    'value',
  );

  if (valueProperty === undefined || !Object.hasOwn(valueProperty, 'value')) {
    return false;
  }

  const returnedValue: unknown = valueProperty.value;

  return Object.is(returnedValue, input);
}

/**
 * Discards the rejection of an unexpected asynchronous validator.
 *
 * @returns No replacement value.
 */
function ignoreRejection(): undefined {
  return undefined;
}

/**
 * Attempts to observe a rejected native promise without reading arbitrary
 * thenable properties or accepting an asynchronous validation result.
 *
 * @param result - Rejected validator result.
 */
function discardUnexpectedPromise(result: unknown): void {
  if (typeof result !== 'object' || result === null) {
    return;
  }

  try {
    void Promise.prototype.then.call(result, undefined, ignoreRejection);
  } catch {
    // Non-promises and incompatible promise objects cannot be observed this way.
  }
}

/**
 * Executes a synchronous validator and accepts only a successful result
 * preserving the original input.
 *
 * @param validator - Registered validator reference.
 * @param value - Unvalidated input.
 * @returns Whether the original input was accepted.
 */
export default function isMessageValid(validator: RegisteredValidator, value: unknown): boolean {
  let result: unknown;

  try {
    result = validator(value);

    if (isSuccessfulResult(result, value)) {
      return true;
    }
  } catch {
    // Do not expose arbitrary validator or result-inspection exceptions.
  }

  discardUnexpectedPromise(result);

  return false;
}

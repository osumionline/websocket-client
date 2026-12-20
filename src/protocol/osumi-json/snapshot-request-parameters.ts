import { WebSocketRequestError } from '../../errors/websocket-request-error.js';
import type { JsonObject, JsonValue } from '../json-value.js';

const MAX_JSON_DEPTH: number = 64;
const MAX_JSON_NODES: number = 32768;

const INVALID_VALUE: Error = new Error('Invalid JSON parameter value.');
const STRUCTURE_LIMIT: Error = new Error('JSON parameter structure limit exceeded.');
const BYTE_LIMIT: Error = new Error('JSON parameter byte limit exceeded.');

interface SnapshotBudget {
  remainingNodes: number;
  remainingBytes: number;
  readonly ancestors: Set<object>;
}

/**
 * Accounts for one JSON value at its current depth.
 *
 * @param budget - Remaining snapshot resources.
 * @param depth - Depth of the current value, starting at one.
 * @throws Error if a structural limit is exceeded.
 */
function consumeNode(budget: SnapshotBudget, depth: number): void {
  if (depth > MAX_JSON_DEPTH || budget.remainingNodes === 0) {
    throw STRUCTURE_LIMIT;
  }

  budget.remainingNodes -= 1;
}

/**
 * Accounts for a lower bound of the encoded JSON size.
 *
 * @param budget - Remaining snapshot resources.
 * @param bytes - Minimum additional encoded byte count.
 * @throws Error if the minimum size exceeds the configured limit.
 */
function consumeBytes(budget: SnapshotBudget, bytes: number): void {
  if (bytes > budget.remainingBytes) {
    throw BYTE_LIMIT;
  }

  budget.remainingBytes -= bytes;
}

/**
 * Reads an own data property without invoking a property accessor.
 *
 * @param source - Source object or array.
 * @param key - Expected property name.
 * @param enumerable - Required enumerability of the property.
 * @returns The captured property value.
 * @throws Error if the required data property is absent or invalid.
 */
function readOwnDataProperty(source: object, key: string, enumerable: boolean): unknown {
  const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(source, key);

  if (
    descriptor === undefined ||
    !Object.hasOwn(descriptor, 'value') ||
    descriptor.enumerable !== enumerable
  ) {
    throw INVALID_VALUE;
  }

  const value: unknown = descriptor.value;

  return value;
}

/**
 * Copies a dense JSON array without reading caller-owned accessors.
 *
 * @param source - Source array.
 * @param budget - Remaining snapshot resources.
 * @param depth - Depth of the array.
 * @returns The frozen independent array.
 * @throws Error if the array is invalid or exceeds a resource limit.
 */
function copyArray(source: object, budget: SnapshotBudget, depth: number): readonly JsonValue[] {
  if (Object.getPrototypeOf(source) !== Array.prototype) {
    throw INVALID_VALUE;
  }

  const length: unknown = readOwnDataProperty(source, 'length', false);

  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) {
    throw INVALID_VALUE;
  }

  if (length > budget.remainingNodes) {
    throw STRUCTURE_LIMIT;
  }

  const keys: (string | symbol)[] = Reflect.ownKeys(source);

  if (keys.length !== length + 1) {
    throw INVALID_VALUE;
  }

  consumeBytes(budget, 2 + Math.max(0, length - 1));

  const result: JsonValue[] = [];

  for (let index: number = 0; index < length; index += 1) {
    result.push(copyValue(readOwnDataProperty(source, String(index), true), budget, depth + 1));
  }

  return Object.freeze(result);
}

/**
 * Copies a plain data object into a frozen null-prototype object.
 *
 * @param source - Source object.
 * @param budget - Remaining snapshot resources.
 * @param depth - Depth of the object.
 * @returns The immutable JSON object.
 * @throws Error if a property is invalid, reserved or exceeds a limit.
 */
function copyObject(source: object, budget: SnapshotBudget, depth: number): JsonObject {
  const prototype: unknown = Object.getPrototypeOf(source);

  if (prototype !== Object.prototype && prototype !== null) {
    throw INVALID_VALUE;
  }

  const keys: (string | symbol)[] = Reflect.ownKeys(source);

  if (keys.length > budget.remainingNodes) {
    throw STRUCTURE_LIMIT;
  }

  consumeBytes(budget, 2 + Math.max(0, keys.length - 1));

  const result: Record<string, JsonValue> = {};

  Object.setPrototypeOf(result, null);

  for (const key of keys) {
    if (
      typeof key !== 'string' ||
      (depth === 1 && (key === 'requestId' || key === 'protocolVersion'))
    ) {
      throw INVALID_VALUE;
    }

    // Property name, quotation marks and colon.
    consumeBytes(budget, key.length + 3);

    const child: JsonValue = copyValue(readOwnDataProperty(source, key, true), budget, depth + 1);

    Object.defineProperty(result, key, {
      value: child,
      enumerable: true,
    });
  }

  return Object.freeze(result);
}

/**
 * Copies one JSON value while detecting cycles and enforcing resource limits.
 *
 * @param value - Unvalidated source value.
 * @param budget - Remaining snapshot resources.
 * @param depth - Depth of the value.
 * @returns The preserved primitive or immutable independent container.
 * @throws Error if the value cannot be safely represented.
 */
function copyValue(value: unknown, budget: SnapshotBudget, depth: number): JsonValue {
  consumeNode(budget, depth);

  if (value === null) {
    consumeBytes(budget, 4);

    return null;
  }

  if (typeof value === 'boolean') {
    consumeBytes(budget, value ? 4 : 5);

    return value;
  }

  if (typeof value === 'string') {
    consumeBytes(budget, value.length + 2);

    return value;
  }

  if (typeof value === 'number') {
    if (
      !Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)) ||
      Object.is(value, -0)
    ) {
      throw INVALID_VALUE;
    }

    consumeBytes(budget, String(value).length);

    return value;
  }

  if (typeof value !== 'object' || budget.ancestors.has(value)) {
    throw INVALID_VALUE;
  }

  budget.ancestors.add(value);

  try {
    return Array.isArray(value)
      ? copyArray(value, budget, depth)
      : copyObject(value, budget, depth);
  } finally {
    budget.ancestors.delete(value);
  }
}

/**
 * Captures a bounded immutable snapshot of Osumi JSON request parameters.
 *
 * @param parameters - Unvalidated application parameters.
 * @param maxOutgoingMessageBytes - Validated outgoing message byte limit.
 * @returns The independent immutable parameter object.
 * @throws WebSocketRequestError if the parameters are invalid or exceed a limit.
 */
export default function snapshotRequestParameters(
  parameters: unknown,
  maxOutgoingMessageBytes: number,
): JsonObject {
  try {
    if (typeof parameters !== 'object' || parameters === null || Array.isArray(parameters)) {
      throw INVALID_VALUE;
    }

    const budget: SnapshotBudget = {
      remainingNodes: MAX_JSON_NODES,
      remainingBytes: maxOutgoingMessageBytes,
      ancestors: new Set<object>([parameters]),
    };

    consumeNode(budget, 1);

    return copyObject(parameters, budget, 1);
  } catch (error: unknown) {
    if (error === BYTE_LIMIT) {
      throw new WebSocketRequestError(
        'MESSAGE_SIZE_LIMIT',
        'Outgoing request parameters exceed the configured byte limit.',
        'not-sent',
      );
    }

    if (error === STRUCTURE_LIMIT) {
      throw new WebSocketRequestError(
        'INVALID_REQUEST_PARAMETERS',
        'Request parameters exceed the supported JSON structure limits.',
        'not-sent',
      );
    }

    throw new WebSocketRequestError(
      'INVALID_REQUEST_PARAMETERS',
      'Request parameters must be safe JSON data without reserved metadata.',
      'not-sent',
    );
  }
}

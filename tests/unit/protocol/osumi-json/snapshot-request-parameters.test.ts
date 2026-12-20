import { describe, expect, it } from 'vitest';
import snapshotRequestParameters from '../../../../src/protocol/osumi-json/snapshot-request-parameters.js';
import type { JsonObject } from '../../../../src/protocol/json-value.js';
import type { WebSocketClientErrorCode } from '../../../../src/errors/websocket-client-error.js';
import { WebSocketRequestError } from '../../../../src/errors/websocket-request-error.js';

const DEFAULT_MAX_BYTES: number = 65536;

/**
 * Verifies that parameter snapshot preparation fails safely.
 *
 * @param parameters - Invalid parameter candidate.
 * @param code - Expected request error code.
 * @param maxBytes - Configured outgoing message byte limit.
 * @returns The verified request error.
 * @throws Error if preparation does not produce the expected error.
 */
function expectSnapshotFailure(
  parameters: unknown,
  code: WebSocketClientErrorCode = 'INVALID_REQUEST_PARAMETERS',
  maxBytes: number = DEFAULT_MAX_BYTES,
): WebSocketRequestError {
  try {
    snapshotRequestParameters(parameters, maxBytes);
  } catch (error: unknown) {
    if (!(error instanceof WebSocketRequestError)) {
      throw new Error('Expected a WebSocketRequestError.');
    }

    expect(error.code).toBe(code);
    expect(error.deliveryState).toBe('not-sent');
    expect(error.correlationId).toBeUndefined();

    return error;
  }

  throw new Error('Invalid parameters were unexpectedly accepted.');
}

describe('snapshotRequestParameters', (): void => {
  it('should create an independent deeply immutable JSON object', (): void => {
    const source: {
      id: string;
      nested: {
        value: number;
        enabled: boolean;
      };
      tags: (string | null)[];
    } = {
      id: '123',
      nested: {
        value: 1.25,
        enabled: true,
      },
      tags: ['example', null],
    };

    const snapshot: JsonObject = snapshotRequestParameters(source, DEFAULT_MAX_BYTES);

    expect(JSON.stringify(snapshot)).toBe(JSON.stringify(source));

    expect(snapshot).not.toBe(source);
    expect(snapshot.nested).not.toBe(source.nested);
    expect(snapshot.tags).not.toBe(source.tags);

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.nested)).toBe(true);
    expect(Object.isFrozen(snapshot.tags)).toBe(true);

    expect(Object.isFrozen(source)).toBe(false);
    expect(Object.isFrozen(source.nested)).toBe(false);
    expect(Object.isFrozen(source.tags)).toBe(false);

    source.id = 'modified';
    source.nested.value = 99;
    source.tags.push('another');

    expect(snapshot.id).toBe('123');

    expect(snapshot.nested).toEqual({
      value: 1.25,
      enabled: true,
    });

    expect(snapshot.tags).toEqual(['example', null]);
  });

  it('should preserve empty and null-prototype objects', (): void => {
    const source: object = {};

    Object.setPrototypeOf(source, null);

    const snapshot: JsonObject = snapshotRequestParameters(source, DEFAULT_MAX_BYTES);

    expect(Object.getPrototypeOf(snapshot)).toBeNull();
    expect(JSON.stringify(snapshot)).toBe('{}');
    expect(Array.isArray(snapshot)).toBe(false);
  });

  it('should reject reserved metadata only at the parameter root', (): void => {
    expectSnapshotFailure({
      requestId: 'unexpected',
    });

    expectSnapshotFailure({
      protocolVersion: 1,
    });

    const snapshot: JsonObject = snapshotRequestParameters(
      {
        nested: {
          requestId: 'application-value',
          protocolVersion: 3,
        },
      },
      DEFAULT_MAX_BYTES,
    );

    expect(snapshot.nested).toEqual({
      requestId: 'application-value',
      protocolVersion: 3,
    });
  });

  it('should preserve prototype-sensitive names as ordinary data', (): void => {
    const source: object = {};

    Object.defineProperty(source, '__proto__', {
      value: {
        example: true,
      },
      enumerable: true,
    });

    Object.defineProperty(source, 'constructor', {
      value: 'application-value',
      enumerable: true,
    });

    const snapshot: JsonObject = snapshotRequestParameters(source, DEFAULT_MAX_BYTES);

    expect(Object.getPrototypeOf(snapshot)).toBeNull();
    expect(Object.hasOwn(snapshot, '__proto__')).toBe(true);
    expect(Object.hasOwn(snapshot, 'constructor')).toBe(true);

    expect(JSON.stringify(snapshot)).toBe(
      '{"__proto__":{"example":true},"constructor":"application-value"}',
    );
  });

  it('should reject unsupported parameter roots and JSON values', (): void => {
    const candidates: unknown[] = [
      null,
      undefined,
      false,
      123,
      'parameters',
      [],
      new Date(),
      new Map<string, string>(),
      new Set<string>(),
      { value: undefined },
      { value: 1n },
      { value: Symbol('example') },
      { value: Number.NaN },
      { value: Number.POSITIVE_INFINITY },
      { value: Number.NEGATIVE_INFINITY },
      { value: Number.MAX_SAFE_INTEGER + 1 },
      { value: -0 },
      { nested: new Date() },
    ];

    for (const candidate of candidates) {
      expectSnapshotFailure(candidate);
    }
  });

  it('should reject accessors and properties that would be silently omitted', (): void => {
    let calls: number = 0;

    const accessor: object = {
      /**
       * Records unexpected execution of a parameter accessor.
       *
       * @returns A fixture value.
       */
      get value(): string {
        calls += 1;

        return 'example';
      },
    };

    const nonEnumerable: object = {};

    Object.defineProperty(nonEnumerable, 'hidden', {
      value: 'example',
      enumerable: false,
    });

    const symbolKey: object = {
      [Symbol('hidden')]: true,
    };

    const customSerialization: object = {
      /**
       * Records unexpected execution of a serialization hook.
       *
       * @returns A replacement value.
       */
      toJSON(): object {
        calls += 1;

        return {};
      },
    };

    expectSnapshotFailure(accessor);
    expectSnapshotFailure(nonEnumerable);
    expectSnapshotFailure(symbolKey);
    expectSnapshotFailure(customSerialization);

    expect(calls).toBe(0);
  });

  it('should reject sparse arrays and arrays with additional properties', (): void => {
    const sparse: unknown[] = new Array<unknown>(1);

    const additional: number[] = Object.assign([1], {
      extra: true,
    });

    const customPrototype: number[] = [1];

    Object.setPrototypeOf(customPrototype, null);

    expectSnapshotFailure({ values: sparse });
    expectSnapshotFailure({ values: additional });
    expectSnapshotFailure({ values: customPrototype });
  });

  it('should reject array accessors without invoking them', (): void => {
    const values: number[] = [1];

    let calls: number = 0;

    Object.defineProperty(values, '0', {
      /**
       * Records unexpected execution of an array accessor.
       *
       * @returns A fixture value.
       */
      get(): number {
        calls += 1;

        return 2;
      },
      enumerable: true,
    });

    expectSnapshotFailure({ values });
    expect(calls).toBe(0);
  });

  it('should duplicate shared references without accepting cycles', (): void => {
    const shared: object = {
      id: '123',
    };

    const snapshot: JsonObject = snapshotRequestParameters(
      {
        first: shared,
        second: shared,
      },
      DEFAULT_MAX_BYTES,
    );

    expect(snapshot.first).toEqual(snapshot.second);
    expect(snapshot.first).not.toBe(snapshot.second);
    expect(snapshot.first).not.toBe(shared);

    const cyclic: Record<string, unknown> = {};

    cyclic.self = cyclic;

    expectSnapshotFailure(cyclic);
  });

  it('should enforce the JSON depth limit inclusively', (): void => {
    let source: object = {};

    for (let index: number = 0; index < 63; index += 1) {
      source = {
        nested: source,
      };
    }

    expect(snapshotRequestParameters(source, DEFAULT_MAX_BYTES)).toBeDefined();

    expectSnapshotFailure({
      nested: source,
    });
  });

  it('should enforce the JSON node limit inclusively', (): void => {
    const values: null[] = new Array<null>(32766).fill(null);

    // One root object, one array and 32766 null values.
    const snapshot: JsonObject = snapshotRequestParameters({ values }, 1000000);

    expect(snapshot.values).toHaveLength(32766);

    values.push(null);

    expectSnapshotFailure({ values }, 'INVALID_REQUEST_PARAMETERS', 1000000);
  });

  it('should reject parameters exceeding the encoded size lower bound', (): void => {
    const source: object = {
      id: 'abc',
    };

    const size: number = JSON.stringify(source).length;

    expect(snapshotRequestParameters(source, size)).toEqual(source);

    expectSnapshotFailure(source, 'MESSAGE_SIZE_LIMIT', size - 1);
  });

  it('should leave exact UTF-8 size enforcement to the encoding stage', (): void => {
    const source: object = {
      id: 'é',
    };

    const lowerBound: number = JSON.stringify(source).length;

    const snapshot: JsonObject = snapshotRequestParameters(source, lowerBound);

    expect(snapshot.id).toBe('é');
  });

  it('should sanitize exceptions from unreadable parameter objects', (): void => {
    const revoked: {
      proxy: object;
      revoke: () => void;
    } = Proxy.revocable({}, {});

    revoked.revoke();

    expectSnapshotFailure(revoked.proxy);

    const unreadable: object = new Proxy(
      {},
      {
        /**
         * Simulates an arbitrary consumer exception during inspection.
         *
         * @throws WebSocketRequestError whenever keys are requested.
         */
        ownKeys(): never {
          throw new WebSocketRequestError(
            'CONNECTION_LOST',
            'Sensitive consumer information.',
            'possibly-sent',
            'unexpected-correlation',
          );
        },
      },
    );

    const error: WebSocketRequestError = expectSnapshotFailure(unreadable);

    expect(error.message).toBe(
      'Request parameters must be safe JSON data without reserved metadata.',
    );

    expect(error.cause).toBeUndefined();
  });
});

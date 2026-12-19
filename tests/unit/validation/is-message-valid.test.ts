import { describe, expect, it, vi } from 'vitest';
import isMessageValid from '../../../src/validation/is-message-valid.js';
import type { RegisteredValidator } from '../../../src/contracts/registered-contract.js';

describe('isMessageValid', (): void => {
  it('should accept a successful result preserving the original value', (): void => {
    const input: object = {
      id: '123',
    };

    const validator: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue({
      valid: true,
      value: input,
    });

    expect(isMessageValid(validator, input)).toBe(true);
    expect(validator).toHaveBeenCalledTimes(1);
    expect(validator).toHaveBeenCalledWith(input);
    expect(Object.isFrozen(input)).toBe(false);
  });

  it('should accept successful primitive and undefined values', (): void => {
    const values: unknown[] = [null, undefined, false, 123, 'example'];

    for (const value of values) {
      const validator: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue({
        valid: true,
        value,
      });

      expect(isMessageValid(validator, value)).toBe(true);
    }
  });

  it('should reject replacement and coerced values', (): void => {
    const input: object = {
      id: '123',
    };

    const replacement: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue({
      valid: true,
      value: { ...input },
    });

    const coerced: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue({
      valid: true,
      value: 123,
    });

    expect(isMessageValid(replacement, input)).toBe(false);
    expect(isMessageValid(coerced, '123')).toBe(false);
  });

  it('should reject unsuccessful and malformed validation results', (): void => {
    const input: object = {};

    const candidates: unknown[] = [
      undefined,
      null,
      true,
      'valid',
      [],
      {},
      { valid: false, issues: [] },
      { valid: false, value: input },
      { valid: 'true', value: input },
      { valid: 1, value: input },
      { valid: true },
      { value: input },
      Object.assign([], {
        valid: true,
        value: input,
      }),
    ];

    for (const result of candidates) {
      const validator: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue(result);

      expect(isMessageValid(validator, input)).toBe(false);
    }

    const missingValue: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue({
      valid: true,
    });

    expect(isMessageValid(missingValue, undefined)).toBe(false);
  });

  it('should reject inherited validation result properties', (): void => {
    const input: object = {};

    const result: unknown = Object.create({
      valid: true,
      value: input,
    });

    const validator: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue(result);

    expect(isMessageValid(validator, input)).toBe(false);
  });

  it('should not invoke result property accessors', (): void => {
    const input: object = {};

    let accessorCalls: number = 0;

    const validityAccessor: object = {
      /**
       * Records unexpected execution of a validity accessor.
       *
       * @returns A successful validation flag.
       */
      get valid(): boolean {
        accessorCalls += 1;

        return true;
      },

      value: input,
    };

    const valueAccessor: object = {
      valid: true,

      /**
       * Records unexpected execution of a value accessor.
       *
       * @returns The input value.
       */
      get value(): object {
        accessorCalls += 1;

        return input;
      },
    };

    const issuesAccessor: object = {
      valid: false,

      /**
       * Records unexpected execution of an issues accessor.
       *
       * @returns An empty issue collection.
       */
      get issues(): readonly unknown[] {
        accessorCalls += 1;

        return [];
      },
    };

    const candidates: object[] = [validityAccessor, valueAccessor, issuesAccessor];

    for (const result of candidates) {
      const validator: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue(result);

      expect(isMessageValid(validator, input)).toBe(false);
    }

    expect(accessorCalls).toBe(0);
  });

  it('should isolate validator exceptions and unreadable results', (): void => {
    const input: object = {};

    const throwing: RegisteredValidator = vi
      .fn<RegisteredValidator>()
      .mockImplementation((): never => {
        throw new Error('Unexpected consumer error.');
      });

    expect(isMessageValid(throwing, input)).toBe(false);

    const revoked: {
      proxy: object;
      revoke: () => void;
    } = Proxy.revocable({}, {});

    revoked.revoke();

    const unreadable: RegisteredValidator = vi
      .fn<RegisteredValidator>()
      .mockReturnValue(revoked.proxy);

    expect(isMessageValid(unreadable, input)).toBe(false);
  });

  it('should reject asynchronous results without awaiting them', (): void => {
    const input: object = {};

    const resolved: Promise<unknown> = Promise.resolve({
      valid: true,
      value: input,
    });

    const rejected: Promise<unknown> = Promise.reject(
      new Error('Unexpected asynchronous rejection.'),
    );

    const resolvedValidator: RegisteredValidator = vi
      .fn<RegisteredValidator>()
      .mockReturnValue(resolved);

    const rejectedValidator: RegisteredValidator = vi
      .fn<RegisteredValidator>()
      .mockReturnValue(rejected);

    expect(isMessageValid(resolvedValidator, input)).toBe(false);
    expect(isMessageValid(rejectedValidator, input)).toBe(false);
  });

  it('should not inspect arbitrary thenable properties', (): void => {
    let calls: number = 0;

    const result: object = {
      /**
       * Records unexpected thenable assimilation.
       *
       * @throws Error whenever the property is accessed.
       */
      get then(): never {
        calls += 1;

        throw new Error('Unexpected thenable access.');
      },
    };

    const validator: RegisteredValidator = vi.fn<RegisteredValidator>().mockReturnValue(result);

    expect(isMessageValid(validator, {})).toBe(false);
    expect(calls).toBe(0);
  });
});

import { describe, expectTypeOf, it } from 'vitest';
import type {
  ContractDescriptor,
  MessageValidator,
  RequestDescriptor,
  ValidationIssue,
  ValidationResult,
} from '../../../src/index.js';

interface ReadParameters {
  readonly id: string;
}

interface ReadResponse {
  readonly name: string;
}

interface DeleteParameters {
  readonly id: number;
}

type ReadDescriptor = RequestDescriptor<ReadParameters, ReadResponse>;

type DeleteDescriptor = RequestDescriptor<DeleteParameters, null>;

type IsAssignable<TSource, TTarget> = [TSource] extends [TTarget] ? true : false;

describe('Validation contracts', (): void => {
  it('should preserve typed values in successful validation results', (): void => {
    type Success = Extract<ValidationResult<ReadParameters>, { valid: true }>;

    type Failure = Extract<ValidationResult<ReadParameters>, { valid: false }>;

    expectTypeOf<Success['value']>().toEqualTypeOf<ReadParameters>();

    expectTypeOf<Failure['issues']>().toEqualTypeOf<readonly ValidationIssue[]>();
  });

  it('should validate unknown input and return a typed result', (): void => {
    type Validator = MessageValidator<ReadParameters>;

    expectTypeOf<Parameters<Validator>[0]>().toEqualTypeOf<unknown>();

    expectTypeOf<ReturnType<Validator>>().toEqualTypeOf<ValidationResult<ReadParameters>>();
  });
});

describe('Request descriptor contracts', (): void => {
  it('should preserve request parameters and successful reply payload types', (): void => {
    expectTypeOf<ReadDescriptor['request']['validateParameters']>().toEqualTypeOf<
      MessageValidator<ReadParameters>
    >();

    expectTypeOf<ReadDescriptor['successReplies'][number]['validatePayload']>().toEqualTypeOf<
      MessageValidator<ReadResponse>
    >();

    expectTypeOf<ReadDescriptor['errorReplies'][number]['validatePayload']>().toEqualTypeOf<
      MessageValidator<unknown>
    >();
  });

  it('should require at least one successful reply', (): void => {
    type EmptyRepliesAllowed = IsAssignable<readonly [], ReadDescriptor['successReplies']>;

    expectTypeOf<EmptyRepliesAllowed>().toEqualTypeOf<false>();
  });

  it('should allow heterogeneous request operations in one contract', (): void => {
    type RegisteredDescriptor = ContractDescriptor['requests'][number];

    expectTypeOf<IsAssignable<ReadDescriptor, RegisteredDescriptor>>().toEqualTypeOf<true>();

    expectTypeOf<IsAssignable<DeleteDescriptor, RegisteredDescriptor>>().toEqualTypeOf<true>();

    expectTypeOf<ContractDescriptor['profile']>().toEqualTypeOf<'osumi-json'>();
  });

  it('should distinguish incompatible typed request descriptors', (): void => {
    expectTypeOf<IsAssignable<ReadDescriptor, DeleteDescriptor>>().toEqualTypeOf<false>();

    expectTypeOf<IsAssignable<DeleteDescriptor, ReadDescriptor>>().toEqualTypeOf<false>();
  });
});

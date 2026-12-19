import type { MessageValidator } from '../validation/validation-result.js';

/**
 * Metadata and complete-envelope validation for a correlated message.
 */
interface CorrelatedMessageDescriptor {
  /**
   * Stable message identity within the contract.
   */
  readonly messageId: string;

  /**
   * Application-level operation discriminator.
   */
  readonly action: string;

  /**
   * Expected application protocol version.
   */
  readonly protocolVersion: number;

  /**
   * JSON Pointer locating the correlation identifier in the complete envelope.
   */
  readonly correlationPointer: string;

  /**
   * Validates the complete message, including protocol metadata.
   */
  readonly validateEnvelope: MessageValidator<unknown>;
}

/**
 * Describes the outgoing message of a request-response operation.
 */
export interface RequestMessageDescriptor<
  TRequest extends object,
> extends CorrelatedMessageDescriptor {
  /**
   * Validates public application parameters before protocol metadata is added.
   */
  readonly validateParameters: MessageValidator<TRequest>;
}

/**
 * Describes an expected application-level reply and its payload validation.
 */
export interface ReplyMessageDescriptor<TPayload> extends CorrelatedMessageDescriptor {
  /**
   * Validates the payload extracted by the communication profile.
   */
  readonly validatePayload: MessageValidator<TPayload>;
}

/**
 * Describes a typed request-response operation and its supported reply variants.
 */
export interface RequestDescriptor<TRequest extends object, TResponse> {
  /**
   * Stable operation identity within the registered contract.
   */
  readonly operationId: string;

  /**
   * Outgoing request message.
   */
  readonly request: RequestMessageDescriptor<TRequest>;

  /**
   * Expected successful replies.
   *
   * At least one successful reply must be declared.
   */
  readonly successReplies: readonly [
    ReplyMessageDescriptor<TResponse>,
    ...ReplyMessageDescriptor<TResponse>[],
  ];

  /**
   * Supported application-level error replies.
   *
   * Native dispatcher errors are handled separately by the communication profile.
   */
  readonly errorReplies: readonly ReplyMessageDescriptor<unknown>[];
}

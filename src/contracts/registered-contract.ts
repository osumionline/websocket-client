/**
 * Callable validator whose runtime result has not yet been verified.
 */
export type RegisteredValidator = (value: unknown) => unknown;

/**
 * Immutable metadata shared by registered correlated messages.
 */
export interface RegisteredMessageMetadata {
  readonly messageId: string;
  readonly action: string;
  readonly protocolVersion: number;
  readonly correlationPointer: string;
  readonly validateEnvelope: RegisteredValidator;
}

/**
 * Immutable metadata and validators for an outgoing request.
 */
export interface RegisteredRequestMessage extends RegisteredMessageMetadata {
  readonly validateParameters: RegisteredValidator;
}

/**
 * Immutable metadata and validators for an expected reply.
 */
export interface RegisteredReplyMessage extends RegisteredMessageMetadata {
  readonly validatePayload: RegisteredValidator;
}

/**
 * Immutable representation of a registered request operation.
 */
export interface RegisteredRequestDescriptor {
  readonly operationId: string;
  readonly request: RegisteredRequestMessage;
  readonly successReplies: readonly RegisteredReplyMessage[];
  readonly errorReplies: readonly RegisteredReplyMessage[];
}

/**
 * Immutable representation of a registered application contract.
 */
export interface RegisteredContractDescriptor {
  readonly id: string;
  readonly version: string;
  readonly profile: 'osumi-json';
  readonly requests: readonly RegisteredRequestDescriptor[];
}

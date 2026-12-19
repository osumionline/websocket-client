import { WebSocketConfigurationError } from '../errors/websocket-configuration-error.js';
import type {
  RegisteredContractDescriptor,
  RegisteredMessageMetadata,
  RegisteredReplyMessage,
  RegisteredRequestDescriptor,
  RegisteredRequestMessage,
  RegisteredValidator,
} from './registered-contract.js';

const MAX_CONTRACT_REQUESTS: number = 1024;
const MAX_REQUEST_REPLIES: number = 32;
const MAX_METADATA_LENGTH: number = 1024;

const REQUEST_CORRELATION_POINTER: string = '/data/requestId';
const REPLY_CORRELATION_POINTER: string = '/meta/requestId';

/**
 * Creates a configuration error for an invalid contract.
 *
 * @param message - Safe description of the configuration problem.
 * @returns The corresponding configuration error.
 */
function invalidContract(message: string): WebSocketConfigurationError {
  return new WebSocketConfigurationError('contract', message);
}

/**
 * Checks whether a descriptor value is an array.
 *
 * @param value - Unvalidated descriptor value.
 * @returns Whether the value is an array.
 * @throws WebSocketConfigurationError if the value cannot be inspected.
 */
function isDescriptorArray(value: unknown): value is readonly unknown[] {
  try {
    return Array.isArray(value);
  } catch {
    throw invalidContract('Contract contains an unreadable array.');
  }
}

/**
 * Checks that a descriptor node is a non-array object.
 *
 * @param value - Unvalidated descriptor node.
 * @returns The descriptor object.
 * @throws WebSocketConfigurationError if the node is invalid.
 */
function readRecord(value: unknown): object {
  if (typeof value !== 'object' || value === null || isDescriptorArray(value)) {
    throw invalidContract('Contract descriptor nodes must be objects.');
  }

  return value;
}

/**
 * Reads an own data property without invoking an accessor.
 *
 * @param record - Descriptor object containing the property.
 * @param key - Expected property name.
 * @returns The unvalidated property value.
 * @throws WebSocketConfigurationError if the property is missing or unreadable.
 */
function readProperty(record: object, key: string): unknown {
  let descriptor: PropertyDescriptor | undefined;

  try {
    descriptor = Object.getOwnPropertyDescriptor(record, key);
  } catch {
    throw invalidContract('Contract descriptor property could not be read.');
  }

  if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
    throw invalidContract('Contract descriptor properties must be own data properties.');
  }

  const value: unknown = descriptor.value;

  return value;
}

/**
 * Copies a bounded, dense descriptor array without invoking its iterator.
 *
 * @param value - Unvalidated descriptor array.
 * @param maxLength - Maximum permitted number of entries.
 * @returns An independent array of unvalidated entries.
 * @throws WebSocketConfigurationError if the array is invalid.
 */
function readList(value: unknown, maxLength: number): readonly unknown[] {
  if (!isDescriptorArray(value)) {
    throw invalidContract('Contract descriptor collections must be arrays.');
  }

  const length: unknown = readProperty(value, 'length');

  if (
    typeof length !== 'number' ||
    !Number.isSafeInteger(length) ||
    length < 0 ||
    length > maxLength
  ) {
    throw invalidContract('Contract descriptor collection exceeds its limit.');
  }

  const entries: unknown[] = [];

  for (let index: number = 0; index < length; index += 1) {
    entries.push(readProperty(value, String(index)));
  }

  return entries;
}

/**
 * Validates a required contract metadata string.
 *
 * @param value - Unvalidated metadata value.
 * @param field - Expected metadata field name.
 * @returns The original validated string.
 * @throws WebSocketConfigurationError if the string is invalid.
 */
function readIdentifier(value: unknown, field: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_METADATA_LENGTH ||
    value.trim() !== value
  ) {
    throw invalidContract(`Invalid contract descriptor ${field}.`);
  }

  return value;
}

/**
 * Checks whether a value has the callable shape of a validator.
 *
 * @param value - Unvalidated validator reference.
 * @returns Whether the value is a function.
 */
function isValidator(value: unknown): value is RegisteredValidator {
  return typeof value === 'function';
}

/**
 * Preserves a validator reference without invoking it.
 *
 * @param value - Unvalidated validator reference.
 * @returns The callable validator.
 * @throws WebSocketConfigurationError if the value is not a function.
 */
function readValidator(value: unknown): RegisteredValidator {
  if (!isValidator(value)) {
    throw invalidContract('Contract message validators must be functions.');
  }

  return value;
}

/**
 * Normalizes metadata shared by requests and replies.
 *
 * @param record - Source message descriptor.
 * @param expectedPointer - Correlation pointer required by the profile.
 * @returns Validated message metadata.
 * @throws WebSocketConfigurationError if any metadata is invalid.
 */
function readMetadata(record: object, expectedPointer: string): RegisteredMessageMetadata {
  const protocolVersion: unknown = readProperty(record, 'protocolVersion');

  if (
    typeof protocolVersion !== 'number' ||
    !Number.isSafeInteger(protocolVersion) ||
    protocolVersion < 1
  ) {
    throw invalidContract('Contract protocol versions must be positive safe integers.');
  }

  const pointer: unknown = readProperty(record, 'correlationPointer');

  if (pointer !== expectedPointer) {
    throw invalidContract('Contract message has an unsupported correlation pointer.');
  }

  return {
    messageId: readIdentifier(readProperty(record, 'messageId'), 'messageId'),
    action: readIdentifier(readProperty(record, 'action'), 'action'),
    protocolVersion,
    correlationPointer: expectedPointer,
    validateEnvelope: readValidator(readProperty(record, 'validateEnvelope')),
  };
}

/**
 * Creates an unambiguous key for a message discriminator.
 *
 * @param action - Application-level message action.
 * @param protocolVersion - Application protocol version.
 * @returns A key identifying the action and version combination.
 */
function discriminatorKey(action: string, protocolVersion: number): string {
  return `${String(protocolVersion)}:${action}`;
}

/**
 * Normalizes a collection of replies of the same kind.
 *
 * @param values - Unvalidated reply descriptors.
 * @param messageIds - Message identities already used by the operation.
 * @returns An immutable collection of registered replies.
 * @throws WebSocketConfigurationError if a reply is invalid or ambiguous.
 */
function normalizeReplies(
  values: readonly unknown[],
  messageIds: Set<string>,
): readonly RegisteredReplyMessage[] {
  const replies: RegisteredReplyMessage[] = [];
  const discriminators: Set<string> = new Set<string>();

  for (const value of values) {
    const record: object = readRecord(value);

    const reply: RegisteredReplyMessage = Object.freeze({
      ...readMetadata(record, REPLY_CORRELATION_POINTER),
      validatePayload: readValidator(readProperty(record, 'validatePayload')),
    });

    const key: string = discriminatorKey(reply.action, reply.protocolVersion);

    if (messageIds.has(reply.messageId)) {
      throw invalidContract('Duplicate message identity in request operation.');
    }

    if (discriminators.has(key)) {
      throw invalidContract('Ambiguous reply message discriminator.');
    }

    messageIds.add(reply.messageId);
    discriminators.add(key);
    replies.push(reply);
  }

  return Object.freeze(replies);
}

/**
 * Creates an immutable snapshot of a request operation.
 *
 * @param record - Source request descriptor.
 * @returns The normalized request operation.
 * @throws WebSocketConfigurationError if the operation is invalid.
 */
function normalizeRequest(record: object): RegisteredRequestDescriptor {
  const operationId: string = readIdentifier(readProperty(record, 'operationId'), 'operationId');

  const requestRecord: object = readRecord(readProperty(record, 'request'));

  const request: RegisteredRequestMessage = Object.freeze({
    ...readMetadata(requestRecord, REQUEST_CORRELATION_POINTER),
    validateParameters: readValidator(readProperty(requestRecord, 'validateParameters')),
  });

  const successValues: readonly unknown[] = readList(
    readProperty(record, 'successReplies'),
    MAX_REQUEST_REPLIES,
  );

  const errorValues: readonly unknown[] = readList(
    readProperty(record, 'errorReplies'),
    MAX_REQUEST_REPLIES,
  );

  if (successValues.length === 0) {
    throw invalidContract('Request operations must declare at least one successful reply.');
  }

  if (successValues.length + errorValues.length > MAX_REQUEST_REPLIES) {
    throw invalidContract('Request operation exceeds its reply limit.');
  }

  const messageIds: Set<string> = new Set<string>([request.messageId]);

  const successReplies: readonly RegisteredReplyMessage[] = normalizeReplies(
    successValues,
    messageIds,
  );

  const errorReplies: readonly RegisteredReplyMessage[] = normalizeReplies(errorValues, messageIds);

  return Object.freeze({
    operationId,
    request,
    successReplies,
    errorReplies,
  });
}

/**
 * Registers a fixed application contract and resolves operations by their
 * exact original descriptor identity.
 */
export default class ContractRegistry {
  readonly #snapshot: RegisteredContractDescriptor;

  readonly #requestsBySource: WeakMap<object, RegisteredRequestDescriptor> = new WeakMap<
    object,
    RegisteredRequestDescriptor
  >();

  /**
   * Validates and registers an immutable snapshot of a contract.
   *
   * @param contract - Unvalidated application contract descriptor.
   * @throws WebSocketConfigurationError if the contract is invalid or ambiguous.
   */
  constructor(contract: unknown) {
    const record: object = readRecord(contract);

    const id: string = readIdentifier(readProperty(record, 'id'), 'id');

    const version: string = readIdentifier(readProperty(record, 'version'), 'version');

    if (readProperty(record, 'profile') !== 'osumi-json') {
      throw invalidContract('Unsupported contract communication profile.');
    }

    const sources: readonly unknown[] = readList(
      readProperty(record, 'requests'),
      MAX_CONTRACT_REQUESTS,
    );

    const requests: RegisteredRequestDescriptor[] = [];
    const operationIds: Set<string> = new Set<string>();
    const discriminators: Set<string> = new Set<string>();

    for (const value of sources) {
      const source: object = readRecord(value);

      if (this.#requestsBySource.has(source)) {
        throw invalidContract('Duplicate request descriptor registration.');
      }

      const request: RegisteredRequestDescriptor = normalizeRequest(source);

      const key: string = discriminatorKey(request.request.action, request.request.protocolVersion);

      if (operationIds.has(request.operationId)) {
        throw invalidContract('Duplicate request operation identity.');
      }

      if (discriminators.has(key)) {
        throw invalidContract('Ambiguous request message discriminator.');
      }

      operationIds.add(request.operationId);
      discriminators.add(key);

      this.#requestsBySource.set(source, request);
      requests.push(request);
    }

    this.#snapshot = Object.freeze({
      id,
      version,
      profile: 'osumi-json',
      requests: Object.freeze(requests),
    });
  }

  /**
   * Provides the immutable registered contract.
   *
   * @returns The registered contract snapshot.
   */
  get snapshot(): RegisteredContractDescriptor {
    return this.#snapshot;
  }

  /**
   * Resolves an operation using its exact original descriptor identity.
   *
   * @param descriptor - Candidate request descriptor.
   * @returns The registered operation or undefined if it is not registered.
   */
  getRequest(descriptor: unknown): RegisteredRequestDescriptor | undefined {
    if (typeof descriptor !== 'object' || descriptor === null) {
      return undefined;
    }

    return this.#requestsBySource.get(descriptor);
  }
}

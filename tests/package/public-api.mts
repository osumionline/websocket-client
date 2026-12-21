import * as api from '@osumi/websocket-client';
import type {
  ConnectionSnapshot,
  ConnectionState,
  ConnectionStateListener,
  CorrelationIdGenerator,
  RequestDeliveryState,
  TransportEvent,
  TransportListener,
  TransportReadyState,
  WebSocketClientConfig,
  WebSocketClientErrorCode,
  WebSocketConfigurationField,
  WebSocketTransport,
  WebSocketTransportFactory,
  WebSocketUrlProvider,
  RequestOptions,
  ContractDescriptor,
  MessageValidator,
  ReplyMessageDescriptor,
  RequestDescriptor,
  RequestMessageDescriptor,
  ValidationIssue,
  ValidationResult,
} from '@osumi/websocket-client';

function check(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

class ConsumerTransport implements WebSocketTransport {
  #state: TransportReadyState = 'connecting';
  readonly #listeners: Set<TransportListener> = new Set();

  readonly bufferedAmount: number = 0;
  readonly sentMessages: string[] = [];

  constructor() {
    queueMicrotask((): void => {
      this.#state = 'open';
      this.#emit({ type: 'open' });
    });
  }

  get readyState(): TransportReadyState {
    return this.#state;
  }

  get listenerCount(): number {
    return this.#listeners.size;
  }

  /**
   * Records an outgoing fixture message.
   *
   * @param data - Encoded message to submit.
   * @throws Error if the transport is not open.
   */
  send(data: string): void {
    if (this.#state !== 'open') {
      throw new Error('Consumer transport is not open.');
    }

    this.sentMessages.push(data);
  }

  close(code: number = 1000): void {
    this.#state = 'closed';
    this.#emit({ type: 'close', code, wasClean: true });
  }

  subscribe(listener: TransportListener): () => void {
    this.#listeners.add(listener);

    return (): void => {
      this.#listeners.delete(listener);
    };
  }

  #emit(event: TransportEvent): void {
    for (const listener of [...this.#listeners]) {
      listener(event);
    }
  }
}

const exportedNames: string[] = Object.keys(api).sort();

check(
  exportedNames.join(',') ===
    'VERSION,WebSocketClient,WebSocketClientError,WebSocketConfigurationError,WebSocketRequestError,createNativeWebSocketTransport',
  'Unexpected public runtime exports.',
);

const version: string = api.VERSION;
const nativeFactory: WebSocketTransportFactory = api.createNativeWebSocketTransport;

check(version.length > 0, 'The public version is missing.');
check(typeof nativeFactory === 'function', 'The native transport factory is missing.');

const transports: ConsumerTransport[] = [];

const provider: WebSocketUrlProvider = (signal: AbortSignal): string => {
  check(!signal.aborted, 'The URL provider received an aborted signal.');

  return 'ws://example.invalid/socket';
};

const factory: WebSocketTransportFactory = (
  url: string,
  protocols?: readonly string[],
): WebSocketTransport => {
  check(url === 'ws://example.invalid/socket', 'Unexpected connection URL.');
  check(protocols?.join(',') === 'osumi-test', 'Unexpected WebSocket subprotocols.');

  const transport: ConsumerTransport = new ConsumerTransport();

  transports.push(transport);

  return transport;
};

let correlationGeneratorCalls: number = 0;

/**
 * Generates a controlled identifier and records any unexpected execution.
 *
 * @returns A deterministic UUID version 4.
 */
const correlationIdGenerator: CorrelationIdGenerator = (): string => {
  correlationGeneratorCalls += 1;

  return '00000000-0000-4000-8000-000000000001';
};

const config: WebSocketClientConfig = {
  url: provider,
  protocols: ['osumi-test'],
  transportFactory: factory,
  maxPendingRequests: 2,
  correlationIdGenerator,
  requestTimeoutMs: 1500,
  maxOutgoingMessageBytes: 8192,
  maxBufferedOutgoingBytes: 32768,
};

const client: api.WebSocketClient = new api.WebSocketClient(config);
const states: ConnectionState[] = [];

const listener: ConnectionStateListener = (snapshot: ConnectionSnapshot): void => {
  states.push(snapshot.state);
};

const unsubscribe: () => void = client.subscribeState(listener);

try {
  check(transports.length === 0, 'The constructor created a transport.');
  check(client.getSnapshot().state === 'disconnected', 'Unexpected initial state.');

  const first: Promise<void> = client.connect();

  check(first === client.connect(), 'Concurrent connections were not shared.');

  await first;

  check(client.getSnapshot().ready, 'The connection is not ready.');
  check(transports.length === 1, 'Expected one transport.');

  await client.reconnect();

  check(client.getSnapshot().state === 'connected', 'Reconnection failed.');
  check(transports.length === 2, 'Expected a replacement transport.');

  await client.disconnect();

  check(client.getSnapshot().state === 'disconnected', 'Disconnection failed.');
  check(client.getSnapshot().lastCloseCode === 1000, 'Unexpected close code.');

  await client.connect();
  await client.dispose();

  check(client.getSnapshot().state === 'disposed', 'Disposal failed.');
  check(correlationGeneratorCalls === 0, 'Lifecycle operations generated a request identifier.');
  check(transports.length === 3, 'Unexpected number of transports.');
  check(
    transports.every(
      (transport: ConsumerTransport): boolean =>
        transport.readyState === 'closed' && transport.listenerCount === 0,
    ),
    'A transport was not closed or released.',
  );

  check(states[0] === 'disconnected', 'The initial notification is missing.');
  check(states.includes('reconnecting'), 'The reconnecting notification is missing.');
  check(states.at(-1) === 'disposed', 'The terminal notification is missing.');

  const expectedCode: WebSocketClientErrorCode = 'CLIENT_DISPOSED';
  let disposedError: unknown;

  try {
    await client.connect();
  } catch (error: unknown) {
    disposedError = error;
  }

  check(
    disposedError instanceof api.WebSocketClientError && disposedError.code === expectedCode,
    'A disposed client did not reject with the public error type.',
  );
} finally {
  unsubscribe();
  await client.dispose();
}

const expectedField: WebSocketConfigurationField = 'url';
let configurationError: unknown;

try {
  new api.WebSocketClient({ url: 'http://example.invalid/socket' });
} catch (error: unknown) {
  configurationError = error;
}

check(
  configurationError instanceof api.WebSocketConfigurationError &&
    configurationError instanceof api.WebSocketClientError &&
    configurationError.field === expectedField &&
    configurationError.code === 'INVALID_CONFIGURATION',
  'The public configuration error hierarchy is incorrect.',
);

const requestDeliveryState: RequestDeliveryState = 'possibly-sent';
const requestCorrelationId: string = '00000000-0000-4000-8000-000000000001';

const requestError: api.WebSocketRequestError = new api.WebSocketRequestError(
  'REQUEST_TIMEOUT',
  'WebSocket request timed out.',
  requestDeliveryState,
  requestCorrelationId,
);

check(
  requestError instanceof api.WebSocketClientError &&
    requestError.code === 'REQUEST_TIMEOUT' &&
    requestError.deliveryState === requestDeliveryState &&
    requestError.correlationId === requestCorrelationId,
  'The public request error contract is incorrect.',
);

const requestController: AbortController = new AbortController();

const requestOptions: RequestOptions = {
  timeoutMs: 750,
  signal: requestController.signal,
};

const defaultRequestOptions: RequestOptions = {};

check(
  requestOptions.timeoutMs === 750 &&
    requestOptions.signal === requestController.signal &&
    defaultRequestOptions.timeoutMs === undefined &&
    defaultRequestOptions.signal === undefined,
  'The public request options contract is incorrect.',
);

const invalidOptionsCode: WebSocketClientErrorCode = 'INVALID_REQUEST_OPTIONS';

const invalidOptionsError: api.WebSocketRequestError = new api.WebSocketRequestError(
  invalidOptionsCode,
  'Invalid request options.',
  'not-sent',
);

check(
  invalidOptionsError.code === invalidOptionsCode &&
    invalidOptionsError.deliveryState === 'not-sent' &&
    invalidOptionsError.correlationId === undefined,
  'The public request options error contract is incorrect.',
);

const outgoingFields: WebSocketConfigurationField[] = [
  'maxOutgoingMessageBytes',
  'maxBufferedOutgoingBytes',
];

for (const field of outgoingFields) {
  let limitConfigurationError: unknown;

  try {
    new api.WebSocketClient({
      url: 'ws://example.invalid/socket',
      [field]: 0,
    });
  } catch (error: unknown) {
    limitConfigurationError = error;
  }

  check(
    limitConfigurationError instanceof api.WebSocketConfigurationError &&
      limitConfigurationError.code === 'INVALID_CONFIGURATION' &&
      limitConfigurationError.field === field,
    'The public outgoing limit configuration error contract is incorrect.',
  );
}

const outgoingErrorCodes: WebSocketClientErrorCode[] = [
  'MESSAGE_SIZE_LIMIT',
  'OUTGOING_BUFFER_LIMIT',
];

for (const code of outgoingErrorCodes) {
  const outgoingError: api.WebSocketRequestError = new api.WebSocketRequestError(
    code,
    'Outgoing limit exceeded.',
    'not-sent',
  );

  check(
    outgoingError.code === code &&
      outgoingError.deliveryState === 'not-sent' &&
      outgoingError.correlationId === undefined,
    'The public outgoing request error contract is incorrect.',
  );
}

interface ConsumerRequestParameters {
  readonly id: string;
}

interface ConsumerResponsePayload {
  readonly name: string;
}

const consumerRequestParameters: ConsumerRequestParameters = {
  id: '123',
};

const consumerResponsePayload: ConsumerResponsePayload = {
  name: 'Example',
};

const validationIssue: ValidationIssue = {
  path: '',
  code: 'fixture.invalid',
  message: 'Unexpected consumer fixture value.',
};

const validationFailure: ValidationResult<never> = {
  valid: false,
  issues: [validationIssue],
};

/**
 * Checks whether a value contains the expected request parameters.
 *
 * @param value - Unvalidated fixture value.
 * @returns Whether the value satisfies the fixture parameter type.
 */
function isConsumerRequestParameters(value: unknown): value is ConsumerRequestParameters {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'id' in value &&
    value.id === '123'
  );
}

/**
 * Accepts and preserves the known request parameters.
 *
 * @param value - Unvalidated fixture value.
 * @returns The original typed parameters or a validation failure.
 */
const validateConsumerParameters: MessageValidator<ConsumerRequestParameters> = (
  value: unknown,
): ValidationResult<ConsumerRequestParameters> =>
  isConsumerRequestParameters(value)
    ? {
        valid: true,
        value,
      }
    : validationFailure;

/**
 * Accepts only the known response fixture.
 *
 * @param value - Unvalidated fixture value.
 * @returns The typed response fixture or a validation failure.
 */
const validateConsumerResponse: MessageValidator<ConsumerResponsePayload> = (
  value: unknown,
): ValidationResult<ConsumerResponsePayload> =>
  value === consumerResponsePayload
    ? {
        valid: true,
        value: consumerResponsePayload,
      }
    : validationFailure;

/**
 * Validates the outgoing consumer fixture envelope.
 *
 * @param value - Unvalidated message envelope.
 * @returns The original envelope or a validation failure.
 */
const validateConsumerRequestEnvelope: MessageValidator<unknown> = (
  value: unknown,
): ValidationResult<unknown> => {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('action' in value) ||
    value.action !== 'example.read' ||
    !('data' in value)
  ) {
    return validationFailure;
  }

  const data: unknown = value.data;

  if (
    typeof data !== 'object' ||
    data === null ||
    !('protocolVersion' in data) ||
    data.protocolVersion !== 1 ||
    !('requestId' in data) ||
    data.requestId !== requestCorrelationId ||
    !('id' in data) ||
    data.id !== '123'
  ) {
    return validationFailure;
  }

  return { valid: true, value };
};

/**
 * Rejects response envelopes until incoming dispatch is implemented.
 *
 * @param _value - Unvalidated message envelope.
 * @returns A validation failure.
 */
const rejectConsumerEnvelope: MessageValidator<unknown> = (
  _value: unknown,
): ValidationResult<unknown> => validationFailure;

const consumerRequestMessage: RequestMessageDescriptor<ConsumerRequestParameters> = {
  messageId: 'example.read.request',
  action: 'example.read',
  protocolVersion: 1,
  correlationPointer: '/data/requestId',
  validateEnvelope: validateConsumerRequestEnvelope,
  validateParameters: validateConsumerParameters,
};

const consumerReplyMessage: ReplyMessageDescriptor<ConsumerResponsePayload> = {
  messageId: 'example.read.response',
  action: 'example.read',
  protocolVersion: 1,
  correlationPointer: '/meta/requestId',
  validateEnvelope: rejectConsumerEnvelope,
  validatePayload: validateConsumerResponse,
};

const consumerRequestDescriptor: RequestDescriptor<
  ConsumerRequestParameters,
  ConsumerResponsePayload
> = {
  operationId: 'example.read',
  request: consumerRequestMessage,
  successReplies: [consumerReplyMessage],
  errorReplies: [],
};

/**
 * Checks public request types at compile time only.
 *
 * @param client - Public client type under test.
 */
function verifyRequestTypes(client: api.WebSocketClient): void {
  // @ts-expect-error The registered request descriptor requires a string id.
  void client.request(consumerRequestDescriptor, { id: 123 });

  // @ts-expect-error The response is inferred from the registered descriptor.
  const wrong: Promise<number> = client.request(
    consumerRequestDescriptor,
    consumerRequestParameters,
  );

  void wrong;
}

void verifyRequestTypes;

const consumerContract: ContractDescriptor = {
  id: 'example',
  version: '1.0.0',
  profile: 'osumi-json',
  requests: [consumerRequestDescriptor],
};

const validatedParameters: ValidationResult<ConsumerRequestParameters> =
  consumerRequestDescriptor.request.validateParameters(consumerRequestParameters);

const validatedResponse: ValidationResult<ConsumerResponsePayload> =
  consumerRequestDescriptor.successReplies[0].validatePayload(consumerResponsePayload);

check(
  consumerContract.requests[0] === consumerRequestDescriptor,
  'The public contract descriptor lost its request descriptor.',
);

check(
  validatedParameters.valid &&
    validatedParameters.value === consumerRequestParameters &&
    validatedParameters.value.id === '123',
  'The public request descriptor lost its parameter type or original value.',
);

check(
  validatedResponse.valid &&
    validatedResponse.value === consumerResponsePayload &&
    validatedResponse.value.name === 'Example',
  'The public reply descriptor lost its response type or original value.',
);

check(
  !consumerRequestDescriptor.request.validateParameters(null).valid,
  'The consumer fixture accepted invalid request parameters.',
);

const contractClientConfig: WebSocketClientConfig = {
  url: 'ws://example.invalid/socket',
  protocols: ['osumi-test'],
  transportFactory: factory,
  correlationIdGenerator,
  contract: consumerContract,
};

const contractClient: api.WebSocketClient = new api.WebSocketClient(contractClientConfig);

check(
  contractClient.getSnapshot().state === 'disconnected',
  'Registering a contract changed the initial connection state.',
);

const executionController: AbortController = new AbortController();

try {
  await contractClient.connect();

  const execution: Promise<ConsumerResponsePayload> = contractClient.request(
    consumerRequestDescriptor,
    consumerRequestParameters,
    { signal: executionController.signal },
  );

  const outcome: Promise<unknown> = execution.catch((error: unknown): unknown => error);

  check(
    transports.at(-1)?.sentMessages[0] ===
      JSON.stringify({
        action: 'example.read',
        data: {
          protocolVersion: 1,
          requestId: requestCorrelationId,
          id: '123',
        },
      }),
    'The public request method did not submit the expected envelope.',
  );

  check(
    contractClient.getSnapshot().pendingRequests === 1 && correlationGeneratorCalls === 1,
    'The public request method did not register the request.',
  );

  executionController.abort();

  const result: unknown = await outcome;

  check(
    result instanceof api.WebSocketRequestError &&
      result.code === 'REQUEST_CANCELLED' &&
      result.deliveryState === 'possibly-sent' &&
      result.correlationId === requestCorrelationId,
    'The public request method did not report cancellation correctly.',
  );

  check(
    contractClient.getSnapshot().pendingRequests === 0,
    'The public request method leaked a pending request.',
  );
} finally {
  executionController.abort();

  await contractClient.dispose();
}

check(
  contractClient.getSnapshot().state === 'disposed',
  'A client with a registered contract could not be disposed.',
);

const contractField: WebSocketConfigurationField = 'contract';

let invalidContractError: unknown;

try {
  new api.WebSocketClient({
    url: 'ws://example.invalid/socket',
    contract: {
      ...consumerContract,
      id: '',
    },
  });
} catch (error: unknown) {
  invalidContractError = error;
}

check(
  invalidContractError instanceof api.WebSocketConfigurationError &&
    invalidContractError.code === 'INVALID_CONFIGURATION' &&
    invalidContractError.field === contractField,
  'The public contract configuration error is incorrect.',
);

const requestValidationErrorCodes: WebSocketClientErrorCode[] = [
  'UNREGISTERED_REQUEST_DESCRIPTOR',
  'SCHEMA_VALIDATION_FAILED',
  'INVALID_REQUEST_PARAMETERS',
  'MESSAGE_ENCODING_FAILED',
];

for (const code of requestValidationErrorCodes) {
  const error: api.WebSocketRequestError = new api.WebSocketRequestError(
    code,
    'Pre-send validation failed.',
    'not-sent',
  );

  check(
    error instanceof api.WebSocketClientError &&
      error.code === code &&
      error.deliveryState === 'not-sent' &&
      error.correlationId === undefined,
    'The public request validation error contract is incorrect.',
  );
}

const responseErrorCodes: readonly WebSocketClientErrorCode[] = [
  'UNEXPECTED_RESPONSE',
  'SCHEMA_VALIDATION_FAILED',
  'REMOTE_ERROR',
];

for (const code of responseErrorCodes) {
  const error: api.WebSocketRequestError = new api.WebSocketRequestError(
    code,
    'Response processing failed.',
    'possibly-sent',
    requestCorrelationId,
  );

  check(
    error instanceof api.WebSocketClientError &&
      error.code === code &&
      error.deliveryState === 'possibly-sent' &&
      error.correlationId === requestCorrelationId,
    'The public response error contract is incorrect.',
  );
}

const internalPath: string = '@osumi/websocket-client/dist/index.js';
let privateImportBlocked: boolean = false;

try {
  await import(internalPath);
} catch (error: unknown) {
  privateImportBlocked =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED';
}

check(privateImportBlocked, 'An internal package path is publicly accessible.');

console.log('Public API consumer passed.');

import type { RegisteredRequestDescriptor } from '../../contracts/registered-contract.js';
import { WebSocketRequestError } from '../../errors/websocket-request-error.js';
import isMessageValid from '../../validation/is-message-valid.js';
import { encodeJsonMessage } from '../json-codec.js';
import type { EncodedJsonMessage } from '../json-codec.js';
import type { JsonObject, JsonValue } from '../json-value.js';

/**
 * Builds an immutable Osumi JSON request envelope using registered metadata.
 *
 * @param request - Previously resolved immutable operation.
 * @param parameters - Previously prepared and validated parameter snapshot.
 * @param correlationId - Previously allocated canonical request identifier.
 * @returns The complete immutable request envelope.
 * @throws WebSocketRequestError if the parameters contain reserved metadata.
 */
function createRequestEnvelope(
  request: RegisteredRequestDescriptor,
  parameters: JsonObject,
  correlationId: string,
): JsonObject {
  if (Object.hasOwn(parameters, 'protocolVersion') || Object.hasOwn(parameters, 'requestId')) {
    throw new WebSocketRequestError(
      'INVALID_REQUEST_PARAMETERS',
      'Request parameters contain reserved metadata.',
      'not-sent',
      correlationId,
    );
  }

  const data: Record<string, JsonValue> = {
    protocolVersion: request.request.protocolVersion,
    requestId: correlationId,
    ...parameters,
  };

  Object.setPrototypeOf(data, null);

  const envelope: Record<string, JsonValue> = {
    action: request.request.action,
    data: Object.freeze(data),
  };

  Object.setPrototypeOf(envelope, null);

  return Object.freeze(envelope);
}

/**
 * Builds, validates and encodes a complete Osumi JSON request message.
 *
 * Parameters must have been prepared and validated before calling this function.
 *
 * @param request - Previously resolved immutable operation.
 * @param parameters - Validated immutable parameter snapshot.
 * @param correlationId - Previously allocated canonical request identifier.
 * @param maxOutgoingMessageBytes - Validated outgoing message byte limit.
 * @param beforeEncoding - Optional internal preparation checkpoint.
 * @returns The immutable encoded outgoing request message.
 * @throws WebSocketRequestError if envelope preparation, validation or encoding fails.
 */
export default function prepareRequestMessage(
  request: RegisteredRequestDescriptor,
  parameters: JsonObject,
  correlationId: string,
  maxOutgoingMessageBytes: number,
  beforeEncoding?: () => void,
): EncodedJsonMessage {
  const envelope: JsonObject = createRequestEnvelope(request, parameters, correlationId);

  if (!isMessageValid(request.request.validateEnvelope, envelope)) {
    throw new WebSocketRequestError(
      'SCHEMA_VALIDATION_FAILED',
      'Outgoing request envelope failed contract validation.',
      'not-sent',
      correlationId,
    );
  }

  beforeEncoding?.();

  return encodeJsonMessage(envelope, maxOutgoingMessageBytes, correlationId);
}

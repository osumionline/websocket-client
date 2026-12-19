import { WebSocketRequestError } from '../errors/websocket-request-error.js';

/**
 * Creates a sanitized error for an oversized outgoing message.
 *
 * @param correlationId - Allocated request identifier, when available.
 * @returns A request error indicating that no send was attempted.
 */
function createMessageSizeError(correlationId?: string): WebSocketRequestError {
  return new WebSocketRequestError(
    'MESSAGE_SIZE_LIMIT',
    'Outgoing WebSocket message exceeds the configured byte limit.',
    'not-sent',
    correlationId,
  );
}

/**
 * Measures the UTF-8 size of encoded text without creating a second byte array.
 *
 * Unpaired UTF-16 surrogates count as three replacement-character bytes.
 *
 * @param message - Complete encoded outgoing application message.
 * @param maxOutgoingMessageBytes - Validated maximum message size in bytes.
 * @param correlationId - Allocated request identifier, when available.
 * @returns Exact UTF-8 byte length when the message is within the limit.
 * @throws WebSocketRequestError if the message exceeds the configured size.
 */
export function validateOutgoingMessageSize(
  message: string,
  maxOutgoingMessageBytes: number,
  correlationId?: string,
): number {
  // UTF-8 cannot be shorter than the number of UTF-16 code units.
  if (message.length > maxOutgoingMessageBytes) {
    throw createMessageSizeError(correlationId);
  }

  let byteLength: number = 0;

  for (const character of message) {
    const codeUnit: number = character.charCodeAt(0);

    if (character.length === 2) {
      byteLength += 4;
    } else if (codeUnit <= 0x7f) {
      byteLength += 1;
    } else if (codeUnit <= 0x7ff) {
      byteLength += 2;
    } else {
      byteLength += 3;
    }

    if (byteLength > maxOutgoingMessageBytes) {
      throw createMessageSizeError(correlationId);
    }
  }

  return byteLength;
}

/**
 * Checks the buffered outgoing bytes before submitting a message.
 *
 * @param messageBytes - Previously validated UTF-8 message size.
 * @param bufferedAmount - Current transport-reported byte count.
 * @param maxBufferedOutgoingBytes - Validated outgoing buffer limit.
 * @param correlationId - Allocated request identifier, when available.
 * @returns No value.
 * @throws WebSocketRequestError if the reported count is invalid or capacity is exceeded.
 */
export function validateOutgoingBufferCapacity(
  messageBytes: number,
  bufferedAmount: unknown,
  maxBufferedOutgoingBytes: number,
  correlationId?: string,
): void {
  if (
    typeof bufferedAmount !== 'number' ||
    !Number.isSafeInteger(bufferedAmount) ||
    bufferedAmount < 0
  ) {
    throw new WebSocketRequestError(
      'TRANSPORT_SEND_FAILED',
      'WebSocket transport reported an invalid buffered amount.',
      'not-sent',
      correlationId,
    );
  }

  // Subtraction avoids an overflowing or imprecise sum of two safe integers.
  if (messageBytes > maxBufferedOutgoingBytes - bufferedAmount) {
    throw new WebSocketRequestError(
      'OUTGOING_BUFFER_LIMIT',
      'Outgoing WebSocket buffer would exceed the configured byte limit.',
      'not-sent',
      correlationId,
    );
  }
}

import { describe, expect, it } from 'vitest';

import {
  WebSocketClientError,
  WebSocketConfigurationError,
  WebSocketRequestError,
} from '../../../src/index.js';
import type { RequestDeliveryState, WebSocketClientErrorCode } from '../../../src/index.js';

describe('WebSocketRequestError', (): void => {
  const correlationId: string = '00000000-0000-4000-8000-000000000001';

  it('should extend the public client error hierarchy', (): void => {
    const error: WebSocketRequestError = new WebSocketRequestError(
      'NOT_CONNECTED',
      'WebSocket client is not connected.',
      'not-sent',
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(WebSocketClientError);
    expect(error).toBeInstanceOf(WebSocketRequestError);
    expect(error).not.toBeInstanceOf(WebSocketConfigurationError);
    expect(error.name).toBe('WebSocketRequestError');
    expect(error.code).toBe('NOT_CONNECTED');
    expect(error.message).toBe('WebSocket client is not connected.');
  });

  it('should represent failures before correlation identifier allocation', (): void => {
    const error: WebSocketRequestError = new WebSocketRequestError(
      'MAX_PENDING_REQUESTS',
      'Maximum number of pending WebSocket requests reached.',
      'not-sent',
    );

    expect(error.deliveryState).toBe('not-sent');
    expect(error.correlationId).toBeUndefined();
  });

  it('should preserve an allocated identifier for a failure before sending', (): void => {
    const error: WebSocketRequestError = new WebSocketRequestError(
      'REQUEST_CANCELLED',
      'WebSocket request was cancelled.',
      'not-sent',
      correlationId,
    );

    expect(error.deliveryState).toBe('not-sent');
    expect(error.correlationId).toBe(correlationId);
  });

  it('should preserve delivery state independently of the cancellation code', (): void => {
    const states: readonly RequestDeliveryState[] = ['not-sent', 'possibly-sent'];

    for (const state of states) {
      const error: WebSocketRequestError = new WebSocketRequestError(
        'REQUEST_CANCELLED',
        'WebSocket request was cancelled.',
        state,
        correlationId,
      );

      expect(error.code).toBe('REQUEST_CANCELLED');
      expect(error.deliveryState).toBe(state);
      expect(error.correlationId).toBe(correlationId);
    }
  });

  it('should preserve delivery state independently of the timeout code', (): void => {
    const states: readonly RequestDeliveryState[] = ['not-sent', 'possibly-sent'];

    for (const state of states) {
      const error: WebSocketRequestError = new WebSocketRequestError(
        'REQUEST_TIMEOUT',
        'WebSocket request timed out.',
        state,
        correlationId,
      );

      expect(error.code).toBe('REQUEST_TIMEOUT');
      expect(error.deliveryState).toBe(state);
      expect(error.correlationId).toBe(correlationId);
    }
  });

  it('should preserve a conservative classification for transport and connection failures', (): void => {
    const codes: readonly WebSocketClientErrorCode[] = ['TRANSPORT_SEND_FAILED', 'CONNECTION_LOST'];

    for (const code of codes) {
      const error: WebSocketRequestError = new WebSocketRequestError(
        code,
        'WebSocket request failed.',
        'possibly-sent',
        correlationId,
      );

      expect(error.code).toBe(code);
      expect(error.deliveryState).toBe('possibly-sent');
      expect(error.correlationId).toBe(correlationId);
    }
  });

  it('should leave connection and configuration errors unchanged', (): void => {
    const connectionError: WebSocketClientError = new WebSocketClientError(
      'CONNECTION_LOST',
      'WebSocket connection was interrupted.',
    );

    const configurationError: WebSocketConfigurationError = new WebSocketConfigurationError(
      'url',
      'Invalid WebSocket URL.',
    );

    expect(connectionError).not.toBeInstanceOf(WebSocketRequestError);
    expect(configurationError).not.toBeInstanceOf(WebSocketRequestError);
    expect(connectionError).not.toHaveProperty('deliveryState');
    expect(configurationError).not.toHaveProperty('deliveryState');
    expect(configurationError.field).toBe('url');
  });
});

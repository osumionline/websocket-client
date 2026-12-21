import { describe, expect, it } from 'vitest';

import { classifyIncomingMessage } from '../../../../src/protocol/osumi-json/classify-incoming-message.js';

import type {
  ClassifiedIncomingMessage,
  NativeDispatcherErrorCode,
} from '../../../../src/protocol/osumi-json/classify-incoming-message.js';

import type { JsonObject, JsonValue } from '../../../../src/protocol/json-value.js';

const FIRST_ID: string = 'c127ef99-7c91-4ad7-8fd8-3282e364fd41';

const ACTION: string = 'example.read';

const NATIVE_ERROR_CODES: readonly NativeDispatcherErrorCode[] = [
  'invalid_json',
  'bad_request',
  'unknown_action',
  'unauthorized',
  'invalid_response',
  'server_error',
];

/**
 * Creates the common metadata of an application response.
 *
 * @returns A response envelope without its payload.
 */
function createResponse(): JsonObject {
  return {
    type: 'response',
    protocolVersion: 1,
    action: ACTION,
    meta: {
      requestId: FIRST_ID,
    },
  };
}

describe('Osumi JSON incoming message classification', (): void => {
  it('should classify successful application responses', (): void => {
    const payload: JsonObject = Object.freeze({
      name: 'Example',
    });

    const envelope: JsonObject = Object.freeze({
      ...createResponse(),
      data: payload,
      additionalMetadata: 'example',
    });

    const result: ClassifiedIncomingMessage = classifyIncomingMessage(envelope);

    expect(result).toEqual({
      kind: 'response',
      replyKind: 'success',
      correlationId: FIRST_ID,
      action: ACTION,
      protocolVersion: 1,
      envelope,
      payload,
    });

    if (result.kind !== 'response') {
      throw new Error('Expected application response.');
    }

    expect(result.envelope).toBe(envelope);
    expect(result.payload).toBe(payload);
  });

  it('should classify application error responses', (): void => {
    const payload: JsonObject = {
      code: 'example.failure',
      message: 'Example operation failed.',
    };

    const envelope: JsonObject = {
      ...createResponse(),
      error: payload,
    };

    expect(classifyIncomingMessage(envelope)).toEqual({
      kind: 'response',
      replyKind: 'error',
      correlationId: FIRST_ID,
      action: ACTION,
      protocolVersion: 1,
      envelope,
      payload,
    });
  });

  it('should preserve explicitly present primitive payloads', (): void => {
    const values: readonly JsonValue[] = [null, false, 0, ''];

    for (const payload of values) {
      expect(
        classifyIncomingMessage({
          ...createResponse(),
          data: payload,
        }),
      ).toMatchObject({
        kind: 'response',
        replyKind: 'success',
        payload,
      });

      expect(
        classifyIncomingMessage({
          ...createResponse(),
          error: payload,
        }),
      ).toMatchObject({
        kind: 'response',
        replyKind: 'error',
        payload,
      });
    }
  });

  it('should canonicalize uppercase correlation identifiers without modifying the envelope', (): void => {
    const meta: JsonObject = Object.freeze({
      requestId: FIRST_ID.toUpperCase(),
    });

    const envelope: JsonObject = Object.freeze({
      ...createResponse(),
      meta,
      data: null,
    });

    expect(classifyIncomingMessage(envelope)).toMatchObject({
      kind: 'response',
      correlationId: FIRST_ID,
    });

    expect(meta.requestId).toBe(FIRST_ID.toUpperCase());
  });

  it('should reject non-object message envelopes', (): void => {
    const values: readonly JsonValue[] = [null, true, 1, 'response', [], [{ type: 'response' }]];

    for (const value of values) {
      expect(classifyIncomingMessage(value)).toEqual({
        kind: 'invalid-envelope',
      });
    }
  });

  it('should leave unrelated message types unhandled', (): void => {
    const values: readonly JsonObject[] = [
      {},
      { status: 'ok' },
      { type: 'event' },
      { type: 'notification' },
      {
        type: 'event',
        status: 'error',
        error: 'server_error',
      },
      {
        type: null,
        status: 'error',
        error: 'server_error',
      },
    ];

    for (const value of values) {
      expect(classifyIncomingMessage(value)).toEqual({
        kind: 'unhandled',
      });
    }
  });

  it('should reject application responses with invalid discriminators', (): void => {
    const invalid: readonly JsonObject[] = [
      {
        ...createResponse(),
        action: '',
        data: null,
      },
      {
        ...createResponse(),
        action: ' example.read',
        data: null,
      },
      {
        ...createResponse(),
        action: 123,
        data: null,
      },
      {
        ...createResponse(),
        protocolVersion: '1',
        data: null,
      },
      {
        ...createResponse(),
        protocolVersion: 0,
        data: null,
      },
      {
        ...createResponse(),
        protocolVersion: -1,
        data: null,
      },
      {
        ...createResponse(),
        protocolVersion: 1.5,
        data: null,
      },
      {
        ...createResponse(),
        protocolVersion: Number.MAX_SAFE_INTEGER + 1,
        data: null,
      },
    ];

    for (const value of invalid) {
      expect(classifyIncomingMessage(value)).toEqual({
        kind: 'invalid-response',
        correlationId: FIRST_ID,
      });
    }
  });

  it('should reject missing or ambiguous application payloads', (): void => {
    expect(classifyIncomingMessage(createResponse())).toEqual({
      kind: 'invalid-response',
      correlationId: FIRST_ID,
    });

    expect(
      classifyIncomingMessage({
        ...createResponse(),
        data: null,
        error: null,
      }),
    ).toEqual({
      kind: 'invalid-response',
      correlationId: FIRST_ID,
    });
  });

  it('should reject missing or malformed response correlation identifiers', (): void => {
    const invalidMeta: readonly JsonValue[] = [
      null,
      [],
      {},
      { requestId: null },
      { requestId: 123 },
      { requestId: '' },
      { requestId: 'private-token' },
      { requestId: FIRST_ID + '\n' },
      {
        requestId: 'c127ef99-7c91-1ad7-8fd8-3282e364fd41',
      },
      {
        requestId: 'c127ef99-7c91-4ad7-0fd8-3282e364fd41',
      },
    ];

    for (const meta of invalidMeta) {
      expect(
        classifyIncomingMessage({
          ...createResponse(),
          meta,
          data: null,
        }),
      ).toEqual({
        kind: 'invalid-response',
        correlationId: undefined,
      });
    }

    expect(
      classifyIncomingMessage({
        type: 'response',
        protocolVersion: 1,
        action: ACTION,
        data: null,
      }),
    ).toEqual({
      kind: 'invalid-response',
      correlationId: undefined,
    });
  });

  it('should recognize supported uncorrelated native dispatcher errors', (): void => {
    for (const code of NATIVE_ERROR_CODES) {
      expect(
        classifyIncomingMessage({
          status: 'error',
          error: code,
        }),
      ).toEqual({
        kind: 'native-error',
        code,
        correlationId: undefined,
      });
    }
  });

  it('should recognize supported correlated native dispatcher errors', (): void => {
    for (const code of NATIVE_ERROR_CODES) {
      if (code === 'invalid_json') {
        continue;
      }

      expect(
        classifyIncomingMessage({
          status: 'error',
          error: code,
          meta: {
            requestId: FIRST_ID.toUpperCase(),
          },
        }),
      ).toEqual({
        kind: 'native-error',
        code,
        correlationId: FIRST_ID,
      });
    }
  });

  it('should never reinterpret malformed native correlation metadata as uncorrelated', (): void => {
    const invalidMeta: readonly JsonValue[] = [
      null,
      [],
      {},
      { requestId: null },
      { requestId: 123 },
      { requestId: 'invalid' },
      { other: FIRST_ID },
      {
        requestId: FIRST_ID,
        additional: true,
      },
    ];

    for (const meta of invalidMeta) {
      expect(
        classifyIncomingMessage({
          status: 'error',
          error: 'server_error',
          meta,
        }),
      ).toEqual({
        kind: 'invalid-native-error',
      });
    }
  });

  it('should reject unsupported native error codes and envelope shapes', (): void => {
    const invalid: readonly JsonObject[] = [
      {
        status: 'error',
      },
      {
        status: 'error',
        error: 'unknown_native_error',
      },
      {
        status: 'error',
        error: {
          code: 'server_error',
        },
      },
      {
        status: 'error',
        error: 'server_error',
        action: ACTION,
      },
      {
        status: 'error',
        error: 'server_error',
        protocolVersion: 1,
        meta: {
          requestId: FIRST_ID,
        },
      },
      {
        status: 'error',
        error: 'invalid_json',
        meta: {
          requestId: FIRST_ID,
        },
      },
    ];

    for (const value of invalid) {
      expect(classifyIncomingMessage(value)).toEqual({
        kind: 'invalid-native-error',
      });
    }
  });

  it('should never reinterpret an explicit application response as a native error', (): void => {
    expect(
      classifyIncomingMessage({
        ...createResponse(),
        status: 'error',
        error: 'server_error',
      }),
    ).toMatchObject({
      kind: 'response',
      replyKind: 'error',
      correlationId: FIRST_ID,
      payload: 'server_error',
    });

    expect(
      classifyIncomingMessage({
        type: 'response',
        status: 'error',
        error: 'server_error',
      }),
    ).toEqual({
      kind: 'invalid-response',
      correlationId: undefined,
    });
  });

  it('should never use inherited correlation properties', (): void => {
    const meta: JsonObject = {};

    Object.setPrototypeOf(meta, {
      requestId: FIRST_ID,
    });

    expect(
      classifyIncomingMessage({
        ...createResponse(),
        data: null,
        meta,
      }),
    ).toEqual({
      kind: 'invalid-response',
      correlationId: undefined,
    });

    expect(
      classifyIncomingMessage({
        status: 'error',
        error: 'server_error',
        meta,
      }),
    ).toEqual({
      kind: 'invalid-native-error',
    });
  });
});
